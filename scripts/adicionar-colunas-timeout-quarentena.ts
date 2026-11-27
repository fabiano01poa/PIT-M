/**
 * Migração pontual: acrescenta os rótulos "timeout_em" e "comunicado_final_em"
 * na linha de cabeçalho da aba `quarentena` — as 2 colunas novas do status
 * TIME_OUT (ver STATUS_QUARENTENA em server/schema.ts e
 * sincronizarTimeoutsQuarentena em server/service.ts). Mesmo problema e mesma
 * solução do script "identificado_em": `lerAba` monta cada linha lendo o
 * cabeçalho real da planilha, não a lista do schema.ts — sem o rótulo na
 * linha 4, o valor gravado fica órfão.
 *
 * Idempotente: roda de novo sem duplicar nada — só escreve o rótulo que ainda
 * não estiver na coluna certa.
 *
 * Uso:
 *   npx tsx scripts/adicionar-colunas-timeout-quarentena.ts            # só diz o que faria
 *   npx tsx scripts/adicionar-colunas-timeout-quarentena.ts --aplicar  # aplica
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config();
import { google } from 'googleapis';
import { COLUNAS, HEADER_ROW } from '../server/schema';

const APLICAR = process.argv.includes('--aplicar');
const ABA = 'quarentena';
const COLUNAS_CERTAS = COLUNAS[ABA]; // já inclui "timeout_em" e "comunicado_final_em" no fim
const NOVAS = ['timeout_em', 'comunicado_final_em'];

function colunaA1(indice: number): string {
  let n = indice + 1, s = '';
  while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); }
  return s;
}

const auth = new google.auth.JWT({
  email: process.env.GOOGLE_CLIENT_EMAIL || '',
  key: (process.env.GOOGLE_PRIVATE_KEY || '').replace(/\\n/g, '\n'),
  scopes: ['https://www.googleapis.com/auth/spreadsheets'],
});
const sheets = google.sheets({ version: 'v4', auth });
const spreadsheetId = process.env.SPREADSHEET_ID || '';

const ultimaColuna = colunaA1(COLUNAS_CERTAS.length - 1);
const respHeader = await sheets.spreadsheets.values.get({
  spreadsheetId, range: `'${ABA}'!A${HEADER_ROW}:${ultimaColuna}${HEADER_ROW}`, valueRenderOption: 'FORMATTED_VALUE',
});
const headerAtual = (respHeader.data.values || [])[0] || [];

for (const [i, rotulo] of NOVAS.entries()) {
  const indice = COLUNAS_CERTAS.length - NOVAS.length + i;
  const coluna = colunaA1(indice);
  const atual = headerAtual[indice];
  if (atual && atual !== rotulo) {
    throw new Error(
      `A aba "${ABA}" já tem algo na coluna ${coluna} da linha ${HEADER_ROW}, mas não é ` +
      `"${rotulo}" (é "${atual}"). Confira antes de rodar de novo.`,
    );
  }
  console.log(`Rótulo "${rotulo}"${atual === rotulo ? ' já existe' : ' será criado'} na coluna ${coluna}.`);
}

if (!APLICAR) {
  console.log('(dry-run — nada foi alterado. Rode com --aplicar pra valer.)');
  process.exit(0);
}

for (const [i, rotulo] of NOVAS.entries()) {
  const indice = COLUNAS_CERTAS.length - NOVAS.length + i;
  const coluna = colunaA1(indice);
  if (headerAtual[indice] === rotulo) continue;
  await sheets.spreadsheets.values.update({
    spreadsheetId, range: `'${ABA}'!${coluna}${HEADER_ROW}`, valueInputOption: 'RAW',
    requestBody: { values: [[rotulo]] },
  });
}

console.log('Pronto. Rótulos gravados.');
