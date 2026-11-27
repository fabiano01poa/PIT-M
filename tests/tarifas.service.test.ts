/**
 * Testa criarTarifa/atualizarTarifa (server/service.ts) sem rede nenhuma —
 * mesmo padrão de tests/genericos.service.test.ts (mock.module em
 * server/db.ts, ver tests/helpers/fakeSheets.ts). Precisa da flag
 * `--experimental-test-module-mocks` (já em "test" do package.json), por
 * isso fica num arquivo ".service.test.ts" separado.
 */
import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { criarFakeDb } from './helpers/fakeSheets';

const fakeDb = criarFakeDb();

mock.module('../server/db.ts', { cache: true, namedExports: fakeDb.exports });

const { atualizarTarifa, criarTarifa } = await import('../server/service');
const { ABAS } = await import('../server/schema');

function tarifaAtual(id: string) {
  return fakeDb.abas[ABAS.TARIFAS].find((t) => t.tarifa_id === id);
}

const dadosBase = {
  modal: 'MOTO', provedor: 'É Pra Já', praca: 'SP', valor: 15, vigenciaInicio: '2026-01-01',
};

// ───────────────────────────────────────────────────────────── criarTarifa

test('criarTarifa: rejeita modal vazio', async () => {
  await assert.rejects(() => criarTarifa({ ...dadosBase, modal: '' }), /Modal.*obrigat/i);
});

test('criarTarifa: rejeita provedor vazio', async () => {
  await assert.rejects(() => criarTarifa({ ...dadosBase, provedor: '' }), /Provedor.*obrigat/i);
});

test('criarTarifa: rejeita praça vazia', async () => {
  await assert.rejects(() => criarTarifa({ ...dadosBase, praca: '' }), /Pra(ç|c)a.*obrigat/i);
});

test('criarTarifa: rejeita vigenciaInicio vazia', async () => {
  await assert.rejects(() => criarTarifa({ ...dadosBase, vigenciaInicio: '' }), /vig(ê|e)ncia.*obrigat/i);
});

test('criarTarifa: rejeita valor não-numérico', async () => {
  await assert.rejects(() => criarTarifa({ ...dadosBase, valor: 'abc' }), /maior que zero/i);
});

test('criarTarifa: rejeita valor zero ou negativo', async () => {
  await assert.rejects(() => criarTarifa({ ...dadosBase, valor: 0 }), /maior que zero/i);
  await assert.rejects(() => criarTarifa({ ...dadosBase, valor: -10 }), /maior que zero/i);
});

test('criarTarifa: rejeita vigenciaFim anterior a vigenciaInicio', async () => {
  await assert.rejects(
    () => criarTarifa({ ...dadosBase, vigenciaInicio: '2026-02-01', vigenciaFim: '2026-01-01' }),
    /fim da vig(ê|e)ncia.*antes do in(í|i)cio/i,
  );
});

test('criarTarifa: rejeita vigenciaInicio em formato que não é AAAA-MM-DD', async () => {
  await assert.rejects(
    () => criarTarifa({ ...dadosBase, vigenciaInicio: '01/02/2026' }),
    /formato AAAA-MM-DD/i,
  );
});

test('criarTarifa: aceita vigenciaFim vazia/ausente — tarifa "vigente", sem fim', async () => {
  const semCampo = await criarTarifa({ ...dadosBase });
  assert.equal(semCampo.vigencia_fim, '');

  const comVazia = await criarTarifa({ ...dadosBase, vigenciaFim: '' });
  assert.equal(comVazia.vigencia_fim, '');
});

test('criarTarifa: aceita provedor/modal/praça com string nova (texto livre, sem validar contra enum)', async () => {
  const registro = await criarTarifa({
    modal: 'MODAL_NOVO_INVENTADO', provedor: 'PROVEDOR_NOVO_INVENTADO', praca: 'PRACA_NOVA_INVENTADA',
    valor: 20, vigenciaInicio: '2026-01-01',
  });

  assert.equal(registro.modal, 'MODAL_NOVO_INVENTADO');
  assert.equal(registro.provedor, 'PROVEDOR_NOVO_INVENTADO');
  assert.equal(registro.praca, 'PRACA_NOVA_INVENTADA');
});

test('criarTarifa: sucesso grava id via proximoId e os campos normalizados (maiúsculo+trim)', async () => {
  const registro = await criarTarifa({ ...dadosBase, vigenciaFim: '2026-12-31' });

  assert.ok(registro.tarifa_id);
  assert.equal(registro.modal, 'MOTO');
  // 'É Pra Já' (dadosBase) vira maiúsculo — buscarTarifaVigente compara com
  // '===' exato, então provedor/modal/praça precisam estar normalizados pra
  // nunca dar "não encontrado" por diferença de caixa.
  assert.equal(registro.provedor, 'É PRA JÁ');
  assert.equal(registro.praca, 'SP');
  assert.equal(registro.valor, 15);
  assert.equal(registro.vigencia_inicio, '2026-01-01');
  assert.equal(registro.vigencia_fim, '2026-12-31');

  const linha = tarifaAtual(registro.tarifa_id);
  assert.equal(linha?.valor, 15);
});

// ─────────────────────────────────────────────────────────── atualizarTarifa

test('atualizarTarifa: id inexistente é rejeitado com erro claro', async () => {
  await assert.rejects(() => atualizarTarifa('TAR_NAO_EXISTE', { valor: 10 }), /não encontrada/i);
});

test('atualizarTarifa: só aplica os campos presentes no patch — o resto da linha fica como estava', async () => {
  const criada = await criarTarifa({ ...dadosBase, praca: 'RJ' });

  await atualizarTarifa(criada.tarifa_id, { valor: 30 });

  const linha = tarifaAtual(criada.tarifa_id);
  assert.equal(linha?.valor, 30);
  // Campos que não vieram no patch continuam intactos (já normalizados
  // desde a criação — ver teste de criarTarifa).
  assert.equal(linha?.modal, 'MOTO');
  assert.equal(linha?.provedor, 'É PRA JÁ');
  assert.equal(linha?.praca, 'RJ');
  assert.equal(linha?.vigencia_inicio, '2026-01-01');
});

test('atualizarTarifa: patch usa as mesmas chaves camelCase de criarTarifa (vigenciaInicio/vigenciaFim)', async () => {
  const criada = await criarTarifa({ ...dadosBase });

  await atualizarTarifa(criada.tarifa_id, { vigenciaInicio: '2026-03-01', vigenciaFim: '2026-06-30' });

  const linha = tarifaAtual(criada.tarifa_id);
  assert.equal(linha?.vigencia_inicio, '2026-03-01');
  assert.equal(linha?.vigencia_fim, '2026-06-30');
});

test('atualizarTarifa: rejeita valor <= 0 vindo no patch, sem gravar nada', async () => {
  const criada = await criarTarifa({ ...dadosBase });

  await assert.rejects(() => atualizarTarifa(criada.tarifa_id, { valor: 0 }), /maior que zero/i);

  const linha = tarifaAtual(criada.tarifa_id);
  assert.equal(linha?.valor, 15, 'valor original não deveria ter mudado');
});

test('atualizarTarifa: rejeita vigenciaFim anterior a vigenciaInicio já gravada, quando só vigenciaFim vem no patch', async () => {
  const criada = await criarTarifa({ ...dadosBase, vigenciaInicio: '2026-05-01' });

  await assert.rejects(
    () => atualizarTarifa(criada.tarifa_id, { vigenciaFim: '2026-01-01' }),
    /fim da vig(ê|e)ncia.*antes do in(í|i)cio/i,
  );

  const linha = tarifaAtual(criada.tarifa_id);
  assert.equal(linha?.vigencia_fim, '', 'não deveria ter gravado o fim inválido');
});

test('atualizarTarifa: rejeita vigenciaInicio vazia vinda explicitamente no patch', async () => {
  const criada = await criarTarifa({ ...dadosBase });

  await assert.rejects(() => atualizarTarifa(criada.tarifa_id, { vigenciaInicio: '' }), /obrigat/i);
});
