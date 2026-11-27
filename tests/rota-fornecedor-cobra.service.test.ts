/**
 * Rota de fornecedor: as filiais da COBRA são UM ponto só (COBRA GUARULHOS) —
 * tanto na prévia/CSV (agruparRotaDoDia) quanto no registro da rota
 * (salvarRota). Mesmo padrão de mock de tests/fornecedores.service.test.ts.
 */
import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { criarFakeDb } from './helpers/fakeSheets';
import { matrizDoFornecedor } from '../server/regras';

const fakeDb = criarFakeDb();
mock.module('../server/db.ts', { cache: true, namedExports: fakeDb.exports });

const { agruparRotaDoDia, salvarRota } = await import('../server/service');
const { ABAS } = await import('../server/schema');

const ENDERECO_COBRA = { endereco: 'Rua Independência 421', numero: '421', bairro: 'Vila Galvão', cidade: 'Guarulhos', uf: 'SP', cep: '07056010' };

function semear() {
  let linha = 5;
  const f = (fornecedor_id: string, nome: string, extra: Record<string, string> = {}) =>
    ({ __linha: linha++, fornecedor_id, nome, ativo: 'SIM', ...ENDERECO_COBRA, ...extra });
  fakeDb.abas[ABAS.FORNECEDORES] = [
    f('FORN000007', 'COBRA GUARULHOS'),
    f('FORN000006', 'COBRA ITAQUAQUECETUBA'),
    f('FORN000008', 'COBRA SANTO AMARO'),
    f('FORN000050', 'AUTO PECAS XYZ', { endereco: 'Av. Brasil 10', numero: '10', bairro: 'Centro', cidade: 'São Paulo', cep: '01000000' }),
  ];
  const d = (devolucao_id: string, fornecedor_id: string, oi: string, modal = 'CARRO') =>
    ({ __linha: linha++, devolucao_id, fornecedor_id, ordens_internas: oi, notas: '', status_devolucao: 'PENDENTE', lote_id: '', modal });
  fakeDb.abas[ABAS.DEVOLUCOES_FORNECEDOR] = [
    d('DEVF000001', 'FORN000007', '1001'),
    d('DEVF000002', 'FORN000006', '1002'),
    d('DEVF000003', 'FORN000008', '1003', 'MOTO'),
    d('DEVF000004', 'FORN000050', '2001'),
  ];
  fakeDb.abas[ABAS.LOTES] = [];
  fakeDb.abas[ABAS.PARADAS] = [];
}

test('matrizDoFornecedor: filiais da COBRA vão pra COBRA GUARULHOS; outros fornecedores não', () => {
  assert.equal(matrizDoFornecedor('COBRA ITAQUAQUECETUBA'), 'COBRA GUARULHOS');
  assert.equal(matrizDoFornecedor('Cobra Osasco'), 'COBRA GUARULHOS');
  assert.equal(matrizDoFornecedor('COBRA'), 'COBRA GUARULHOS');
  assert.equal(matrizDoFornecedor('COBRANCA LTDA'), null, 'só a palavra inteira conta');
  assert.equal(matrizDoFornecedor('AUTO PECAS XYZ'), null);
});

test('agruparRotaDoDia FORNECEDOR: todas as filiais da COBRA viram 1 ponto (COBRA GUARULHOS)', async () => {
  semear();
  const grupos = await agruparRotaDoDia('SP', 'FORNECEDOR');

  assert.equal(grupos.length, 2, 'COBRA (3 filiais) + 1 outro fornecedor = 2 pontos');
  const cobra = grupos.find((g) => g.clienteNome === 'COBRA GUARULHOS')!;
  assert.ok(cobra);
  assert.deepEqual(cobra.itemIds.sort(), ['DEVF000001', 'DEVF000002', 'DEVF000003']);
  assert.equal(cobra.cidade, 'Guarulhos');
  assert.equal(cobra.modal, 'CARRO', 'modais diferentes no mesmo ponto: vai Carro');
  assert.ok(cobra.numeroNota.includes('1001') && cobra.numeroNota.includes('1003'), 'O.I de todas as filiais no ponto');
  assert.match(cobra.descricaoItens, /COBRA GUARULHOS/);
  assert.ok(grupos.some((g) => g.clienteNome === 'AUTO PECAS XYZ'));
});

test('salvarRota FORNECEDOR: grava 1 parada pra COBRA e baixa as devoluções de todas as filiais', async () => {
  semear();
  const r: any = await salvarRota(
    { praca: 'SP', tipoRota: 'FORNECEDOR', provedor: 'EPJ', dataRota: '2026-11-26' } as any, 'USR00001');

  assert.equal(r.paradas, 2);
  const paradas = fakeDb.abas[ABAS.PARADAS];
  assert.equal(paradas.length, 2);
  const cobra = paradas.find((p) => p.nome_cliente === 'COBRA GUARULHOS')!;
  assert.ok(cobra);
  assert.equal(String(cobra.item_ids).split(';').length, 3);

  const devolucoes = fakeDb.abas[ABAS.DEVOLUCOES_FORNECEDOR];
  assert.ok(devolucoes.every((d) => d.status_devolucao === 'ROTEIRIZADA'), 'todas roteirizadas');
});
