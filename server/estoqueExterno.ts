/**
 * Acesso à planilha de estoque da operação — fora do PIT-M, mantida à mão
 * por quem recebe a devolução física. Reaproveita a mesma Service Account do
 * Sheets/Drive (GOOGLE_CLIENT_EMAIL/GOOGLE_PRIVATE_KEY, já no .env) — essa
 * planilha precisa estar compartilhada com esse e-mail como EDITORA (não só
 * leitora) desde que o setor "Genéricos" passou a gravar linha lá (ver
 * reservarEAnexar/anexarLinhaEstoque abaixo).
 *
 * Leitura usada pra conciliar a Auditoria da rota: um item pode já estar
 * fisicamente no estoque mesmo que a transportadora ainda não tenha
 * retornado nada sobre a tentativa (ver sugerirConciliacaoEstoqueAuditoria
 * em service.ts). Não tem nenhum ID em comum com o PIT-M — nem Protocolo
 * (coluna existe na planilha, mas vem sempre vazia) nem Nota Fiscal (no
 * PIT-M isso só existe depois que a rota já foi salva, tarde demais pra
 * auditoria) — então o match de lá é só por nome de cliente.
 *
 * Escrita usada pelo setor "Genéricos" da Quarentena (ver schema.ts —
 * ABAS.ESTOQUE_GENERICO/CABECALHO_ESTOQUE_EXTERNO/META_ID_STOCK_GENERICO):
 * cada item vira 1 linha nova aqui, com um "ID STOCK" sequencial calculado
 * localmente (ver proximoIdStockGenerico).
 */
import { google } from 'googleapis';

import { calcularProximoId } from './db';
import { escaparTextoSheets, montarLinhaPorCabecalho } from './regras';
import { CABECALHO_ESTOQUE_EXTERNO, META_ID_STOCK_GENERICO } from './schema';

function getPrivateKey(): string {
  let key = process.env.GOOGLE_PRIVATE_KEY || '';
  if ((key.startsWith('"') && key.endsWith('"')) || (key.startsWith("'") && key.endsWith("'"))) {
    key = key.slice(1, -1);
  }
  return key.replace(/\\n/g, '\n').replace(/\\\\n/g, '\n').trim();
}

const CLIENT_EMAIL = process.env.GOOGLE_CLIENT_EMAIL || '';
const PRIVATE_KEY = getPrivateKey();
const SPREADSHEET_ID = process.env.SPREADSHEET_ESTOQUE_ID || '';
// gid da aba, tirado da URL que a operação usa pra abrir a planilha — a API
// de leitura pede o TÍTULO da aba, não o gid, então resolvemos um pelo
// outro uma vez só (ver tituloDaAba) e guardamos o resultado.
const GID_ABA_ESTOQUE = process.env.ESTOQUE_GID_ABA || '1870385864';

export type LinhaEstoque = {
  idStock: string;
  descricao: string;
  codigo: string;
  marca: string;
  cliente: string;
  dataRecebimento: string; // como está na planilha (dd/mm/aaaa)
};

let clienteSheets: any = null;
function sheets() {
  if (clienteSheets) return clienteSheets;
  if (!CLIENT_EMAIL || !PRIVATE_KEY || !PRIVATE_KEY.includes('BEGIN PRIVATE KEY')) {
    throw new Error('Sem credenciais de Service Account válidas: defina GOOGLE_CLIENT_EMAIL e GOOGLE_PRIVATE_KEY no .env');
  }
  try {
    const auth = new google.auth.JWT({
      email: CLIENT_EMAIL, key: PRIVATE_KEY, scopes: ['https://www.googleapis.com/auth/spreadsheets'],
    });
    clienteSheets = google.sheets({ version: 'v4', auth });
  } catch (err: any) {
    throw new Error(`Falha ao inicializar autenticação do estoque externo (chave privada inválida?): ${err?.message}`);
  }
  return clienteSheets;
}

let tituloAbaCache: string | null = null;
async function tituloDaAba(): Promise<string> {
  if (tituloAbaCache) return tituloAbaCache;
  const meta = await sheets().spreadsheets.get({ spreadsheetId: SPREADSHEET_ID, fields: 'sheets.properties' });
  const aba = (meta.data.sheets || []).find((s: any) => String(s.properties.sheetId) === GID_ABA_ESTOQUE);
  if (!aba) throw new Error(`Aba com gid ${GID_ABA_ESTOQUE} não encontrada na planilha de estoque.`);
  tituloAbaCache = aba.properties.title;
  return tituloAbaCache!;
}

// TTL bem maior que o da planilha principal (30s): essa aba tem decenas de
// milhares de linhas (histórico desde 2022), então reler a cada clique
// sairia caro e lento sem necessidade — a conciliação não precisa de dado
// "ao segundo", só não pode estar manifestamente desatualizada.
const TTL_MS = 5 * 60_000;
let cache: { em: number; linhas: LinhaEstoque[] } | null = null;

export async function lerPlanilhaEstoque(opts: { semCache?: boolean } = {}): Promise<LinhaEstoque[]> {
  if (!SPREADSHEET_ID) {
    throw new Error(
      'Defina SPREADSHEET_ESTOQUE_ID no .env com o ID da planilha de estoque ' +
      '(compartilhada com o e-mail da Service Account, igual à planilha principal).',
    );
  }
  if (!opts.semCache && cache && Date.now() - cache.em < TTL_MS) return cache.linhas;

  const titulo = await tituloDaAba();
  const resp = await sheets().spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: `'${titulo}'!A1:AV`,
    valueRenderOption: 'FORMATTED_VALUE',
  });
  const valores: any[][] = resp.data.values || [];
  if (!valores.length) {
    cache = { em: Date.now(), linhas: [] };
    return [];
  }

  // Nomes vêm de CABECALHO_ESTOQUE_EXTERNO (schema.ts) — nunca duplicados à
  // mão aqui, pra não ter 1 lado atualizado sem o outro (ver anexarLinhaEstoque,
  // que grava usando o mesmo mapa). Trim dos dois lados: um cabeçalho com
  // espaço sobrando não pode casar aqui e falhar silenciosamente lá.
  const header = valores[0].map((h: any) => String(h ?? '').trim());
  const idx = (nome: string) => header.indexOf(String(nome ?? '').trim());
  const iIdStock = idx(CABECALHO_ESTOQUE_EXTERNO.id_stock);
  const iDescricao = idx(CABECALHO_ESTOQUE_EXTERNO.descricao);
  const iCodigo = idx(CABECALHO_ESTOQUE_EXTERNO.codigo);
  const iMarca = idx(CABECALHO_ESTOQUE_EXTERNO.marca);
  const iCliente = idx(CABECALHO_ESTOQUE_EXTERNO.cliente);
  const iDataRecebimento = idx(CABECALHO_ESTOQUE_EXTERNO.data_recebimento);

  const linhas: LinhaEstoque[] = [];
  for (let i = 1; i < valores.length; i++) {
    const r = valores[i] || [];
    if (!r.some((c) => String(c ?? '').trim())) continue;
    linhas.push({
      idStock: String(r[iIdStock] ?? '').trim(),
      descricao: String(r[iDescricao] ?? '').trim(),
      codigo: String(r[iCodigo] ?? '').trim(),
      marca: String(r[iMarca] ?? '').trim(),
      cliente: String(r[iCliente] ?? '').trim(),
      dataRecebimento: String(r[iDataRecebimento] ?? '').trim(),
    });
  }
  cache = { em: Date.now(), linhas };
  return linhas;
}

/** Zera o cache local de leitura — chamado depois de qualquer gravação, pra próxima leitura não ficar desatualizada. */
export function invalidarCacheEstoque(): void {
  cache = null;
}

/**
 * Lê a LINHA 1 inteira da aba, sempre fresca (sem cache) — é o cabeçalho
 * REAL usado pra casar com CABECALHO_ESTOQUE_EXTERNO antes de qualquer
 * gravação (ver anexarLinhaEstoque). Devolve os textos crus, sem trim: quem
 * usa isso (montarLinhaPorCabecalho) já faz match exato, então "corrigir"
 * aqui escondia uma divergência real de nome de coluna.
 */
export async function lerCabecalhoEstoque(): Promise<string[]> {
  if (!SPREADSHEET_ID) {
    throw new Error(
      'Defina SPREADSHEET_ESTOQUE_ID no .env com o ID da planilha de estoque ' +
      '(compartilhada com o e-mail da Service Account, igual à planilha principal).',
    );
  }
  const titulo = await tituloDaAba();
  const resp = await sheets().spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: `'${titulo}'!1:1`,
    valueRenderOption: 'FORMATTED_VALUE',
  });
  const linha: any[] = (resp.data.values || [])[0] || [];
  return linha.map((h: any) => String(h ?? ''));
}

/**
 * Marca o erro lançado quando o `updatedRange` do append não começa na
 * coluna A (ver anexarLinhaEstoque abaixo): a linha PODE já ter sido
 * gravada (só desalinhada), então quem capturar esse erro (enviarGenerico
 * em service.ts) não pode tratar como falha comum reenviável — reenviar de
 * novo sem checar a planilha duplicaria a linha errada (a reconciliação por
 * id_stock não acha a linha desalinhada, porque ela não está na coluna
 * esperada).
 */
export const PREFIXO_ERRO_ALINHAMENTO = 'ALINHAMENTO: ';

/**
 * Campos de texto livre de `estoque_generico` que precisam do escape de
 * `escaparTextoSheets` antes do append — ver o comentário da função em
 * regras.ts. NÃO inclui os numéricos (gravados como `number` de verdade),
 * as datas já formatadas por `formatarDataExterna` (precisam continuar
 * sendo interpretadas como data) nem `id_stock` (gerado por nós).
 */
const CAMPOS_TEXTO_LIVRE_ESTOQUE = [
  'descricao', 'codigo', 'marca', 'cliente', 'fornecedor', 'novo_fornecedor_filial',
  'observacoes', 'responsavel_abertura', 'recebedor', 'embalagem', 'condicao_peca',
] as const;

/**
 * Anexa 1 linha nova na planilha de estoque EXTERNA, montada na ordem do
 * cabeçalho REAL (lido de novo aqui, nunca de cache — um cabeçalho mudado à
 * mão lá não pode gravar na coluna errada em silêncio).
 *
 * Antes de montar a linha, escapa (ver escaparTextoSheets/regras.ts) todo
 * campo de texto livre não-vazio — o append usa `USER_ENTERED`, que sem
 * esse escape interpretaria "0123"/"1-2"/"1E5" como número/data e, o mais
 * grave, um valor começando com "=" como FÓRMULA executada na planilha real
 * da operação.
 *
 * Confere que o `updatedRange` devolvido pelo Sheets começa na coluna A: se
 * não começar, é sinal de alguma tabela/filtro na planilha de destino
 * desviando o append pra outro lugar — nesse caso lança erro (marcado com
 * PREFIXO_ERRO_ALINHAMENTO) em vez de seguir como se tivesse dado certo (a
 * linha pode até ter sido gravada, só não onde devia).
 */
export async function anexarLinhaEstoque(
  valores: Record<string, string | number>,
): Promise<{ faixaExterna: string }> {
  if (!SPREADSHEET_ID) {
    throw new Error(
      'Defina SPREADSHEET_ESTOQUE_ID no .env com o ID da planilha de estoque ' +
      '(compartilhada com o e-mail da Service Account, igual à planilha principal).',
    );
  }
  const titulo = await tituloDaAba();
  const header = await lerCabecalhoEstoque();

  const valoresEscapados: Record<string, string | number> = { ...valores };
  for (const campo of CAMPOS_TEXTO_LIVRE_ESTOQUE) {
    const v = valoresEscapados[campo];
    if (typeof v === 'string' && v) valoresEscapados[campo] = escaparTextoSheets(v);
  }
  const linha = montarLinhaPorCabecalho(header, valoresEscapados, CABECALHO_ESTOQUE_EXTERNO);

  let resp: any;
  try {
    resp = await sheets().spreadsheets.values.append({
      spreadsheetId: SPREADSHEET_ID,
      range: `'${titulo}'!A1`,
      valueInputOption: 'USER_ENTERED',
      insertDataOption: 'INSERT_ROWS',
      requestBody: { values: [linha] },
    });
  } catch (err: any) {
    const msg = err?.errors?.[0]?.message || err?.message || 'erro desconhecido';
    throw new Error(`Falha ao gravar na planilha de estoque externa: ${msg}`);
  }

  const faixaExterna = String(resp?.data?.updates?.updatedRange || '');
  const colunaInicial = faixaExterna.split('!')[1]?.match(/^\$?([A-Z]+)/)?.[1];
  if (colunaInicial !== 'A') {
    throw new Error(
      `${PREFIXO_ERRO_ALINHAMENTO}Gravação na planilha de estoque não começou na coluna A ` +
      `(faixa retornada: "${faixaExterna}") — provável tabela/filtro desalinhando o destino do append. ` +
      'Confira a planilha manualmente antes de tentar de novo.',
    );
  }

  invalidarCacheEstoque();
  return { faixaExterna };
}

/**
 * Próximo "ID STOCK" (tipo "GENERICO377") pra uma nova linha de estoque
 * genérico — reaproveita `calcularProximoId` (db.ts) por cima de uma leitura
 * fresca da planilha externa (`lerPlanilhaEstoque({ semCache: true })`),
 * unida com `reservasLocaisPendentes`: IDs já reservados localmente (ver
 * enviarGenerico em service.ts) que talvez ainda não apareçam na planilha
 * externa — sem isso, 2 pendentes ao mesmo tempo calculariam o mesmo número.
 */
export async function proximoIdStockGenerico(reservasLocaisPendentes: string[] = []): Promise<string> {
  const linhas = await lerPlanilhaEstoque({ semCache: true });
  const linhasUnidas = [
    ...linhas.map((l) => ({ idStock: l.idStock })),
    ...reservasLocaisPendentes.filter(Boolean).map((idStock) => ({ idStock })),
  ];
  const [idStock] = calcularProximoId(linhasUnidas, META_ID_STOCK_GENERICO);
  return idStock;
}

// ─────────────────────────────────────────────────────────── mutex em memória

/**
 * Mutex simples (cadeia de Promises), só DENTRO deste processo — serializa
 * qualquer sequência "calcular o próximo ID STOCK + gravar algo com ele" pra
 * 2 chamadas concorrentes nunca lerem o mesmo "maior número" e calcularem o
 * mesmo próximo ID (ver proximoIdStockGenerico). `fn` só começa depois que a
 * execução anterior da fila terminou — com sucesso ou erro, nunca trava a
 * fila pra sempre.
 *
 * O que isso NÃO resolve: alguém (ou outro processo/instância do servidor)
 * editando a planilha externa à mão bem no meio da janela entre a leitura e
 * a gravação. Esse residual é aceito — não é objetivo eliminar 100% da race
 * condition, só a mais provável (2 requisições simultâneas no mesmo processo).
 */
let fila: Promise<unknown> = Promise.resolve();
export function comFila<T>(fn: () => Promise<T>): Promise<T> {
  const resultado = fila.then(fn, fn);
  fila = resultado.then(() => undefined, () => undefined);
  return resultado;
}

/**
 * Calcula o próximo ID STOCK e já anexa a linha, tudo dentro do mutex acima
 * — atalho pra quem só precisa das 2 etapas (sem gravar nada no PIT-M entre
 * elas). `enviarGenerico` (service.ts) não usa este atalho porque precisa
 * gravar o id_stock reservado na aba local ANTES do append (pra sobreviver a
 * uma falha de rede no meio do caminho) — usa `comFila` direto pra incluir
 * essa gravação na mesma seção crítica.
 */
export async function reservarEAnexar(
  valores: Record<string, string | number>, reservasLocaisPendentes: string[] = [],
): Promise<{ idStock: string; faixaExterna: string }> {
  return comFila(async () => {
    const idStock = await proximoIdStockGenerico(reservasLocaisPendentes);
    const { faixaExterna } = await anexarLinhaEstoque({ ...valores, id_stock: idStock });
    return { idStock, faixaExterna };
  });
}
