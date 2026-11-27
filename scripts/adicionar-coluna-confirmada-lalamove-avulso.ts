/**
 * Migração pontual: acrescenta a coluna `confirmada` no final da aba
 * `lalamove_avulso` e marca 'SIM' em toda linha já existente — tudo que já
 * está gravado hoje veio do fluxo antigo (imediato), então já é real e deve
 * continuar contando no Dashboard. Daqui pra frente, só rascunho de "Gerar
 * rota" nasce sem essa marca (fica vazio até "Salvar rota" confirmar).
 *
 * Idempotente: roda de novo sem duplicar nada — só marca quem ainda está vazio.
 *
 * Uso:
 *   npx tsx scripts/adicionar-coluna-confirmada-lalamove-avulso.ts            # só diz o que faria
 *   npx tsx scripts/adicionar-coluna-confirmada-lalamove-avulso.ts --aplicar  # aplica
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config();
import { google } from 'googleapis';
import { COLUNAS, HEADER_ROW } from '../server/schema';
import { lerAba } from '../server/db';

const APLICAR = process.argv.includes('--aplicar');
const ABA = 'lalamove_avulso';
const COLUNAS_CERTAS = COLUNAS[ABA]; // já inclui "confirmada" no fim

function colunaA1(indice: number): string {
  let n = indice + 1, s = '';
  while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); }
  return s;
}

const auth = new google.auth.JWT({
  email: process.env.GOOGLE_CLIENT_EMAIL || '',
  key: (process.env.GOOGLE_PRIVATE_KEY || '').replace(/\n/g, '\n'),
  scopes: ['https://www.googleapis.com/auth/spreadsheets'],
});
const sheets = google.sheets({ version: 'v4', auth });
const spreadsheetId = process.env.SPREADSHEET_ID || '';

const ultimoIndice = COLUNAS_CERTAS.length - 1;
const colunaNova = colunaA1(ultimoIndice);
const resp = await sheets.spreadsheets.values.get({
  spreadsheetId, range: `'${ABA}'!A${HEADER_ROW}:${colunaNova}${HEADER_ROW}`, valueRenderOption: 'FORMATTED_VALUE',
});
const headerAtual = (resp.data.values || [])[0] || [];
const jaTemColuna = headerAtual[ultimoIndice] === 'confirmada';

if (!jaTemColuna && headerAtual.length >= COLUNAS_CERTAS.length) {
  throw new Error(
    `A aba "${ABA}" já tem ${headerAtual.length} coluna(s) na linha ${HEADER_ROW}, mas a última não é ` +
    `"confirmada" (é "${headerAtual[ultimoIndice] || '(vazia)'}"). Confira antes de rodar de novo.`,
  );
}

const linhas = await lerAba(ABA, { semCache: true });
const paraMarcar = linhas.filter((l: any) => !l.confirmada);

console.log(`Coluna "confirmada"${jaTemColuna ? ' já existe' : ' será criada'}. ${paraMarcar.length} de ${linhas.length} linha(s) sem marca ainda — serão marcadas 'SIM'.`);
if (!APLICAR) {
  console.log('(dry-run — nada foi alterado. Rode com --aplicar pra valer.)');
  process.exit(0);
}

if (!jaTemColuna) {
  await sheets.spreadsheets.values.update({
    spreadsheetId, range: `'${ABA}'!${colunaNova}${HEADER_ROW}`, valueInputOption: 'RAW',
    requestBody: { values: [['confirmada']] },
  });
}

if (paraMarcar.length) {
  await sheets.spreadsheets.values.batchUpdate({
    spreadsheetId,
    requestBody: {
      valueInputOption: 'RAW',
      data: paraMarcar.map((l: any) => ({
        range: `'${ABA}'!${colunaNova}${l.__linha}`,
        values: [['SIM']],
      })),
    },
  });
}

console.log(`Pronto. Coluna gravada e ${paraMarcar.length} linha(s) marcada(s) 'SIM'.`);
