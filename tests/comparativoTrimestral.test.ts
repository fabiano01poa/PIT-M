import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calcularComparativoTrimestral } from '../server/regras';

// Soma fixa dos 3 meses históricos (Mai/Jun/Jul-2026), confirmados pelo usuário.
const CUSTO_HISTORICO = 18810 + 23684 + 26734;
const PONTOS_HISTORICO = 1040 + 1189 + 1487;

test('calcularComparativoTrimestral: sem mês de sistema nenhum, só o trimestre histórico aparece', () => {
  const r = calcularComparativoTrimestral([], '2026-07');
  assert.equal(r.trimestres.length, 1);
  const [historico] = r.trimestres;
  assert.equal(historico.chave, '2026-05');
  assert.equal(historico.origem, 'HISTORICO');
  assert.equal(historico.rotulo, 'Mai-Jun-Jul/26 (antes do PIT-M)');
  assert.equal(historico.custoTotal, CUSTO_HISTORICO);
  assert.equal(historico.pontosTotal, PONTOS_HISTORICO);
  assert.deepEqual(historico.meses.map((m) => m.mes), ['2026-05', '2026-06', '2026-07']);
  assert.equal(r.projecao, null);
});

test('calcularComparativoTrimestral: mês de sistema faltando entra com zero, não quebra', () => {
  const r = calcularComparativoTrimestral([{ mes: '2026-08', custo: 1000, pontos: 50 }], '2026-10');
  assert.equal(r.trimestres.length, 2);
  const agoSetOut = r.trimestres[1];
  assert.equal(agoSetOut.chave, '2026-08');
  assert.equal(agoSetOut.origem, 'SISTEMA');
  assert.equal(agoSetOut.rotulo, 'Ago-Set-Out/26');
  assert.equal(agoSetOut.custoTotal, 1000);
  assert.equal(agoSetOut.pontosTotal, 50);
  assert.deepEqual(agoSetOut.meses, [
    { mes: '2026-08', custo: 1000, pontos: 50 },
    { mes: '2026-09', custo: 0, pontos: 0 },
    { mes: '2026-10', custo: 0, pontos: 0 },
  ]);
});

test('calcularComparativoTrimestral: completo só quando o mês final do trimestre já passou de "hoje"', () => {
  const mesesSistema = [{ mes: '2026-08', custo: 1000, pontos: 50 }];
  const aindaRolando = calcularComparativoTrimestral(mesesSistema, '2026-10');
  assert.equal(aindaRolando.trimestres[1].completo, false);

  const jaFechou = calcularComparativoTrimestral(mesesSistema, '2026-11');
  assert.equal(jaFechou.trimestres[1].completo, true);
});

test('calcularComparativoTrimestral: sem nenhum trimestre SISTEMA completo, projeção fica null (nunca estima sobre dado incompleto)', () => {
  const r = calcularComparativoTrimestral([{ mes: '2026-08', custo: 1000, pontos: 50 }], '2026-10');
  assert.equal(r.projecao, null);
});

test('calcularComparativoTrimestral: projeção usa o último trimestre SISTEMA completo — economia positiva (custo caiu)', () => {
  const mesesSistema = [
    { mes: '2026-08', custo: 1000, pontos: 100 },
    { mes: '2026-09', custo: 1000, pontos: 100 },
    { mes: '2026-10', custo: 1000, pontos: 100 },
  ];
  const r = calcularComparativoTrimestral(mesesSistema, '2026-11');
  assert.equal(r.trimestres.length, 3); // histórico, Ago-Set-Out, Nov-Dez-Jan (corrente, ainda sem dado)
  assert.ok(r.projecao);
  assert.equal(r.projecao!.baseChave, '2026-08');
  assert.equal(r.projecao!.custoMedioPorTrimestre, 3000);
  assert.equal(r.projecao!.economiaPorTrimestre, CUSTO_HISTORICO - 3000);
  assert.equal(r.projecao!.economiaAcumuladaProjetada, (CUSTO_HISTORICO - 3000) * (1 + 2));
  assert.equal(r.projecao!.trimestresFuturos.length, 2);
  assert.deepEqual(r.projecao!.trimestresFuturos.map((t) => t.chave), ['2027-02', '2027-05']);
  for (const futuro of r.projecao!.trimestresFuturos) {
    assert.equal(futuro.origem, 'PROJECAO');
    assert.equal(futuro.completo, false);
    assert.equal(futuro.custoTotal, 3000);
  }
});

test('calcularComparativoTrimestral: economia negativa quando o custo do sistema ficou maior que o histórico (nunca inventa economia)', () => {
  const mesesSistema = [
    { mes: '2026-08', custo: 30000, pontos: 1000 },
    { mes: '2026-09', custo: 30000, pontos: 1000 },
    { mes: '2026-10', custo: 30000, pontos: 1000 },
  ];
  const r = calcularComparativoTrimestral(mesesSistema, '2026-11');
  assert.ok(r.projecao);
  assert.equal(r.projecao!.economiaPorTrimestre, CUSTO_HISTORICO - 90000);
  assert.ok(r.projecao!.economiaPorTrimestre < 0);
});

test('calcularComparativoTrimestral: trimestre seguinte (Ago-Set-Out) rotulado sem a tag de "antes do PIT-M"', () => {
  const r = calcularComparativoTrimestral([{ mes: '2026-08', custo: 500, pontos: 10 }], '2026-11');
  assert.equal(r.trimestres[1].rotulo, 'Ago-Set-Out/26');
});

test('calcularComparativoTrimestral: trimestre que cruza o ano usa rótulo "mês/ano-mês/ano"', () => {
  const r = calcularComparativoTrimestral(
    [
      { mes: '2026-08', custo: 500, pontos: 10 },
      { mes: '2026-09', custo: 500, pontos: 10 },
      { mes: '2026-10', custo: 500, pontos: 10 },
    ],
    '2026-11',
  );
  const corrente = r.trimestres[2];
  assert.equal(corrente.chave, '2026-11');
  assert.equal(corrente.rotulo, 'Nov/26-Jan/27');
});
