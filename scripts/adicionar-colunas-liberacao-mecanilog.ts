/**
 * Migração pontual: acrescenta os rótulos "liberado_acionamento_em" e
 * "liberado_acionamento_por" na linha de cabeçalho da aba `mecanilog` —
 * colunas novas do passo "Estoque libera pro acionamento" (ver
 * COLUNAS.mecanilog em server/schema.ts, liberarAcionamentoMecanilog em
 * server/service.ts). Mesmo problema e mesma solução dos outros scripts
 * "adicionar-coluna(s)-*": `lerAba` monta cada linha lendo o cabeçalho real
 * da planilha, não a lista do schema.ts — sem o rótulo na linha 4, o valor
 * gravado fica órfão.
 *
 * Idempotente: roda de novo sem duplicar nada — só escreve o rótulo que ainda
 * não estiver na coluna certa. Também expande a grade da aba (colunas) se
 * ela ainda não chegar até a coluna que esse script precisa — a aba
 * `mecanilog` nasceu com só 26 colunas (até Z) e as novas vão até AB.
 *
 * Uso:
 *   npx tsx scripts/adicionar-colunas-liberacao-mecanilog.ts            # só diz o que faria
 *   npx tsx scripts/adicionar-colunas-liberacao-mecanilog.ts --aplicar  # aplica
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config();
import { google } from 'googleapis';
import { COLUNAS, HEADER_ROW } from '../server/schema';

const APLICAR = process.argv.includes('--aplicar');
const ABA = 'mecanilog';
const COLUNAS_CERTAS = COLUNAS[ABA]; // já inclui as 2 colunas novas no fim
const NOVAS = ['liberado_acionamento_em', 'liberado_acionamento_por'];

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

// A grade da aba precisa ter colunas suficientes antes de escrever nelas —
// `values.update` falha com "exceeds grid limits" se a aba ainda não tiver
// sido redimensionada (ex.: aba nasceu com só 26 colunas, até Z).
const meta = await sheets.spreadsheets.get({ spreadsheetId, fields: 'sheets.properties' });
const propriedades = meta.data.sheets?.find((s) => s.properties?.title === ABA)?.properties;
if (!propriedades?.sheetId && propriedades?.sheetId !== 0) throw new Error(`Aba "${ABA}" não encontrada na planilha.`);
const colunasAtuais = propriedades.gridProperties?.columnCount || 0;
if (colunasAtuais < COLUNAS_CERTAS.length) {
  console.log(`Grade da aba "${ABA}" tem ${colunasAtuais} coluna(s), precisa de ${COLUNAS_CERTAS.length} — ${APLICAR ? 'expandindo' : 'seria expandida'}.`);
  if (APLICAR) {
    await sheets.spreadsheets.batchUpdate({
      spreadsheetId,
      requestBody: {
        requests: [{
          updateSheetProperties: {
            properties: { sheetId: propriedades.sheetId, gridProperties: { columnCount: COLUNAS_CERTAS.length } },
            fields: 'gridProperties.columnCount',
          },
        }],
      },
    });
  }
}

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
