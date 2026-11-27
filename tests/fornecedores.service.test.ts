/**
 * Testa criarFornecedor/atualizarFornecedor/buscarFornecedores
 * (server/service.ts) sem rede nenhuma — mesmo padrão de
 * tests/genericos.service.test.ts (mock.module em server/db.ts, ver
 * tests/helpers/fakeSheets.ts). Precisa da flag
 * `--experimental-test-module-mocks` (já em "test" do package.json), por
 * isso fica num arquivo ".service.test.ts" separado.
 */
import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { criarFakeDb } from './helpers/fakeSheets';

const fakeDb = criarFakeDb();

mock.module('../server/db.ts', { cache: true, namedExports: fakeDb.exports });

const { atualizarFornecedor, buscarFornecedores, criarFornecedor } = await import('../server/service');
const { ABAS } = await import('../server/schema');

function fornecedorAtual(id: string) {
  return fakeDb.abas[ABAS.FORNECEDORES].find((f) => f.fornecedor_id === id);
}

// ─────────────────────────────────────────────────────── criarFornecedor

test('criarFornecedor: nome vazio é rejeitado', async () => {
  await assert.rejects(() => criarFornecedor({ nome: '' }), /obrigat/i);
});

test('criarFornecedor: nome só com espaço é rejeitado', async () => {
  await assert.rejects(() => criarFornecedor({ nome: '   ' }), /obrigat/i);
});

test('criarFornecedor: sucesso grava ativo "SIM" por padrão, id via proximoId e campos opcionais ausentes viram string vazia', async () => {
  const registro = await criarFornecedor({ nome: 'Fornecedor Teste' });

  assert.ok(registro.fornecedor_id, 'deveria ter gerado um id');
  assert.equal(registro.nome, 'Fornecedor Teste');
  assert.equal(registro.ativo, 'SIM');
  assert.equal(registro.endereco, '');
  assert.equal(registro.numero, '');
  assert.equal(registro.bairro, '');
  assert.equal(registro.cidade, '');
  assert.equal(registro.uf, '');
  assert.equal(registro.cep, '');

  const linha = fornecedorAtual(registro.fornecedor_id);
  assert.equal(linha?.ativo, 'SIM');
});

test('criarFornecedor: campos opcionais informados são gravados como vieram', async () => {
  const registro = await criarFornecedor({
    nome: 'Fornecedor Completo', endereco: 'Rua A', numero: '100', bairro: 'Centro', cidade: 'São Paulo', uf: 'SP', cep: '01000-000',
  });

  assert.equal(registro.endereco, 'Rua A');
  assert.equal(registro.numero, '100');
  assert.equal(registro.bairro, 'Centro');
  assert.equal(registro.cidade, 'São Paulo');
  assert.equal(registro.uf, 'SP');
  assert.equal(registro.cep, '01000-000');
});

// ───────────────────────────────────────────────────── atualizarFornecedor

test('atualizarFornecedor: id inexistente é rejeitado com erro claro', async () => {
  await assert.rejects(() => atualizarFornecedor('FORN_NAO_EXISTE', { nome: 'X' }), /não encontrado/i);
});

test('atualizarFornecedor: só aplica os campos presentes no patch — o resto da linha fica como estava', async () => {
  const criado = await criarFornecedor({ nome: 'Original', cidade: 'Campinas', uf: 'SP' });

  await atualizarFornecedor(criado.fornecedor_id, { nome: 'Novo Nome' });

  const linha = fornecedorAtual(criado.fornecedor_id);
  assert.equal(linha?.nome, 'Novo Nome');
  // Campos que não vieram no patch continuam intactos.
  assert.equal(linha?.cidade, 'Campinas');
  assert.equal(linha?.uf, 'SP');
});

test('atualizarFornecedor: ativo booleano true/false é convertido para "SIM"/"NAO"', async () => {
  const criado = await criarFornecedor({ nome: 'Pra Desativar' });

  await atualizarFornecedor(criado.fornecedor_id, { ativo: false });
  assert.equal(fornecedorAtual(criado.fornecedor_id)?.ativo, 'NAO');

  await atualizarFornecedor(criado.fornecedor_id, { ativo: true });
  assert.equal(fornecedorAtual(criado.fornecedor_id)?.ativo, 'SIM');
});

// ─────────────────────────────────────────────────────── buscarFornecedores

test('buscarFornecedores: fornecedor com ativo "NAO" nunca aparece, mesmo batendo no filtro de nome', async () => {
  await criarFornecedor({ nome: 'Peças Beta Ltda' });
  const desativado = await criarFornecedor({ nome: 'Peças Beta Desativada' });
  await atualizarFornecedor(desativado.fornecedor_id, { ativo: false });

  const resultado = await buscarFornecedores('Beta');
  const nomes = resultado.map((f) => f.nome);

  assert.ok(nomes.includes('Peças Beta Ltda'));
  assert.ok(!nomes.includes('Peças Beta Desativada'), 'fornecedor desativado não pode aparecer no autocomplete');
});

test('buscarFornecedores: filtro por nome (case-insensitive) encontra fornecedor ativo', async () => {
  await criarFornecedor({ nome: 'Auto Peças Gama' });

  const resultado = await buscarFornecedores('gama');

  assert.ok(resultado.some((f) => f.nome === 'Auto Peças Gama'));
});

test('buscarFornecedores: termo com menos de 2 caracteres devolve lista vazia', async () => {
  const resultado = await buscarFornecedores('a');
  assert.deepEqual(resultado, []);
});
