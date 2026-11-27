/**
 * Apaga de vez um ou mais cards Mecanilog (e as chegadas deles, se for
 * Interior Log) — pra limpar registro de teste feito durante o
 * desenvolvimento da feature.
 *
 * Idempotente: rodar de novo depois de aplicar não acha mais nada e não faz
 * nada. As linhas são removidas de baixo pra cima (maior __linha primeiro),
 * senão apagar uma linha desloca o número das que vêm depois dela na mesma aba.
 *
 * Uso:
 *   npx tsx scripts/excluir-mecanilog-teste.ts MLG000001 MLG000002              # só diz o que faria
 *   npx tsx scripts/excluir-mecanilog-teste.ts MLG000001 MLG000002 --aplicar    # apaga
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config();
import { excluirLinha, lerAba, type Linha } from '../server/db';
import { ABAS } from '../server/schema';

const APLICAR = process.argv.includes('--aplicar');
const idsAlvo = process.argv.slice(2).filter((a) => !a.startsWith('--')).map((s) => s.trim().toUpperCase());
if (!idsAlvo.length) {
  console.error('Informe 1 ou mais mecanilog_id. Ex.: npx tsx scripts/excluir-mecanilog-teste.ts MLG000001 MLG000002');
  process.exit(1);
}

const [cards, chegadas] = await Promise.all([
  lerAba(ABAS.MECANILOG, { semCache: true }),
  lerAba(ABAS.MECANILOG_CHEGADAS, { semCache: true }),
]);

const cardsAlvo = cards.filter((c) => idsAlvo.includes(String(c.mecanilog_id).toUpperCase()));
const idsEncontrados = new Set(cardsAlvo.map((c) => String(c.mecanilog_id).toUpperCase()));
for (const id of idsAlvo) if (!idsEncontrados.has(id)) console.log(`${id}: não encontrado (ignorando)`);

const chegadasAlvo = chegadas.filter((c) => idsEncontrados.has(String(c.mecanilog_id).toUpperCase()));

const plano: { aba: string; linhas: Linha[]; rotulo: (l: Linha) => string }[] = [
  { aba: ABAS.MECANILOG_CHEGADAS, linhas: chegadasAlvo, rotulo: (l) => `${l.chegada_id} · de ${l.mecanilog_id} · motorista ${l.nome_motorista || '-'}` },
  { aba: ABAS.MECANILOG, linhas: cardsAlvo, rotulo: (l) => `${l.mecanilog_id} · ${l.tipo} · pedido ${l.pedido} · ${l.status}` },
];

console.log(`Alvo: ${idsAlvo.join(', ')}\n`);
let total = 0;
for (const { aba, linhas, rotulo } of plano) {
  if (!linhas.length) { console.log(`${aba}: nada`); continue; }
  total += linhas.length;
  console.log(`${aba}: ${linhas.length} linha(s)`);
  for (const l of linhas) console.log(`   linha ${l.__linha} — ${rotulo(l)}`);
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
