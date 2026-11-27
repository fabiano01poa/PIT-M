/**
 * Corrige modal de peça que deve ser sempre CARRO (disco de freio, cubo de roda, bandeja...):
 *  1) exceção errada "disco de freio dianteiro ventilado sem cubo" = MOTO -> CARRO
 *  2) itens AINDA NÃO coletados (AGUARDANDO_IMPORT/AUDITORIA, PENDENTE, LEMBRETE_LALAMOVE)
 *     com modal MOTO que a regra atual (classificarModal + exceções) manda pra CARRO.
 * Itens EM_ROTA/COLETADO etc. não são tocados (já acionados/históricos) — só listados.
 * Idempotente. Simulação (padrão):  npx tsx scripts/corrigir-modal-carro.ts
 * Aplicar:                          npx tsx scripts/corrigir-modal-carro.ts --aplicar
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config();
import postgresModulo from 'postgres';
import { classificarModal, chaveExcecaoModal } from '../server/regras';

const postgres: typeof postgresModulo =
  typeof postgresModulo === 'function' ? postgresModulo : (postgresModulo as any).default;

const aplicar = process.argv.includes('--aplicar');
const CHAVE_EXCECAO_ERRADA = chaveExcecaoModal('Disco De Freio Dianteiro Ventilado Sem Cubo');
const AINDA_NAO_COLETADOS = ['AGUARDANDO_IMPORT', 'AGUARDANDO_AUDITORIA', 'PENDENTE', 'LEMBRETE_LALAMOVE'];

async function main() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL não configurada.');
  const sql = postgres(process.env.DATABASE_URL, { ssl: 'require', max: 1, connect_timeout: 15 });
  try {
    const [exc] = await sql`select modal from modal_excecoes where peca_chave = ${CHAVE_EXCECAO_ERRADA}`;
    const excecaoErrada = exc && String(exc.modal).toUpperCase() !== 'CARRO';
    console.log(`Exceção "${CHAVE_EXCECAO_ERRADA}": ${exc ? exc.modal : 'não existe'}${excecaoErrada ? ' -> será CARRO' : ' (ok)'}`);
    if (aplicar && excecaoErrada) {
      await sql`update modal_excecoes set modal = 'CARRO', definido_em = now() where peca_chave = ${CHAVE_EXCECAO_ERRADA}`;
      console.log('  exceção corrigida.');
    }

    const excecoes = new Map<string, 'CARRO' | 'MOTO'>(
      (await sql`select peca_chave, modal from modal_excecoes`).map((r) => [r.peca_chave, String(r.modal).toUpperCase() as 'CARRO' | 'MOTO']));
    excecoes.set(CHAVE_EXCECAO_ERRADA, 'CARRO'); // vale já na simulação, antes de gravar
    const itens = await sql`select item_id, peca, status_item from itens where modal = 'MOTO'`;

    const alvos = itens.filter((i) => classificarModal(i.peca, excecoes) === 'CARRO');
    const corrigir = alvos.filter((i) => AINDA_NAO_COLETADOS.includes(i.status_item));
    const jaAcionados = alvos.filter((i) => !AINDA_NAO_COLETADOS.includes(i.status_item));

    console.log(`\nItens MOTO que a regra manda pra CARRO: ${alvos.length}`);
    console.log(`  ainda não coletados (${aplicar ? 'corrigindo' : 'seriam corrigidos'}): ${corrigir.length}`);
    for (const i of corrigir) console.log(`    ${i.item_id} [${i.status_item}] ${i.peca}`);
    console.log(`  já acionados/históricos (NÃO tocados): ${jaAcionados.length}`);
    for (const i of jaAcionados) console.log(`    ${i.item_id} [${i.status_item}] ${i.peca}`);

    if (aplicar && corrigir.length) {
      await sql`update itens set modal = 'CARRO', atualizado_em = now()
        where item_id in ${sql(corrigir.map((i) => i.item_id))} and modal = 'MOTO'`;
      console.log(`\n${corrigir.length} item(ns) atualizado(s) para CARRO.`);
    }
    if (!aplicar) console.log('\nSimulação — nada foi gravado. Rode com --aplicar.');
  } finally {
    await sql.end();
  }
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
