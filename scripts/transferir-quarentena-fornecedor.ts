/**
 * Reatribui um card de Quarentena de Fornecedor (QRFxxxxxx) pra outro
 * usuário — não existe tela pra isso hoje (o "Transferir para" só existe na
 * criação do card, ver ModalNovoCardFornecedor em QuarentenaFornecedor.tsx),
 * então esse tipo de correção/realocação pontual vai direto na planilha.
 *
 * Só mexe em card ainda NOVO — card FINALIZADO já foi resolvido por quem
 * era responsável, reatribuir não faz sentido e poderia confundir o
 * histórico (ver finalizarCardQuarentenaFornecedor, que também amarra
 * "quem resolveu" ao atribuído).
 *
 * Acha o usuário pelo nome (sem acento/caixa) e recusa se achar mais de 1 ou
 * nenhum — nesse caso é melhor resolver à mão do que arriscar atribuir pro
 * usuário errado.
 *
 * Idempotente: rodar de novo pro mesmo card/usuário não muda nada diferente.
 *
 * Uso:
 *   npx tsx scripts/transferir-quarentena-fornecedor.ts QRF000033 "Fabiano"
 *   (acrescente --aplicar pra valer; sem isso só mostra o antes/depois)
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config();
import { atualizarLinha, lerAba } from '../server/db';
import { ABAS } from '../server/schema';

const semAcento = (s: string) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

const argv = process.argv.slice(2);
const APLICAR = argv.includes('--aplicar');
const [quarentenaFornecedorId, nomeUsuarioAlvo] = argv.filter((a) => !a.startsWith('--'));

if (!quarentenaFornecedorId || !nomeUsuarioAlvo) {
  console.error('Uso: npx tsx scripts/transferir-quarentena-fornecedor.ts QRFxxxxxx "Nome do usuário" [--aplicar]');
  process.exit(1);
}

const cards = await lerAba(ABAS.QUARENTENA_FORNECEDOR, { semCache: true });
const card = cards.find((c) => c.quarentena_fornecedor_id === quarentenaFornecedorId);
if (!card) {
  console.error(`Card ${quarentenaFornecedorId} não encontrado.`);
  process.exit(1);
}
if (card.status !== 'NOVO') {
  console.error(`Card ${quarentenaFornecedorId} já está ${card.status} — só dá pra reatribuir card ainda NOVO.`);
  process.exit(1);
}

const usuarios = await lerAba(ABAS.USUARIOS);
const alvo = semAcento(nomeUsuarioAlvo);
const achados = usuarios.filter((u) => semAcento(u.nome).includes(alvo));
if (!achados.length) {
  console.error(`Nenhum usuário achado parecido com "${nomeUsuarioAlvo}".`);
  process.exit(1);
}
if (achados.length > 1) {
  console.error(`${achados.length} usuários com esse nome — resolva à mão, não vou arriscar atribuir pro errado:`);
  for (const u of achados) console.error(`   ${u.usuario_id} · ${u.nome} · ${u.email} · ${u.perfil}`);
  process.exit(1);
}
const novoUsuario = achados[0];

const atual = usuarios.find((u) => u.usuario_id === card.atribuido_para);
console.log(`Card: ${card.quarentena_fornecedor_id} · item ${card.item_id || '(sem item)'} · nota ${card.numero_nota || '(sem nota)'}`);
console.log(`De: ${card.atribuido_para}${atual ? ` (${atual.nome})` : ''}`);
console.log(`Para: ${novoUsuario.usuario_id} (${novoUsuario.nome})`);

if (!APLICAR) {
  console.log('\n(dry-run — nada foi alterado. Rode com --aplicar pra valer.)');
  process.exit(0);
}

await atualizarLinha(ABAS.QUARENTENA_FORNECEDOR, card.__linha,
  { atribuido_para: novoUsuario.usuario_id, atualizado_em: new Date().toISOString() }, card);
console.log('\nPronto. Card reatribuído.');
