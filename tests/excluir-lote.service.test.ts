/**
 * excluirItensDaOperacao (exclusão em lote com checkbox na auditoria) sem
 * rede — mesmo padrão de tests/genericos.service.test.ts (mock.module de
 * server/db.ts e server/estoqueExterno.ts com a planilha em memória).
 */
import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { criarFakeDb, criarFakeEstoqueExterno } from './helpers/fakeSheets';

const fakeDb = criarFakeDb();
const fakeEstoque = criarFakeEstoqueExterno();
mock.module('../server/db.ts', { cache: true, namedExports: fakeDb.exports });
mock.module('../server/estoqueExterno.ts', { cache: true, namedExports: fakeEstoque.exports });

const { excluirItensDaOperacao } = await import('../server/service');
const { ABAS, STATUS_ITEM, STATUS_VALIDACAO } = await import('../server/schema');

let seq = 0;
function semearItem(overrides: Record<string, any> = {}) {
  seq += 1;
  return fakeDb.semearLinha(ABAS.ITENS, {
    item_id: `L${seq}`, cliente_id: '', oficina: 'Oficina X', peca: 'Pastilha', marca: '',
    praca: 'SP', status_item: STATUS_ITEM.AGUARDANDO_AUDITORIA, ...overrides,
  });
}
const statusDe = (id: string) => fakeDb.abas[ABAS.ITENS].find((i) => i.item_id === id)?.status_item;

test('excluirItensDaOperacao: ESTOQUE marca todos COLETADO e cria 1 validação resolvida por item, com IDs distintos', async () => {
  const a = semearItem(); const b = semearItem(); const c = semearItem({ status_item: STATUS_ITEM.PENDENTE });
  const antes = (fakeDb.abas[ABAS.VALIDACAO_ESTOQUE] || []).length;

  const r = await excluirItensDaOperacao([a.item_id, b.item_id, c.item_id], 'ESTOQUE', 'USR1', 'já coletados');

  assert.equal(r.resultados.filter((x) => x.ok).length, 3);
  for (const it of [a, b, c]) assert.equal(statusDe(it.item_id), STATUS_ITEM.COLETADO);
  const novas = fakeDb.abas[ABAS.VALIDACAO_ESTOQUE].slice(antes);
  assert.equal(novas.length, 3);
  assert.equal(new Set(novas.map((v) => v.validacao_id)).size, 3);
  assert.ok(novas.every((v) => v.status === STATUS_VALIDACAO.ENCONTRADO && v.resultado_observacao === 'já coletados'));
});

test('excluirItensDaOperacao: CANCELADO não cria validação; item fora da auditoria/rota volta como erro só dele', async () => {
  const ok = semearItem();
  const jaColetado = semearItem({ status_item: STATUS_ITEM.COLETADO });
  const antes = (fakeDb.abas[ABAS.VALIDACAO_ESTOQUE] || []).length;

  const r = await excluirItensDaOperacao([ok.item_id, jaColetado.item_id, 'NAO_EXISTE', ok.item_id], 'CANCELADO', 'USR1');

  assert.equal(statusDe(ok.item_id), STATUS_ITEM.CANCELADO);
  assert.equal(statusDe(jaColetado.item_id), STATUS_ITEM.COLETADO);
  assert.equal((fakeDb.abas[ABAS.VALIDACAO_ESTOQUE] || []).length, antes);
  assert.deepEqual(r.resultados.filter((x) => x.ok).map((x) => x.itemId), [ok.item_id]);
  assert.equal(r.resultados.filter((x) => !x.ok).length, 2, 'duplicado na lista conta 1 vez só');
});

test('excluirItensDaOperacao: CLIENTE_MANTEVE_PECA grava status próprio', async () => {
  const a = semearItem();
  await excluirItensDaOperacao([a.item_id], 'CLIENTE_MANTEVE_PECA', 'USR1');
  assert.equal(statusDe(a.item_id), STATUS_ITEM.CLIENTE_MANTEVE_PECA);
});
