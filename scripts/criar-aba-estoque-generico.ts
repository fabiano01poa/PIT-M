/**
 * Cria a aba `estoque_generico` na planilha, seguindo a convenção do banco
 * (linha 1 = nome, linha 2 = descrição, linha 3 vazia, linha 4 = cabeçalho,
 * linha 5+ = dados), usando a Service Account — não precisa abrir o Apps
 * Script.
 *
 * Histórico LOCAL do PIT-M do setor "Genéricos" dentro de Quarentena: 1 linha
 * por item que vira entrada de estoque genérico (ver comentário da aba em
 * schema.ts). Não cria nem toca na planilha de estoque EXTERNA — essa aba só
 * guarda o que o PIT-M decidiu/enviou pra lá.
 *
 * Idempotente: se a aba já existir, não faz nada.
 *
 * Uso:
 *   npx tsx scripts/criar-aba-estoque-generico.ts            # só diz o que faria
 *   npx tsx scripts/criar-aba-estoque-generico.ts --aplicar  # cria
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config();
import { google } from 'googleapis';
import { ABAS, COLUNAS, HEADER_ROW } from '../server/schema';

const APLICAR = process.argv.includes('--aplicar');
const ABA = ABAS.ESTOQUE_GENERICO;
const SPREADSHEET_ID = process.env.SPREADSHEET_ID || '';
const DESCRICAO =
  'Histórico do setor Genéricos (Quarentena > Genéricos). Item que virou entrada de estoque ' +
  'genérico — registro local do PIT-M do que foi enviado (ou falhou ao enviar) pra planilha de ' +
  'estoque EXTERNA, fora do Sheets do PIT-M. Não é o estoque em si, só o histórico/controle de envio.';

// Letra de coluna A1, suportando mais de 26 colunas (AA, AB, ...) — a aba tem
// 33 colunas, passa de Z.
function colunaA1(indiceBaseZero: number): string {
  let n = indiceBaseZero + 1;
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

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
  range: `'${ABA}'!A1:${colunaA1(colunas.length - 1)}${HEADER_ROW}`,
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
