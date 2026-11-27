/**
 * Testa getComparativoTrimestral (server/service.ts) sem rede nenhuma —
 * mesmo padrão de tests/genericos.service.test.ts (mock.module em
 * server/db.ts, ver tests/helpers/fakeSheets.ts). Foco aqui é só o escopo:
 * o comparativo tem que ficar travado em SP + É Pra Já, igual ao histórico
 * pré-PIT-M (TRIMESTRE_PRE_SISTEMA em server/regras.ts) — lote de MG ou
 * corrida do Lalamove no mesmo mês não podem entrar na soma, senão o
 * comparativo mistura algo que o histórico não tem.
 */
import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { criarFakeDb, criarFakeEstoqueExterno } from './helpers/fakeSheets';

const fakeDb = criarFakeDb();
const fakeEstoque = criarFakeEstoqueExterno();

mock.module('../server/db.ts', { cache: true, namedExports: fakeDb.exports });
mock.module('../server/estoqueExterno.ts', { cache: true, namedExports: fakeEstoque.exports });

const { getComparativoTrimestral } = await import('../server/service');
const { ABAS, STATUS_LOTE } = await import('../server/schema');

test('getComparativoTrimestral: só soma lote SP + EPJ — MG e Lalamove ficam fora mesmo no mesmo mês', async () => {
  fakeDb.semearLinha(ABAS.LOTES, {
    lote_id: 'LOTE_SP_EPJ', tipo_rota: 'CLIENTE', praca: 'SP', provedor: 'EPJ',
    data_rota: '2026-08-10', status_lote: STATUS_LOTE.FECHADO,
  });
  fakeDb.semearLinha(ABAS.PARADAS, { lote_id: 'LOTE_SP_EPJ', valor_corrida_total: '500' });

  // Mesmo mês, mesmo provedor, mas praça MG — não pode entrar (histórico não tem MG).
  fakeDb.semearLinha(ABAS.LOTES, {
    lote_id: 'LOTE_MG_EPJ', tipo_rota: 'CLIENTE', praca: 'MG', provedor: 'EPJ',
    data_rota: '2026-08-12', status_lote: STATUS_LOTE.FECHADO,
  });
  fakeDb.semearLinha(ABAS.PARADAS, { lote_id: 'LOTE_MG_EPJ', valor_corrida_total: '9999' });

  // Corrida avulsa do Lalamove no mesmo mês/praça — não pode entrar (histórico não levantou Lalamove).
  fakeDb.semearLinha(ABAS.LALAMOVE_AVULSO, {
    confirmada: 'SIM', data_acionamento: '2026-08-15', valor_corrida: '7777', praca: 'SP', tipo_rota: 'CLIENTE',
  });

  const r = await getComparativoTrimestral();
  const agosto = r.trimestres.find((t) => t.chave === '2026-08');
  assert.ok(agosto, 'trimestre de agosto deveria existir');
  assert.equal(agosto!.meses.find((m) => m.mes === '2026-08')?.custo, 500);
});
