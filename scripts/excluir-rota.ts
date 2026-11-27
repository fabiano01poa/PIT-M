/**
 * Desfaz uma rota salva (lote + paradas + acionamentos) como se "Salvar
 * Rota" nunca tivesse acontecido pra ela — não existe isso na tela hoje
 * (salvarRota em service.ts só cria, nunca desfaz), então rota lançada por
 * engano/data errada precisa ir direto na planilha.
 *
 * O que faz, nessa ordem:
 *   1. Apaga a linha do lote em LOTES.
 *   2. Apaga todas as paradas desse lote_id em PARADAS.
 *   3. Apaga todos os acionamentos desse lote_id em ACIONAMENTOS.
 *   4. Devolve cada item pra PENDENTE (status_item), limpa lote_id_atual e
 *      desconta 1 de qtd_tentativas — exatamente o oposto do que salvarRota
 *      fez quando criou o acionamento.
 *
 * Trava de segurança: só mexe em item que ainda está EM_ROTA com
 * lote_id_atual apontando pra esse lote (ou seja, ninguém confirmou coleta
 * nem fez nada com ele desde que a rota foi salva). Se algum item do lote já
 * andou (confirmado, voltou pra quarentena, etc.), a ferramenta recusa
 * aplicar e lista o que está impedindo — resolver esses à mão, não arriscar
 * desfazer histórico que já aconteceu de verdade.
 *
 * Uso:
 *   npx tsx scripts/excluir-rota.ts LOTE000026
 *   npx tsx scripts/excluir-rota.ts --data 2026-10-10
 *   (acrescente --aplicar pra valer; sem isso só mostra o que seria feito)
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config();
import { atualizarVarias, excluirLinha, lerAba } from '../server/db';
import { ABAS, STATUS_ITEM } from '../server/schema';

const argv = process.argv.slice(2);
const APLICAR = argv.includes('--aplicar');
const flagData = argv.indexOf('--data');
const dataAlvo = flagData >= 0 ? argv[flagData + 1] : undefined;
const loteIdArg = argv.find((a) => !a.startsWith('--') && a !== dataAlvo);

if (!loteIdArg && !dataAlvo) {
  console.error('Uso: npx tsx scripts/excluir-rota.ts LOTExxxxxx  ou  --data AAAA-MM-DD  [--aplicar]');
  process.exit(1);
}

const lotes = await lerAba(ABAS.LOTES, { semCache: true });
let lote;
if (loteIdArg) {
  lote = lotes.find((l) => l.lote_id === loteIdArg);
  if (!lote) { console.error(`Lote ${loteIdArg} não encontrado.`); process.exit(1); }
} else {
  const candidatos = lotes.filter((l) => String(l.data_rota).slice(0, 10) === dataAlvo);
  if (!candidatos.length) { console.error(`Nenhum lote com data_rota = ${dataAlvo}.`); process.exit(1); }
  if (candidatos.length > 1) {
    console.error(`${candidatos.length} lotes com data_rota = ${dataAlvo} — rode de novo passando o lote_id direto:`);
    for (const l of candidatos) console.error(`   ${l.lote_id} · ${l.tipo_rota} · ${l.praca} · ${l.provedor} · criado ${l.criado_em}`);
    process.exit(1);
  }
  lote = candidatos[0];
}

console.log(`Lote: ${lote.lote_id} · ${lote.tipo_rota} · praça ${lote.praca} · provedor ${lote.provedor} · data_rota ${lote.data_rota} · criado em ${lote.criado_em}`);

const paradas = (await lerAba(ABAS.PARADAS, { semCache: true })).filter((p) => p.lote_id === lote.lote_id);
const acionamentos = (await lerAba(ABAS.ACIONAMENTOS, { semCache: true })).filter((a) => a.lote_id === lote.lote_id);
console.log(`${paradas.length} parada(s), ${acionamentos.length} acionamento(s) serão apagados.`);

const itens = await lerAba(ABAS.ITENS, { semCache: true });
const itensPorId = new Map(itens.map((i) => [i.item_id, i]));

const seguros: { item: typeof itens[number]; tentativaAnterior: number }[] = [];
const bloqueados: string[] = [];
for (const a of acionamentos) {
  const item = itensPorId.get(a.item_id);
  if (!item) { bloqueados.push(`${a.item_id}: item não existe mais em ITENS`); continue; }
  if (item.status_item !== STATUS_ITEM.EM_ROTA || item.lote_id_atual !== lote.lote_id) {
    bloqueados.push(`${a.item_id}: status_item=${item.status_item} lote_id_atual=${item.lote_id_atual} (já saiu desse lote)`);
    continue;
  }
  seguros.push({ item, tentativaAnterior: Math.max(0, Number(item.qtd_tentativas || 0) - 1) });
}

console.log(`${seguros.length} item(ns) voltam pra PENDENTE.`);
if (bloqueados.length) {
  console.log(`\n${bloqueados.length} item(ns) NÃO serão tocados (já saíram do estado "só acionado") — resolva à mão:`);
  for (const b of bloqueados) console.log(`   ${b}`);
  console.log('\nRecusando aplicar enquanto houver item bloqueado. Rode sem --aplicar pra só conferir, ou resolva os itens acima antes.');
  process.exit(1);
}

if (!APLICAR) {
  console.log('\n(dry-run — nada foi alterado. Rode com --aplicar pra valer.)');
  process.exit(0);
}

// Ordem importa no Postgres: acionamentos referenciam paradas (FK), então saem primeiro.
for (const a of acionamentos) await excluirLinha(ABAS.ACIONAMENTOS, a.__linha);
for (const p of paradas) await excluirLinha(ABAS.PARADAS, p.__linha);
await excluirLinha(ABAS.LOTES, lote.__linha);

if (seguros.length) {
  await atualizarVarias(ABAS.ITENS, seguros.map(({ item, tentativaAnterior }) => ({
    linha: item.__linha,
    patch: { status_item: STATUS_ITEM.PENDENTE, lote_id_atual: '', qtd_tentativas: tentativaAnterior, atualizado_em: new Date().toISOString() },
  })));
}

console.log('\nPronto. Rota desfeita.');
