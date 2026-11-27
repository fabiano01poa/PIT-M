/**
 * Corrige a data_rota de 1 lote já salvo — usado quando a "Data da operação"
 * escolhida ao salvar a rota não bateu com o dia em que o transportador
 * efetivamente rodou a rota (ver TabRotaDoDia.tsx), o que puxa o pagamento
 * desse lote pro mês errado no Dashboard > Pagamentos (calcularPagamentosPorMes
 * agrupa por data_rota). Idempotente: rodar de novo com a mesma data não
 * muda nada diferente.
 *
 * Uso:
 *   npx tsx scripts/corrigir-data-rota-lote.ts LOTE000021 --data 2026-10-01
 *   (acrescente --aplicar pra valer; sem isso só mostra o antes/depois)
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config();
import { atualizarLinha, lerAba } from '../server/db';
import { ABAS } from '../server/schema';

const argv = process.argv.slice(2);
const APLICAR = argv.includes('--aplicar');
const loteId = argv.find((a) => !a.startsWith('--'));

function flag(nome: string): string | undefined {
  const i = argv.indexOf(`--${nome}`);
  return i >= 0 ? argv[i + 1] : undefined;
}

const novaData = flag('data');
if (!loteId || !novaData || !/^\d{4}-\d{2}-\d{2}$/.test(novaData)) {
  console.error('Uso: npx tsx scripts/corrigir-data-rota-lote.ts LOTE000021 --data 2026-10-01 [--aplicar]');
  process.exit(1);
}

const lotes = await lerAba(ABAS.LOTES);
const lote = lotes.find((l) => l.lote_id === loteId);
if (!lote) { console.error(`Lote ${loteId} não encontrado.`); process.exit(1); }

console.log(`Lote: ${lote.lote_id} · provedor ${lote.provedor} · praça ${lote.praca} · status ${lote.status_lote}`);
console.log(`Antes:  data_rota = ${lote.data_rota}`);
console.log(`Depois: data_rota = ${novaData}`);
console.log(`(data_roteirizacao não muda: continua ${lote.data_roteirizacao || '(vazio)'})`);

if (lote.data_rota === novaData) {
  console.log('\nJá está com essa data — nada a fazer.');
  process.exit(0);
}

if (!APLICAR) {
  console.log('\n(dry-run — nada foi alterado. Rode com --aplicar pra valer.)');
  process.exit(0);
}

await atualizarLinha(ABAS.LOTES, lote.__linha, { data_rota: novaData }, lote);
console.log('\nPronto. data_rota corrigida.');
