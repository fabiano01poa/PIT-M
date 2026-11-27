/**
 * Testa o fluxo de estoque genérico em server/service.ts sem rede nenhuma —
 * substitui server/db.ts e server/estoqueExterno.ts inteiros por uma
 * "planilha" em memória (ver tests/helpers/fakeSheets.ts) usando
 * `node:test`'s `mock.module`. Esse recurso é experimental e exige a flag
 * `--experimental-test-module-mocks` no `tsx --test` (daí este arquivo
 * rodar à parte dos demais, ver package.json) — sem a flag, `mock.module`
 * não existe e este arquivo falha já no topo, antes de qualquer teste.
 *
 * O mock é registrado 1x, no topo do módulo, antes de importar
 * server/service.ts: todo `test()` abaixo compartilha a mesma "planilha" em
 * memória, então cada um usa um quarentena_id/item_id/generico_id próprio
 * (ver semearCardTimeOut) pra não disputar linha com os outros.
 */
import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { criarFakeDb, criarFakeEstoqueExterno, PREFIXO_ERRO_ALINHAMENTO } from './helpers/fakeSheets';

const fakeDb = criarFakeDb();
const fakeEstoque = criarFakeEstoqueExterno();

mock.module('../server/db.ts', { cache: true, namedExports: fakeDb.exports });
mock.module('../server/estoqueExterno.ts', { cache: true, namedExports: fakeEstoque.exports });

const { criarGenericoDeQuarentena, reenviarGenerico } = await import('../server/service');
const { ABAS, RESOLUCAO_QUARENTENA, STATUS_ENVIO_GENERICO, STATUS_ITEM, STATUS_QUARENTENA } = await import('../server/schema');

let seq = 0;
function semearCardTimeOut() {
  seq += 1;
  const quarentenaId = `QRT_T${seq}`;
  const itemId = `ITEM_T${seq}`;
  fakeDb.semearLinha(ABAS.ITENS, { item_id: itemId, status_item: STATUS_ITEM.QUARENTENA, praca: 'SP' });
  fakeDb.semearLinha(ABAS.QUARENTENA, {
    quarentena_id: quarentenaId, item_id: itemId, status: STATUS_QUARENTENA.TIME_OUT,
    aberto_em: '2026-09-01T10:00:00.000Z', motivo_principal: 'Mais de 2 tentativas de coleta',
  });
  return { quarentenaId, itemId };
}

const dadosGenericos = {
  descricao: 'Pastilha de freio', codigo: 'PD1', marca: 'COBREQ', nova_qtd: 2, cliente: 'Cliente X', preco_unit_compra: 10,
};

test('criarGenericoDeQuarentena: recusa card que não está em TIME_OUT', async () => {
  seq += 1;
  const quarentenaId = `QRT_NOVO${seq}`;
  fakeDb.semearLinha(ABAS.QUARENTENA, {
    quarentena_id: quarentenaId, item_id: '', status: STATUS_QUARENTENA.NOVO, aberto_em: '2026-09-01T10:00:00.000Z',
  });
  await assert.rejects(
    () => criarGenericoDeQuarentena(quarentenaId, dadosGenericos, 'USR1'),
    /Time-out/,
  );
});

test('criarGenericoDeQuarentena: card TIME_OUT com estoque_generico já vinculado RETOMA e finaliza (não recusa)', async () => {
  const { quarentenaId } = semearCardTimeOut();
  // Simula uma tentativa anterior que criou o estoque_generico local mas
  // caiu antes de finalizar o card (ex: SheetsIndisponivel no meio do
  // caminho) — ainda PENDENTE, sem id_stock reservado.
  fakeDb.semearLinha(ABAS.ESTOQUE_GENERICO, {
    generico_id: 'GEN999999', quarentena_id: quarentenaId, origem: 'QUARENTENA',
    descricao: 'Pastilha de freio', codigo: 'PD1', marca: 'COBREQ', cliente: 'Cliente X',
    nova_qtd: 2, quant_estoque: 2, preco_unit_compra: 10, preco_total_compra: 20,
    status_envio: STATUS_ENVIO_GENERICO.PENDENTE, erro_envio: '', tentativas_envio: 0, id_stock: '',
  });

  const resultado = await criarGenericoDeQuarentena(quarentenaId, dadosGenericos, 'USR1');
  assert.equal(resultado.genericoId, 'GEN999999');
  assert.equal(resultado.envio.ok, true);

  const cardFinal = fakeDb.abas[ABAS.QUARENTENA].find((c) => c.quarentena_id === quarentenaId);
  assert.equal(cardFinal?.status, STATUS_QUARENTENA.FINALIZADO);
  assert.equal(cardFinal?.resolucao_tipo, RESOLUCAO_QUARENTENA.ESTOQUE_GENERICO);

  const registro = fakeDb.abas[ABAS.ESTOQUE_GENERICO].find((g) => g.generico_id === 'GEN999999');
  assert.equal(registro?.status_envio, STATUS_ENVIO_GENERICO.ENVIADO);
  assert.ok(registro?.id_stock);

  // Não duplicou: continua existindo só 1 lançamento vinculado a esse card.
  const vinculados = fakeDb.abas[ABAS.ESTOQUE_GENERICO].filter((g) => g.quarentena_id === quarentenaId);
  assert.equal(vinculados.length, 1);
});

test('criarGenericoDeQuarentena: card já FINALIZADO com estoque_generico vinculado recusa (duplicata de clique)', async () => {
  const { quarentenaId } = semearCardTimeOut();
  fakeDb.semearLinha(ABAS.ESTOQUE_GENERICO, { generico_id: 'GEN888888', quarentena_id: quarentenaId });

  const cards = fakeDb.abas[ABAS.QUARENTENA];
  const card = cards.find((c) => c.quarentena_id === quarentenaId)!;
  card.status = STATUS_QUARENTENA.FINALIZADO;

  await assert.rejects(
    () => criarGenericoDeQuarentena(quarentenaId, dadosGenericos, 'USR1'),
    /já gerou o lançamento/,
  );
});

test('criarGenericoDeQuarentena: sucesso finaliza o card com ESTOQUE_GENERICO e status FINALIZADO', async () => {
  const { quarentenaId } = semearCardTimeOut();

  const resultado = await criarGenericoDeQuarentena(quarentenaId, dadosGenericos, 'USR1');
  assert.equal(resultado.envio.ok, true);

  const cardFinal = fakeDb.abas[ABAS.QUARENTENA].find((c) => c.quarentena_id === quarentenaId);
  assert.equal(cardFinal?.status, STATUS_QUARENTENA.FINALIZADO);
  assert.equal(cardFinal?.resolucao_tipo, RESOLUCAO_QUARENTENA.ESTOQUE_GENERICO);

  const registro = fakeDb.abas[ABAS.ESTOQUE_GENERICO].find((g) => g.generico_id === resultado.genericoId);
  assert.equal(registro?.status_envio, STATUS_ENVIO_GENERICO.ENVIADO);
  assert.ok(registro?.id_stock);
});

test('reenviarGenerico: recusa registro já ENVIADO', async () => {
  fakeDb.semearLinha(ABAS.ESTOQUE_GENERICO, { generico_id: 'GEN_ENV1', status_envio: STATUS_ENVIO_GENERICO.ENVIADO });

  await assert.rejects(
    () => reenviarGenerico('GEN_ENV1', 'USR1'),
    /já foi enviado/,
  );
});

test('falha no envio externo: o registro local continua existindo com status_envio ERRO (nunca perde o registro)', async () => {
  const { quarentenaId } = semearCardTimeOut();
  fakeEstoque.estado.falhaProximoAnexo = 'Falha simulada de rede';

  const resultado = await criarGenericoDeQuarentena(quarentenaId, dadosGenericos, 'USR1');
  assert.equal(resultado.envio.ok, false);
  assert.ok(resultado.envio.erro);

  // O card de quarentena ainda tem que ter sido resolvido — a falha é só do
  // sistema externo, não pode travar a resolução da quarentena.
  const cardFinal = fakeDb.abas[ABAS.QUARENTENA].find((c) => c.quarentena_id === quarentenaId);
  assert.equal(cardFinal?.status, STATUS_QUARENTENA.FINALIZADO);

  const registro = fakeDb.abas[ABAS.ESTOQUE_GENERICO].find((g) => g.generico_id === resultado.genericoId);
  assert.ok(registro, 'o registro local de estoque_generico tem que continuar existindo mesmo com a falha externa');
  assert.equal(registro?.status_envio, STATUS_ENVIO_GENERICO.ERRO);
  assert.ok(registro?.erro_envio);
});

test('erro de alinhamento no append: marca o registro pra conferência manual; reenviarGenerico recusa reenviar sozinho (evita duplicar linha errada)', async () => {
  const { quarentenaId } = semearCardTimeOut();
  fakeEstoque.estado.falhaProximoAnexo = `${PREFIXO_ERRO_ALINHAMENTO}gravação fora da coluna A (simulado)`;

  const resultado = await criarGenericoDeQuarentena(quarentenaId, dadosGenericos, 'USR1');
  assert.equal(resultado.envio.ok, false);

  const registro = fakeDb.abas[ABAS.ESTOQUE_GENERICO].find((g) => g.generico_id === resultado.genericoId);
  assert.equal(registro?.status_envio, STATUS_ENVIO_GENERICO.ERRO);
  // Checa a frase em minúsculo (não depende de dobra de maiúscula/minúscula
  // com acento no regex) — aparece tanto no erro_envio quanto na recusa do reenvio abaixo.
  assert.match(registro?.erro_envio || '', /conferência manual/);

  const linhasExternasAntes = fakeEstoque.estado.linhasExternas.length;
  await assert.rejects(
    () => reenviarGenerico(resultado.genericoId, 'USR1'),
    /conferência manual/,
  );
  // Recusou ANTES de tentar de novo — não anexou nenhuma linha externa nova
  // (não duplicou a linha desalinhada).
  assert.equal(fakeEstoque.estado.linhasExternas.length, linhasExternasAntes);
});
