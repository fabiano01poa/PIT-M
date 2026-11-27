/**
 * Migração pontual: acrescenta o rótulo "identificado_em" na linha de
 * cabeçalho da aba `quarentena` — a coluna já é escrita pelo código há tempo
 * (server/schema.ts já lista "identificado_em" como última coluna, e
 * criarCardQuarentena grava o valor nela), mas o cabeçalho da linha 4 nunca
 * ganhou o rótulo correspondente. `lerAba` monta cada linha lendo o
 * cabeçalho real da planilha (não a lista do schema.ts) — sem o rótulo, o
 * valor gravado na coluna Q fica órfão: existe na célula, mas nenhuma
 * leitura nunca soube o nome dele, então "Identificado em" nunca aparecia
 * na tela pra ninguém, mesmo em quem preencheu certinho ao abrir o card.
 *
 * Idempotente: roda de novo sem duplicar nada — só escreve se a coluna Q
 * ainda não tiver esse rótulo.
 *
 * Uso:
 *   npx tsx scripts/adicionar-coluna-identificado-em-quarentena.ts            # só diz o que faria
 *   npx tsx scripts/adicionar-coluna-identificado-em-quarentena.ts --aplicar  # aplica
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config();
import { google } from 'googleapis';
import { COLUNAS, HEADER_ROW } from '../server/schema';

const APLICAR = process.argv.includes('--aplicar');
const ABA = 'quarentena';
const COLUNAS_CERTAS = COLUNAS[ABA]; // já inclui "identificado_em" no fim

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

const ultimoIndice = COLUNAS_CERTAS.length - 1;
const colunaNova = colunaA1(ultimoIndice);

const respHeader = await sheets.spreadsheets.values.get({
  spreadsheetId, range: `'${ABA}'!A${HEADER_ROW}:${colunaNova}${HEADER_ROW}`, valueRenderOption: 'FORMATTED_VALUE',
});
const headerAtual = (respHeader.data.values || [])[0] || [];
const jaTemColuna = headerAtual[ultimoIndice] === 'identificado_em';

if (!jaTemColuna && headerAtual[ultimoIndice]) {
  throw new Error(
    `A aba "${ABA}" já tem algo na coluna ${colunaNova} da linha ${HEADER_ROW}, mas não é ` +
    `"identificado_em" (é "${headerAtual[ultimoIndice]}"). Confira antes de rodar de novo.`,
  );
}

// Dado da coluna Q pode já existir em linhas antigas (quem preencheu "Identificado
// em" antes desse conserto) — só nunca apareceu porque não tinha rótulo. Lê a
// coluna toda (dados, não cabeçalho) pra avisar quantas linhas têm valor ali.
const respDados = await sheets.spreadsheets.values.get({
  spreadsheetId, range: `'${ABA}'!${colunaNova}${HEADER_ROW + 1}:${colunaNova}`, valueRenderOption: 'FORMATTED_VALUE',
});
const comValor = (respDados.data.values || []).filter((linha) => String(linha[0] || '').trim()).length;

console.log(`Rótulo "identificado_em"${jaTemColuna ? ' já existe' : ' será criado'} na coluna ${colunaNova}.`);
console.log(`${comValor} linha(s) já têm valor gravado nessa coluna (ficavam invisíveis até agora, voltam a aparecer sozinhas).`);
if (!APLICAR) {
  console.log('(dry-run — nada foi alterado. Rode com --aplicar pra valer.)');
  process.exit(0);
}

if (!jaTemColuna) {
  await sheets.spreadsheets.values.update({
    spreadsheetId, range: `'${ABA}'!${colunaNova}${HEADER_ROW}`, valueInputOption: 'RAW',
    requestBody: { values: [['identificado_em']] },
  });
}

console.log('Pronto. Rótulo gravado.');
