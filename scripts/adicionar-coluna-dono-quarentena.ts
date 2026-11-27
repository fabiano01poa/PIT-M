/**
 * Migração pontual: acrescenta o rótulo "dono_perfil" na linha de cabeçalho
 * da aba `quarentena` — coluna nova que guarda de qual perfil (ADMIN/CX) é a
 * vez de agir num card EM_TRATATIVA. "Enviar" uma observação pro outro
 * perfil troca esse dono (ver adicionarEventoQuarentena em server/service.ts),
 * fazendo o card sumir da tela de quem mandou e aparecer na de quem recebeu
 * (ver podeVerCardQuarentena). Mesmo problema e mesma solução dos scripts
 * "identificado_em", "timeout_em" e "atualizado_por_perfil": `lerAba` monta
 * cada linha lendo o cabeçalho real da planilha, não a lista do schema.ts —
 * sem o rótulo na linha 4, o valor gravado fica órfão.
 *
 * Idempotente: roda de novo sem duplicar nada — só escreve o rótulo se ainda
 * não estiver na coluna certa.
 *
 * Uso:
 *   npx tsx scripts/adicionar-coluna-dono-quarentena.ts            # só diz o que faria
 *   npx tsx scripts/adicionar-coluna-dono-quarentena.ts --aplicar  # aplica
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config();
import { google } from 'googleapis';
import { COLUNAS, HEADER_ROW } from '../server/schema';

const APLICAR = process.argv.includes('--aplicar');
const ABA = 'quarentena';
const COLUNAS_CERTAS = COLUNAS[ABA]; // já inclui "dono_perfil" no fim
const ROTULO = 'dono_perfil';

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

const indice = COLUNAS_CERTAS.length - 1;
const coluna = colunaA1(indice);
const respHeader = await sheets.spreadsheets.values.get({
  spreadsheetId, range: `'${ABA}'!${coluna}${HEADER_ROW}`, valueRenderOption: 'FORMATTED_VALUE',
});
const atual = (respHeader.data.values || [])[0]?.[0];

if (atual && atual !== ROTULO) {
  throw new Error(
    `A aba "${ABA}" já tem algo na coluna ${coluna} da linha ${HEADER_ROW}, mas não é ` +
    `"${ROTULO}" (é "${atual}"). Confira antes de rodar de novo.`,
  );
}
console.log(`Rótulo "${ROTULO}"${atual === ROTULO ? ' já existe' : ' será criado'} na coluna ${coluna}.`);

if (!APLICAR) {
  console.log('(dry-run — nada foi alterado. Rode com --aplicar pra valer.)');
  process.exit(0);
}

if (atual !== ROTULO) {
  await sheets.spreadsheets.values.update({
    spreadsheetId, range: `'${ABA}'!${coluna}${HEADER_ROW}`, valueInputOption: 'RAW',
    requestBody: { values: [[ROTULO]] },
  });
}

console.log('Pronto. Rótulo gravado.');
