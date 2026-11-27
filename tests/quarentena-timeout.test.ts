import assert from 'node:assert/strict';
import { test } from 'node:test';
import { precisaTimeout } from '../server/service';

const HOJE = new Date();
const diasAtras = (n: number) => {
  const d = new Date(HOJE);
  d.setDate(d.getDate() - n);
  return d.toISOString();
};

const base = { status: 'EM_TRATATIVA', motivo_principal: 'Item sem histórico de compra', aceito_em: '', aberto_em: '' };

test('precisaTimeout: card recente em tratativa não vira time-out', () => {
  assert.equal(precisaTimeout({ ...base, aceito_em: diasAtras(5) }, true), false);
});

// diasDesde() conta inclusivo (mesmo padrão do resto do app: algo que
// aconteceu "agora" já mostra "1 dia", não "0") — por isso o limite real de
// 15 dias corridos desde aceito_em já qualifica, não só a partir do 16º dia.
test('precisaTimeout: 14 dias corridos em tratativa ainda não vira (limite é 15)', () => {
  assert.equal(precisaTimeout({ ...base, aceito_em: diasAtras(14) }, true), false);
});

test('precisaTimeout: 15 dias corridos em tratativa vira time-out', () => {
  assert.equal(precisaTimeout({ ...base, aceito_em: diasAtras(15) }, true), true);
});

test('precisaTimeout: "Mais de 2 tentativas de coleta" segue a mesma regra dos outros motivos', () => {
  assert.equal(precisaTimeout({ ...base, motivo_principal: 'Mais de 2 tentativas de coleta', aceito_em: diasAtras(5) }, true), false);
  assert.equal(precisaTimeout({ ...base, motivo_principal: 'Mais de 2 tentativas de coleta', aceito_em: diasAtras(15) }, true), true);
});

test('precisaTimeout: só considera card EM_TRATATIVA — outros status não mudam', () => {
  assert.equal(precisaTimeout({ ...base, status: 'NOVO', aceito_em: diasAtras(40) }, true), false);
  assert.equal(precisaTimeout({ ...base, status: 'TIME_OUT', aceito_em: diasAtras(40) }, true), false);
  assert.equal(precisaTimeout({ ...base, status: 'FINALIZADO', aceito_em: diasAtras(40) }, true), false);
});

test('precisaTimeout: sem aceito_em, cai pra aberto_em', () => {
  assert.equal(precisaTimeout({ ...base, aceito_em: '', aberto_em: diasAtras(16) }, true), true);
  assert.equal(precisaTimeout({ ...base, aceito_em: '', aberto_em: diasAtras(5) }, true), false);
});

test('precisaTimeout: sem nenhum registro da CX no card, nunca vira time-out (mesmo vencido)', () => {
  assert.equal(precisaTimeout({ ...base, aceito_em: diasAtras(40) }, false), false);
});
