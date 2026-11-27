/**
 * Migração pontual: acrescenta os rótulos "numero_pedido" e "prioridade" na
 * linha de cabeçalho da aba `quarentena` — colunas novas usadas pra guardar
 * o número do pedido de um card avulso (sem item_id) e pra marcar o card que
 * o Admin já abriu direto pro CX como prioritário (ver criarCardQuarentena
 * em server/service.ts). Mesmo problema e mesma solução dos scripts
 * "identificado_em", "timeout_em", "atualizado_por_perfil" e "dono_perfil":
 * `lerAba` monta cada linha lendo o cabeçalho real da planilha, não a lista
 * do schema.ts — sem o rótulo na linha 4, o valor gravado fica órfão.
 *
 * Idempotente: roda de novo sem duplicar nada — só escreve o rótulo que
 * ainda não estiver na coluna certa.
 *
 * Uso:
 *   npx tsx scripts/adicionar-colunas-pedido-prioridade-quarentena.ts            # só diz o que faria
 *   npx tsx scripts/adicionar-colunas-pedido-prioridade-quarentena.ts --aplicar  # aplica
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config();
import { google } from 'googleapis';
import { COLUNAS, HEADER_ROW } from '../server/schema';

const APLICAR = process.argv.includes('--aplicar');
const ABA = 'quarentena';
const COLUNAS_CERTAS = COLUNAS[ABA]; // já inclui "numero_pedido" e "prioridade" no fim
const ROTULOS = ['numero_pedido', 'prioridade'];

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

const indiceInicial = COLUNAS_CERTAS.length - ROTULOS.length;

for (let i = 0; i < ROTULOS.length; i++) {
  const rotulo = ROTULOS[i];
  const coluna = colunaA1(indiceInicial + i);
  const respHeader = await sheets.spreadsheets.values.get({
    spreadsheetId, range: `'${ABA}'!${coluna}${HEADER_ROW}`, valueRenderOption: 'FORMATTED_VALUE',
  });
  const atual = (respHeader.data.values || [])[0]?.[0];

  if (atual && atual !== rotulo) {
    throw new Error(
      `A aba "${ABA}" já tem algo na coluna ${coluna} da linha ${HEADER_ROW}, mas não é ` +
      `"${rotulo}" (é "${atual}"). Confira antes de rodar de novo.`,
    );
  }
  console.log(`Rótulo "${rotulo}"${atual === rotulo ? ' já existe' : ' será criado'} na coluna ${coluna}.`);

  if (APLICAR && atual !== rotulo) {
    await sheets.spreadsheets.values.update({
      spreadsheetId, range: `'${ABA}'!${coluna}${HEADER_ROW}`, valueInputOption: 'RAW',
      requestBody: { values: [[rotulo]] },
    });
  }
}

if (!APLICAR) {
  console.log('(dry-run — nada foi alterado. Rode com --aplicar pra valer.)');
  process.exit(0);
}

console.log('Pronto. Rótulos gravados.');
