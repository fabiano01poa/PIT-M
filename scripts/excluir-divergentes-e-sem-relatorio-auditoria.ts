/**
 * Pedido direto do usuário (2026-11-17): na Auditoria da rota importada hoje,
 * excluir de uma vez (como se o item nunca tivesse entrado no import) dois
 * grupos específicos da tela (ver GRUPOS/grupoDoItem em TabImportar.tsx):
 *   - "Divergente" (classe CONTRADICAO) cujo status da transportadora é
 *     literalmente "Coletado" — marcou sucesso, mas o item voltou na
 *     extração mesmo assim.
 *   - "Sem relatório da rota" com mais de 1 tentativa — já foi acionado
 *     antes mais de uma vez e nenhum relatório de rota cobre a tentativa.
 *
 * Mesmo efeito de usar o botão "Excluir > Cancelado" item por item na tela
 * (ver excluirItemDaOperacao em service.ts, destino 'CANCELADO': item vira
 * STATUS_ITEM.CANCELADO, não conta como coletado, só some da operação) — só
 * que em lote: 1 leitura de `itens` + 1 escrita em lote, em vez de 69
 * chamadas de API (cada `excluirItemDaOperacao` lê `itens`/`clientes`
 * de novo sozinho; 69x isso estoura a cota de leitura por minuto).
 *
 * Lista de item_id travada no momento em que o usuário pediu (ver conversa) —
 * não recalcula os grupos de novo, confere só se cada um ainda está num
 * status elegível (AGUARDANDO_AUDITORIA ou PENDENTE, mesma regra de
 * excluirItemDaOperacao) antes de cancelar, pra não cancelar algo que already
 * mudou de estado entre o pedido e a execução.
 *
 * Uso:
 *   npx tsx scripts/excluir-divergentes-e-sem-relatorio-auditoria.ts            # só diagnóstico
 *   npx tsx scripts/excluir-divergentes-e-sem-relatorio-auditoria.ts --aplicar  # aplica
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config();
import { atualizarVarias, lerAba } from '../server/db';
import { ABAS, STATUS_ITEM } from '../server/schema';

const APLICAR = process.argv.includes('--aplicar');
const USUARIO = 'SCRIPT';

const DIVERGENTE_COLETADO = `626294 627567 629930 629851 628491 626430 626441 626440 626443 630329
627341 627277 628893 623371 627554 628677 629870 629871 629393 628935
626332 625976 628486 628489 630447 630595 628880 622650 626470 626174
626175 625928 630280 627507 625755 625878 630800 627602 627688`.split(/\s+/).filter(Boolean);

const SEM_RELATORIO_MULTIPLO = `388695 623649 622668 626345 627252 627254 627124 627877 628365 626978
627414 627555 629447 628119 629537 630154 629064 622674 630304 630140
627609 627606 630404 626587 629957 629955 628184 627614 629773 628756`.split(/\s+/).filter(Boolean);

const TODOS = [...DIVERGENTE_COLETADO, ...SEM_RELATORIO_MULTIPLO];

const itens = await lerAba(ABAS.ITENS, { semCache: true });
const porId = new Map(itens.map((i) => [i.item_id, i]));

const elegiveis: typeof itens = [];
const foraDoEscopo: { id: string; motivo: string }[] = [];

for (const id of TODOS) {
  const item = porId.get(id);
  if (!item) { foraDoEscopo.push({ id, motivo: 'item_id não encontrado' }); continue; }
  if (item.status_item !== STATUS_ITEM.AGUARDANDO_AUDITORIA && item.status_item !== STATUS_ITEM.PENDENTE) {
    foraDoEscopo.push({ id, motivo: `já não está mais em auditoria/pendente (status atual: ${item.status_item})` });
    continue;
  }
  elegiveis.push(item);
}

console.log(`Divergente/Coletado: ${DIVERGENTE_COLETADO.length} | Sem relatório + >1 tentativa: ${SEM_RELATORIO_MULTIPLO.length} | Total pedido: ${TODOS.length}`);
console.log(`Elegíveis pra cancelar agora: ${elegiveis.length}`);
if (foraDoEscopo.length) {
  console.log(`Fora do escopo (${foraDoEscopo.length}):`);
  for (const f of foraDoEscopo) console.log(`   ${f.id}: ${f.motivo}`);
}

if (!elegiveis.length) {
  console.log('\nNada pra cancelar.');
  process.exit(0);
}

if (!APLICAR) {
  console.log('\n(dry-run — nada foi alterado. Rode com --aplicar pra valer.)');
  process.exit(0);
}

await atualizarVarias(ABAS.ITENS, elegiveis.map((item) => ({
  linha: item.__linha,
  patch: { status_item: STATUS_ITEM.CANCELADO, atualizado_em: new Date().toISOString(), atualizado_por: USUARIO },
})));
console.log(`\n${elegiveis.length} item(ns) cancelado(s) — fora da rota de hoje, como se não tivessem feito parte do import.`);
