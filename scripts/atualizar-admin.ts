/**
 * Migração pontual: troca o e-mail do admin inicial (criado automaticamente
 * na primeira subida) pro e-mail real do administrador, mantendo a senha.
 * Rodar uma vez com: npx tsx scripts/atualizar-admin.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config();
import bcrypt from 'bcryptjs';
import { atualizarLinha, lerAba } from '../server/db';
import { ABAS, PERFIL } from '../server/schema';

const NOVO_EMAIL = 'lucas.pereira@mecanizou.com';
const NOVA_SENHA = 'Mudar@123';

async function main() {
  const usuarios = await lerAba(ABAS.USUARIOS, { semCache: true });
  if (!usuarios.length) {
    console.log('Aba usuarios está vazia — nada para atualizar (o admin será criado no próximo `npm run dev`).');
    return;
  }

  const jaEstaCerto = usuarios.find((u) => u.email.toLowerCase() === NOVO_EMAIL);
  if (jaEstaCerto) {
    console.log(`Já existe usuário com ${NOVO_EMAIL} — nada para fazer.`);
    return;
  }

  const admin = usuarios.find((u) => u.perfil?.toUpperCase() === PERFIL.ADMIN) || usuarios[0];
  console.log(`Atualizando usuário "${admin.email}" (linha ${admin.__linha}) para ${NOVO_EMAIL}...`);

  await atualizarLinha(ABAS.USUARIOS, admin.__linha, {
    email: NOVO_EMAIL,
    senha_hash: await bcrypt.hash(NOVA_SENHA, 12),
    perfil: PERFIL.ADMIN,
    precisa_redefinir_senha: 'NAO',
    atualizado_em: new Date().toISOString(),
  }, admin);

  console.log('Pronto. Login: ' + NOVO_EMAIL + ' / ' + NOVA_SENHA);
}

main().catch((err) => {
  console.error('Falhou:', err?.message || err);
  process.exit(1);
});
