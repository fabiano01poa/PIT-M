import assert from 'node:assert/strict';
import { test } from 'node:test';
import { filtrarEOrdenarPorLeitura, selecionarNotificacoes } from '../src/components/Notificacoes';
import { CardQuarentena, Severidade, StatusQuarentena } from '../src/types';

function card(parcial: Partial<CardQuarentena>): CardQuarentena {
  return {
    quarentenaId: 'QRT000001', itemId: '', tipoAbertura: '', motivoPrincipal: '',
    primeiraObservacao: '', clienteNome: '', endereco: '', status: 'NOVO' as StatusQuarentena,
    abertoEm: '', abertoPor: '', aceitoEm: '', aceitoPor: '', finalizadoEm: '', resolucaoTipo: '',
    dataReferencia: '', diasNoStatusAtual: 0, severidade: 'OK' as Severidade,
    identificadoEm: '', diasDesdeIdentificacao: null, timeoutEm: '', comunicadoFinalEm: '',
    atualizadoEm: '', atualizadoPorPerfil: '', donoPerfil: '', numeroPedido: '', prioridade: false, ...parcial,
  };
}

test('card FINALIZADO nunca vira notificação', () => {
  const cards = [
    card({ quarentenaId: 'A', status: 'FINALIZADO', diasNoStatusAtual: 10, severidade: null }),
  ];
  assert.equal(selecionarNotificacoes(cards, 'CX', {}).length, 0);
});

test('card NOVO notifica mesmo sendo de hoje — alguém precisa aceitar', () => {
  const cards = [card({ quarentenaId: 'A', status: 'NOVO', diasNoStatusAtual: 0, severidade: 'OK' })];
  assert.equal(selecionarNotificacoes(cards, 'CX', {}).length, 1);
});

test('card EM_TRATATIVA recente NÃO notifica — já tem alguém cuidando', () => {
  const cards = [
    card({ quarentenaId: 'A', status: 'EM_TRATATIVA', diasNoStatusAtual: 0, severidade: 'OK' }),
    card({ quarentenaId: 'B', status: 'EM_TRATATIVA', diasNoStatusAtual: 1, severidade: 'OK' }),
  ];
  assert.equal(selecionarNotificacoes(cards, 'CX', {}).length, 0);
});

test('card EM_TRATATIVA parado 2+ dias volta a notificar', () => {
  const cards = [
    card({ quarentenaId: 'A', status: 'EM_TRATATIVA', diasNoStatusAtual: 2, severidade: 'ATENCAO' }),
    card({ quarentenaId: 'B', status: 'EM_TRATATIVA', diasNoStatusAtual: 5, severidade: 'PRIORIDADE' }),
  ];
  assert.equal(selecionarNotificacoes(cards, 'CX', {}).length, 2);
});

test('ordena por severidade e, no empate, pelo que está parado há mais tempo', () => {
  const cards = [
    card({ quarentenaId: 'ok-hoje', status: 'NOVO', diasNoStatusAtual: 0, severidade: 'OK' }),
    card({ quarentenaId: 'prioridade-3d', status: 'NOVO', diasNoStatusAtual: 3, severidade: 'PRIORIDADE' }),
    card({ quarentenaId: 'atencao-2d', status: 'NOVO', diasNoStatusAtual: 2, severidade: 'ATENCAO' }),
    card({ quarentenaId: 'prioridade-9d', status: 'NOVO', diasNoStatusAtual: 9, severidade: 'PRIORIDADE' }),
  ];
  const ordem = selecionarNotificacoes(cards, 'CX', {}).map((c) => c.quarentenaId);
  assert.deepEqual(ordem, ['prioridade-9d', 'prioridade-3d', 'atencao-2d', 'ok-hoje']);
});

test('lista vazia não quebra', () => {
  assert.deepEqual(selecionarNotificacoes([], 'CX', {}), []);
});

test('ADMIN registrou observação notifica o CX, e não o contrário', () => {
  const cards = [
    card({
      quarentenaId: 'A', status: 'EM_TRATATIVA', diasNoStatusAtual: 1, severidade: 'OK',
      atualizadoEm: '2026-09-28T10:00:00.000Z', atualizadoPorPerfil: 'ADMIN',
    }),
  ];
  assert.equal(selecionarNotificacoes(cards, 'CX', {}).length, 1);
  assert.equal(selecionarNotificacoes(cards, 'ADMIN', {}).length, 0);
});

test('atualização já vista some da notificação', () => {
  const cards = [
    card({
      quarentenaId: 'A', status: 'EM_TRATATIVA', diasNoStatusAtual: 1, severidade: 'OK',
      atualizadoEm: '2026-09-28T10:00:00.000Z', atualizadoPorPerfil: 'ADMIN',
    }),
  ];
  assert.equal(selecionarNotificacoes(cards, 'CX', { A: '2026-09-28T10:00:00.000Z' }).length, 0);
});

test('card com atualização de outro perfil não duplica em "parado 2+ dias"', () => {
  const cards = [
    card({
      quarentenaId: 'A', status: 'EM_TRATATIVA', diasNoStatusAtual: 5, severidade: 'PRIORIDADE',
      atualizadoEm: '2026-09-28T10:00:00.000Z', atualizadoPorPerfil: 'ADMIN',
    }),
  ];
  assert.equal(selecionarNotificacoes(cards, 'CX', {}).length, 1);
});

// O backend devolve todo card sempre, inclusive o que nunca foi meu (dono de
// outro perfil) — pra busca da Quarentena conseguir achar um card enviado.
// Aqui é onde isso teria que ser barrado: card que nunca foi meu não pode
// virar notificação nem em "atualizado" nem em "parado 2+ dias".
test('card Em tratativa que nunca foi meu (donoPerfil de outro perfil) nunca notifica', () => {
  const cards = [
    card({
      quarentenaId: 'A', status: 'EM_TRATATIVA', diasNoStatusAtual: 5, severidade: 'PRIORIDADE',
      atualizadoEm: '2026-09-28T10:00:00.000Z', atualizadoPorPerfil: 'CX', donoPerfil: 'CX',
    }),
  ];
  assert.equal(selecionarNotificacoes(cards, 'ADMIN', {}).length, 0);
  // Mas continua notificando normalmente pra quem o card realmente é.
  assert.equal(selecionarNotificacoes(cards, 'CX', {}).length, 1);
});

test('notificação de atualização vem antes das urgentes, mais nova primeiro', () => {
  const cards = [
    card({
      quarentenaId: 'urgente', status: 'NOVO', diasNoStatusAtual: 9, severidade: 'PRIORIDADE',
    }),
    card({
      quarentenaId: 'atualizacao-antiga', status: 'EM_TRATATIVA', diasNoStatusAtual: 0, severidade: 'OK',
      atualizadoEm: '2026-09-28T08:00:00.000Z', atualizadoPorPerfil: 'ADMIN',
    }),
    card({
      quarentenaId: 'atualizacao-nova', status: 'EM_TRATATIVA', diasNoStatusAtual: 0, severidade: 'OK',
      atualizadoEm: '2026-09-28T10:00:00.000Z', atualizadoPorPerfil: 'ADMIN',
    }),
  ];
  const ordem = selecionarNotificacoes(cards, 'CX', {}).map((c) => c.quarentenaId);
  assert.deepEqual(ordem, ['atualizacao-nova', 'atualizacao-antiga', 'urgente']);
});

// COMUNICADO só pra Admin agir (cancelar a devolução no pedido) — CX não
// tem nada a fazer ali, então nunca deve virar notificação pra ele.
test('card COMUNICADO parado notifica Admin mas não CX', () => {
  const cards = [card({ quarentenaId: 'A', status: 'COMUNICADO', diasNoStatusAtual: 5, severidade: 'PRIORIDADE' })];
  assert.equal(selecionarNotificacoes(cards, 'ADMIN', {}, true).length, 1);
  assert.equal(selecionarNotificacoes(cards, 'CX', {}, false).length, 0);
});

test('card COMUNICADO some do Admin sem o 4º parâmetro (default ehAdmin=false)', () => {
  const cards = [card({ quarentenaId: 'A', status: 'COMUNICADO', diasNoStatusAtual: 5, severidade: 'PRIORIDADE' })];
  assert.equal(selecionarNotificacoes(cards, 'ADMIN', {}).length, 0);
});

test('filtrarEOrdenarPorLeitura — não lida sempre antes de lida, mesmo sendo menos urgente', () => {
  const cards = [
    card({ quarentenaId: 'prioridade-lida', severidade: 'PRIORIDADE' }),
    card({ quarentenaId: 'ok-nao-lida', severidade: 'OK' }),
  ];
  const agora = Date.now();
  const ordem = filtrarEOrdenarPorLeitura(cards, { 'prioridade-lida': agora }, agora).map((c) => c.quarentenaId);
  assert.deepEqual(ordem, ['ok-nao-lida', 'prioridade-lida']);
});

test('filtrarEOrdenarPorLeitura — lida some da lista depois de 30min', () => {
  const cards = [card({ quarentenaId: 'A' })];
  const agora = Date.now();
  const lidaRecente = filtrarEOrdenarPorLeitura(cards, { A: agora - 29 * 60_000 }, agora);
  assert.equal(lidaRecente.length, 1);
  const lidaAntiga = filtrarEOrdenarPorLeitura(cards, { A: agora - 31 * 60_000 }, agora);
  assert.equal(lidaAntiga.length, 0);
});

test('filtrarEOrdenarPorLeitura — não lida nunca some, só a lida depois do tempo', () => {
  const cards = [card({ quarentenaId: 'A' })];
  const agora = Date.now();
  assert.equal(filtrarEOrdenarPorLeitura(cards, {}, agora).length, 1);
});
