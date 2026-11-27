/**
 * Migração pontual: troca a senha do admin e o nome de exibição (estava
 * "Administrador", pediu pra ficar "Lucas Pereira").
 * Rodar uma vez com: npx tsx scripts/atualizar-senha-nome-admin.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config();
import bcrypt from 'bcryptjs';
import { atualizarLinha, lerAba } from '../server/db';
import { ABAS } from '../server/schema';

const EMAIL_ALVO = 'lucas.pereira@mecanizou.com';
const NOVO_NOME = 'Lucas Pereira';
const NOVA_SENHA = 'Silva2002#';

async function main() {
  const usuarios = await lerAba(ABAS.USUARIOS, { semCache: true });
  const usuario = usuarios.find((u) => u.email.toLowerCase() === EMAIL_ALVO);
  if (!usuario) {
    console.log(`Não achei usuário com e-mail ${EMAIL_ALVO} — nada pra fazer.`);
    return;
  }

  console.log(`Atualizando usuário "${usuario.email}" (linha ${usuario.__linha}): nome -> "${NOVO_NOME}", senha nova.`);

  await atualizarLinha(ABAS.USUARIOS, usuario.__linha, {
    nome: NOVO_NOME,
    senha_hash: await bcrypt.hash(NOVA_SENHA, 12),
    precisa_redefinir_senha: 'NAO',
    atualizado_em: new Date().toISOString(),
  }, usuario);

  console.log('Pronto. Login: ' + EMAIL_ALVO + ' / ' + NOVA_SENHA);
}

main().catch((err) => {
  console.error('Falhou:', err?.message || err);
  process.exit(1);
});
