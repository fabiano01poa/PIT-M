/**
 * Cria a aba `quarentena_fornecedor` na planilha, seguindo a convenção do
 * banco (linha 1 = nome, linha 2 = descrição, linha 3 vazia, linha 4 =
 * cabeçalho, linha 5+ = dados), usando a Service Account — não precisa abrir
 * o Apps Script.
 *
 * Fluxo separado da quarentena de cliente (ver comentário em schema.ts):
 * item que volta pro estoque porque o fornecedor recusou a devolução. Mais
 * simples — sem dono por perfil, sem time-out, sem CX: o card já nasce
 * atribuído a um usuário específico.
 *
 * Idempotente: se a aba já existir, não faz nada.
 *
 * Uso:
 *   npx tsx scripts/criar-aba-quarentena-fornecedor.ts            # só diz o que faria
 *   npx tsx scripts/criar-aba-quarentena-fornecedor.ts --aplicar  # cria
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config();
import { google } from 'googleapis';
import { COLUNAS, HEADER_ROW } from '../server/schema';

const APLICAR = process.argv.includes('--aplicar');
const ABA = 'quarentena_fornecedor';
const SPREADSHEET_ID = process.env.SPREADSHEET_ID || '';
const DESCRICAO =
  'Quarentena de Fornecedor (Quarentena > aba Fornecedores). Item que voltou pro estoque porque o ' +
  'fornecedor recusou a devolução — card nasce já atribuído a um usuário específico, sem dono por ' +
  'perfil, sem time-out, sem CX. NOVO até ser resolvido por quem foi atribuído, aí vira FINALIZADO.';

const auth = new google.auth.JWT({
  email: process.env.GOOGLE_CLIENT_EMAIL || '',
  key: (process.env.GOOGLE_PRIVATE_KEY || '').replace(/\\n/g, '\n'),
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
