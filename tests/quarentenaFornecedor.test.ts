import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cardParado, filtrarCardsFornecedor, ordenarColunaFornecedor } from '../src/components/QuarentenaFornecedor';
import { CardQuarentenaFornecedor } from '../src/types';

function card(parcial: Partial<CardQuarentenaFornecedor>): CardQuarentenaFornecedor {
  return {
    quarentenaFornecedorId: 'QRF000001', itemId: '', numeroNota: '', observacao: '',
    clienteNome: '', status: 'NOVO', atribuidoPara: '', atribuidoParaNome: '',
    abertoEm: '', abertoPor: '', abertoPorNome: '', finalizadoEm: '', finalizadoPor: '',
    finalizadoPorNome: '', resolucaoObservacao: '', diasAberto: 1, ...parcial,
  };
}

const BASE = [
  card({ quarentenaFornecedorId: 'QRF000019', itemId: '576333', numeroNota: 'NF-1001', clienteNome: 'BOSCH SERVICE VIALLI' }),
  card({ quarentenaFornecedorId: 'QRF000011', itemId: '577034', numeroNota: 'NF-1002', clienteNome: 'BOSCH SERVICE VIALLI' }),
  card({ quarentenaFornecedorId: 'QRF000023', itemId: '585973', numeroNota: 'NF-2003', clienteNome: 'TP AUTO MECÂNICA' }),
];

test('busca vazia devolve tudo', () => {
  assert.equal(filtrarCardsFornecedor(BASE, '').length, 3);
  assert.equal(filtrarCardsFornecedor(BASE, '   ').length, 3);
});

test('acha pelo código do card, com ou sem caixa', () => {
  assert.deepEqual(filtrarCardsFornecedor(BASE, 'QRF000023').map((c) => c.itemId), ['585973']);
  assert.deepEqual(filtrarCardsFornecedor(BASE, 'qrf000023').map((c) => c.itemId), ['585973']);
});

test('acha pelo número da nota', () => {
  assert.deepEqual(filtrarCardsFornecedor(BASE, 'NF-2003').map((c) => c.quarentenaFornecedorId), ['QRF000023']);
});

test('acha pelo nome do cliente ignorando acento e caixa', () => {
  assert.equal(filtrarCardsFornecedor(BASE, 'mecanica').length, 1);
});

test('termo que não existe devolve lista vazia', () => {
  assert.deepEqual(filtrarCardsFornecedor(BASE, 'xpto'), []);
});

const COM_DATAS = [
  card({ quarentenaFornecedorId: 'QRF000001', abertoEm: '2026-09-10T10:00:00.000Z', finalizadoEm: '2026-09-20T10:00:00.000Z' }),
  card({ quarentenaFornecedorId: 'QRF000002', abertoEm: '2026-09-15T10:00:00.000Z', finalizadoEm: '2026-09-12T10:00:00.000Z' }),
];

test('ordenarColunaFornecedor: "recentes" põe o mais novo primeiro (abertoEm pro Novo)', () => {
  const r = ordenarColunaFornecedor(COM_DATAS, 'recentes', 'NOVO');
  assert.deepEqual(r.map((c) => c.quarentenaFornecedorId), ['QRF000002', 'QRF000001']);
});

test('ordenarColunaFornecedor: "antigos" põe o mais velho primeiro (abertoEm pro Novo)', () => {
  const r = ordenarColunaFornecedor(COM_DATAS, 'antigos', 'NOVO');
  assert.deepEqual(r.map((c) => c.quarentenaFornecedorId), ['QRF000001', 'QRF000002']);
});

test('ordenarColunaFornecedor: usa finalizadoEm (não abertoEm) pra coluna Finalizado', () => {
  const r = ordenarColunaFornecedor(COM_DATAS, 'recentes', 'FINALIZADO');
  assert.deepEqual(r.map((c) => c.quarentenaFornecedorId), ['QRF000001', 'QRF000002']);
});

test('ordenarColunaFornecedor: "padrao" não reordena nada', () => {
  const r = ordenarColunaFornecedor(COM_DATAS, 'padrao', 'NOVO');
  assert.deepEqual(r.map((c) => c.quarentenaFornecedorId), ['QRF000001', 'QRF000002']);
});

// cardParado: alerta visual de card Novo sem reagir há muito tempo (mesmo
// limiar de 3 dias do aviso de card Novo da Quarentena de cliente).
test('cardParado: NOVO com 3+ dias é parado', () => {
  assert.equal(cardParado(card({ status: 'NOVO', diasAberto: 3 })), true);
  assert.equal(cardParado(card({ status: 'NOVO', diasAberto: 10 })), true);
});

test('cardParado: NOVO com menos de 3 dias não é parado', () => {
  assert.equal(cardParado(card({ status: 'NOVO', diasAberto: 2 })), false);
  assert.equal(cardParado(card({ status: 'NOVO', diasAberto: 0 })), false);
});

test('cardParado: FINALIZADO nunca é parado, mesmo com muitos dias', () => {
  assert.equal(cardParado(card({ status: 'FINALIZADO', diasAberto: 30 })), false);
});
