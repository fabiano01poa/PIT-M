import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  chavesPermissaoInvalidas, chavesPermissaoValidas, parsePermissoesCustomizadas, permissoesEfetivasDe,
  serializarPermissoesCustomizadas, PERFIL, PERMISSOES,
} from '../server/schema';
import { requirePermissao } from '../server/auth';

// ─────────────────────────────────────────────── permissoesEfetivasDe

test('permissoesEfetivasDe: lista customizada não-vazia SUBSTITUI o perfil (não soma)', () => {
  const r = permissoesEfetivasDe(PERFIL.OPERACAO, ['quarentena']);
  assert.deepEqual(r, ['quarentena']);
  // Confirma que não é união: "importar" está em PERMISSOES.OPERACAO mas não
  // foi pedido na lista customizada, então não pode sobrar aqui.
  assert.ok(!r.includes('importar'));
});

test('permissoesEfetivasDe: customizada undefined/null/[] cai no perfil', () => {
  assert.deepEqual(permissoesEfetivasDe(PERFIL.OPERACAO), PERMISSOES.OPERACAO);
  assert.deepEqual(permissoesEfetivasDe(PERFIL.OPERACAO, null), PERMISSOES.OPERACAO);
  assert.deepEqual(permissoesEfetivasDe(PERFIL.OPERACAO, []), PERMISSOES.OPERACAO);
});

test('permissoesEfetivasDe: chave desconhecida dentro da lista customizada é ignorada silenciosamente (não lança)', () => {
  assert.doesNotThrow(() => permissoesEfetivasDe(PERFIL.OPERACAO, ['quarentena', 'chave_invalida']));
  const r = permissoesEfetivasDe(PERFIL.OPERACAO, ['quarentena', 'chave_invalida']);
  assert.deepEqual(r, ['quarentena']);
});

test('permissoesEfetivasDe: lista customizada só com chave inválida esvazia e cai no perfil', () => {
  const r = permissoesEfetivasDe(PERFIL.OPERACAO, ['chave_invalida']);
  assert.deepEqual(r, PERMISSOES.OPERACAO);
});

test('permissoesEfetivasDe: duplicata na lista customizada não aparece 2x', () => {
  const r = permissoesEfetivasDe(PERFIL.OPERACAO, ['quarentena', 'quarentena']);
  assert.deepEqual(r, ['quarentena']);
});

// ─────────────────────────────────── parsePermissoesCustomizadas / serializarPermissoesCustomizadas

test('parsePermissoesCustomizadas: CSV simples vira array de chaves', () => {
  assert.deepEqual(parsePermissoesCustomizadas('quarentena,financeiro'), ['quarentena', 'financeiro']);
});

test('parsePermissoesCustomizadas: string vazia ou undefined vira null', () => {
  assert.equal(parsePermissoesCustomizadas(''), null);
  assert.equal(parsePermissoesCustomizadas(undefined), null);
});

test('serializarPermissoesCustomizadas: null ou [] vira string vazia', () => {
  assert.equal(serializarPermissoesCustomizadas(null), '');
  assert.equal(serializarPermissoesCustomizadas(undefined), '');
  assert.equal(serializarPermissoesCustomizadas([]), '');
});

test('parsePermissoesCustomizadas / serializarPermissoesCustomizadas: round-trip string -> array -> string', () => {
  const original = 'quarentena,financeiro,manual';
  const comoArray = parsePermissoesCustomizadas(original);
  assert.deepEqual(comoArray, ['quarentena', 'financeiro', 'manual']);
  assert.equal(serializarPermissoesCustomizadas(comoArray), original);
});

// ───────────────────────────────────── chavesPermissaoInvalidas / chavesPermissaoValidas

test('chavesPermissaoInvalidas/chavesPermissaoValidas: chave válida do catálogo passa', () => {
  assert.deepEqual(chavesPermissaoInvalidas(['quarentena', 'financeiro']), []);
  assert.equal(chavesPermissaoValidas(['quarentena', 'financeiro']), true);
});

test('chavesPermissaoInvalidas/chavesPermissaoValidas: chave inventada falha', () => {
  assert.deepEqual(chavesPermissaoInvalidas(['chave_invalida']), ['chave_invalida']);
  assert.equal(chavesPermissaoValidas(['chave_invalida']), false);
});

test('chavesPermissaoInvalidas: mistura de chave válida e inválida só aponta a inválida', () => {
  assert.deepEqual(chavesPermissaoInvalidas(['quarentena', 'chave_invalida']), ['chave_invalida']);
});

test('chavesPermissaoValidas: lista vazia conta como válida', () => {
  assert.equal(chavesPermissaoValidas([]), true);
});

// ────────────────────────────────────────────── catálogo "quarentena_genericos"

test('PERMISSOES.LOGISTICA tem "quarentena_genericos" mas NÃO tem "quarentena"', () => {
  assert.ok(PERMISSOES.LOGISTICA.includes('quarentena_genericos'));
  assert.ok(!PERMISSOES.LOGISTICA.includes('quarentena'));
});

test('PERMISSOES.ADMIN/CX/ESTOQUE têm "quarentena" E "quarentena_genericos"', () => {
  for (const perfil of ['ADMIN', 'CX', 'ESTOQUE'] as const) {
    assert.ok(PERMISSOES[perfil].includes('quarentena'), `${perfil} deveria ter "quarentena"`);
    assert.ok(PERMISSOES[perfil].includes('quarentena_genericos'), `${perfil} deveria ter "quarentena_genericos"`);
  }
});

test('PERMISSOES.OPERACAO/LEITURA não têm "quarentena" nem "quarentena_genericos"', () => {
  for (const perfil of ['OPERACAO', 'LEITURA'] as const) {
    assert.ok(!PERMISSOES[perfil].includes('quarentena'), `${perfil} não deveria ter "quarentena"`);
    assert.ok(!PERMISSOES[perfil].includes('quarentena_genericos'), `${perfil} não deveria ter "quarentena_genericos"`);
  }
});

test('"quarentena_genericos" existe no catálogo PERMISSOES_DISPONIVEIS', async () => {
  const { PERMISSOES_DISPONIVEIS } = await import('../server/schema');
  assert.ok(PERMISSOES_DISPONIVEIS.some((p) => p.chave === 'quarentena_genericos'));
});

// ─────────────────────────────────────────────────────── requirePermissao

/** req/res/next fake mínimo, só com o que o middleware de fato usa. */
function criarResFake() {
  const estado: { status: number | null; body: any } = { status: null, body: null };
  const res: any = {
    status(code: number) { estado.status = code; return res; },
    json(payload: any) { estado.body = payload; return res; },
  };
  return { res, estado };
}

test('requirePermissao: sessão SEM "permissoes" (JWT antigo) cai no fallback via perfil — ADMIN libera "usuarios"', () => {
  const mw = requirePermissao('usuarios');
  const req: any = { sessao: { usuario_id: 'U1', nome: 'A', email: 'a@a.com', perfil: PERFIL.ADMIN } };
  const { res, estado } = criarResFake();
  let chamouNext = false;
  mw(req, res, () => { chamouNext = true; });
  assert.equal(chamouNext, true);
  assert.equal(estado.status, null);
});

test('requirePermissao: sessão SEM "permissoes" (JWT antigo) cai no fallback via perfil — OPERACAO não acessa "usuarios"', () => {
  const mw = requirePermissao('usuarios');
  const req: any = { sessao: { usuario_id: 'U2', nome: 'B', email: 'b@b.com', perfil: PERFIL.OPERACAO } };
  const { res, estado } = criarResFake();
  let chamouNext = false;
  mw(req, res, () => { chamouNext = true; });
  assert.equal(chamouNext, false);
  assert.equal(estado.status, 403);
  assert.match(estado.body?.error || '', /usuarios/);
});

test('requirePermissao: sessão COM "permissoes" usa a lista do token, não recalcula do perfil', () => {
  const mw = requirePermissao('financeiro');
  // Perfil OPERACAO normalmente não tem "financeiro" (ver PERMISSOES.OPERACAO),
  // mas a permissão customizada já veio pronta no token — tem que valer.
  const req: any = {
    sessao: { usuario_id: 'U3', nome: 'C', email: 'c@c.com', perfil: PERFIL.OPERACAO, permissoes: ['financeiro'] },
  };
  const { res, estado } = criarResFake();
  let chamouNext = false;
  mw(req, res, () => { chamouNext = true; });
  assert.equal(chamouNext, true);
  assert.equal(estado.status, null);
});

test('requirePermissao: sessão COM "permissoes" bloqueia quando a permissão não está na lista do token', () => {
  const mw = requirePermissao('usuarios');
  const req: any = {
    sessao: { usuario_id: 'U4', nome: 'D', email: 'd@d.com', perfil: PERFIL.ADMIN, permissoes: ['importar'] },
  };
  const { res, estado } = criarResFake();
  let chamouNext = false;
  mw(req, res, () => { chamouNext = true; });
  assert.equal(chamouNext, false);
  assert.equal(estado.status, 403);
});
