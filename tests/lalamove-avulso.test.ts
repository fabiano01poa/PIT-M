import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  calcularValorPorId, contarIds, inferirTipoRotaDeLogistica, mapearModalHistorico,
  mapearTipoLogisticaHistorico,
} from '../server/regras';
import { MODAL_LALAMOVE, TIPO_LOGISTICA_LALAMOVE } from '../server/schema';

test('contarIds — 1 por linha', () => {
  assert.equal(contarIds('123\n456\n789'), 3);
});

test('contarIds — separados por vírgula ou ponto-e-vírgula, com espaços', () => {
  assert.equal(contarIds('123, 456 ; 789'), 3);
});

test('contarIds — ignora linhas/itens vazios', () => {
  assert.equal(contarIds('123\n\n456\n'), 2);
});

test('contarIds — string vazia é 0', () => {
  assert.equal(contarIds(''), 0);
});

test('calcularValorPorId — divide e arredonda em 2 casas', () => {
  assert.equal(calcularValorPorId(34.06, 25), 1.36);
});

test('calcularValorPorId — sem ID não divide por zero', () => {
  assert.equal(calcularValorPorId(34.06, 0), 0);
});

test('mapearTipoLogisticaHistorico — reconhece as 4 categorias e variação de ordem', () => {
  assert.equal(mapearTipoLogisticaHistorico('RETIRADA NO CLIENTE'), TIPO_LOGISTICA_LALAMOVE.RETIRADA_CLIENTE);
  assert.equal(mapearTipoLogisticaHistorico('ENVIO PARA O FORNECEDOR'), TIPO_LOGISTICA_LALAMOVE.ENVIO_FORNECEDOR);
  assert.equal(mapearTipoLogisticaHistorico('ENVIO PARA O CLIENTE'), TIPO_LOGISTICA_LALAMOVE.ENVIO_CLIENTE);
  assert.equal(mapearTipoLogisticaHistorico('COLETA NO FORNECEDOR'), TIPO_LOGISTICA_LALAMOVE.COLETA_FORNECEDOR);
  assert.equal(mapearTipoLogisticaHistorico('FORNECEDOR COLETA'), TIPO_LOGISTICA_LALAMOVE.COLETA_FORNECEDOR);
});

test('mapearTipoLogisticaHistorico — combinação suja ou desconhecida vira Outro', () => {
  assert.equal(mapearTipoLogisticaHistorico('ENVIO PARA O CLIENTE,ENVIO PARA O FORNECEDOR'), TIPO_LOGISTICA_LALAMOVE.OUTRO);
  assert.equal(mapearTipoLogisticaHistorico('qualquer coisa'), TIPO_LOGISTICA_LALAMOVE.OUTRO);
});

test('inferirTipoRotaDeLogistica — cliente e fornecedor', () => {
  assert.equal(inferirTipoRotaDeLogistica(TIPO_LOGISTICA_LALAMOVE.RETIRADA_CLIENTE), 'CLIENTE');
  assert.equal(inferirTipoRotaDeLogistica(TIPO_LOGISTICA_LALAMOVE.ENVIO_CLIENTE), 'CLIENTE');
  assert.equal(inferirTipoRotaDeLogistica(TIPO_LOGISTICA_LALAMOVE.ENVIO_FORNECEDOR), 'FORNECEDOR');
  assert.equal(inferirTipoRotaDeLogistica(TIPO_LOGISTICA_LALAMOVE.COLETA_FORNECEDOR), 'FORNECEDOR');
  assert.equal(inferirTipoRotaDeLogistica(TIPO_LOGISTICA_LALAMOVE.OUTRO), '');
});

test('mapearModalHistorico — moto vira Lalago (histórico não distinguia Lalago de LalaPro)', () => {
  assert.equal(mapearModalHistorico('moto'), MODAL_LALAMOVE.LALAGO);
  assert.equal(mapearModalHistorico('carro'), MODAL_LALAMOVE.CARRO);
  assert.equal(mapearModalHistorico('utilitário'), MODAL_LALAMOVE.UTILITARIO);
  assert.equal(mapearModalHistorico('caminhão'), MODAL_LALAMOVE.CAMINHAO);
});
