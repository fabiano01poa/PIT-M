/**
 * Acesso ao banco (Postgres no Supabase).
 *
 * Esta camada mantém o mesmo contrato que o service.ts/auth.ts já usavam quando
 * o "banco" era o Google Sheets: tudo entra e sai como string, uma "aba" é uma
 * tabela, e `__linha` é o handle opaco que se devolve pra atualizar/excluir.
 * Agora `__linha` é a chave primária da linha (ex.: o item_id), não mais o
 * número da linha da planilha — o nome ficou pra não renomear dezenas de usos.
 *
 * Regras não negociáveis que moram aqui:
 *  - escrita nunca finge sucesso: erro do banco vira erro (BancoIndisponivel
 *    quando é conexão/credencial, Error comum quando é dado/constraint);
 *  - campo que não existe na aba é erro, não descuido tolerável (anexar);
 *  - colunas que viraram tabela de junção ou VIEW (ver supabase-schema.sql)
 *    continuam aparecendo/aceitas aqui com o nome e o formato antigos.
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config();
import postgresModulo from 'postgres';

import { COLUNAS, PREFIXOS } from './schema';

// No bundle CJS de produção (esbuild) o default do 'postgres' chega embrulhado em { default }; no tsx/ESM chega direto.
const postgres: typeof postgresModulo =
  typeof postgresModulo === 'function' ? postgresModulo : (postgresModulo as any).default;

export type Linha = Record<string, string> & { __linha: string };

export class BancoIndisponivel extends Error {
  name = 'BancoIndisponivel';
}

const DATABASE_URL = process.env.DATABASE_URL || '';

let conexao: any = null;

function banco(): any {
  if (conexao) return conexao;
  if (!DATABASE_URL) {
    throw new BancoIndisponivel('DATABASE_URL não configurado no .env');
  }
  try {
    conexao = postgres(DATABASE_URL, {
      ssl: 'require',
      max: 10,
      idle_timeout: 20,
      max_lifetime: 60 * 30,
      connect_timeout: 15,
      onnotice: () => {},
    });
  } catch (err: any) {
    throw new BancoIndisponivel(`DATABASE_URL inválido: ${err?.message || 'erro desconhecido'}`);
  }
  return conexao;
}

export async function fecharBanco() {
  if (!conexao) return;
  const c = conexao;
  conexao = null;
  await c.end({ timeout: 5 });
}

export function getBancoStatus() {
  return {
    pronto: Boolean(DATABASE_URL),
    podeEscrever: Boolean(DATABASE_URL),
    modo: DATABASE_URL ? 'postgres' : 'nenhum',
    schema: 'pit-m-postgres',
  };
}

// ───────────────────────────────────────────────────────────────── erros

const CODIGOS_DE_REDE = new Set([
  'ECONNREFUSED', 'ENOTFOUND', 'ENOENT', 'ETIMEDOUT', 'ECONNRESET', 'EAI_AGAIN',
  'CONNECT_TIMEOUT', 'CONNECTION_CLOSED', 'CONNECTION_ENDED', 'CONNECTION_DESTROYED',
]);

function ehIndisponibilidade(err: any): boolean {
  const c = String(err?.code || '');
  return CODIGOS_DE_REDE.has(c) || c.startsWith('08') || c.startsWith('28') || c === '3D000' || c.startsWith('57P') || c === '53300';
}

/** Conexão/credencial vira BancoIndisponivel (503); erro de dado/constraint vira Error legível; erro nosso passa como veio. */
async function comErro<T>(contexto: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err: any) {
    if (err instanceof BancoIndisponivel) throw err;
    if (ehIndisponibilidade(err)) {
      throw new BancoIndisponivel(`Falha de conexão com o banco (${contexto}): ${err?.message || 'erro desconhecido'}`);
    }
    if (err?.code || err?.severity) {
      const detalhe = err?.detail ? ` — ${err.detail}` : '';
      throw new Error(`Falha ao ${contexto}: ${err?.message || 'erro desconhecido'}${detalhe}`);
    }
    throw err;
  }
}

// ───────────────────────────────────────────────────────── mapa aba → tabela

/** Quando a aba tem VIEW de compatibilidade, a escrita vai pra tabela base. */
const TABELA_ESCRITA: Record<string, string> = {
  usuarios: 'usuarios_base',
  paradas: 'paradas_base',
  retorno_rota: 'retorno_rota_base',
  acionamentos: 'acionamentos_base',
  mecanilog_chegadas: 'mecanilog_chegadas_base',
};

/** Única aba cuja VIEW tem nome diferente da tabela (não dá pra ter os dois com o mesmo nome). */
const FONTE_LEITURA: Record<string, string> = {
  lalamove_avulso: 'lalamove_avulso_com_ids',
};

const tabelaEscrita = (aba: string) => TABELA_ESCRITA[aba] ?? aba;
const fonteLeitura = (aba: string) => FONTE_LEITURA[aba] ?? aba;

/** Chave primária de cada aba (nome da coluna). */
const PK: Record<string, string> = {
  ...Object.fromEntries(Object.entries(PREFIXOS).map(([aba, m]) => [aba, m.coluna])),
  pedidos: 'pedido_id',
  itens: 'item_id',
  modal_excecoes: 'peca_chave',
  entrada_rota: 'row_id',
  entrada_rota_fornecedor: 'row_id',
};

/**
 * Abas de import: buffer descartável, sem chave de negócio. As colunas no
 * banco são snake_case sãs, mas o service.ts escreve/lê com os nomes literais
 * do cabeçalho do arquivo ('Item ID', 'O.I') — o mapa é posicional em COLUNAS.
 */
const COLUNAS_SQL_ENTRADA: Record<string, string[]> = {
  entrada_rota: [
    'protocolo', 'pedido', 'item_id', 'oficina', 'nivel', 'peca', 'marca', 'codigo_fabrica',
    'motivo', 'descricao_motivo', 'status', 'metodo_estorno', 'valor_solicitado', 'valor_estornado',
    'data_solicitacao', 'endereco_coleta', 'bairro', 'cidade', 'uf', 'cep',
  ],
  entrada_rota_fornecedor: ['fornecedor', 'oi', 'notas'],
};

function colSql(aba: string, coluna: string): string {
  const mapa = COLUNAS_SQL_ENTRADA[aba];
  if (!mapa) return coluna;
  return mapa[COLUNAS[aba].indexOf(coluna)] ?? coluna;
}

function colLogica(aba: string, colunaSql: string): string {
  const mapa = COLUNAS_SQL_ENTRADA[aba];
  if (!mapa) return colunaSql;
  const i = mapa.indexOf(colunaSql);
  return i >= 0 ? COLUNAS[aba][i] : colunaSql;
}

/** Colunas "lista numa célula" que no banco são tabela de junção (1FN). */
type TipoLista = 'ids' | 'permissoes' | 'volumes';
const LISTAS: Record<string, { coluna: string; juncao: string; chave: string; item: string; tipo: TipoLista }> = {
  usuarios: { coluna: 'permissoes_customizadas', juncao: 'usuario_permissoes', chave: 'usuario_id', item: 'permissao_chave', tipo: 'permissoes' },
  paradas: { coluna: 'item_ids', juncao: 'parada_itens', chave: 'parada_id', item: 'item_id', tipo: 'ids' },
  retorno_rota: { coluna: 'item_ids', juncao: 'retorno_rota_itens', chave: 'retorno_id', item: 'item_id', tipo: 'ids' },
  lalamove_avulso: { coluna: 'ids', juncao: 'lalamove_avulso_itens', chave: 'corrida_id', item: 'item_id', tipo: 'ids' },
  mecanilog_chegadas: { coluna: 'ids_volumes', juncao: 'mecanilog_chegada_volumes', chave: 'chegada_id', item: 'item_id', tipo: 'volumes' },
};

/**
 * Colunas que o banco deriva por JOIN (duplicação removida) — o service ainda
 * manda esses campos, e como o valor sempre sai da fonte de verdade
 * (retorno_rota.*) a escrita aqui é descartada.
 */
const DESCARTADAS: Record<string, string[]> = {
  acionamentos: ['retorno_status', 'retorno_ocorrencia', 'retorno_observacao'],
};

function exigirAba(aba: string) {
  if (!COLUNAS[aba]) throw new Error(`Aba desconhecida no schema: ${aba}`);
}

// ───────────────────────────────────────────────────────────────── cache

// Cache + dedup de leitura em voo: telas como o Dashboard leem as mesmas abas
// ao mesmo tempo, e `itens` é grande. Toda escrita feita por este processo
// invalida (ver invalidarCache), então o TTL só cobre mudança feita fora do
// app (script, painel do Supabase). Egress do Supabase é cobrado por byte —
// por isso 5 min em vez dos 90 s de antes (mudança de fora demora até isso).
const TTL_MS = 300_000;
const cache = new Map<string, { em: number; dados: Linha[] }>();
const emVoo = new Map<string, Promise<Linha[]>>();

/** Aba cuja leitura (VIEW/cascade) depende de outra: escrever na chave derruba o cache dos dependentes. */
const DEPENDENTES: Record<string, string[]> = {
  pedidos: ['itens'],
  retorno_rota: ['acionamentos'],
  quarentena: ['quarentena_eventos'],
  mecanilog: ['mecanilog_chegadas'],
};

export function invalidarCache(aba?: string) {
  if (!aba) { cache.clear(); return; }
  cache.delete(aba);
  for (const d of DEPENDENTES[aba] || []) cache.delete(d);
}

// ───────────────────────────────────────────────────────────────── leitura

function paraLinha(aba: string, row: Record<string, any>): Linha {
  const obj: any = {};
  for (const [k, v] of Object.entries(row)) {
    if (k === '_ordem') continue;
    if (k === 'row_id') continue;
    obj[colLogica(aba, k)] = v === null || v === undefined ? '' : String(v).trim();
  }
  obj.__linha = String(row[PK[aba]]);
  return obj as Linha;
}

async function lerAbaDoBanco(aba: string): Promise<Linha[]> {
  exigirAba(aba);
  const sql = banco();
  const ordem = COLUNAS_SQL_ENTRADA[aba] ? 'row_id' : '_ordem';
  const rows = await comErro(`ler "${aba}"`, () =>
    sql`select * from ${sql(fonteLeitura(aba))} order by ${sql(ordem)}`,
  );
  const linhas = (rows as Record<string, any>[]).map((r) => paraLinha(aba, r));
  cache.set(aba, { em: Date.now(), dados: linhas });
  return linhas;
}

/**
 * Lê uma aba inteira, na ordem de inserção. `semCache: true` pula o cache
 * (usado antes de uma escrita que precisa do estado mais atual) mas ainda
 * divide a leitura já em andamento da mesma aba.
 */
export async function lerAba(aba: string, opts: { semCache?: boolean } = {}): Promise<Linha[]> {
  if (!opts.semCache) {
    const hit = cache.get(aba);
    if (hit && Date.now() - hit.em < TTL_MS) return hit.dados;
  }

  const andamento = emVoo.get(aba);
  if (andamento) return andamento;

  const promessa = lerAbaDoBanco(aba).finally(() => emVoo.delete(aba));
  emVoo.set(aba, promessa);
  return promessa;
}

/** Várias abas em paralelo, na mesma ordem de `abas` (dá pra desestruturar). */
export async function lerAbas(abas: string[]): Promise<Linha[][]> {
  return Promise.all(abas.map((aba) => lerAba(aba)));
}

/**
 * Lê só as linhas cuja `coluna` está em `valores` (busca por chave, `WHERE ... IN`).
 * Existe pra rotinas que rodam o tempo todo (ex.: o sino de notificações) não
 * baixarem a tabela inteira só pra olhar meia dúzia de linhas — o egress do
 * Supabase é cobrado por byte. Se a aba já está em cache, filtra em memória
 * (zero rede). Só serve pra coluna lógica = coluna SQL (ids simples).
 */
export async function lerPorChaves(aba: string, coluna: string, valores: string[]): Promise<Linha[]> {
  const unicos = [...new Set(valores.map((v) => String(v ?? '').trim()).filter(Boolean))];
  if (!unicos.length) return [];

  const hit = cache.get(aba);
  if (hit && Date.now() - hit.em < TTL_MS) {
    const quer = new Set(unicos);
    return hit.dados.filter((l) => quer.has(String(l[coluna] ?? '').trim()));
  }

  exigirAba(aba);
  const sql = banco();
  const rows = await comErro(`ler "${aba}" por ${coluna}`, () =>
    sql`select * from ${sql(fonteLeitura(aba))} where ${sql(coluna)} in ${sql(unicos)}`,
  );
  return (rows as Record<string, any>[]).map((r) => paraLinha(aba, r));
}

export function indexarPor<T extends Record<string, any>>(lista: T[], chave: string): Map<string, T> {
  const m = new Map<string, T>();
  for (const l of lista) {
    const k = String(l[chave] ?? '').trim();
    if (k) m.set(k, l);
  }
  return m;
}

export function agruparPor<T extends Record<string, any>>(lista: T[], chave: string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const l of lista) {
    const k = String(l[chave] ?? '').trim();
    if (!k) continue;
    const arr = m.get(k);
    if (arr) arr.push(l);
    else m.set(k, [l]);
  }
  return m;
}

// ───────────────────────────────────────────────────────────────── escrita

function valorSql(v: any): string | null {
  if (v === undefined || v === null) return null;
  const s = String(v);
  return s.trim() === '' ? null : s;
}

function validarChaves(aba: string, registro: Record<string, any>) {
  const cols = COLUNAS[aba];
  // Chave que não corresponde a nenhuma coluna é erro, não descuido tolerável:
  // o campo seria gravado VAZIO sem reclamar (já aconteceu com um
  // `primeiraObservacao` camelCase no lugar de `primeira_observacao`).
  const desconhecidas = Object.keys(registro).filter((k) => !k.startsWith('__') && !cols.includes(k));
  if (desconhecidas.length) {
    throw new Error(
      `Campo(s) que não existem na aba "${aba}": ${desconhecidas.join(', ')}. ` +
      `Colunas válidas: ${cols.join(', ')}.`,
    );
  }
}

/**
 * Separa um registro em (colunas da tabela base, valor da coluna-lista).
 * `completo`: toda coluna base presente (null quando ausente) — insert.
 * Senão só as que vieram no patch — update parcial.
 */
function prepararRegistro(aba: string, registro: Record<string, any>, completo: boolean) {
  const lista = LISTAS[aba];
  const descartar = DESCARTADAS[aba] || [];
  const base: Record<string, string | null> = {};
  let listaValor: string | undefined;

  for (const c of COLUNAS[aba]) {
    const v = registro[c];
    if (lista && c === lista.coluna) {
      if (v !== undefined) listaValor = v === null ? '' : String(v);
      continue;
    }
    if (descartar.includes(c)) continue;
    if (v === undefined) {
      if (completo) base[colSql(aba, c)] = null;
      continue;
    }
    base[colSql(aba, c)] = valorSql(v);
  }
  return { base, listaValor };
}

function parsearLista(tipo: TipoLista, texto: string): { valor: string; qtd?: number }[] {
  if (tipo === 'volumes') {
    const soma = new Map<string, number>();
    for (const t of String(texto || '').split(';').map((x) => x.trim()).filter(Boolean)) {
      const [id, q] = t.split(':');
      const chave = (id || '').trim();
      if (!chave) continue;
      const n = Math.round(Number(q));
      soma.set(chave, (soma.get(chave) || 0) + (n > 0 ? n : 1));
    }
    return [...soma].map(([valor, qtd]) => ({ valor, qtd }));
  }
  const vistos = new Set<string>();
  const out: { valor: string }[] = [];
  for (const v of String(texto || '').split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean)) {
    if (vistos.has(v)) continue;
    vistos.add(v);
    out.push({ valor: v });
  }
  return out;
}

function linhasDaJuncao(aba: string, pk: string, texto: string) {
  const l = LISTAS[aba];
  return parsearLista(l.tipo, texto).map((i) =>
    l.tipo === 'volumes'
      ? { [l.chave]: pk, [l.item]: i.valor, qtd: i.qtd }
      : { [l.chave]: pk, [l.item]: i.valor },
  );
}

function colunasDaJuncao(aba: string): string[] {
  const l = LISTAS[aba];
  return l.tipo === 'volumes' ? [l.chave, l.item, 'qtd'] : [l.chave, l.item];
}

/** Limite de parâmetros do Postgres é 65534 — insere em fatias. */
async function inserirEmFatias(tx: any, tabela: string, linhas: Record<string, any>[], colunas: string[]) {
  const porFatia = Math.max(1, Math.floor(60000 / colunas.length));
  for (let i = 0; i < linhas.length; i += porFatia) {
    const fatia = linhas.slice(i, i + porFatia);
    await tx`insert into ${tx(tabela)} ${tx(fatia, ...colunas)}`;
  }
}

async function substituirLista(tx: any, aba: string, pk: string, texto: string) {
  const l = LISTAS[aba];
  await tx`delete from ${tx(l.juncao)} where ${tx(l.chave)} = ${pk}`;
  const linhas = linhasDaJuncao(aba, pk, texto);
  if (linhas.length) await inserirEmFatias(tx, l.juncao, linhas, colunasDaJuncao(aba));
}

/** Anexa linhas. Falha alto se o banco recusar (PK duplicada, FK, enum inválido...). */
export async function anexar(aba: string, registros: Record<string, any>[]): Promise<number> {
  if (!registros.length) return 0;
  exigirAba(aba);
  for (const r of registros) validarChaves(aba, r);

  const preparados = registros.map((r) => prepararRegistro(aba, r, true));
  const colunasBase = Object.keys(preparados[0].base);
  const tabela = tabelaEscrita(aba);
  const lista = LISTAS[aba];
  const pkCol = PK[aba];

  await comErro(`gravar em "${aba}"`, () =>
    banco().begin(async (tx: any) => {
      await inserirEmFatias(tx, tabela, preparados.map((p) => p.base), colunasBase);

      if (lista) {
        const juncao: Record<string, any>[] = [];
        registros.forEach((r, i) => {
          const texto = preparados[i].listaValor;
          const pk = String(r[pkCol] ?? '').trim();
          if (texto === undefined || !pk) return;
          juncao.push(...linhasDaJuncao(aba, pk, texto));
        });
        if (juncao.length) await inserirEmFatias(tx, lista.juncao, juncao, colunasDaJuncao(aba));
      }
    }),
  );

  invalidarCache(aba);
  return registros.length;
}

/**
 * Apaga TODAS as linhas das abas de import (`entrada_rota` /
 * `entrada_rota_fornecedor`) — buffer descartável. Recusa qualquer outra aba
 * de propósito: nunca limpar dado de verdade por aqui.
 */
export async function limparDadosDaAba(aba: string): Promise<number> {
  if (!COLUNAS_SQL_ENTRADA[aba]) {
    throw new Error(`limparDadosDaAba só vale para abas de import (recebi "${aba}").`);
  }
  const sql = banco();
  const r = await comErro(`limpar "${aba}"`, () => sql`delete from ${sql(aba)}`);
  invalidarCache(aba);
  return (r as any).count ?? 0;
}

async function atualizarUma(tx: any, aba: string, pk: string, patch: Record<string, any>): Promise<boolean> {
  const tabela = tabelaEscrita(aba);
  const pkCol = PK[aba];
  const { base, listaValor } = prepararRegistro(aba, patch, false);
  const chaves = Object.keys(base);

  const r = chaves.length
    ? await tx`update ${tx(tabela)} set ${tx(base, ...chaves)} where ${tx(pkCol)} = ${pk} returning 1 as ok`
    : await tx`select 1 as ok from ${tx(tabela)} where ${tx(pkCol)} = ${pk}`;
  if (!r.length) return false;

  if (listaValor !== undefined) await substituirLista(tx, aba, String(pk), listaValor);
  return true;
}

/** Atualiza só as colunas do patch (o resto da linha fica como está). `atual` é ignorado — não precisa mais reescrever a linha inteira. */
export async function atualizarLinha(
  aba: string,
  linha: string,
  patch: Record<string, any>,
  _atual?: Linha,
): Promise<void> {
  exigirAba(aba);
  await comErro(`atualizar "${aba}"`, () =>
    banco().begin(async (tx: any) => {
      if (!(await atualizarUma(tx, aba, String(linha), patch))) {
        throw new Error(`Linha ${linha} não encontrada em "${aba}"`);
      }
    }),
  );
  invalidarCache(aba);
}

/** Atualiza várias linhas da mesma aba numa transação só — ou todas ou nenhuma. */
export async function atualizarVarias(
  aba: string,
  edicoes: { linha: string; patch: Record<string, any> }[],
): Promise<number> {
  if (!edicoes.length) return 0;
  exigirAba(aba);
  await comErro(`atualizar "${aba}"`, () =>
    banco().begin(async (tx: any) => {
      const achou: boolean[] = await Promise.all(
        edicoes.map((e) => atualizarUma(tx, aba, String(e.linha), e.patch)),
      );
      const faltando = edicoes.filter((_, i) => !achou[i]).map((e) => e.linha);
      if (faltando.length) {
        throw new Error(`Linha(s) ${faltando.slice(0, 5).join(', ')} não encontrada(s) em "${aba}"`);
      }
    }),
  );
  invalidarCache(aba);
  return edicoes.length;
}

/**
 * Apaga 1 linha de verdade — usado pra descartar rascunho que nunca chegou a
 * confirmar nada. As tabelas de junção da linha somem junto (ON DELETE CASCADE).
 */
export async function excluirLinha(aba: string, linha: string): Promise<void> {
  exigirAba(aba);
  const sql = banco();
  await comErro(`excluir de "${aba}"`, () =>
    sql`delete from ${sql(tabelaEscrita(aba))} where ${sql(PK[aba])} = ${String(linha)}`,
  );
  invalidarCache(aba);
}

// ─────────────────────────────────────────────────────────────────── IDs

/**
 * Calcula os próximos N IDs a partir de linhas JÁ CARREGADAS, sem ir ao banco
 * de novo — usado em loops de importação que criam muitos registros em
 * sequência.
 */
export function calcularProximoId(
  linhas: Record<string, any>[],
  meta: { coluna: string; prefixo: string; largura: number },
  quantidade = 1,
): string[] {
  let maior = 0;
  let largura = meta.largura;
  for (const l of linhas) {
    const bruto = String(l[meta.coluna] || '');
    if (!bruto.startsWith(meta.prefixo)) continue;
    const sufixo = bruto.slice(meta.prefixo.length);
    const n = parseInt(sufixo, 10);
    if (!Number.isFinite(n)) continue;
    if (n >= maior) {
      maior = n;
      largura = sufixo.length;
    }
  }

  const out: string[] = [];
  for (let i = 1; i <= quantidade; i++) {
    out.push(meta.prefixo + String(maior + i).padStart(largura, '0'));
  }
  return out;
}

/** Só a coluna de ID das linhas que já começam com o prefixo — não precisa trazer a aba inteira. */
async function idsComPrefixo(aba: string, coluna: string, prefixo: string): Promise<Record<string, string>[]> {
  const sql = banco();
  const rows = await comErro(`gerar ID em "${aba}"`, () =>
    sql`select ${sql(coluna)} as v from ${sql(tabelaEscrita(aba))} where ${sql(coluna)} like ${prefixo + '%'}`,
  );
  return (rows as { v: string }[]).map((r) => ({ [coluna]: r.v }));
}

/**
 * Próximo ID sequencial da aba, respeitando a largura já usada. Não reserva
 * o ID: se dois pedidos simultâneos calcularem o mesmo, o segundo a gravar
 * leva erro de chave duplicada (a PK não deixa passar em silêncio).
 */
export async function proximoId(aba: string, quantidade = 1): Promise<string[]> {
  const meta = PREFIXOS[aba];
  if (!meta) throw new Error(`Aba "${aba}" não tem prefixo de ID definido`);
  return calcularProximoId(await idsComPrefixo(aba, meta.coluna, meta.prefixo), meta, quantidade);
}

/**
 * Mesma ideia de proximoId, com prefixo diferente do fixo em PREFIXOS[aba] —
 * usado quando o contador depende de um campo da linha (ex.: mecanilog_id vira
 * "COM..." ou "EXP..." conforme o `tipo`). Conta só as linhas que já começam
 * com ESSE prefixo.
 */
export async function proximoIdComPrefixo(
  aba: string, prefixo: string, largura: number, quantidade = 1,
): Promise<string[]> {
  const meta = PREFIXOS[aba];
  if (!meta) throw new Error(`Aba "${aba}" não tem prefixo de ID definido`);
  return calcularProximoId(
    await idsComPrefixo(aba, meta.coluna, prefixo),
    { coluna: meta.coluna, prefixo, largura },
    quantidade,
  );
}
