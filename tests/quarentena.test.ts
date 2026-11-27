import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cardTemMotivo, filtrarCards, MOTIVOS_FILTRO, ordenarColuna } from '../src/components/TabQuarentena';
import { CardQuarentena, Severidade, StatusQuarentena } from '../src/types';
import { cardEhMeu, temAtualizacaoNova } from '../src/utils/quarentenaVistos';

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

const BASE = [
  card({ quarentenaId: 'QRT000019', itemId: '576333', clienteNome: 'BOSCH SERVICE VIALLI' }),
  card({ quarentenaId: 'QRT000011', itemId: '577034', clienteNome: 'BOSCH SERVICE VIALLI' }),
  card({ quarentenaId: 'QRT000023', itemId: '585973', clienteNome: 'TP AUTO MECÂNICA' }),
  card({ quarentenaId: 'QRT000030', itemId: '590384', clienteNome: 'OFICINA VETOR' }),
];

test('busca vazia devolve tudo, inclusive só espaços', () => {
  assert.equal(filtrarCards(BASE, '').length, 4);
  assert.equal(filtrarCards(BASE, '   ').length, 4);
});

test('acha pelo código do card, com ou sem caixa', () => {
  assert.deepEqual(filtrarCards(BASE, 'QRT000023').map((c) => c.itemId), ['585973']);
  assert.deepEqual(filtrarCards(BASE, 'qrt000023').map((c) => c.itemId), ['585973']);
});

test('acha pelo ID do item, inteiro ou pedaço', () => {
  assert.deepEqual(filtrarCards(BASE, '590384').map((c) => c.quarentenaId), ['QRT000030']);
  assert.equal(filtrarCards(BASE, '577').length, 1);
});

test('acha pelo nome do cliente ignorando acento e caixa', () => {
  // "MECÂNICA" no banco tem acento; ninguém digita o circunflexo na busca.
  assert.equal(filtrarCards(BASE, 'mecanica').length, 1);
  assert.equal(filtrarCards(BASE, 'MECÂNICA').length, 1);
});

test('nome que se repete traz todos os cards daquele cliente', () => {
  assert.equal(filtrarCards(BASE, 'vialli').length, 2);
});

test('cada palavra pode cair num campo diferente', () => {
  // "vialli 576" = nome do cliente + pedaço do ID, sem lembrar o ID inteiro.
  assert.deepEqual(filtrarCards(BASE, 'vialli 576').map((c) => c.quarentenaId), ['QRT000019']);
});

test('termo que não existe devolve lista vazia, não a lista inteira', () => {
  assert.deepEqual(filtrarCards(BASE, 'xpto'), []);
});

test('cliente vazio não quebra a busca', () => {
  const semCliente = [card({ quarentenaId: 'QRT000001', itemId: '', clienteNome: '' })];
  assert.equal(filtrarCards(semCliente, 'qrt000001').length, 1);
  assert.equal(filtrarCards(semCliente, 'fulano').length, 0);
});

test('acha pelo número do pedido', () => {
  const comPedido = [...BASE, card({ quarentenaId: 'QRT000040', itemId: '', clienteNome: 'LOJA X', numeroPedido: 'PED-998877' })];
  assert.deepEqual(filtrarCards(comPedido, 'PED-998877').map((c) => c.quarentenaId), ['QRT000040']);
  assert.deepEqual(filtrarCards(comPedido, 'ped-998877').map((c) => c.quarentenaId), ['QRT000040']);
});

test('temAtualizacaoNova: nunca visto é sempre novo', () => {
  const c = card({ atualizadoEm: '2026-09-28T10:00:00.000Z' });
  assert.equal(temAtualizacaoNova(c, {}), true);
});

test('temAtualizacaoNova: visto antes da última atualização continua novo', () => {
  const c = card({ quarentenaId: 'QRT000001', atualizadoEm: '2026-09-28T10:00:00.000Z' });
  assert.equal(temAtualizacaoNova(c, { QRT000001: '2026-09-27T10:00:00.000Z' }), true);
});

test('temAtualizacaoNova: visto na hora exata da última atualização não é mais novo', () => {
  const c = card({ quarentenaId: 'QRT000001', atualizadoEm: '2026-09-28T10:00:00.000Z' });
  assert.equal(temAtualizacaoNova(c, { QRT000001: '2026-09-28T10:00:00.000Z' }), false);
});

// ordenarColuna: botão de ordenar no cabeçalho de cada coluna do Kanban —
// "recentes"/"antigos" cobrem tanto "recém-abertos" (Novo) quanto "mais/menos
// tempo em tratativa" (Em tratativa), já que os dois só invertem o sentido da
// mesma comparação por dataReferencia.
const A = card({ quarentenaId: 'A', dataReferencia: '2026-09-10', atualizadoEm: '2026-09-20T10:00:00.000Z' });
const B = card({ quarentenaId: 'B', dataReferencia: '2026-09-25', atualizadoEm: '2026-09-15T10:00:00.000Z' });
const C = card({ quarentenaId: 'C', dataReferencia: '2026-09-18', atualizadoEm: '2026-09-28T10:00:00.000Z' });

test('ordenarColuna: "recentes" põe a dataReferencia mais nova primeiro (recém-abertos)', () => {
  const ordem = ordenarColuna([A, B, C], 'recentes', 'NOVO').map((c) => c.quarentenaId);
  assert.deepEqual(ordem, ['B', 'C', 'A']);
});

test('ordenarColuna: "antigos" põe a dataReferencia mais velha primeiro (mais tempo no status)', () => {
  const ordem = ordenarColuna([A, B, C], 'antigos', 'NOVO').map((c) => c.quarentenaId);
  assert.deepEqual(ordem, ['A', 'C', 'B']);
});

test('ordenarColuna: "padrao" em Em tratativa mantém o comportamento de sempre — atualizadoEm mais recente primeiro', () => {
  const ordem = ordenarColuna([A, B, C], 'padrao', 'EM_TRATATIVA').map((c) => c.quarentenaId);
  assert.deepEqual(ordem, ['C', 'A', 'B']);
});

test('ordenarColuna: "padrao" fora de Em tratativa não reordena nada', () => {
  const ordem = ordenarColuna([A, B, C], 'padrao', 'NOVO').map((c) => c.quarentenaId);
  assert.deepEqual(ordem, ['A', 'B', 'C']);
});

// cardEhMeu: decide se um card Em tratativa está na minha fila — o backend
// devolve todo card sempre (pra busca achar um enviado, ver TabQuarentena),
// então essa é a única barreira que ainda esconde card que não é meu.
test('cardEhMeu: NOVO/TIME_OUT/FINALIZADO não têm dono, sempre é meu', () => {
  const c = card({ status: 'NOVO', donoPerfil: 'ADMIN' });
  assert.equal(cardEhMeu(c, 'CX'), true);
  assert.equal(cardEhMeu({ ...c, status: 'TIME_OUT' }, 'CX'), true);
  assert.equal(cardEhMeu({ ...c, status: 'FINALIZADO' }, 'CX'), true);
});

test('cardEhMeu: EM_TRATATIVA só é meu se donoPerfil bater com o meu perfil', () => {
  const c = card({ status: 'EM_TRATATIVA', donoPerfil: 'CX' });
  assert.equal(cardEhMeu(c, 'CX'), true);
  assert.equal(cardEhMeu(c, 'ADMIN'), false);
});

test('cardEhMeu: EM_TRATATIVA sem donoPerfil (card antigo) é meu pros dois', () => {
  const c = card({ status: 'EM_TRATATIVA', donoPerfil: '' });
  assert.equal(cardEhMeu(c, 'CX'), true);
  assert.equal(cardEhMeu(c, 'ADMIN'), true);
});

// cardTemMotivo: filtro por motivo do cabeçalho de cada coluna (botaoFiltro) —
// só os motivos pré-definidos dos 2 formulários de abertura, nunca motivo
// digitado livre virando opção própria na lista.
test('cardTemMotivo: filtro vazio ("Todos os motivos") aceita qualquer card', () => {
  const c = card({ motivoPrincipal: 'Fora da politica -Sem Embalagem ou Danificada' });
  assert.equal(cardTemMotivo(c, ''), true);
});

test('cardTemMotivo: motivo fixo só bate com o mesmo motivo exato', () => {
  const c = card({ motivoPrincipal: 'Fora da politica - Marcas de uso/aplicação' });
  assert.equal(cardTemMotivo(c, 'Fora da politica - Marcas de uso/aplicação'), true);
  assert.equal(cardTemMotivo(c, 'Fora da politica -Sem Embalagem ou Danificada'), false);
});

test('cardTemMotivo: "Outro" bate com motivo digitado livre (não é nenhum dos fixos)', () => {
  const livre = card({ motivoPrincipal: 'Peça errada entregue por engano' });
  assert.equal(cardTemMotivo(livre, 'Outro (especifique)'), true);
});

test('cardTemMotivo: "Outro" não bate com um motivo fixo', () => {
  const fixo = card({ motivoPrincipal: 'Fora da politica -Sem Embalagem ou Danificada' });
  assert.equal(cardTemMotivo(fixo, 'Outro (especifique)'), false);
});

test('MOTIVOS_FILTRO: só os motivos fixos dos 2 formulários + "Outro", sem duplicar nem inventar', () => {
  assert.deepEqual(MOTIVOS_FILTRO, [
    'Mais de 2 tentativas de coleta', 'Endereço não localizado', 'Item sem solicitação de devolução',
    'Item sem histórico de compra', 'Devolvido com Solicitação Negada',
    'Fora da politica -Sem Embalagem ou Danificada', 'Fora da politica - Marcas de uso/aplicação',
    'Enviado outro Item', 'Outro (especifique)',
  ]);
});

// Perfil ESTOQUE (Mecanilog) ganhou a permissão `quarentena` e se comporta
// como "lado admin" nesse toggle CX↔ADMIN — sem isso, um card com
// donoPerfil='ADMIN' desaparecia da fila de quem é ESTOQUE (igualdade
// estrita contra 'ADMIN' !== 'ESTOQUE').
test('cardEhMeu: perfil ESTOQUE conta como "lado admin"', () => {
  const comDonoAdmin = card({ status: 'EM_TRATATIVA', donoPerfil: 'ADMIN' });
  const comDonoCx = card({ status: 'EM_TRATATIVA', donoPerfil: 'CX' });
  assert.equal(cardEhMeu(comDonoAdmin, 'ESTOQUE'), true);
  assert.equal(cardEhMeu(comDonoCx, 'ESTOQUE'), false);
});
