/**
 * Migração pontual: aplica as 2 mudanças de estrutura desta rodada na
 * planilha viva — sem tocar em nenhuma linha de dado já existente:
 *  1) cria a aba "solicitacoes_acesso" (nova, vazia)
 *  2) acrescenta a coluna "modal" no fim do cabeçalho de "devolucoes_fornecedor"
 * Rodar uma vez com: npx tsx scripts/aplicar-schema-novo.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config();
import { google } from 'googleapis';
import { COLUNAS, HEADER_ROW } from '../server/schema';

const SPREADSHEET_ID = process.env.SPREADSHEET_ID || '';
const CLIENT_EMAIL = process.env.GOOGLE_CLIENT_EMAIL || '';
const PRIVATE_KEY = (process.env.GOOGLE_PRIVATE_KEY || '').replace(/\\n/g, '\n');

async function main() {
  if (!SPREADSHEET_ID || !CLIENT_EMAIL || !PRIVATE_KEY) {
    throw new Error('SPREADSHEET_ID / GOOGLE_CLIENT_EMAIL / GOOGLE_PRIVATE_KEY faltando no .env.local');
  }
  const auth = new google.auth.JWT({
    email: CLIENT_EMAIL, key: PRIVATE_KEY, scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });
  const sheets = google.sheets({ version: 'v4', auth });

  const planilha = await sheets.spreadsheets.get({ spreadsheetId: SPREADSHEET_ID });
  const abasExistentes = new Set((planilha.data.sheets || []).map((s) => s.properties?.title));

  // 1) solicitacoes_acesso
  if (abasExistentes.has('solicitacoes_acesso')) {
    console.log('Aba "solicitacoes_acesso" já existe — pulando.');
  } else {
    console.log('Criando aba "solicitacoes_acesso"...');
    await sheets.spreadsheets.batchUpdate({
      spreadsheetId: SPREADSHEET_ID,
      requestBody: { requests: [{ addSheet: { properties: { title: 'solicitacoes_acesso' } } }] },
    });
    const headers = COLUNAS['solicitacoes_acesso'];
    await sheets.spreadsheets.values.update({
      spreadsheetId: SPREADSHEET_ID,
      range: `'solicitacoes_acesso'!A1:A2`,
      valueInputOption: 'RAW',
      requestBody: { values: [
        ['solicitacoes_acesso'],
        ['Fila de pedidos de acesso ao sistema (tela de login). Admin aprova (cria o usuário) ou recusa.'],
      ] },
    });
    await sheets.spreadsheets.values.update({
      spreadsheetId: SPREADSHEET_ID,
      range: `'solicitacoes_acesso'!A${HEADER_ROW}`,
      valueInputOption: 'RAW',
      requestBody: { values: [headers] },
    });
    console.log('  ok.');
  }

  // 2) devolucoes_fornecedor.modal (acrescenta no fim do cabeçalho, sem mexer nas colunas já existentes)
  const headerAtual = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: `'devolucoes_fornecedor'!A${HEADER_ROW}:Z${HEADER_ROW}`,
  });
  const linhaHeader: string[] = (headerAtual.data.values?.[0] || []).map((v) => String(v).replace(/\s*\*\s*$/, '').trim());
  if (linhaHeader.includes('modal')) {
    console.log('Coluna "modal" já existe em "devolucoes_fornecedor" — pulando.');
  } else {
    const proximaColuna = linhaHeader.length; // 0-based -> já é o índice da próxima livre
    const letra = String.fromCharCode(65 + proximaColuna);
    console.log(`Acrescentando coluna "modal" em devolucoes_fornecedor!${letra}${HEADER_ROW}...`);
    await sheets.spreadsheets.values.update({
      spreadsheetId: SPREADSHEET_ID,
      range: `'devolucoes_fornecedor'!${letra}${HEADER_ROW}`,
      valueInputOption: 'RAW',
      requestBody: { values: [['modal']] },
    });
    console.log('  ok.');
  }

  console.log('Concluído.');
}

main().catch((err) => {
  console.error('Falhou:', err?.message || err);
  process.exit(1);
});
