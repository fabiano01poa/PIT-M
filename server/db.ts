/**
 * Acesso ao Google Sheets.
 *
 * Duas regras não negociáveis moram aqui:
 *  - toda escrita confere se o Sheets confirmou (updatedCells > 0) e joga erro
 *    se não confirmou. Nada de `return true` fixo;
 *  - a leitura pega o cabeçalho na linha 4.
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config();
import { google } from 'googleapis';

import { COLUNAS, HEADER_ROW, PREFIXOS, PRIMEIRA_LINHA_DADOS } from './schema';

export type Linha = Record<string, string> & { __linha: number };

export class SheetsIndisponivel extends Error {
  name = 'SheetsIndisponivel';
}

const SPREADSHEET_ID = process.env.SPREADSHEET_ID || '';
const CLIENT_EMAIL = process.env.GOOGLE_CLIENT_EMAIL || '';

function getPrivateKey(): string {
  let key = process.env.GOOGLE_PRIVATE_KEY || '';
  if ((key.startsWith('"') && key.endsWith('"')) || (key.startsWith("'") && key.endsWith("'"))) {
    key = key.slice(1, -1);
  }
  return key.replace(/\\n/g, '\n').replace(/\\\\n/g, '\n').trim();
}

const PRIVATE_KEY = getPrivateKey();
const API_KEY = process.env.GOOGLE_API_KEY || '';

const temServiceAccount = Boolean(CLIENT_EMAIL && PRIVATE_KEY && PRIVATE_KEY.includes('BEGIN PRIVATE KEY'));

let clienteSheets: any = null;

function sheets() {
  if (clienteSheets) return clienteSheets;
  if (!SPREADSHEET_ID) {
    throw new SheetsIndisponivel('SPREADSHEET_ID não configurado no .env');
  }
  if (temServiceAccount) {
    try {
      const auth = new google.auth.JWT({
        email: CLIENT_EMAIL,
        key: PRIVATE_KEY,
        scopes: ['https://www.googleapis.com/auth/spreadsheets'],
      });
      clienteSheets = google.sheets({ version: 'v4', auth });
    } catch (err: any) {
      console.warn(`[db] Aviso: GOOGLE_PRIVATE_KEY inválida ou mal formatada (${err?.message}). Usando API Key ou modo sem escrita.`);
    }
  }
  if (!clienteSheets && API_KEY) {
    // API Key lê, mas não escreve. Serve para o app subir e mostrar dados;
    // qualquer gravação vai falhar com mensagem explícita (ver exigirEscrita).
    clienteSheets = google.sheets({ version: 'v4', auth: API_KEY });
  } else if (!clienteSheets) {
    throw new SheetsIndisponivel(
      'Sem credenciais válidas: defina GOOGLE_CLIENT_EMAIL e GOOGLE_PRIVATE_KEY (Service Account) ou GOOGLE_API_KEY no .env',
    );
  }
  return clienteSheets;
}

function exigirEscrita() {
  if (!temServiceAccount) {
    throw new SheetsIndisponivel(
      'Gravação exige Service Account. API Key não escreve no Sheets. ' +
      'Preencha GOOGLE_CLIENT_EMAIL e GOOGLE_PRIVATE_KEY e compartilhe a planilha com esse e-mail.',
    );
  }
}

export function getSheetsAuthStatus() {
  return {
    pronto: Boolean(SPREADSHEET_ID && (temServiceAccount || API_KEY)),
    podeEscrever: temServiceAccount,
    modo: temServiceAccount ? 'service_account' : API_KEY ? 'api_key_somente_leitura' : 'nenhum',
    spreadsheetId: SPREADSHEET_ID ? `${SPREADSHEET_ID.slice(0, 8)}…` : null,
    schema: 'pit-m-v1',
  };
}

// ───────────────────────────────────────────────────────────────── cache

// 5 min (antes 90s): a cota do Sheets é de leituras por minuto, e o app tem sino que consulta o tempo todo. Escrita feita pelo app
// chama invalidarCache, então o TTL só afeta "quanto tempo até eu ver a mudança de OUTRA pessoa / de edição direta na planilha" — o que corta leituras repetidas durante o expediente.
const TTL_MS = 300_000;
const cache = new Map<string, { em: number; dados: Linha[] }>();

// Chamadas concorrentes que pedem a mesma aba antes da primeira terminar (ex.:
// dois cards do Dashboard montando ao mesmo tempo) compartilham esta promessa
// em vez de cada uma bater na API do Sheets — o cache normal só é escrito
// depois que o await resolve, então sem isso elas dobravam (ou mais) a leitura
// e já estourou a cota de "Read requests per minute per user" do Google.
const emVoo = new Map<string, Promise<Linha[]>>();

export function invalidarCache(aba?: string) {
  if (aba) cache.delete(aba);
  else cache.clear();
}

// ───────────────────────────────────────────────────────────────── leitura

function limparHeader(v: any): string {
  return String(v ?? '').replace(/\s*\*\s*$/, '').trim();
}

const ULTIMA_COLUNA = 'BZ';

/** Cabeçalho + linhas de uma resposta já baixada da API pra 1 aba — usado tanto pela leitura avulsa quanto pelo lote. */
function processarValoresDaAba(aba: string, valores: any[][]): Linha[] {
  if (!valores.length) {
    cache.set(aba, { em: Date.now(), dados: [] });
    return [];
  }

  const header = valores[0].map(limparHeader);
  const esperado = COLUNAS[aba];
  if (esperado && header[0] !== esperado[0]) {
    throw new SheetsIndisponivel(
      `Cabeçalho inesperado em "${aba}": achei "${header[0]}" na linha ${HEADER_ROW}, ` +
      `esperava "${esperado[0]}". A aba existe e o cabeçalho está mesmo na linha 4?`,
    );
  }

  const linhas: Linha[] = [];
  for (let i = 1; i < valores.length; i++) {
    const bruta = valores[i] || [];
    if (!bruta.some((c) => String(c ?? '').trim() !== '')) continue;
    const obj: any = { __linha: HEADER_ROW + i };
    header.forEach((col, j) => {
      if (!col) return;
      obj[col] = String(bruta[j] ?? '').trim();
    });
    linhas.push(obj as Linha);
  }

  cache.set(aba, { em: Date.now(), dados: linhas });
  return linhas;
}

async function lerAbaDaApi(aba: string): Promise<Linha[]> {
  let resp: any;
  try {
    resp = await sheets().spreadsheets.values.get({
      spreadsheetId: SPREADSHEET_ID,
      range: `'${aba}'!A${HEADER_ROW}:${ULTIMA_COLUNA}`,
      valueRenderOption: 'FORMATTED_VALUE',
      majorDimension: 'ROWS',
    });
  } catch (err: any) {
    const msg = err?.errors?.[0]?.message || err?.message || 'erro desconhecido';
    throw new SheetsIndisponivel(`Falha ao ler a aba "${aba}": ${msg}`);
  }
  return processarValoresDaAba(aba, resp?.data?.values || []);
}

/**
 * Mesma leitura de lerAbaDaApi, só que pra várias abas numa ÚNICA chamada
 * HTTP (batchGet) — cada `spreadsheets.values.get` conta como 1 "read
 * request" pra cota do Google, e telas como o Dashboard liam 7 abas em
 * paralelo (7 requests) toda vez que o cache de 30s expirava. Isso já
 * estourou "Read requests per minute per user" em uso normal.
 */
async function lerAbasDaApi(abas: string[]): Promise<Record<string, Linha[]>> {
  let resp: any;
  try {
    resp = await sheets().spreadsheets.values.batchGet({
      spreadsheetId: SPREADSHEET_ID,
      ranges: abas.map((aba) => `'${aba}'!A${HEADER_ROW}:${ULTIMA_COLUNA}`),
      valueRenderOption: 'FORMATTED_VALUE',
      majorDimension: 'ROWS',
    });
  } catch (err: any) {
    const msg = err?.errors?.[0]?.message || err?.message || 'erro desconhecido';
    throw new SheetsIndisponivel(`Falha ao ler as abas "${abas.join(', ')}" em lote: ${msg}`);
  }

  const valueRanges: any[] = resp?.data?.valueRanges || [];
  const resultado: Record<string, Linha[]> = {};
  let primeiroErro: unknown = null;
  abas.forEach((aba, i) => {
    try {
      resultado[aba] = processarValoresDaAba(aba, valueRanges[i]?.values || []);
    } catch (err) {
      primeiroErro = primeiroErro ?? err;
    }
  });
  if (primeiroErro) throw primeiroErro;
  return resultado;
}

/**
 * Lê uma aba inteira. Cabeçalho na linha 4, dados a partir da linha 5.
 *
 * `semCache: true` (usado antes de uma escrita que precisa checar o estado
 * mais atual, ex.: duplicidade de card) pula o cache de 30s, mas AINDA
 * participa da deduplicação de chamadas em voo: duas chamadas semCache (ou
 * uma semCache e uma normal) pedindo a mesma aba ao mesmo tempo dividem a
 * mesma leitura em vez de uma bater na API sozinha. Isso não piora nenhuma
 * corrida que já existia (2 escritas concorrentes decidindo com base numa
 * leitura "fresca" sempre podiam ver o mesmo instantâneo antes de qualquer
 * das duas escrever) — só evita gastar 2 "read requests" pra devolver
 * exatamente o mesmo resultado.
 */
export async function lerAba(aba: string, opts: { semCache?: boolean } = {}): Promise<Linha[]> {
  if (!opts.semCache) {
    const hit = cache.get(aba);
    if (hit && Date.now() - hit.em < TTL_MS) return hit.dados;
  }

  const andamento = emVoo.get(aba);
  if (andamento) return andamento;

  const promessa = lerAbaDaApi(aba).finally(() => emVoo.delete(aba));
  emVoo.set(aba, promessa);
  return promessa;
}

/**
 * Lê várias abas de uma vez, numa única chamada à API quando possível —
 * mesmo cache e mesma deduplicação de chamadas em voo que lerAba, só que
 * as abas que faltam (sem cache e sem leitura já em andamento) viram 1 só
 * batchGet em vez de N chamadas separadas. Devolve na mesma ordem de
 * `abas`, pra dar pra desestruturar como `const [a, b] = await
 * lerAbas([ABAS.X, ABAS.Y])` no lugar de `Promise.all([lerAba(X), lerAba(Y)])`.
 */
export async function lerAbas(abas: string[]): Promise<Linha[][]> {
  const pendentes = new Map<string, Promise<Linha[]>>();
  const faltando: string[] = [];

  for (const aba of new Set(abas)) {
    const hit = cache.get(aba);
    if (hit && Date.now() - hit.em < TTL_MS) { pendentes.set(aba, Promise.resolve(hit.dados)); continue; }
    const andamento = emVoo.get(aba);
    if (andamento) { pendentes.set(aba, andamento); continue; }
    faltando.push(aba);
  }

  if (faltando.length === 1) {
    const [aba] = faltando;
    const promessa = lerAbaDaApi(aba).finally(() => emVoo.delete(aba));
    emVoo.set(aba, promessa);
    pendentes.set(aba, promessa);
  } else if (faltando.length > 1) {
    const promessaLote = lerAbasDaApi(faltando);
    faltando.forEach((aba) => {
      const p = promessaLote.then((mapa) => mapa[aba]).finally(() => emVoo.delete(aba));
      emVoo.set(aba, p);
      pendentes.set(aba, p);
    });
  }

  return Promise.all(abas.map((aba) => pendentes.get(aba)!));
}

/**
 * Só as linhas cuja `coluna` está em `valores`. No Sheets não existe consulta
 * filtrada (lê a aba inteira, que já fica em cache), então filtra em memória —
 * a função existe pra manter a mesma assinatura de db.supabase.ts, onde isso
 * vira um `WHERE ... IN` de verdade.
 */
export async function lerPorChaves(aba: string, coluna: string, valores: string[]): Promise<Linha[]> {
  const quer = new Set(valores.map((v) => String(v ?? '').trim()).filter(Boolean));
  if (!quer.size) return [];
  return (await lerAba(aba)).filter((l) => quer.has(String(l[coluna] ?? '').trim()));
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

function colunaA1(indice: number): string {
  let n = indice + 1;
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function montarLinha(aba: string, registro: Record<string, any>): string[] {
  const cols = COLUNAS[aba];
  if (!cols) throw new Error(`Aba desconhecida no schema: ${aba}`);

  // Chave que não corresponde a nenhuma coluna é erro, não descuido tolerável:
  // a linha seria gravada com aquele campo VAZIO, sem reclamar. Já aconteceu —
  // um `primeiraObservacao` (camelCase) no lugar de `primeira_observacao` fazia
  // toda quarentena nova nascer com a observação em branco, e a tela mostrava
  // "salvo com sucesso". Melhor falhar alto na hora do que perder dado calado.
  const desconhecidas = Object.keys(registro).filter((k) => !k.startsWith('__') && !cols.includes(k));
  if (desconhecidas.length) {
    throw new Error(
      `Campo(s) que não existem na aba "${aba}": ${desconhecidas.join(', ')}. ` +
      `Colunas válidas: ${cols.join(', ')}.`,
    );
  }

  return cols.map((c) => {
    const v = registro[c];
    return v === undefined || v === null ? '' : String(v);
  });
}

/** Anexa linhas. Falha alto se o Sheets não confirmar a escrita. */
export async function anexar(aba: string, registros: Record<string, any>[]): Promise<number> {
  if (!registros.length) return 0;
  exigirEscrita();
  const values = registros.map((r) => montarLinha(aba, r));

  let resp: any;
  try {
    resp = await sheets().spreadsheets.values.append({
      spreadsheetId: SPREADSHEET_ID,
      range: `'${aba}'!A${PRIMEIRA_LINHA_DADOS}`,
      valueInputOption: 'RAW',
      insertDataOption: 'INSERT_ROWS',
      requestBody: { values },
    });
  } catch (err: any) {
    const msg = err?.errors?.[0]?.message || err?.message || 'erro desconhecido';
    throw new Error(`Falha ao gravar em "${aba}": ${msg}`);
  }

  const cells = Number(resp?.data?.updates?.updatedCells || 0);
  if (cells <= 0) {
    throw new Error(
      `Gravação em "${aba}" não foi confirmada pelo Sheets (updatedCells = 0). Nada foi salvo.`,
    );
  }
  invalidarCache(aba);
  return Number(resp?.data?.updates?.updatedRows || registros.length);
}

/**
 * Apaga TODAS as linhas de dado de uma aba, preservando as 4 primeiras
 * linhas (nome, descrição, branco, cabeçalho). Usado só nas abas de entrada
 * (`entrada_rota` / `entrada_rota_fornecedor`), que são área de colagem
 * descartável — nunca chamar isso numa aba de dado de verdade.
 */
export async function limparDadosDaAba(aba: string): Promise<number> {
  exigirEscrita();
  const linhas = await lerAba(aba, { semCache: true });
  if (!linhas.length) return 0;

  const cols = COLUNAS[aba];
  if (!cols) throw new Error(`Aba desconhecida no schema: ${aba}`);
  const fim = colunaA1(cols.length - 1);

  try {
    await sheets().spreadsheets.values.clear({
      spreadsheetId: SPREADSHEET_ID,
      range: `'${aba}'!A${PRIMEIRA_LINHA_DADOS}:${fim}`,
    });
  } catch (err: any) {
    const msg = err?.errors?.[0]?.message || err?.message || 'erro desconhecido';
    throw new Error(`Falha ao limpar "${aba}": ${msg}`);
  }

  invalidarCache(aba);
  return linhas.length;
}

/** Reescreve uma linha existente, preservando o que não veio no patch. */
export async function atualizarLinha(
  aba: string,
  numeroLinha: number,
  patch: Record<string, any>,
  atual?: Linha,
): Promise<void> {
  exigirEscrita();
  const cols = COLUNAS[aba];
  const base = atual || (await lerAba(aba)).find((l) => l.__linha === numeroLinha);
  if (!base) throw new Error(`Linha ${numeroLinha} não encontrada em "${aba}"`);

  const registro: Record<string, any> = {};
  for (const c of cols) registro[c] = patch[c] !== undefined ? patch[c] : (base as any)[c] ?? '';

  const fim = colunaA1(cols.length - 1);
  let resp: any;
  try {
    resp = await sheets().spreadsheets.values.update({
      spreadsheetId: SPREADSHEET_ID,
      range: `'${aba}'!A${numeroLinha}:${fim}${numeroLinha}`,
      valueInputOption: 'RAW',
      requestBody: { values: [montarLinha(aba, registro)] },
    });
  } catch (err: any) {
    const msg = err?.errors?.[0]?.message || err?.message || 'erro desconhecido';
    throw new Error(`Falha ao atualizar "${aba}" linha ${numeroLinha}: ${msg}`);
  }

  const cells = Number(resp?.data?.updatedCells || 0);
  if (cells <= 0) {
    throw new Error(
      `Atualização em "${aba}" linha ${numeroLinha} não foi confirmada (updatedCells = 0).`,
    );
  }
  invalidarCache(aba);
}

/** Atualiza várias linhas da mesma aba em uma chamada só. */
export async function atualizarVarias(
  aba: string,
  edicoes: { linha: number; patch: Record<string, any> }[],
): Promise<number> {
  if (!edicoes.length) return 0;
  exigirEscrita();
  const cols = COLUNAS[aba];
  const todas = await lerAba(aba, { semCache: true });
  const porLinha = new Map(todas.map((l) => [l.__linha, l]));
  const fim = colunaA1(cols.length - 1);

  const data = edicoes.map(({ linha, patch }) => {
    const base = porLinha.get(linha);
    if (!base) throw new Error(`Linha ${linha} não encontrada em "${aba}"`);
    const registro: Record<string, any> = {};
    for (const c of cols) registro[c] = patch[c] !== undefined ? patch[c] : (base as any)[c] ?? '';
    return { range: `'${aba}'!A${linha}:${fim}${linha}`, values: [montarLinha(aba, registro)] };
  });

  let resp: any;
  try {
    resp = await sheets().spreadsheets.values.batchUpdate({
      spreadsheetId: SPREADSHEET_ID,
      requestBody: { valueInputOption: 'RAW', data },
    });
  } catch (err: any) {
    const msg = err?.errors?.[0]?.message || err?.message || 'erro desconhecido';
    throw new Error(`Falha ao atualizar "${aba}": ${msg}`);
  }

  const cells = Number(resp?.data?.totalUpdatedCells || 0);
  if (cells <= 0) {
    throw new Error(`Atualização em "${aba}" não foi confirmada (totalUpdatedCells = 0).`);
  }
  invalidarCache(aba);
  return edicoes.length;
}

/**
 * Apaga 1 linha de verdade (não só limpa os campos) — usado pra descartar
 * rascunho de "Gerar rota" do Lalamove que nunca chegou a confirmar nada,
 * então não deixa rastro nenhum. Diferente de `atualizarLinha`/`limparDadosDaAba`,
 * que só zeram valores; aqui a linha some e as de baixo sobem uma posição.
 */
export async function excluirLinha(aba: string, numeroLinha: number): Promise<void> {
  exigirEscrita();
  let sheetId: number | undefined;
  try {
    const meta = await sheets().spreadsheets.get({ spreadsheetId: SPREADSHEET_ID });
    sheetId = (meta.data.sheets || []).find((s: any) => s.properties?.title === aba)?.properties?.sheetId;
  } catch (err: any) {
    const msg = err?.errors?.[0]?.message || err?.message || 'erro desconhecido';
    throw new SheetsIndisponivel(`Falha ao localizar a aba "${aba}": ${msg}`);
  }
  if (sheetId === undefined) throw new Error(`Aba "${aba}" não encontrada na planilha.`);

  try {
    await sheets().spreadsheets.batchUpdate({
      spreadsheetId: SPREADSHEET_ID,
      requestBody: {
        requests: [{
          deleteDimension: { range: { sheetId, dimension: 'ROWS', startIndex: numeroLinha - 1, endIndex: numeroLinha } },
        }],
      },
    });
  } catch (err: any) {
    const msg = err?.errors?.[0]?.message || err?.message || 'erro desconhecido';
    throw new Error(`Falha ao excluir linha ${numeroLinha} de "${aba}": ${msg}`);
  }
  invalidarCache(aba);
}

// ─────────────────────────────────────────────────────────────────── IDs

/**
 * Calcula os próximos N IDs a partir de linhas JÁ CARREGADAS, sem ler o
 * Sheets de novo — usado em loops de importação que criam muitos registros
 * em sequência, pra não gastar 1 leitura da planilha por item do lote.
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

/** Próximo ID sequencial da aba, respeitando a largura já usada na planilha. */
export async function proximoId(aba: string, quantidade = 1): Promise<string[]> {
  const meta = PREFIXOS[aba];
  if (!meta) throw new Error(`Aba "${aba}" não tem prefixo de ID definido`);
  const linhas = await lerAba(aba, { semCache: true });
  return calcularProximoId(linhas, meta, quantidade);
}

/**
 * Mesma ideia de proximoId, só que com um prefixo diferente do fixo em
 * PREFIXOS[aba] — usado quando o mesmo "contador" de ID precisa de prefixos
 * distintos dependendo de um campo da própria linha (ex.: mecanilog_id vira
 * "COM..." ou "EXP..." dependendo do `tipo`, ver PREFIXOS_MECANILOG_POR_TIPO
 * em schema.ts). Conta só as linhas que já começam com ESSE prefixo — um
 * tipo novo sempre começa do 1, mesmo que a aba já tenha IDs de outro
 * prefixo (ou do prefixo antigo, de antes dessa diferenciação existir).
 */
export async function proximoIdComPrefixo(
  aba: string, prefixo: string, largura: number, quantidade = 1,
): Promise<string[]> {
  const meta = PREFIXOS[aba];
  if (!meta) throw new Error(`Aba "${aba}" não tem prefixo de ID definido`);
  const linhas = await lerAba(aba, { semCache: true });
  return calcularProximoId(linhas, { coluna: meta.coluna, prefixo, largura }, quantidade);
}
