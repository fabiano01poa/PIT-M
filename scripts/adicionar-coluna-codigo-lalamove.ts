/**
 * Migração pontual: acrescenta a coluna `codigo_lalamove` no final da aba
 * `paradas` (coluna nova depois que a aba já tinha dados — só escreve o
 * cabeçalho, não toca em nenhuma linha existente). Usada por
 * registrarDespachoLalamove (server/service.ts) pra guardar o código do
 * pedido feito no site da Lalamove, junto do valor real cobrado.
 * Idempotente: se a coluna já existir com esse nome, não faz nada.
 * Rodar uma vez com: npx tsx scripts/adicionar-coluna-codigo-lalamove.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config();
import { google } from 'googleapis';
import { COLUNAS } from '../server/schema';

const ABA = 'paradas';
const COLUNAS_CERTAS = COLUNAS.paradas; // já inclui codigo_lalamove no fim

function colunaA1(indice: number): string {
  let n = indice + 1, s = '';
  while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); }
  return s;
}

async function main() {
  const auth = new google.auth.JWT({
    email: process.env.GOOGLE_CLIENT_EMAIL,
    key: (process.env.GOOGLE_PRIVATE_KEY || '').replace(/\\n/g, '\n'),
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });
  const sheets = google.sheets({ version: 'v4', auth });
  const spreadsheetId = process.env.SPREADSHEET_ID!;

  const fim = colunaA1(COLUNAS_CERTAS.length - 1);
  const resp = await sheets.spreadsheets.values.get({
    spreadsheetId, range: `'${ABA}'!A4:${fim}4`, valueRenderOption: 'FORMATTED_VALUE',
  });
  const headerAtual = (resp.data.values || [])[0] || [];

  if (headerAtual[COLUNAS_CERTAS.length - 1] === 'codigo_lalamove') {
    console.log('Coluna "codigo_lalamove" já existe — nada pra fazer.');
    return;
  }
  if (headerAtual.length >= COLUNAS_CERTAS.length) {
    throw new Error(
      `A aba "${ABA}" já tem ${headerAtual.length} coluna(s) na linha 4, mas a última não é ` +
      `"codigo_lalamove" (é "${headerAtual[COLUNAS_CERTAS.length - 1] || '(vazia)'}"). ` +
      'Confira o cabeçalho manualmente antes de rodar de novo — não vou sobrescrever por segurança.',
    );
  }

  const colunaNova = colunaA1(COLUNAS_CERTAS.length - 1);
  await sheets.spreadsheets.values.update({
    spreadsheetId, range: `'${ABA}'!${colunaNova}4`, valueInputOption: 'RAW',
    requestBody: { values: [['codigo_lalamove']] },
  });

  console.log(`Pronto. Cabeçalho "codigo_lalamove" gravado em '${ABA}'!${colunaNova}4.`);
}

main().catch((err) => {
  console.error('Falhou:', err?.message || err);
  process.exit(1);
});
