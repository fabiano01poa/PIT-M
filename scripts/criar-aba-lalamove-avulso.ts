/**
 * Cria a aba `lalamove_avulso` na planilha, seguindo a convenção do banco
 * (linha 1 = nome, linha 2 = descrição, linha 3 vazia, linha 4 = cabeçalho,
 * linha 5+ = dados).
 *
 * Idempotente: se a aba já existir com o cabeçalho certo, não faz nada.
 *
 * Uso:
 *   npx tsx scripts/criar-aba-lalamove-avulso.ts            # só diz o que faria
 *   npx tsx scripts/criar-aba-lalamove-avulso.ts --aplicar  # cria
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config();
import { google } from 'googleapis';
import { COLUNAS, HEADER_ROW } from '../server/schema';

const APLICAR = process.argv.includes('--aplicar');
const ABA = 'lalamove_avulso';
const SPREADSHEET_ID = process.env.SPREADSHEET_ID || '';
const DESCRICAO =
  'Corridas avulsas do Lalamove — errança que não passa pelo fluxo de import/itens (retirada no ' +
  'cliente, envio/coleta no fornecedor). Lançada pela tela de Rota do dia ou importada do histórico manual.';

const auth = new google.auth.JWT({
  email: process.env.GOOGLE_CLIENT_EMAIL || '',
  key: (process.env.GOOGLE_PRIVATE_KEY || '').replace(/\n/g, '\n'),
  scopes: ['https://www.googleapis.com/auth/spreadsheets'],
});
const sheets = google.sheets({ version: 'v4', auth });

const meta = await sheets.spreadsheets.get({ spreadsheetId: SPREADSHEET_ID });
const existe = (meta.data.sheets || []).some((s: any) => s.properties?.title === ABA);
if (existe) {
  console.log(`Aba "${ABA}" já existe — nada pra fazer.`);
  process.exit(0);
}

const colunas = COLUNAS[ABA];
console.log(`Vai criar a aba "${ABA}" com o cabeçalho na linha ${HEADER_ROW}: ${colunas.join(', ')}`);
if (!APLICAR) {
  console.log('(dry-run — nada foi criado. Rode com --aplicar pra valer.)');
  process.exit(0);
}

await sheets.spreadsheets.batchUpdate({
  spreadsheetId: SPREADSHEET_ID,
  requestBody: { requests: [{ addSheet: { properties: { title: ABA, gridProperties: { frozenRowCount: HEADER_ROW } } } }] },
});

await sheets.spreadsheets.values.update({
  spreadsheetId: SPREADSHEET_ID,
  range: `'${ABA}'!A1:${String.fromCharCode(64 + colunas.length)}${HEADER_ROW}`,
  valueInputOption: 'RAW',
  requestBody: {
    values: [
      [ABA, ...colunas.slice(1).map(() => '')],
      [DESCRICAO, ...colunas.slice(1).map(() => '')],
      colunas.map(() => ''),
      colunas,
    ],
  },
});

console.log(`Pronto. Aba "${ABA}" criada com o cabeçalho na linha ${HEADER_ROW}.`);
