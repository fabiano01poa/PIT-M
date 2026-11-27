/**
 * Migração da conciliação do retorno da rota. Faz as duas coisas que o banco
 * precisa ganhar, porque são uma feature só:
 *
 * 1. Cria a aba `retorno_rota` (1 linha por ponto do relatório da
 *    transportadora), seguindo a convenção do banco: linha 1 = nome,
 *    linha 2 = descrição, linha 3 vazia, linha 4 = cabeçalho, linha 5+ = dados.
 * 2. Acrescenta os 4 rótulos novos no fim do cabeçalho de `acionamentos`
 *    (`retorno_status`, `retorno_ocorrencia`, `retorno_observacao`,
 *    `retorno_id`) — sem o rótulo na linha 4, `lerAba` monta cada linha pelo
 *    cabeçalho real da planilha e o valor gravado ficaria órfão. Mesmo motivo
 *    dos scripts de `identificado_em` e `timeout_em`.
 *
 * Nada de dado existente é reordenado nem reescrito: só cabeçalho e aba nova.
 *
 * Idempotente: rodar de novo não duplica nada. Aba que já existe é pulada, e
 * rótulo que já está no lugar certo é pulado. Se achar OUTRA coisa escrita na
 * coluna onde o rótulo deveria entrar, para com erro em vez de sobrescrever.
 *
 * Uso:
 *   npx tsx scripts/criar-retorno-rota.ts            # só diz o que faria
 *   npx tsx scripts/criar-retorno-rota.ts --aplicar  # aplica
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config();
import { google } from 'googleapis';
import { COLUNAS, HEADER_ROW } from '../server/schema';

const APLICAR = process.argv.includes('--aplicar');
const ABA_NOVA = 'retorno_rota';
const ABA_ACIONAMENTOS = 'acionamentos';
const NOVOS_ROTULOS = ['retorno_status', 'retorno_ocorrencia', 'retorno_observacao', 'retorno_id'];

const DESCRICAO =
  'O que a transportadora devolveu sobre a rota: 1 linha por PONTO do relatório dela (não por item — '
  + 'um ponto pode ter vários Item IDs em item_ids). NUNCA decide se uma tentativa falhou: quem decide '
  + 'continua sendo a extração do estoque. Isto aqui só explica o porquê do item que já caiu na Auditoria. '
  + 'status_transportadora e ocorrencia ficam crus, como vieram do arquivo dela.';

/** A1 de um índice de coluna, seguro depois da coluna Z (o banco já passa de 26). */
function colunaA1(indice: number): string {
  let n = indice + 1;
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
const spreadsheetId = process.env.SPREADSHEET_ID || '';
if (!spreadsheetId) throw new Error('SPREADSHEET_ID não configurado (.env.local).');

const colunasNovas = COLUNAS[ABA_NOVA];
const colunasAcionamentos = COLUNAS[ABA_ACIONAMENTOS];

// ─────────────────────────────────────────────── 1. aba nova

const meta = await sheets.spreadsheets.get({ spreadsheetId });
const abaExiste = (meta.data.sheets || []).some((s: any) => s.properties?.title === ABA_NOVA);
if (abaExiste) {
  console.log(`1. Aba "${ABA_NOVA}" já existe — pulando.`);
} else {
  console.log(`1. Vai criar a aba "${ABA_NOVA}" com ${colunasNovas.length} colunas, `
    + `cabeçalho na linha ${HEADER_ROW}: ${colunasNovas.join(', ')}`);
}

// ─────────────────────────────────────────────── 2. colunas em acionamentos

const ultimaColuna = colunaA1(colunasAcionamentos.length - 1);
const respHeader = await sheets.spreadsheets.values.get({
  spreadsheetId,
  range: `'${ABA_ACIONAMENTOS}'!A${HEADER_ROW}:${ultimaColuna}${HEADER_ROW}`,
  valueRenderOption: 'FORMATTED_VALUE',
});
const headerAtual = (respHeader.data.values || [])[0] || [];

const aGravar: { coluna: string; rotulo: string }[] = [];
for (const [i, rotulo] of NOVOS_ROTULOS.entries()) {
  const indice = colunasAcionamentos.length - NOVOS_ROTULOS.length + i;
  const coluna = colunaA1(indice);
  const atual = headerAtual[indice];
  if (atual && atual !== rotulo) {
    throw new Error(
      `A aba "${ABA_ACIONAMENTOS}" já tem algo na coluna ${coluna} da linha ${HEADER_ROW}, `
      + `mas não é "${rotulo}" (é "${atual}"). Confira antes de rodar de novo.`,
    );
  }
  if (atual === rotulo) {
    console.log(`2. Rótulo "${rotulo}" já existe na coluna ${coluna} — pulando.`);
  } else {
    console.log(`2. Rótulo "${rotulo}" será criado na coluna ${coluna}.`);
    aGravar.push({ coluna, rotulo });
  }
}

if (!APLICAR) {
  console.log('\n(dry-run — nada foi alterado. Rode com --aplicar pra valer.)');
  process.exit(0);
}

if (!abaExiste) {
  await sheets.spreadsheets.batchUpdate({
    spreadsheetId,
    requestBody: {
      requests: [{
        addSheet: {
          properties: { title: ABA_NOVA, gridProperties: { frozenRowCount: HEADER_ROW } },
        },
      }],
    },
  });
  await sheets.spreadsheets.values.update({
    spreadsheetId,
    range: `'${ABA_NOVA}'!A1:${colunaA1(colunasNovas.length - 1)}${HEADER_ROW}`,
    valueInputOption: 'RAW',
    requestBody: {
      values: [
        [ABA_NOVA, ...colunasNovas.slice(1).map(() => '')],
        [DESCRICAO, ...colunasNovas.slice(1).map(() => '')],
        colunasNovas.map(() => ''),
        colunasNovas,
      ],
    },
  });
  console.log(`Aba "${ABA_NOVA}" criada.`);
}

for (const { coluna, rotulo } of aGravar) {
  await sheets.spreadsheets.values.update({
    spreadsheetId,
    range: `'${ABA_ACIONAMENTOS}'!${coluna}${HEADER_ROW}`,
    valueInputOption: 'RAW',
    requestBody: { values: [[rotulo]] },
  });
}
if (aGravar.length) console.log(`${aGravar.length} rótulo(s) gravado(s) em "${ABA_ACIONAMENTOS}".`);

console.log('Pronto.');
