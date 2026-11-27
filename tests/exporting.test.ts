import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gerarDescricaoEnvioFornecedor, gerarDescricaoLalamove } from '../src/utils/exporting';
import { GrupoParada } from '../src/types';

function ponto(parcial: Partial<GrupoParada>): GrupoParada {
  return {
    chave: '', clienteId: '', clienteNome: '', endereco: '', bairro: '', cidade: '', uf: '', cep: '',
    email: '', codSeguranca: '', itemIds: [], descricaoItens: '', modal: 'MOTO', numeroNota: '',
    pecas: [], pedidos: [], ...parcial,
  };
}

// Caso real da conversa: Luxe Auto Center (4 itens) em P1, Mecânica VDC (1 item) em P2.
// `pedidos` (numero do pedido) fica diferente de `itemIds` (ID de 6 dígitos)
// de propósito nos 2 pontos, pra garantir que o título usa o ID, não o pedido.
const luxe = ponto({
  clienteNome: 'Luxe Auto Center',
  pecas: ['Coxim do Motor', 'Pastilha de Freio', 'Correia Poly-V', 'Filtro de Câmbio'],
  pedidos: ['557955', '554868', '554866', '554869'],
  itemIds: ['100001', '100002', '100003', '100004'],
});
const vdc = ponto({
  clienteNome: 'Mecânica VDC Oficial',
  pecas: ['Ponteira Homocinética'],
  pedidos: ['575075'],
  itemIds: ['200001'],
});

test('gerarDescricaoLalamove — título agrupa IDs (não pedidos) POR PONTO, não numa lista corrida', () => {
  const texto = gerarDescricaoLalamove([luxe, vdc], 'MG');
  assert.ok(texto.startsWith(
    'Coletas de Devolução - Mecanizou - Itens 100001, 100002, 100003, 100004 e 200001',
  ));
});

test('gerarDescricaoLalamove — invertendo a ordem, o "e" muda de lugar (fica entre os GRUPOS, não antes do último ID)', () => {
  const texto = gerarDescricaoLalamove([vdc, luxe], 'MG');
  assert.ok(texto.startsWith(
    'Coletas de Devolução - Mecanizou - Itens 200001 e 100001, 100002, 100003, 100004',
  ));
});

test('gerarDescricaoLalamove — bloco com 1 peça usa "Peça:" no singular', () => {
  const texto = gerarDescricaoLalamove([vdc], 'MG');
  assert.ok(texto.includes('P1: Mecânica VDC Oficial\nPeça: Ponteira Homocinética'));
});

test('gerarDescricaoLalamove — bloco com 2+ peças usa "Peças:" no plural, separadas por |', () => {
  const texto = gerarDescricaoLalamove([luxe], 'MG');
  assert.ok(texto.includes('P1: Luxe Auto Center\nPeças: Coxim do Motor | Pastilha de Freio | Correia Poly-V | Filtro de Câmbio'));
});

test('gerarDescricaoLalamove — ponto de entrega Mecanizou sempre entra sozinho como o último bloco', () => {
  const texto = gerarDescricaoLalamove([luxe, vdc], 'MG');
  assert.ok(texto.endsWith('P3: Mecanizou\nEntregar na Mecanizou'));
});

test('gerarDescricaoLalamove — sem pontos selecionados, devolve vazio', () => {
  assert.equal(gerarDescricaoLalamove([], 'MG'), '');
});

test('gerarDescricaoEnvioFornecedor — monta o texto fixo com o nome do fornecedor em negrito', () => {
  assert.equal(
    gerarDescricaoEnvioFornecedor('Castro Peças Matriz'),
    'ENVIO DE DEVOLUÇÕES DA MECANIZOU\n\nCOLETA: Mecanizou (Apertar a campainha)\n\nENTREGAR EM: *Castro Peças Matriz*',
  );
});

test('gerarDescricaoEnvioFornecedor — sem nome digitado ainda, usa "Fornecedor" como placeholder', () => {
  assert.ok(gerarDescricaoEnvioFornecedor('').includes('ENTREGAR EM: *Fornecedor*'));
  assert.ok(gerarDescricaoEnvioFornecedor('   ').includes('ENTREGAR EM: *Fornecedor*'));
});
