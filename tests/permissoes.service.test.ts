/**
 * Testa atualizarUsuario (server/auth.ts) sem rede nenhuma — mesmo padrão de
 * tests/genericos.service.test.ts (mock.module em server/db.ts, ver
 * tests/helpers/fakeSheets.ts). Precisa da flag
 * `--experimental-test-module-mocks` (já em "test" do package.json), por
 * isso fica num arquivo ".service.test.ts" separado, igual
 * genericos.service.test.ts / comparativoTrimestral.service.test.ts.
 */
import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { criarFakeDb } from './helpers/fakeSheets';

const fakeDb = criarFakeDb();

mock.module('../server/db.ts', { cache: true, namedExports: fakeDb.exports });

const { atualizarUsuario, excluirUsuario } = await import('../server/auth');
const { ABAS, PERFIL, PERMISSOES } = await import('../server/schema');

let seq = 0;
function semearUsuario(overrides: Record<string, any> = {}) {
  seq += 1;
  const usuarioId = overrides.usuario_id || `USR_T${seq}`;
  return fakeDb.semearLinha(ABAS.USUARIOS, {
    usuario_id: usuarioId,
    nome: 'Fulano',
    email: `fulano${seq}@teste.com`,
    senha_hash: 'hash',
    perfil: PERFIL.ADMIN,
    ativo: 'SIM',
    precisa_redefinir_senha: 'NAO',
    ultimo_acesso: '',
    criado_em: '2026-01-01T00:00:00.000Z',
    atualizado_em: '2026-01-01T00:00:00.000Z',
    permissoes_customizadas: '',
    ...overrides,
  });
}

function linhaAtual(usuarioId: string) {
  return fakeDb.abas[ABAS.USUARIOS].find((u) => u.usuario_id === usuarioId);
}

test('atualizarUsuario: lista customizada que bate exatamente com o perfil final é canonicalizada pra vazio (herda do perfil)', async () => {
  const u = semearUsuario({ perfil: PERFIL.OPERACAO, permissoes_customizadas: '' });
  // Mesmo conjunto de PERMISSOES.CX, em ordem diferente — ordem não importa.
  const comOrdemDiferente = [...PERMISSOES.CX].reverse();

  await atualizarUsuario(u.usuario_id, { perfil: PERFIL.CX, permissoesCustomizadas: comOrdemDiferente }, 'OUTRO');

  const linha = linhaAtual(u.usuario_id);
  assert.equal(linha?.perfil, PERFIL.CX);
  assert.equal(linha?.permissoes_customizadas, '', 'deveria gravar vazio por bater com o perfil CX');
});

test('atualizarUsuario: chave desconhecida no patch é rejeitada e nunca grava nada', async () => {
  const u = semearUsuario({ permissoes_customizadas: 'importar' });

  await assert.rejects(
    () => atualizarUsuario(u.usuario_id, { permissoesCustomizadas: ['chave_invalida'] }, 'OUTRO'),
    /Permiss(ã|a)o desconhecida/,
  );

  // Linha não foi tocada — o throw acontece antes do atualizarLinha.
  const linha = linhaAtual(u.usuario_id);
  assert.equal(linha?.permissoes_customizadas, 'importar');
});

test('atualizarUsuario: bloqueia autoedição que faz a própria pessoa perder permissão sensível ("usuarios")', async () => {
  const u = semearUsuario({ perfil: PERFIL.ADMIN, permissoes_customizadas: '' });

  await assert.rejects(
    () => atualizarUsuario(u.usuario_id, { permissoesCustomizadas: ['importar'] }, u.usuario_id),
    /não pode remover sua própria permissão/,
  );

  // Nada mudou — nem perfil nem a customização.
  const linha = linhaAtual(u.usuario_id);
  assert.equal(linha?.permissoes_customizadas, '');
});

test('atualizarUsuario: edição de OUTRA pessoa removendo permissão sensível de um terceiro funciona sem erro QUANDO quem chama tem "admin"', async () => {
  const u = semearUsuario({ perfil: PERFIL.ADMIN, permissoes_customizadas: '' });

  await atualizarUsuario(u.usuario_id, { permissoesCustomizadas: ['importar'] }, 'CHAMADOR_DIFERENTE', ['admin']);

  const linha = linhaAtual(u.usuario_id);
  assert.equal(linha?.permissoes_customizadas, 'importar');
});

test('atualizarUsuario: bloqueia quem NÃO tem "admin" de remover permissão sensível de um terceiro (escalada: "usuarios" não vale como "admin")', async () => {
  const u = semearUsuario({ perfil: PERFIL.ADMIN, permissoes_customizadas: '' });

  // Chamador só tem "usuarios" (não "admin") — mesmo assim tentando tirar
  // acesso administrativo de um terceiro.
  await assert.rejects(
    () => atualizarUsuario(u.usuario_id, { permissoesCustomizadas: ['importar'] }, 'CHAMADOR_DIFERENTE', ['usuarios']),
    /Só quem tem a permiss(ã|a)o "admin"/,
  );

  const linha = linhaAtual(u.usuario_id);
  assert.equal(linha?.permissoes_customizadas, '', 'nada deveria ter sido gravado');
});

test('atualizarUsuario: bloqueia quem NÃO tem "admin" de PROMOVER um terceiro pra perfil ADMIN', async () => {
  const u = semearUsuario({ perfil: PERFIL.LEITURA, permissoes_customizadas: '' });

  await assert.rejects(
    () => atualizarUsuario(u.usuario_id, { perfil: PERFIL.ADMIN }, 'CHAMADOR_DIFERENTE', ['usuarios']),
    /Só quem tem a permiss(ã|a)o "admin"/,
  );

  const linha = linhaAtual(u.usuario_id);
  assert.equal(linha?.perfil, PERFIL.LEITURA, 'perfil não deveria ter mudado');
});

test('atualizarUsuario: admin consegue promover um terceiro pra perfil ADMIN', async () => {
  const u = semearUsuario({ perfil: PERFIL.LEITURA, permissoes_customizadas: '' });

  await atualizarUsuario(u.usuario_id, { perfil: PERFIL.ADMIN }, 'CHAMADOR_DIFERENTE', ['admin']);

  const linha = linhaAtual(u.usuario_id);
  assert.equal(linha?.perfil, PERFIL.ADMIN);
});

test('atualizarUsuario: bloqueia autoedição que perde permissão sensível trocando só o PERFIL (sem tocar em permissoesCustomizadas)', async () => {
  const u = semearUsuario({ perfil: PERFIL.ADMIN, permissoes_customizadas: '' });

  await assert.rejects(
    () => atualizarUsuario(u.usuario_id, { perfil: PERFIL.CX }, u.usuario_id, ['admin']),
    /não pode remover sua própria permissão/,
  );

  const linha = linhaAtual(u.usuario_id);
  assert.equal(linha?.perfil, PERFIL.ADMIN, 'perfil não deveria ter mudado');
});

test('atualizarUsuario: rejeita customizar permissões quando a coluna "permissoes_customizadas" ainda não existe na planilha (migração não rodada)', async () => {
  // Sem usar semearUsuario (que já poem a coluna vazia) — simula uma linha
  // real de ANTES da migração, sem a chave no objeto.
  seq += 1;
  const u = fakeDb.semearLinha(ABAS.USUARIOS, {
    usuario_id: `USR_T${seq}`,
    nome: 'Fulano',
    email: `fulano${seq}@teste.com`,
    senha_hash: 'hash',
    perfil: PERFIL.OPERACAO,
    ativo: 'SIM',
    precisa_redefinir_senha: 'NAO',
    ultimo_acesso: '',
    criado_em: '2026-01-01T00:00:00.000Z',
    atualizado_em: '2026-01-01T00:00:00.000Z',
  });

  await assert.rejects(
    () => atualizarUsuario(u.usuario_id, { permissoesCustomizadas: ['importar'] }, 'OUTRO', ['admin']),
    /coluna "permissoes_customizadas" ainda não existe/,
  );

  const linha = linhaAtual(u.usuario_id);
  assert.equal(linha?.nome, 'Fulano', 'nada deveria ter sido alterado');
});

test('atualizarUsuario: permissoesCustomizadas null explícito limpa a customização existente', async () => {
  const u = semearUsuario({ perfil: PERFIL.OPERACAO, permissoes_customizadas: 'quarentena' });

  await atualizarUsuario(u.usuario_id, { permissoesCustomizadas: null }, 'OUTRO');

  const linha = linhaAtual(u.usuario_id);
  assert.equal(linha?.permissoes_customizadas, '');
});

test('atualizarUsuario: rejeita perfil desconhecido sem gravar nada', async () => {
  const u = semearUsuario({ perfil: PERFIL.OPERACAO });

  await assert.rejects(
    () => atualizarUsuario(u.usuario_id, { perfil: 'PERFIL_INVENTADO' }, 'OUTRO', ['admin']),
    /Perfil desconhecido/,
  );

  const linha = linhaAtual(u.usuario_id);
  assert.equal(linha?.perfil, PERFIL.OPERACAO);
});

test('atualizarUsuario: bloqueia autodesativação (ativo: false na própria conta)', async () => {
  const u = semearUsuario({ perfil: PERFIL.ADMIN, ativo: 'SIM' });

  await assert.rejects(
    () => atualizarUsuario(u.usuario_id, { ativo: false }, u.usuario_id, ['admin']),
    /não pode desativar a própria conta/,
  );

  const linha = linhaAtual(u.usuario_id);
  assert.equal(linha?.ativo, 'SIM');
});

test('atualizarUsuario: chave "permissoesCustomizadas" ausente do patch preserva o que já estava gravado', async () => {
  const u = semearUsuario({ perfil: PERFIL.OPERACAO, permissoes_customizadas: 'quarentena' });

  await atualizarUsuario(u.usuario_id, { nome: 'Novo Nome' }, 'OUTRO');

  const linha = linhaAtual(u.usuario_id);
  assert.equal(linha?.nome, 'Novo Nome');
  assert.equal(linha?.permissoes_customizadas, 'quarentena');
});

// ─────────────────────────────────────────────── excluirUsuario

test('excluirUsuario: bloqueia excluir a própria conta', async () => {
  const u = semearUsuario({ perfil: PERFIL.OPERACAO });

  await assert.rejects(
    () => excluirUsuario(u.usuario_id, u.usuario_id, ['usuarios']),
    /não pode excluir a própria conta/,
  );

  assert.ok(linhaAtual(u.usuario_id), 'a linha não deveria ter sido removida');
});

test('excluirUsuario: usuário inexistente é rejeitado com erro claro', async () => {
  await assert.rejects(
    () => excluirUsuario('USR_NAO_EXISTE', 'OUTRO', ['admin']),
    /não encontrado/,
  );
});

test('excluirUsuario: bloqueia quem NÃO tem "admin" de excluir um terceiro com acesso sensível (escalada: "usuarios" não vale como "admin")', async () => {
  const u = semearUsuario({ perfil: PERFIL.ADMIN });

  await assert.rejects(
    () => excluirUsuario(u.usuario_id, 'CHAMADOR_DIFERENTE', ['usuarios']),
    /Só quem tem a permiss(ã|a)o "admin"/,
  );

  assert.ok(linhaAtual(u.usuario_id), 'a linha não deveria ter sido removida');
});

test('excluirUsuario: admin consegue excluir um terceiro com acesso sensível', async () => {
  const u = semearUsuario({ perfil: PERFIL.ADMIN });

  await excluirUsuario(u.usuario_id, 'CHAMADOR_DIFERENTE', ['admin']);

  assert.equal(linhaAtual(u.usuario_id), undefined);
});

test('excluirUsuario: qualquer um com "usuarios" consegue excluir um terceiro SEM acesso sensível', async () => {
  const u = semearUsuario({ perfil: PERFIL.OPERACAO });

  await excluirUsuario(u.usuario_id, 'CHAMADOR_DIFERENTE', ['usuarios']);

  assert.equal(linhaAtual(u.usuario_id), undefined);
});
