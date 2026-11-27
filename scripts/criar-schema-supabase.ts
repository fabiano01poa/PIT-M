/**
 * Cria o schema Postgres do PIT-M no Supabase (ver scripts/sql/supabase-schema.sql
 * e o plano de migração — server/schema.ts continua sendo a fonte de verdade
 * dos nomes de aba/coluna/enum, este script só traduz isso pra DDL real).
 *
 * Idempotente: se a tabela "clientes" já existir, assume que o schema já foi
 * aplicado e não faz nada (sem tentar re-rodar DDL destrutivo). Pra recriar
 * do zero, dropar manualmente antes — nunca automatizado aqui.
 *
 * Uso:
 *   npx tsx scripts/criar-schema-supabase.ts            # só mostra o que faria
 *   npx tsx scripts/criar-schema-supabase.ts --aplicar   # cria de fato
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config();
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import postgres from 'postgres';
import { PERMISSOES_DISPONIVEIS } from '../server/schema';

const APLICAR = process.argv.includes('--aplicar');
const RECRIAR = process.argv.includes('--recriar');
const DATABASE_URL = process.env.DATABASE_URL || '';
const __dirname = dirname(fileURLToPath(import.meta.url));

async function main() {
  if (!DATABASE_URL) {
    throw new Error('DATABASE_URL faltando no .env.local — ver Project Settings > Database no Supabase.');
  }

  const sql = postgres(DATABASE_URL, { ssl: 'require', max: 1 });

  try {
    const existentes = await sql`
      select table_name from information_schema.tables
      where table_schema = 'public' and table_name = 'clientes'
    `;
    if (existentes.length && !RECRIAR) {
      console.log('Tabela "clientes" já existe — schema já foi aplicado antes. Nada a fazer.');
      console.log('(Pra recriar do zero, só enquanto o banco estiver vazio: --recriar --aplicar.)');
      return;
    }

    if (existentes.length && RECRIAR) {
      const tabelas = await sql<{ table_name: string }[]>`
        select table_name from information_schema.tables
        where table_schema = 'public' and table_type = 'BASE TABLE' and table_name <> 'permissoes_catalogo'
      `;
      const comDados: string[] = [];
      for (const { table_name } of tabelas) {
        const [{ n }] = await sql.unsafe(`select count(*)::int as n from public."${table_name}"`);
        if (n > 0) comDados.push(`${table_name} (${n})`);
      }
      if (comDados.length) {
        throw new Error(`--recriar recusado: já existe dado em ${comDados.join(', ')}. Só recria banco vazio.`);
      }
      console.log(`--recriar: banco está vazio (${tabelas.length} tabelas) — o schema atual será derrubado.`);
      if (!APLICAR) {
        console.log('\n(dry-run — nada foi derrubado. Rode com --recriar --aplicar pra valer.)');
        return;
      }
      await sql.unsafe(`
        do $$
        declare r record;
        begin
          for r in select table_name from information_schema.views where table_schema = 'public' loop
            execute format('drop view if exists public.%I cascade', r.table_name);
          end loop;
          for r in select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' loop
            execute format('drop table if exists public.%I cascade', r.table_name);
          end loop;
          for r in select t.typname from pg_type t join pg_namespace n on n.oid = t.typnamespace
                   where n.nspname = 'public' and t.typtype = 'e' loop
            execute format('drop type if exists public.%I cascade', r.typname);
          end loop;
        end $$;
      `);
      console.log('  schema antigo derrubado.');
    }

    const ddl = readFileSync(join(__dirname, 'sql', 'supabase-schema.sql'), 'utf-8');
    const comandos = ddl.length;
    console.log(`DDL carregado de scripts/sql/supabase-schema.sql (${comandos} caracteres).`);
    console.log(`Seed de permissoes_catalogo: ${PERMISSOES_DISPONIVEIS.length} chaves (ver server/schema.ts).`);

    if (!APLICAR) {
      console.log('\n(dry-run — nada foi criado. Rode com --aplicar pra valer.)');
      return;
    }

    console.log('\nAplicando DDL...');
    await sql.unsafe(ddl);
    console.log('  ok — tabelas/views/enums criados.');

    console.log('Semeando permissoes_catalogo...');
    for (const p of PERMISSOES_DISPONIVEIS) {
      await sql`
        insert into permissoes_catalogo (chave, rotulo, sensivel)
        values (${p.chave}, ${p.rotulo}, ${p.sensivel ?? false})
        on conflict (chave) do nothing
      `;
    }
    console.log(`  ok — ${PERMISSOES_DISPONIVEIS.length} chaves semeadas.`);

    console.log('\nConcluído.');
  } finally {
    await sql.end();
  }
}

main().catch((err) => {
  console.error('Falhou:', err?.message || err);
  process.exit(1);
});
