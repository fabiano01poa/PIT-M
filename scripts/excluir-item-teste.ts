/**
 * Apaga de vez todo o rastro de um Item ID que entrou só pra teste.
 *
 * Por que existe: "Cancelar o import" não apaga nada, só marca o item como
 * CANCELADO. Um ID inventado num teste fica na planilha pra sempre, e se a
 * rota chegou a ser salva ele ainda deixa lote, parada e acionamento — ou
 * seja, uma rota fantasma com valor de corrida aparecendo no Dashboard.
 *
 * O que ele NUNCA faz, de propósito:
 * - não encosta em cliente (é cadastro reaproveitado por outros itens);
 * - não apaga parada que tenha outro Item ID junto — nesse caso ele avisa e
 *   para, porque remover a parada levaria itens de verdade com ela;
 * - não apaga lote que ainda tenha parada sobrando depois da limpeza.
 *
 * Idempotente: rodar de novo depois de aplicar não acha mais nada e não faz
 * nada. As linhas de cada aba são removidas de baixo pra cima, senão a
 * primeira exclusão desloca o número das seguintes.
 *
 * Uso:
 *   npx tsx scripts/excluir-item-teste.ts 123456              # só diz o que faria
 *   npx tsx scripts/excluir-item-teste.ts 123456 --aplicar    # apaga
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config();
import { excluirLinha, lerAba, type Linha } from '../server/db';
import { ABAS } from '../server/schema';

const APLICAR = process.argv.includes('--aplicar');
const itemId = process.argv.slice(2).find((a) => !a.startsWith('--'));
if (!itemId) {
  console.error('Informe o Item ID. Ex.: npx tsx scripts/excluir-item-teste.ts 123456');
  process.exit(1);
}

const [itens, entrada, acionamentos, paradas, lotes] = await Promise.all([
  lerAba(ABAS.ITENS, { semCache: true }),
  lerAba(ABAS.ENTRADA_ROTA, { semCache: true }),
  lerAba(ABAS.ACIONAMENTOS, { semCache: true }),
  lerAba(ABAS.PARADAS, { semCache: true }),
  lerAba(ABAS.LOTES, { semCache: true }),
]);

const ids = (bruto: unknown) => String(bruto ?? '').split(/[^0-9]+/).filter(Boolean);

const itensAlvo = itens.filter((i) => String(i.item_id) === itemId);
const entradaAlvo = entrada.filter((l) => String(l['Item ID']).trim() === itemId);
const acionamentosAlvo = acionamentos.filter((a) => String(a.item_id) === itemId);

// Parada só sai se for exclusivamente deste item. Compartilhada, ela fica.
const paradasDoItem = paradas.filter((p) => ids(p.item_ids).includes(itemId));
const paradasAlvo = paradasDoItem.filter((p) => ids(p.item_ids).length === 1);
const paradasCompartilhadas = paradasDoItem.filter((p) => ids(p.item_ids).length > 1);

// Lote só sai se ficar sem nenhuma parada depois da limpeza.
const lotesTocados = new Set([
  ...paradasDoItem.map((p) => String(p.lote_id)),
  ...acionamentosAlvo.map((a) => String(a.lote_id)),
].filter(Boolean));
const lotesAlvo = lotes.filter((l) => {
  if (!lotesTocados.has(String(l.lote_id))) return false;
  const restantes = paradas.filter((p) =>
    String(p.lote_id) === String(l.lote_id) && !paradasAlvo.some((x) => x.__linha === p.__linha));
  return restantes.length === 0;
});

const plano: { aba: string; linhas: Linha[]; rotulo: (l: Linha) => string }[] = [
  { aba: ABAS.ITENS, linhas: itensAlvo, rotulo: (l) => `item ${l.item_id} · ${l.status_item} · lote ${l.lote_id_atual || '-'}` },
  { aba: ABAS.ACIONAMENTOS, linhas: acionamentosAlvo, rotulo: (l) => `${l.acionamento_id} · lote ${l.lote_id}` },
  { aba: ABAS.PARADAS, linhas: paradasAlvo, rotulo: (l) => `${l.parada_id} · lote ${l.lote_id} · R$ ${l.valor_corrida_total || 0}` },
  { aba: ABAS.LOTES, linhas: lotesAlvo, rotulo: (l) => `${l.lote_id} · ${l.data_rota} · ${l.praca}` },
  { aba: ABAS.ENTRADA_ROTA, linhas: entradaAlvo, rotulo: (l) => `linha colada · ${l['Oficina'] || ''}` },
];

console.log(`Item ID alvo: ${itemId}\n`);
let total = 0;
for (const { aba, linhas, rotulo } of plano) {
  if (!linhas.length) { console.log(`${aba}: nada`); continue; }
  total += linhas.length;
  console.log(`${aba}: ${linhas.length} linha(s)`);
  for (const l of linhas) console.log(`   linha ${l.__linha} — ${rotulo(l)}`);
}

if (paradasCompartilhadas.length) {
  console.log('\nPARADA COMPARTILHADA — não vou apagar, tem outro Item ID junto:');
  for (const p of paradasCompartilhadas) console.log(`   ${p.parada_id}: item_ids=${p.item_ids}`);
  console.log('   Resolva à mão antes, senão item de verdade some junto.');
  process.exit(1);
}

if (!total) {
  console.log('\nNada a apagar. (Se você já rodou com --aplicar, é esse o resultado esperado.)');
  process.exit(0);
}

if (!APLICAR) {
  console.log(`\n${total} linha(s) no total. (dry-run — nada foi apagado. Rode com --aplicar pra valer.)`);
  process.exit(0);
}

for (const { aba, linhas } of plano) {
  for (const l of linhas) {
    await excluirLinha(aba, l.__linha);
    console.log(`apagado: ${aba} linha ${l.__linha}`);
  }
}
console.log(`\nPronto. ${total} linha(s) removida(s).`);
