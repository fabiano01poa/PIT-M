/**
 * Remove do Supabase as FKs que barram o card avulso da Quarentena:
 *  - quarentena.item_id -> itens        (card avulso nasce com ID que não está em `itens`)
 *  - estoque_generico.item_id -> itens  (genérico aberto a partir desse card herda o mesmo ID)
 * Mesma correção já aplicada em scripts/sql/supabase-schema.sql. Idempotente.
 *
 * Simulação (padrão):  npx tsx scripts/remover-fks-card-avulso.ts
 * Aplicar:             npx tsx scripts/remover-fks-card-avulso.ts --aplicar
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config();
import postgresModulo from 'postgres';

const postgres: typeof postgresModulo =
  typeof postgresModulo === 'function' ? postgresModulo : (postgresModulo as any).default;

const aplicar = process.argv.includes('--aplicar');
const ALVOS: [string, string][] = [
  ['quarentena', 'quarentena_item_id_fkey'],
  ['estoque_generico', 'estoque_generico_item_id_fkey'],
];

async function main() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL não configurada.');
  const sql = postgres(process.env.DATABASE_URL, { ssl: 'require', max: 1, connect_timeout: 15 });
  try {
    for (const [tabela, nome] of ALVOS) {
      const [existe] = await sql`
        select 1 from pg_constraint where conname = ${nome} and conrelid = ${tabela}::regclass`;
      if (!existe) { console.log(`${tabela}.${nome}: já não existe, nada a fazer.`); continue; }
      if (!aplicar) { console.log(`${tabela}.${nome}: existe — seria removida (rode com --aplicar).`); continue; }
      await sql.unsafe(`alter table ${tabela} drop constraint if exists ${nome}`);
      console.log(`${tabela}.${nome}: removida.`);
    }
  } finally {
    await sql.end();
  }
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
