/**
 * Migração pontual: renomeia o motivo de quarentena "Item devolvido incorreto"
 * para "Devolvido com Solicitação Negada" nos cards que já usam o texto antigo.
 * O motivo pronto já foi renomeado em server/schema.ts e no formulário — isso
 * só arruma os cards que já existiam antes da troca, pra não sobrar motivo
 * "fantasma" fora da lista nova (quebraria o agrupamento "Quarentena por
 * motivo" do Dashboard, que agrupa pelo texto literal).
 *
 * Idempotente: só atualiza linhas que ainda têm o texto antigo.
 *
 * Uso:
 *   npx tsx scripts/renomear-motivo-devolvido-incorreto.ts            # só diz o que faria
 *   npx tsx scripts/renomear-motivo-devolvido-incorreto.ts --aplicar  # aplica
 */
import { lerAba, atualizarLinha } from '../server/db';
import { ABAS } from '../server/schema';

const APLICAR = process.argv.includes('--aplicar');
const ANTIGO = 'Item devolvido incorreto';
const NOVO = 'Devolvido com Solicitação Negada';

async function main() {
  const linhas = await lerAba(ABAS.QUARENTENA, { semCache: true });
  const alvo = linhas.filter((l) => l.motivo_principal === ANTIGO);

  console.log(`${alvo.length} card(s) com motivo "${ANTIGO}".`);
  for (const l of alvo) console.log(`- ${l.quarentena_id} (${l.cliente_nome || 'sem cliente'})`);

  if (!alvo.length) {
    console.log('Nada pra fazer.');
    return;
  }

  if (!APLICAR) {
    console.log(`(dry-run — nada foi alterado. Rode com --aplicar pra renomear pra "${NOVO}".)`);
    return;
  }

  for (const l of alvo) {
    await atualizarLinha(ABAS.QUARENTENA, l.__linha, { motivo_principal: NOVO }, l);
    console.log(`Renomeado: ${l.quarentena_id}`);
  }
  console.log('Pronto.');
}

main().catch((e) => { console.error(e); process.exit(1); });
