/**
 * Corrige o endereço de coleta de 1 item já importado — mesmo espírito de
 * atualizar-endereco-cliente.ts, mas pro endereço que ficou gravado NO ITEM
 * (endereco_coleta, capturado no import daquele pedido), que não se atualiza
 * sozinho quando o cadastro do cliente é corrigido depois. Um cliente pode
 * ter vários itens com endereco_coleta diferentes entre si (histórico de
 * cada pedido) — por isso corrige por item_id, não por nome de cliente.
 *
 * Se --endereco for passado e o item tiver um Lembrete Lalamove ainda ABERTO
 * (ver LEMBRETES_LALAMOVE em schema.ts), também corrige o endereço gravado
 * lá — é uma cópia própria, tirada no momento em que o lembrete foi aberto,
 * não uma referência ao item. Corrigir só o item deixaria o card de
 * Operação > Lembretes (e o acionamento Lalamove que parte dele) ainda
 * apontando pro endereço velho.
 *
 * Idempotente: rodar de novo com os mesmos valores não muda nada diferente.
 *
 * Uso:
 *   npx tsx scripts/atualizar-endereco-item.ts 571240 \
 *     --endereco "Avenida Mariana de Sousa Guerra, 890 - Jardim Vila Carrão - São Paulo/SP - CEP 08340-220"
 *   (acrescente --aplicar pra valer; sem isso só mostra o antes/depois)
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config();
import { editarEnderecoItem } from '../server/service';
import { atualizarLinha, lerAba } from '../server/db';
import { ABAS, STATUS_LEMBRETE } from '../server/schema';

const argv = process.argv.slice(2);
const APLICAR = argv.includes('--aplicar');
const itemId = argv.find((a) => !a.startsWith('--'));
if (!itemId) {
  console.error('Informe o Item ID. Ex.: npx tsx scripts/atualizar-endereco-item.ts 571240 --endereco "..." ');
  process.exit(1);
}

function flag(nome: string): string | undefined {
  const i = argv.indexOf(`--${nome}`);
  return i >= 0 ? argv[i + 1] : undefined;
}

const campos: Record<string, string> = {};
for (const campo of ['endereco', 'bairro', 'cidade', 'uf', 'cep']) {
  const v = flag(campo);
  if (v !== undefined) campos[campo] = v;
}
if (!Object.keys(campos).length) {
  console.error('Informe pelo menos um campo: --endereco --bairro --cidade --uf --cep');
  process.exit(1);
}

const itens = await lerAba(ABAS.ITENS);
const item = itens.find((i) => i.item_id === itemId);
if (!item) { console.error(`Item ${itemId} não encontrado.`); process.exit(1); }

console.log(`Item: ${item.item_id} · cliente_id ${item.cliente_id} · status ${item.status_item}\n`);
console.log('Antes:');
console.log(`   endereco_coleta: ${item.endereco_coleta || '(vazio)'}`);
for (const campo of ['bairro', 'cidade', 'uf', 'cep']) {
  if (campos[campo] !== undefined) console.log(`   ${campo}: ${item[campo] || '(vazio)'}`);
}
console.log('Depois:');
if (campos.endereco !== undefined) console.log(`   endereco_coleta: ${campos.endereco}`);
for (const campo of ['bairro', 'cidade', 'uf', 'cep']) {
  if (campos[campo] !== undefined) console.log(`   ${campo}: ${campos[campo]}`);
}

const lembretes = campos.endereco !== undefined
  ? (await lerAba(ABAS.LEMBRETES_LALAMOVE)).filter((l) => l.item_id === itemId && l.status === STATUS_LEMBRETE.ABERTO)
  : [];
if (lembretes.length) {
  console.log(`\n${lembretes.length} lembrete(s) ABERTO(S) desse item também serão corrigidos (cópia própria do endereço):`);
  for (const l of lembretes) {
    console.log(`   ${l.lembrete_id}`);
    console.log(`      antes:  ${l.endereco || '(vazio)'}`);
    console.log(`      depois: ${campos.endereco}`);
  }
}

if (!APLICAR) {
  console.log('\n(dry-run — nada foi alterado. Rode com --aplicar pra valer.)');
  process.exit(0);
}

await editarEnderecoItem(itemId, campos, 'SCRIPT');
for (const l of lembretes) {
  await atualizarLinha(ABAS.LEMBRETES_LALAMOVE, l.__linha, { endereco: campos.endereco }, l);
}
console.log('\nPronto. Endereço do item atualizado.');
