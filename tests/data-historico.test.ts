import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseDataHistoricoLalamove } from '../server/regras';

test('formato numérico dd/mm/aaaa', () => {
  assert.equal(parseDataHistoricoLalamove('25/08/2026'), '2026-08-25');
  assert.equal(parseDataHistoricoLalamove('04/08/2026'), '2026-08-04');
});

test('dia/mês com 1 dígito ainda viram ISO com zero à esquerda', () => {
  assert.equal(parseDataHistoricoLalamove('4/8/2026'), '2026-08-04');
});

test('formato por extenso colado do Slack', () => {
  // Foi esse formato que a versão anterior do script descartava em silêncio,
  // levando junto 13 corridas de agosto/2026.
  assert.equal(parseDataHistoricoLalamove('13 de agosto de 2026 às 10h59 BRT'), '2026-08-13');
  assert.equal(parseDataHistoricoLalamove('21 de agosto de 2026 às 9h34 BRT'), '2026-08-21');
  assert.equal(parseDataHistoricoLalamove('1 de agosto de 2026 às 11h BRT'), '2026-08-01');
});

test('mês com acento e cedilha', () => {
  assert.equal(parseDataHistoricoLalamove('3 de março de 2026 às 8h BRT'), '2026-03-03');
});

test('todos os meses do ano', () => {
  const meses = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
    'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  meses.forEach((nome, i) => {
    const esperado = `2026-${String(i + 1).padStart(2, '0')}-15`;
    assert.equal(parseDataHistoricoLalamove(`15 de ${nome} de 2026`), esperado, nome);
  });
});

test('o que não dá pra ler devolve null — nunca uma data inventada', () => {
  assert.equal(parseDataHistoricoLalamove(''), null);
  assert.equal(parseDataHistoricoLalamove('   '), null);
  assert.equal(parseDataHistoricoLalamove('sem data'), null);
  assert.equal(parseDataHistoricoLalamove('13 de agostinho de 2026'), null);
  assert.equal(parseDataHistoricoLalamove(null), null);
});

test('ISO cru não é aceito como se fosse dd/mm — evitaria trocar dia por mês', () => {
  // "2026-08-25" não casa com nenhum dos dois formatos e tem que dar null,
  // senão viraria 25 de agosto de 0026 ou coisa pior.
  assert.equal(parseDataHistoricoLalamove('2026-08-25'), null);
});
