/**
 * Copia os dados do Google Sheets (somente leitura) para o Postgres do Supabase
 * e confere linha a linha. Antes de carregar, audita os dados: o que o schema
 * normalizado (supabase-schema.sql) não aceitaria — PK duplicada, FK órfã, valor
 * fora do enum — aparece aqui, com exemplos, em vez de estourar no meio da carga.
 *
 * Uso:
 *   npx tsx scripts/migrar-dados-sheets-para-supabase.ts               # dry-run: só audita
 *   npx tsx scripts/migrar-dados-sheets-para-supabase.ts --aplicar     # carrega (recusa se o destino já tem dado)
 *   npx tsx scripts/migrar-dados-sheets-para-supabase.ts --aplicar --substituir   # esvazia o destino e recarrega
 *   npx tsx scripts/migrar-dados-sheets-para-supabase.ts --verificar   # só confere Sheets x Supabase
 *
 * Não escreve no Sheets. `--substituir` apaga TODO dado do Supabase antes de
 * recarregar — só use enquanto o Supabase ainda não for o banco em produção
 * (ou na janela de corte, quando o Sheets é a fonte de verdade).
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config();
import { google } from 'googleapis';
import postgres from 'postgres';
import { anexar, fecharBanco, lerAba } from '../server/db.supabase';
import { ABAS, COLUNAS, HEADER_ROW, PERMISSOES_DISPONIVEIS } from '../server/schema';

const APLICAR = process.argv.includes('--aplicar');
const SUBSTITUIR = process.argv.includes('--substituir');
const SO_VERIFICAR = process.argv.includes('--verificar');

const SPREADSHEET_ID = process.env.SPREADSHEET_ID || '';
const CLIENT_EMAIL = process.env.GOOGLE_CLIENT_EMAIL || '';
const PRIVATE_KEY = (process.env.GOOGLE_PRIVATE_KEY || '').replace(/\\n/g, '\n');
const DATABASE_URL = process.env.DATABASE_URL || '';

type Registro = Record<string, string>;

/** Ordem de carga: respeita as FKs (quem é referenciado vem antes). */
const ORDEM_DE_CARGA = [
  ABAS.CLIENTES, ABAS.FORNECEDORES, ABAS.USUARIOS, ABAS.PEDIDOS, ABAS.LOTES, ABAS.ITENS,
  ABAS.PARADAS, ABAS.RETORNO_ROTA, ABAS.ACIONAMENTOS, ABAS.QUARENTENA, ABAS.QUARENTENA_EVENTOS,
  ABAS.QUARENTENA_FORNECEDOR, ABAS.DEVOLUCOES_FORNECEDOR, ABAS.TARIFAS, ABAS.MODAL_EXCECOES,
  ABAS.SOLICITACOES_ACESSO, ABAS.LALAMOVE_AVULSO, ABAS.LEMBRETES_LALAMOVE, ABAS.VALIDACAO_ESTOQUE,
  ABAS.MECANILOG, ABAS.MECANILOG_CHEGADAS, ABAS.ESTOQUE_GENERICO,
  ABAS.ENTRADA_ROTA, ABAS.ENTRADA_ROTA_FORNECEDOR,
];

const PK: Record<string, string> = {
  clientes: 'cliente_id', fornecedores: 'fornecedor_id', usuarios: 'usuario_id', pedidos: 'pedido_id',
  lotes: 'lote_id', itens: 'item_id', paradas: 'parada_id', retorno_rota: 'retorno_id',
  acionamentos: 'acionamento_id', quarentena: 'quarentena_id', quarentena_eventos: 'evento_id',
  quarentena_fornecedor: 'quarentena_fornecedor_id', devolucoes_fornecedor: 'devolucao_id',
  tarifas: 'tarifa_id', modal_excecoes: 'peca_chave', solicitacoes_acesso: 'solicitacao_id',
  lalamove_avulso: 'corrida_id', lembretes_lalamove: 'lembrete_id', validacao_estoque: 'validacao_id',
  mecanilog: 'mecanilog_id', mecanilog_chegadas: 'chegada_id', estoque_generico: 'generico_id',
};

const TABELA_BASE: Record<string, string> = {
  usuarios: 'usuarios_base', paradas: 'paradas_base', retorno_rota: 'retorno_rota_base',
  acionamentos: 'acionamentos_base', mecanilog_chegadas: 'mecanilog_chegadas_base',
};

/**
 * [aba, coluna, abaReferenciada, modo] — mesmas FKs do supabase-schema.sql.
 *  forte: FK validada — órfão bloqueia a carga.
 *  nova:  FK 'not valid' — órfão do histórico passa (aviso), só o que for gravado daqui pra frente é checado.
 *  livre: sem FK (ID externo/texto livre) — só informa.
 */
const FKS: [string, string, string, 'forte' | 'nova' | 'livre'][] = [
  ['pedidos', 'cliente_id', 'clientes', 'forte'], ['itens', 'cliente_id', 'clientes', 'forte'],
  ['itens', 'pedido_id', 'pedidos', 'nova'],
  ['paradas', 'lote_id', 'lotes', 'forte'],
  ['acionamentos', 'item_id', 'itens', 'nova'], ['acionamentos', 'lote_id', 'lotes', 'forte'],
  ['acionamentos', 'parada_id', 'paradas', 'forte'], ['acionamentos', 'retorno_id', 'retorno_rota', 'forte'],
  ['quarentena', 'item_id', 'itens', 'livre'], ['quarentena_eventos', 'quarentena_id', 'quarentena', 'forte'],
  ['quarentena_fornecedor', 'item_id', 'itens', 'livre'],
  ['devolucoes_fornecedor', 'fornecedor_id', 'fornecedores', 'forte'], ['devolucoes_fornecedor', 'lote_id', 'lotes', 'forte'],
  ['lembretes_lalamove', 'item_id', 'itens', 'livre'], ['lembretes_lalamove', 'corrida_id', 'lalamove_avulso', 'forte'],
  ['validacao_estoque', 'item_id', 'itens', 'forte'], ['validacao_estoque', 'quarentena_id', 'quarentena', 'forte'],
  ['mecanilog_chegadas', 'mecanilog_id', 'mecanilog', 'forte'],
  ['estoque_generico', 'quarentena_id', 'quarentena', 'forte'], ['estoque_generico', 'item_id', 'itens', 'livre'],
];

/** Colunas "lista numa célula" → aba cujos IDs elas referenciam (null = catálogo de permissões, único com FK). */
const LISTAS: [string, string, string | null][] = [
  ['paradas', 'item_ids', 'itens'], ['retorno_rota', 'item_ids', 'itens'],
  ['lalamove_avulso', 'ids', 'itens'], ['usuarios', 'permissoes_customizadas', null],
];

/**
 * FKs 'not valid' do fim de supabase-schema.sql (mesma definição). 'not valid' só poupa as
 * linhas JÁ existentes — insert novo é checado —, então a carga do histórico solta essas FKs
 * e as recria logo depois; o histórico órfão passa e tudo gravado depois é validado.
 */
const FKS_NOT_VALID = [
  { tabela: 'itens', nome: 'itens_pedido_id_fkey', def: 'foreign key (pedido_id) references pedidos(pedido_id)' },
  { tabela: 'acionamentos_base', nome: 'acionamentos_base_item_id_fkey', def: 'foreign key (item_id) references itens(item_id)' },
  // quarentena.item_id sem FK: card avulso usa ID que não existe em `itens` (ver supabase-schema.sql).
];

const bloqueios: string[] = [];
const avisos: string[] = [];
const bloquear = (m: string) => { bloqueios.push(m); console.log(`  ✖ ${m}`); };
const avisar = (m: string) => { avisos.push(m); console.log(`  ⚠ ${m}`); };
const exemplos = (xs: string[], n = 5) => xs.slice(0, n).join(' | ') + (xs.length > n ? ` … (+${xs.length - n})` : '');

// ──────────────────────────────────────────────────────────── leitura do Sheets

const limparHeader = (v: any) => String(v ?? '').replace(/\s*\*\s*$/, '').trim();

async function lerTudoDoSheets(): Promise<Record<string, Registro[]>> {
  if (!SPREADSHEET_ID || !CLIENT_EMAIL || !PRIVATE_KEY) {
    throw new Error('SPREADSHEET_ID / GOOGLE_CLIENT_EMAIL / GOOGLE_PRIVATE_KEY faltando no .env.local (leitura do Sheets).');
  }
  const auth = new google.auth.JWT({
    email: CLIENT_EMAIL, key: PRIVATE_KEY, scopes: ['https://www.googleapis.com/auth/spreadsheets.readonly'],
  });
  const sheets = google.sheets({ version: 'v4', auth });

  const meta = await sheets.spreadsheets.get({ spreadsheetId: SPREADSHEET_ID, fields: 'sheets.properties.title' });
  const existentes = new Set((meta.data.sheets || []).map((s) => s.properties?.title || ''));
  const abas = ORDEM_DE_CARGA.filter((a) => existentes.has(a));
  for (const a of ORDEM_DE_CARGA) if (!existentes.has(a)) avisar(`aba "${a}" não existe no Sheets — tratada como vazia`);

  const resp = await sheets.spreadsheets.values.batchGet({
    spreadsheetId: SPREADSHEET_ID,
    ranges: abas.map((a) => `'${a}'!A${HEADER_ROW}:BZ`),
    valueRenderOption: 'FORMATTED_VALUE',
    majorDimension: 'ROWS',
  });

  const out: Record<string, Registro[]> = {};
  for (const a of ORDEM_DE_CARGA) out[a] = [];
  abas.forEach((aba, i) => {
    const valores: any[][] = resp.data.valueRanges?.[i]?.values || [];
    if (!valores.length) return;
    const header = valores[0].map(limparHeader);
    if (header[0] !== COLUNAS[aba][0]) {
      throw new Error(`Cabeçalho inesperado em "${aba}": achei "${header[0]}", esperava "${COLUNAS[aba][0]}".`);
    }
    const extras = header.filter((h) => h && !COLUNAS[aba].includes(h));
    if (extras.length) avisar(`"${aba}" tem coluna(s) no Sheets fora do schema (não migram): ${extras.join(', ')}`);
    for (let r = 1; r < valores.length; r++) {
      const bruta = valores[r] || [];
      if (!bruta.some((c) => String(c ?? '').trim() !== '')) continue;
      const obj: Registro = {};
      header.forEach((col, j) => {
        if (col && COLUNAS[aba].includes(col)) obj[col] = String(bruta[j] ?? '').trim();
      });
      out[aba].push(obj);
    }
  });
  return out;
}

// ──────────────────────────────────────────────────────────── correções conhecidas

/**
 * Problemas já diagnosticados nos dados reais do Sheets, com regra explícita
 * (nada é corrigido em silêncio: cada correção sai no log). O que não está
 * aqui continua sendo bloqueio na auditoria.
 */
function corrigirDados(dados: Record<string, Registro[]>) {
  console.log('\nCorreções conhecidas aplicadas antes da carga:');
  let alguma = false;

  // 1) itens duplicados: sobra a linha mais recente (atualizado_em); a outra é resto de
  //    cancelamento+reativação que gravou 2x o mesmo item.
  const porItem = new Map<string, Registro[]>();
  for (const r of dados.itens) porItem.set(r.item_id, [...(porItem.get(r.item_id) || []), r]);
  const descartados = new Set<Registro>();
  for (const [id, rs] of porItem) {
    if (rs.length < 2) continue;
    let vencedor = rs[0];
    for (const r of rs.slice(1)) if ((r.atualizado_em || '') >= (vencedor.atualizado_em || '')) vencedor = r;
    for (const r of rs) if (r !== vencedor) {
      descartados.add(r);
      console.log(`  • itens ${id}: descartada a linha ${r.status_item} (atualizada ${r.atualizado_em}); fica ${vencedor.status_item} (${vencedor.atualizado_em})`);
    }
  }
  if (descartados.size) { dados.itens = dados.itens.filter((r) => !descartados.has(r)); alguma = true; }

  // 2) validacao_estoque: mesmo ID usado em 2 registros diferentes (race na geração de ID).
  //    O 1º mantém o ID; os seguintes ganham IDs novos depois do maior existente.
  const usados = new Set(dados.validacao_estoque.map((r) => r.validacao_id));
  let maior = Math.max(0, ...[...usados].map((id) => parseInt(id.replace(/^VAL/, ''), 10) || 0));
  const largura = Math.max(...[...usados].map((id) => id.replace(/^VAL/, '').length), 6);
  const vistos = new Set<string>();
  for (const r of dados.validacao_estoque) {
    if (!vistos.has(r.validacao_id)) { vistos.add(r.validacao_id); continue; }
    const antigo = r.validacao_id;
    r.validacao_id = `VAL${String(++maior).padStart(largura, '0')}`;
    vistos.add(r.validacao_id);
    console.log(`  • validacao_estoque ${antigo} repetido (item ${r.item_id}) → novo ID ${r.validacao_id}`);
    alguma = true;
  }

  // 3) grafia antiga de status (o código só escreve ROTEIRIZADA e nunca compara com ROTEIRIZADO)
  let grafia = 0;
  for (const r of dados.devolucoes_fornecedor) if (r.status_devolucao === 'ROTEIRIZADO') { r.status_devolucao = 'ROTEIRIZADA'; grafia++; }
  if (grafia) { console.log(`  • devolucoes_fornecedor.status_devolucao: ${grafia}x ROTEIRIZADO → ROTEIRIZADA`); alguma = true; }

  if (!alguma) console.log('  (nenhuma)');
}

// ──────────────────────────────────────────────────────────── auditoria

const partir = (s: string) => String(s || '').split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean);

async function auditar(dados: Record<string, Registro[]>, sql: any) {
  console.log('\nAuditoria dos dados do Sheets contra o schema novo:');

  // PK vazia / duplicada
  for (const aba of ORDEM_DE_CARGA) {
    const pk = PK[aba];
    if (!pk) continue;
    const vistos = new Map<string, number>();
    let vazias = 0;
    for (const r of dados[aba]) {
      const k = r[pk] || '';
      if (!k) { vazias++; continue; }
      vistos.set(k, (vistos.get(k) || 0) + 1);
    }
    const dup = [...vistos].filter(([, n]) => n > 1).map(([k, n]) => `${k}×${n}`);
    if (vazias) bloquear(`${aba}: ${vazias} linha(s) com ${pk} vazio`);
    if (dup.length) bloquear(`${aba}: ${dup.length} ${pk} duplicado(s): ${exemplos(dup)}`);
  }

  const chaves = (aba: string) => new Set(dados[aba].map((r) => r[PK[aba]]).filter(Boolean));

  // FKs órfãs (forte bloqueia; nova = histórico passa, só o novo é checado; livre = sem FK)
  for (const [aba, col, ref, modo] of FKS) {
    const alvo = chaves(ref);
    const orfas = dados[aba].filter((r) => r[col] && !alvo.has(r[col])).map((r) => `${r[PK[aba]]}→${r[col]}`);
    if (!orfas.length) continue;
    const msg = `${aba}.${col} aponta pra ${ref} que não existe em ${orfas.length} linha(s): ${exemplos(orfas, 3)}`;
    if (modo === 'forte') bloquear(msg);
    else if (modo === 'nova') avisar(`${msg} — histórico migra assim mesmo (FK só vale pro que for gravado daqui pra frente)`);
    else console.log(`  ℹ ${msg} — sem FK de propósito`);
  }

  // listas numa célula: permissão tem FK (bloqueia); IDs de item ficam sem FK (só informa)
  const catalogo = new Set(PERMISSOES_DISPONIVEIS.map((p) => p.chave));
  for (const [aba, col, ref] of LISTAS) {
    const alvo = ref ? chaves(ref) : catalogo;
    const orfas: string[] = [];
    let comRepetido = 0;
    for (const r of dados[aba]) {
      const ids = partir(r[col]);
      if (new Set(ids).size !== ids.length) comRepetido++;
      for (const id of ids) if (!alvo.has(id)) orfas.push(`${r[PK[aba]]}:${id}`);
    }
    if (orfas.length) {
      const msg = `${aba}.${col} cita ${ref ?? 'permissão'} inexistente ${orfas.length}x: ${exemplos(orfas, 3)}`;
      if (ref) console.log(`  ℹ ${msg} — sem FK de propósito (histórico/ID externo)`);
      else bloquear(msg);
    }
    if (comRepetido) avisar(`${aba}.${col}: ${comRepetido} linha(s) com ID repetido na própria lista (a junção guarda cada ID 1x)`);
  }

  // informativo: pedido -> cliente não é dependência funcional nesses dados
  const clientePorPedido = new Map(dados.pedidos.map((p) => [p.pedido_id, p.cliente_id]));
  const divergem = dados.itens.filter((it) => it.cliente_id && it.pedido_id && clientePorPedido.get(it.pedido_id) && clientePorPedido.get(it.pedido_id) !== it.cliente_id);
  console.log(`  ℹ ${divergem.length} item(ns) têm cliente diferente do cliente do seu pedido — por isso itens.cliente_id continua gravado.`);

  // duplicação deliberada: acionamentos.retorno_* vs retorno_rota
  const retornos = new Map(dados.retorno_rota.map((r) => [r.retorno_id, r]));
  const semRetorno: string[] = [];
  const divergeRet: string[] = [];
  for (const a of dados.acionamentos) {
    const temCopia = a.retorno_status || a.retorno_ocorrencia || a.retorno_observacao;
    if (!temCopia) continue;
    const ret = a.retorno_id ? retornos.get(a.retorno_id) : undefined;
    if (!ret) { semRetorno.push(a.acionamento_id); continue; }
    if ((a.retorno_status || '') !== (ret.status_transportadora || '')
      || (a.retorno_ocorrencia || '') !== (ret.ocorrencia || '')
      || (a.retorno_observacao || '') !== (ret.observacao || '')) divergeRet.push(a.acionamento_id);
  }
  if (semRetorno.length) bloquear(`${semRetorno.length} acionamento(s) têm cópia retorno_* sem retorno_id válido (se perderia): ${exemplos(semRetorno)}`);
  if (divergeRet.length) avisar(`${divergeRet.length} acionamento(s) com cópia retorno_* diferente da fonte em retorno_rota (vale a fonte): ${exemplos(divergeRet)}`);

  // enums: valor fora do domínio do tipo nativo
  const cols = await sql`
    select table_name, column_name, udt_name from information_schema.columns
    where table_schema = 'public' and data_type = 'USER-DEFINED'`;
  const labels = new Map<string, Set<string>>();
  for (const e of await sql`select t.typname, e.enumlabel from pg_type t join pg_enum e on e.enumtypid = t.oid`) {
    if (!labels.has(e.typname)) labels.set(e.typname, new Set());
    labels.get(e.typname)!.add(e.enumlabel);
  }
  for (const aba of ORDEM_DE_CARGA) {
    const tabela = TABELA_BASE[aba] ?? aba;
    for (const c of cols.filter((x: any) => x.table_name === tabela && COLUNAS[aba].includes(x.column_name))) {
      const dominio = labels.get(c.udt_name)!;
      const fora = new Map<string, number>();
      for (const r of dados[aba]) {
        const v = r[c.column_name];
        if (v && !dominio.has(v)) fora.set(v, (fora.get(v) || 0) + 1);
      }
      if (fora.size) bloquear(`${aba}.${c.column_name} tem valor fora do enum ${c.udt_name}: ${exemplos([...fora].map(([v, n]) => `"${v}"×${n}`))}`);
    }
  }
}

// ──────────────────────────────────────────────────────────── verificação

const normLista = (aba: string, col: string, v: string): string => {
  if (col === 'ids_volumes') {
    const soma = new Map<string, number>();
    for (const t of String(v || '').split(';').map((x) => x.trim()).filter(Boolean)) {
      const [id, q] = t.split(':');
      const n = Math.round(Number(q));
      if (id?.trim()) soma.set(id.trim(), (soma.get(id.trim()) || 0) + (n > 0 ? n : 1));
    }
    return [...soma].sort(([a], [b]) => a.localeCompare(b)).map(([k, n]) => `${k}:${n}`).join(';');
  }
  return [...new Set(partir(v))].sort().join(';');
};

const COLUNAS_LISTA: Record<string, string> = {
  usuarios: 'permissoes_customizadas', paradas: 'item_ids', retorno_rota: 'item_ids',
  lalamove_avulso: 'ids', mecanilog_chegadas: 'ids_volumes',
};
const DERIVADAS: Record<string, string[]> = {
  acionamentos: ['retorno_status', 'retorno_ocorrencia', 'retorno_observacao'],
};

async function verificar(dados: Record<string, Registro[]>): Promise<number> {
  console.log('\nConferindo Sheets × Supabase (linha a linha):');
  let totalDiferencas = 0;
  for (const aba of ORDEM_DE_CARGA) {
    const origem = dados[aba];
    const destino = await lerAba(aba, { semCache: true });
    const problemas: string[] = [];
    if (origem.length !== destino.length) problemas.push(`contagem: Sheets=${origem.length} Supabase=${destino.length}`);

    const n = Math.min(origem.length, destino.length);
    for (let i = 0; i < n; i++) {
      for (const c of COLUNAS[aba]) {
        if ((DERIVADAS[aba] || []).includes(c)) continue;
        const a = origem[i][c] ?? '';
        const b = destino[i][c] ?? '';
        const igual = COLUNAS_LISTA[aba] === c ? normLista(aba, c, a) === normLista(aba, c, b) : a === b;
        if (!igual) problemas.push(`linha ${i + 1} ${c}: Sheets="${a.slice(0, 40)}" Supabase="${b.slice(0, 40)}"`);
      }
    }
    totalDiferencas += problemas.length;
    console.log(`  ${problemas.length ? '✖' : '✓'} ${aba}: ${origem.length} linha(s)${problemas.length ? ` — ${problemas.length} diferença(s): ${exemplos(problemas, 3)}` : ''}`);
  }
  return totalDiferencas;
}

// ──────────────────────────────────────────────────────────── principal

async function main() {
  if (!DATABASE_URL) throw new Error('DATABASE_URL faltando no .env.local.');
  const sql = postgres(DATABASE_URL, { ssl: 'require', max: 1 });

  try {
    console.log('Lendo o Sheets (somente leitura)...');
    const dados = await lerTudoDoSheets();
    console.log('\nLinhas por aba no Sheets:');
    for (const a of ORDEM_DE_CARGA) console.log(`  ${a.padEnd(26)} ${String(dados[a].length).padStart(6)}`);

    if (SO_VERIFICAR) {
      const dif = await verificar(dados);
      console.log(dif ? `\n${dif} diferença(s).` : '\nTudo confere.');
      process.exitCode = dif ? 1 : 0;
      return;
    }

    corrigirDados(dados);
    await auditar(dados, sql);
    console.log(`\nAuditoria: ${bloqueios.length} bloqueio(s), ${avisos.length} aviso(s).`);

    const tabelas = await sql<{ table_name: string }[]>`
      select table_name from information_schema.tables
      where table_schema = 'public' and table_type = 'BASE TABLE' and table_name <> 'permissoes_catalogo'`;
    const comDado: string[] = [];
    for (const { table_name } of tabelas) {
      const [{ n }] = await sql.unsafe(`select count(*)::int as n from public."${table_name}"`);
      if (n > 0) comDado.push(`${table_name}(${n})`);
    }

    if (!APLICAR) {
      if (comDado.length) console.log(`\nDestino já tem dado: ${exemplos(comDado, 8)} (precisaria de --substituir).`);
      console.log('\n(dry-run — nada foi gravado. Rode com --aplicar pra carregar.)');
      process.exitCode = bloqueios.length ? 1 : 0;
      return;
    }

    if (bloqueios.length) throw new Error('Há bloqueios na auditoria — nada foi carregado. Resolva (ou decida o que fazer com) cada um acima.');
    if (comDado.length && !SUBSTITUIR) {
      throw new Error(`Destino já tem dado (${exemplos(comDado, 8)}). Use --substituir pra esvaziar e recarregar.`);
    }
    if (comDado.length) {
      console.log('\n--substituir: esvaziando o Supabase...');
      await sql.unsafe(`truncate table ${tabelas.map((t) => `public."${t.table_name}"`).join(', ')} restart identity cascade`);
    }

    for (const f of FKS_NOT_VALID) await sql.unsafe(`alter table ${f.tabela} drop constraint if exists ${f.nome}`);
    console.log('\nCarregando (FKs "not valid" soltas durante a carga; se falhar, rode de novo com --substituir)...');
    for (const aba of ORDEM_DE_CARGA) {
      if (!dados[aba].length) { console.log(`  ${aba}: vazio, pulando`); continue; }
      const n = await anexar(aba, dados[aba]);
      console.log(`  ${aba}: ${n} linha(s)`);
    }
    for (const f of FKS_NOT_VALID) await sql.unsafe(`alter table ${f.tabela} add constraint ${f.nome} ${f.def} not valid`);
    console.log('  FKs "not valid" recriadas (valem pro que for gravado daqui pra frente).');

    const dif = await verificar(dados);
    console.log(dif ? `\n✖ ${dif} diferença(s) entre Sheets e Supabase.` : '\n✓ Tudo confere: Sheets e Supabase idênticos (colunas derivadas à parte).');
    process.exitCode = dif ? 1 : 0;
  } finally {
    await sql.end();
    await fecharBanco();
  }
}

main().catch((err) => {
  console.error('Falhou:', err?.message || err);
  process.exit(1);
});
