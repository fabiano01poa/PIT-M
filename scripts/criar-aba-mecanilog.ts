/**
 * Cria as abas `mecanilog` e `mecanilog_chegadas` na planilha, seguindo a
 * convenção do banco (linha 1 = nome, linha 2 = descrição, linha 3 vazia,
 * linha 4 = cabeçalho, linha 5+ = dados), usando a Service Account — não
 * precisa abrir o Apps Script.
 *
 * Split card + sub-tabela (mesmo espírito de `quarentena`/`quarentena_eventos`,
 * ver comentário em schema.ts): `mecanilog` é 1 card por pedido (COMUM_LOG ou
 * INTERIOR_LOG); `mecanilog_chegadas` guarda as chegadas parciais de um
 * pedido INTERIOR_LOG (motorista + IDs/volumes de cada entrega).
 *
 * Idempotente: cada aba é checada e criada de forma independente — se já
 * existir, pula só ela. Rodar de novo não duplica nem corrompe nada.
 *
 * Uso:
 *   npx tsx scripts/criar-aba-mecanilog.ts            # só diz o que faria
 *   npx tsx scripts/criar-aba-mecanilog.ts --aplicar  # cria
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config();
import { google } from 'googleapis';
import { COLUNAS, HEADER_ROW } from '../server/schema';

const APLICAR = process.argv.includes('--aplicar');
const SPREADSHEET_ID = process.env.SPREADSHEET_ID || '';

const ABAS_NOVAS: Array<{ nome: string; descricao: string }> = [
  {
    nome: 'mecanilog',
    descricao:
      'Pedido MECANILOG (card). tipo = COMUM_LOG (já nasce com motorista/peça/link) ou ' +
      'INTERIOR_LOG (motorista e link ficam nas chegadas parciais, ver mecanilog_chegadas). ' +
      'Fluxo: REGISTRADO/EM_RECEBIMENTO -> AGUARDANDO_ESTOQUE -> PRONTO_EMBALAGEM -> PRONTO_ENVIO.',
  },
  {
    nome: 'mecanilog_chegadas',
    descricao:
      'Chegada parcial de um pedido mecanilog INTERIOR_LOG (mecanilog_id aponta pro card). ' +
      'Uma linha por motorista/entrega; ids_volumes é "ID1:2;ID2:1" (ID + quantidade de volumes).',
  },
];

async function main() {
  if (!SPREADSHEET_ID) {
    throw new Error('SPREADSHEET_ID faltando no .env.local');
  }
  const auth = new google.auth.JWT({
    email: process.env.GOOGLE_CLIENT_EMAIL || '',
    key: (process.env.GOOGLE_PRIVATE_KEY || '').replace(/\\n/g, '\n'),
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });
  const sheets = google.sheets({ version: 'v4', auth });

  const meta = await sheets.spreadsheets.get({ spreadsheetId: SPREADSHEET_ID });
  const existentes = new Set((meta.data.sheets || []).map((s) => s.properties?.title));

  for (const { nome: ABA, descricao: DESCRICAO } of ABAS_NOVAS) {
    if (existentes.has(ABA)) {
      console.log(`Aba "${ABA}" já existe — nada pra fazer.`);
      continue;
    }

    const colunas = COLUNAS[ABA];
    console.log(`Vai criar a aba "${ABA}" com o cabeçalho na linha ${HEADER_ROW}: ${colunas.join(', ')}`);
    if (!APLICAR) {
      console.log('(dry-run — nada foi criado. Rode com --aplicar pra valer.)');
      continue;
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
  }
}

main().catch((err) => {
  console.error('Falhou:', err?.message || err);
  process.exit(1);
});
