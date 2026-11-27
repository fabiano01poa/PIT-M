/**
 * Preenche a praça das corridas avulsas importadas do histórico manual.
 *
 * A planilha de origem não tinha coluna de praça, então as 29 linhas de
 * agosto/2026 entraram com o campo em branco e ficavam fora de qualquer
 * filtro de praça no dashboard. A classificação abaixo foi feita à mão pelo
 * usuário olhando destinatário por destinatário — NÃO é dedução pelo nome:
 * uma tentativa automática teria posto AUTORETOK em SP (o nome não indica
 * Minas em nada), e o número de "Lalamove MG" sairia errado sem ninguém ver.
 *
 * Mexe só em linha com praça vazia — corrida lançada pelo formulário já nasce
 * com a praça do contexto da tela e não deve ser tocada aqui.
 *
 * Uso:
 *   npx tsx scripts/preencher-praca-lalamove-avulso.ts            # só mostra
 *   npx tsx scripts/preencher-praca-lalamove-avulso.ts --aplicar  # grava
 */
import { atualizarVarias, lerAba } from '../server/db';
import { normalizar } from '../server/regras';
import { ABAS } from '../server/schema';

const APLICAR = process.argv.includes('--aplicar');

/** Destinatários de Minas, conferidos manualmente. Todo o resto é São Paulo. */
const DESTINATARIOS_MG = ['AUTORETOK', 'REVISE CAR - BH'].map(normalizar);

const linhas = await lerAba(ABAS.LALAMOVE_AVULSO, { semCache: true });
const semPraca = linhas.filter((l) => !String(l.praca || '').trim());
console.log(`${linhas.length} corrida(s) na aba | ${semPraca.length} sem praça`);

if (!semPraca.length) {
  console.log('Nada pra preencher — todas já têm praça.');
  process.exit(0);
}

const decisoes = semPraca.map((l) => ({
  linha: l,
  praca: DESTINATARIOS_MG.includes(normalizar(l.destinatario)) ? 'MG' : 'SP',
}));

const mg = decisoes.filter((d) => d.praca === 'MG');
console.log(`\n${mg.length} vão pra MG:`);
for (const d of mg) console.log(`  ${d.linha.data_acionamento} · ${d.linha.destinatario} · R$ ${d.linha.valor_corrida}`);
console.log(`\n${decisoes.length - mg.length} vão pra SP (todo o resto).`);

if (!APLICAR) {
  console.log('\n(dry-run — nada foi gravado. Rode com --aplicar pra valer.)');
  process.exit(0);
}

await atualizarVarias(ABAS.LALAMOVE_AVULSO, decisoes.map((d) => ({
  linha: d.linha.__linha,
  patch: { praca: d.praca },
})));
console.log(`\nPronto. ${decisoes.length} corrida(s) com praça preenchida.`);
