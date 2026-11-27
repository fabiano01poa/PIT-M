import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sugerirOrdemPorEndereco } from '../src/utils/roteirizacao';

test('sugerirOrdemPorEndereco — ordena por CEP numérico crescente', () => {
  const pontos = [
    { cep: '32140-165', bairro: 'Jardim Laguna', endereco: 'Rua C' },
    { cep: '30110-001', bairro: 'Centro', endereco: 'Rua A' },
    { cep: '31010-000', bairro: 'Floresta', endereco: 'Rua B' },
  ];
  const ordenado = sugerirOrdemPorEndereco(pontos);
  assert.deepEqual(ordenado.map((p) => p.cep), ['30110-001', '31010-000', '32140-165']);
});

test('sugerirOrdemPorEndereco — CEP formatado com ou sem traço/pontuação dá o mesmo resultado', () => {
  const pontos = [
    { cep: '32140165', bairro: '', endereco: '' },
    { cep: '30110-001', bairro: '', endereco: '' },
  ];
  const ordenado = sugerirOrdemPorEndereco(pontos);
  assert.deepEqual(ordenado.map((p) => p.cep), ['30110-001', '32140165']);
});

test('sugerirOrdemPorEndereco — sem CEP vai pro final, desempate por bairro', () => {
  const pontos = [
    { cep: '', bairro: 'Zeta', endereco: '' },
    { cep: '30110-001', bairro: 'Centro', endereco: '' },
    { cep: '', bairro: 'Alfa', endereco: '' },
  ];
  const ordenado = sugerirOrdemPorEndereco(pontos);
  assert.deepEqual(ordenado.map((p) => p.bairro), ['Centro', 'Alfa', 'Zeta']);
});

test('sugerirOrdemPorEndereco — CEP igual desempata por bairro, depois por endereço', () => {
  const pontos = [
    { cep: '30110-001', bairro: 'Centro', endereco: 'Rua Z' },
    { cep: '30110-001', bairro: 'Centro', endereco: 'Rua A' },
    { cep: '30110-001', bairro: 'Alfa', endereco: 'Rua Qualquer' },
  ];
  const ordenado = sugerirOrdemPorEndereco(pontos);
  assert.deepEqual(ordenado.map((p) => `${p.bairro}|${p.endereco}`), [
    'Alfa|Rua Qualquer', 'Centro|Rua A', 'Centro|Rua Z',
  ]);
});

test('sugerirOrdemPorEndereco — não muda a lista original (imutável)', () => {
  const pontos = [
    { cep: '32140-165', bairro: '', endereco: '' },
    { cep: '30110-001', bairro: '', endereco: '' },
  ];
  const original = [...pontos];
  sugerirOrdemPorEndereco(pontos);
  assert.deepEqual(pontos, original);
});
