/**
 * Migração pontual: a aba `usuarios` na planilha viva tinha só 8 colunas
 * (sem `precisa_redefinir_senha` e `ultimo_acesso`, que o schema.ts atual
 * espera na posição 7 e 8). Toda escrita feita pelo app grava por POSIÇÃO
 * (10 colunas fixas), então cada `atualizarLinha` nessa aba vinha empurrando
 * dado pra coluna errada: "criado_em" (coluna G real) foi sobrescrita com o
 * valor de precisa_redefinir_senha, "atualizado_em" (H real) ficou em branco,
 * e sobrou lixo nas colunas I-L. Esse script realinha o cabeçalho pras 10
 * colunas certas e reescreve a linha de cada usuário nas posições corretas.
 * Idempotente: se o cabeçalho já tiver 10 colunas na ordem certa, não faz nada.
 * Rodar uma vez com: npx tsx scripts/corrigir-colunas-usuarios.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config();
import bcrypt from 'bcryptjs';
import { google } from 'googleapis';
import { COLUNAS } from '../server/schema';

const COLUNAS_CERTAS = COLUNAS.usuarios; // 10 colunas, na ordem que o app espera
const ULTIMA_COLUNA = 'L'; // cobre o lixo deixado nas colunas além de J

// Ajuste aqui se quiser recuperar uma senha diferente pro usuário abaixo —
// esse é só o caso do login que ficou travado (senha_hash virou texto puro).
const RESTAURAR_SENHA: Record<string, string> = {
  'lucas.pereira@mecanizou.com': 'Silva2002#',
};

function colunaA1(indice: number): string {
  let n = indice + 1, s = '';
  while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); }
  return s;
}

async function main() {
  const auth = new google.auth.JWT({
    email: process.env.GOOGLE_CLIENT_EMAIL,
    key: (process.env.GOOGLE_PRIVATE_KEY || '').replace(/\\n/g, '\n'),
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });
  const sheets = google.sheets({ version: 'v4', auth });
  const spreadsheetId = process.env.SPREADSHEET_ID!;

  const resp = await sheets.spreadsheets.values.get({
    spreadsheetId, range: `'usuarios'!A4:${ULTIMA_COLUNA}50`, valueRenderOption: 'FORMATTED_VALUE',
  });
  const linhas = resp.data.values || [];
  const headerAtual = linhas[0] || [];

  if (JSON.stringify(headerAtual) === JSON.stringify(COLUNAS_CERTAS)) {
    console.log('Cabeçalho já está correto (10 colunas) — nada pra fazer.');
    return;
  }
  console.log('Cabeçalho atual (', headerAtual.length, 'colunas):', headerAtual.join(', '));
  console.log('Realinhando para o schema atual (', COLUNAS_CERTAS.length, 'colunas):', COLUNAS_CERTAS.join(', '));

  // Reconstrói cada linha de usuário lendo pelo cabeçalho ANTIGO (posição real
  // de hoje), depois monta de novo na ordem NOVA — sem inventar dado que não existe.
  const linhasCorrigidas: string[][] = [];
  for (let i = 1; i < linhas.length; i++) {
    const bruta = linhas[i] || [];
    if (!bruta.some((c) => String(c ?? '').trim() !== '')) continue;
    const obj: Record<string, string> = {};
    headerAtual.forEach((col, j) => { if (col) obj[col] = String(bruta[j] ?? ''); });

    const email = (obj.email || '').toLowerCase().trim();
    let senhaHash = obj.senha_hash || '';
    // bcrypt hash sempre começa com $2 — qualquer outra coisa ali é texto puro
    // (editado direto na planilha) e trava o login; recria o hash certo.
    if (!senhaHash.startsWith('$2')) {
      const senhaClara = RESTAURAR_SENHA[email];
      if (!senhaClara) {
        throw new Error(`Usuário ${email || '(sem e-mail)'} está com senha_hash em texto puro e não tem senha de restauração configurada neste script.`);
      }
      senhaHash = await bcrypt.hash(senhaClara, 12);
      console.log(`  ${email}: senha_hash estava em texto puro — recriado o hash.`);
    }

    linhasCorrigidas.push(COLUNAS_CERTAS.map((col) => {
      if (col === 'senha_hash') return senhaHash;
      if (col === 'ativo') return obj.ativo || 'SIM';
      if (col === 'precisa_redefinir_senha') return obj.precisa_redefinir_senha || 'NAO';
      if (col === 'ultimo_acesso') return obj.ultimo_acesso || '';
      if (col === 'atualizado_em') return new Date().toISOString();
      if (col === 'criado_em') {
        // A coluna antiga "criado_em" pode ter sido pisada com um valor de
        // outra coluna (ex. "NAO") pela mesma escrita fora de posição que
        // este script corrige — só reaproveita se for mesmo uma data.
        const valorAntigo = obj.criado_em || '';
        if (/^\d{4}-\d{2}-\d{2}/.test(valorAntigo)) return valorAntigo;
        console.log(`  ${email}: criado_em antigo não parecia uma data ("${valorAntigo}") — usando a data de hoje.`);
        return new Date().toISOString();
      }
      return obj[col] || '';
    }));
  }

  const fim = colunaA1(COLUNAS_CERTAS.length - 1);
  await sheets.spreadsheets.values.update({
    spreadsheetId, range: `'usuarios'!A4:${fim}4`, valueInputOption: 'RAW',
    requestBody: { values: [COLUNAS_CERTAS] },
  });
  await sheets.spreadsheets.values.update({
    spreadsheetId, range: `'usuarios'!A5:${fim}${4 + linhasCorrigidas.length}`, valueInputOption: 'RAW',
    requestBody: { values: linhasCorrigidas },
  });
  // Limpa qualquer lixo que tenha sobrado nas colunas além da 10ª.
  if (colunaA1(COLUNAS_CERTAS.length) <= ULTIMA_COLUNA) {
    await sheets.spreadsheets.values.clear({
      spreadsheetId, range: `'usuarios'!${colunaA1(COLUNAS_CERTAS.length)}4:${ULTIMA_COLUNA}${4 + linhasCorrigidas.length}`,
    });
  }

  console.log(`Pronto. ${linhasCorrigidas.length} usuário(s) realinhado(s) em 10 colunas.`);
}

main().catch((err) => {
  console.error('Falhou:', err?.message || err);
  process.exit(1);
});
