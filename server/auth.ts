/**
 * Sessão: JWT assinado, senha em bcrypt, usuários na aba `usuarios`.
 * Perfil desconhecido cai em LEITURA em vez de derrubar o login.
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config();
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';

import { anexar, atualizarLinha, excluirLinha, lerAba, proximoId } from './db';
import {
  ABAS, PERFIL, PERMISSOES, PERMISSOES_DISPONIVEIS, chavesPermissaoInvalidas, parsePermissoesCustomizadas,
  permissoesDe, permissoesEfetivasDe, serializarPermissoesCustomizadas,
} from './schema';

/** Chaves marcadas como sensíveis no catálogo (ver PERMISSOES_DISPONIVEIS) — usado
 * pelo bloqueio de autoedição em atualizarUsuario. */
const PERMISSOES_SENSIVEIS = PERMISSOES_DISPONIVEIS.filter((p) => p.sensivel).map((p) => p.chave);

const SEGREDO = process.env.JWT_SECRET || '';
const VALIDADE = '12h';
const COOKIE = 'pitm_sessao';

if (!SEGREDO) {
  console.warn('[auth] JWT_SECRET vazio no .env — usando segredo temporário; sessões caem a cada restart.');
}
const CHAVE = SEGREDO || `dev-${Math.random().toString(36).slice(2)}`;

export type Sessao = {
  usuario_id: string;
  nome: string;
  email: string;
  perfil: string;
  /**
   * Permissões efetivas calculadas no login (perfil + customizadas, ver
   * permissoesEfetivasDe em schema.ts) — já vêm prontas no JWT pra
   * requirePermissao não precisar reler a planilha a cada requisição.
   * Opcional só por retrocompatibilidade com token já emitido antes deste
   * campo existir (ver fallback em requirePermissao).
   */
  permissoes?: string[];
  /**
   * Calculado no login a partir de `precisa_redefinir_senha` da planilha —
   * o frontend usa pra bloquear o app com a tela de troca de senha
   * obrigatória até a pessoa trocar (ver TrocarSenhaObrigatoria). Fica
   * "congelado" no JWT por até 12h: se a pessoa troca a senha, o frontend
   * zera isso localmente sem esperar relogin (ver AuthContext).
   */
  precisaRedefinirSenha?: boolean;
};

declare global {
  namespace Express {
    interface Request {
      sessao?: Sessao;
    }
  }
}

/**
 * Exportado pra reemitir o token depois de trocar senha (zera `precisaRedefinirSenha`
 * sem esperar o JWT antigo vencer — ver /api/auth/trocar-senha em server.ts). Essa
 * reemissão espalha `req.sessao`, que já veio de `jwt.verify` e por isso carrega
 * `iat`/`exp` do token antigo — sem descartar os dois, `jwt.sign` rejeita porque
 * `expiresIn` conflita com um `exp` que já existe no payload.
 */
export function assinar(s: Sessao): string {
  const { exp, iat, ...limpo } = s as Sessao & { exp?: number; iat?: number };
  return jwt.sign(limpo, CHAVE, { expiresIn: VALIDADE });
}

/**
 * `sameSite: 'none'` só funciona com `secure: true` — por isso os dois
 * dependem de a requisição ser https. Em localhost (http, mesma origem) fica
 * como sempre foi (`lax`, sem secure). Atrás de proxy (preview hospedado tipo
 * AI Studio), `req.secure` só reflete a real conexão do navegador com
 * `app.set('trust proxy', 1)` configurado no server.ts.
 */
export function setCookieSessao(req: any, res: any, token: string) {
  const seguro = !!req.secure;
  res.cookie?.(COOKIE, token, {
    httpOnly: true, sameSite: seguro ? 'none' : 'lax', secure: seguro, maxAge: 12 * 60 * 60 * 1000,
  });
}

export function limparCookieSessao(res: any) {
  res.clearCookie?.(COOKIE);
}

function lerToken(req: any): string | null {
  const h = req.headers?.authorization || req.headers?.Authorization;
  if (h && typeof h === 'string' && h.toLowerCase().startsWith('bearer ')) {
    return h.slice(7).trim();
  }
  const cookie = req.headers?.cookie || '';
  const m = String(cookie).match(new RegExp(`${COOKIE}=([^;]+)`));
  return m ? decodeURIComponent(m[1]) : null;
}

export async function autenticar(email: string, senha: string) {
  const usuarios = await lerAba(ABAS.USUARIOS, { semCache: true });
  const alvo = usuarios.find(
    (u) => u.email.toLowerCase().trim() === String(email).toLowerCase().trim(),
  );
  // Mesma mensagem genérica em todo caminho de falha (e-mail não existe,
  // senha errada, usuário inativo) — mensagem específica permitiria
  // enumerar e-mail cadastrado/status da conta só tentando logar.
  const ERRO_GENERICO = 'E-mail ou senha inválidos';
  if (!alvo) return { ok: false as const, erro: ERRO_GENERICO };
  if (String(alvo.ativo).toUpperCase() === 'NAO') {
    return { ok: false as const, erro: ERRO_GENERICO };
  }

  const confere = await bcrypt.compare(String(senha), alvo.senha_hash || '');
  if (!confere) return { ok: false as const, erro: ERRO_GENERICO };

  const perfil = String(alvo.perfil || PERFIL.LEITURA).toUpperCase();
  const sessao: Sessao = {
    usuario_id: alvo.usuario_id,
    nome: alvo.nome,
    email: alvo.email,
    perfil,
    permissoes: permissoesEfetivasDe(perfil, parsePermissoesCustomizadas(alvo.permissoes_customizadas)),
    precisaRedefinirSenha: String(alvo.precisa_redefinir_senha).toUpperCase() === 'SIM',
  };

  atualizarLinha(ABAS.USUARIOS, alvo.__linha, { ultimo_acesso: new Date().toISOString() }, alvo)
    .catch((e) => console.warn('[auth] não atualizou ultimo_acesso:', e?.message));

  return {
    ok: true as const,
    token: assinar(sessao),
    sessao,
    precisaRedefinirSenha: sessao.precisaRedefinirSenha,
  };
}

export function requireAuth(req: any, res: any, next: any) {
  const token = lerToken(req);
  if (!token) {
    return res.status(401).json({ success: false, error: 'Sessão ausente. Faça login novamente.' });
  }
  try {
    req.sessao = jwt.verify(token, CHAVE) as Sessao;
    next();
  } catch {
    res.status(401).json({ success: false, error: 'Sessão expirada. Faça login novamente.' });
  }
}

export function requirePermissao(permissao: string) {
  return (req: any, res: any, next: any) => {
    const perfil = req.sessao?.perfil;
    // Fallback obrigatório: token assinado antes deste campo existir não tem
    // `permissoes` — sem o fallback, ele ficaria com 403 por até 12h (validade
    // do JWT) em vez de continuar herdando do perfil como sempre funcionou.
    const permissoes = req.sessao?.permissoes ?? permissoesDe(perfil);
    if (!permissoes.includes(permissao)) {
      return res.status(403).json({
        success: false,
        error: `Seu perfil (${perfil || 'desconhecido'}) não tem acesso a "${permissao}".`,
      });
    }
    next();
  };
}

/**
 * Libera se a sessão tiver QUALQUER UMA das permissões passadas — usado em
 * rotas de autocomplete compartilhadas por várias telas (ex. busca de
 * fornecedor, usada em Rota do dia, Quarentena e Mecanilog), onde exigir uma
 * chave só bloquearia perfis que legitimamente usam a busca a partir de
 * outra tela.
 */
export function requirerQualquerPermissao(...chaves: string[]) {
  return (req: any, res: any, next: any) => {
    const perfil = req.sessao?.perfil;
    const permissoes = req.sessao?.permissoes ?? permissoesDe(perfil);
    if (!chaves.some((c) => permissoes.includes(c))) {
      return res.status(403).json({
        success: false,
        error: `Seu perfil (${perfil || 'desconhecido'}) não tem acesso a essa busca.`,
      });
    }
    next();
  };
}

/**
 * `autorPermissoes` são as permissões efetivas de quem está autenticado
 * criando o usuário — exigido pra criar alguém já com acesso a área sensível
 * (ver PERMISSOES_SENSIVEIS). Sem isso, qualquer perfil com só "usuarios"
 * (não "admin") poderia criar um ADMIN novo e se promover por tabela.
 * `garantirAdminInicial` (bootstrap, aba vazia) passa `['admin']` direto,
 * já que nesse ponto não existe sessão nenhuma ainda.
 */
export async function criarUsuario(
  dados: { nome: string; email: string; perfil?: string; senhaInicial?: string },
  _autorId: string,
  autorPermissoes?: string[],
) {
  const usuarios = await lerAba(ABAS.USUARIOS, { semCache: true });
  const jaExiste = usuarios.some(
    (u) => u.email.toLowerCase().trim() === dados.email.toLowerCase().trim(),
  );
  if (jaExiste) throw new Error('Já existe usuário com esse e-mail');

  const perfilNovo = String(dados.perfil || PERFIL.LEITURA).toUpperCase();
  if (!(perfilNovo in PERMISSOES)) {
    throw new Error(`Perfil desconhecido: ${perfilNovo}`);
  }
  const temSensivel = PERMISSOES_SENSIVEIS.some((s) => permissoesDe(perfilNovo).includes(s));
  if (temSensivel && !(autorPermissoes ?? []).includes('admin')) {
    throw new Error('Só quem tem a permissão "admin" pode criar um usuário com acesso a áreas sensíveis (admin/usuarios).');
  }

  const [id] = await proximoId(ABAS.USUARIOS);
  const senha = dados.senhaInicial || 'Mudar@123';
  const agora = new Date().toISOString();

  const registro = {
    usuario_id: id,
    nome: dados.nome,
    email: dados.email.toLowerCase().trim(),
    senha_hash: await bcrypt.hash(senha, 12),
    perfil: perfilNovo,
    ativo: 'SIM',
    precisa_redefinir_senha: dados.senhaInicial ? 'NAO' : 'SIM',
    ultimo_acesso: '',
    criado_em: agora,
    atualizado_em: agora,
  };
  await anexar(ABAS.USUARIOS, [registro]);
  return registro;
}

/**
 * `chamadorId` é quem está autenticado fazendo a chamada (req.sessao.usuario_id
 * em server.ts) — precisa pra bloquear autoedição de permissão sensível
 * (ver abaixo). Pode vir vazio só nas raríssimas chamadas internas sem sessão
 * (nenhuma hoje); nesse caso o bloqueio de autoedição simplesmente não se
 * aplica. `chamadorPermissoes` são as permissões efetivas de quem chama —
 * exigido pra conceder/remover permissão sensível (ver abaixo); sem isso,
 * "usuarios" valeria o mesmo que "admin".
 */
export async function atualizarUsuario(
  id: string,
  patch: any,
  chamadorId: string,
  chamadorPermissoes?: string[],
) {
  const usuarios = await lerAba(ABAS.USUARIOS, { semCache: true });
  const alvo = usuarios.find((u) => u.usuario_id === id);
  if (!alvo) throw new Error('Usuário não encontrado');

  const mudancas: Record<string, any> = { atualizado_em: new Date().toISOString() };
  if (patch.nome) mudancas.nome = patch.nome;
  if (patch.perfil) {
    const perfilNovo = String(patch.perfil).toUpperCase();
    if (!(perfilNovo in PERMISSOES)) {
      throw new Error(`Perfil desconhecido: ${perfilNovo}`);
    }
    mudancas.perfil = perfilNovo;
  }
  if (patch.ativo !== undefined) {
    if (chamadorId && chamadorId === id && patch.ativo === false) {
      throw new Error('Você não pode desativar a própria conta.');
    }
    mudancas.ativo = patch.ativo ? 'SIM' : 'NAO';
  }
  if (patch.novaSenha) {
    mudancas.senha_hash = await bcrypt.hash(String(patch.novaSenha), 12);
    mudancas.precisa_redefinir_senha = 'SIM';
  }

  const perfilAntes = String(alvo.perfil || PERFIL.LEITURA).toUpperCase();
  const perfilFinal = String(mudancas.perfil || perfilAntes).toUpperCase();
  const customizadasAntes = parsePermissoesCustomizadas(alvo.permissoes_customizadas);

  // `permissoesCustomizadas` só é tocado se a chave veio no patch — distingue
  // "não mandei esse campo" (undefined, mantém o que já está gravado) de
  // "mandei null/[] de propósito" (limpa a customização, volta a herdar do perfil).
  let customizadasFinal = customizadasAntes;
  if ('permissoesCustomizadas' in patch) {
    // A coluna só existe na planilha real depois que a migração
    // (scripts/adicionar-coluna-permissoes-usuarios.ts --aplicar) rodar. Sem
    // essa checagem, a escrita cai silenciosamente na posição certa (K) sem
    // o cabeçalho bater, então a leitura seguinte nunca vê o valor de volta —
    // "sucesso" fake, exatamente o que a convenção do projeto proíbe.
    if (!('permissoes_customizadas' in alvo)) {
      throw new Error(
        'A coluna "permissoes_customizadas" ainda não existe na aba usuarios — rode a migração '
        + '(scripts/adicionar-coluna-permissoes-usuarios.ts --aplicar) antes de customizar permissões.',
      );
    }
    const bruto = patch.permissoesCustomizadas;
    if (bruto !== null && !Array.isArray(bruto)) {
      throw new Error('permissoesCustomizadas precisa ser uma lista de chaves ou null.');
    }
    const lista: string[] = Array.isArray(bruto) ? bruto : [];
    if (lista.some((c) => typeof c !== 'string')) {
      throw new Error('permissoesCustomizadas só pode conter strings.');
    }
    const invalidas = chavesPermissaoInvalidas(lista);
    if (invalidas.length) {
      throw new Error(`Permissão desconhecida: ${invalidas.join(', ')}`);
    }
    const normalizadas = [...new Set(lista)];

    // Canonicalização: se o conjunto final bate exatamente com o padrão do
    // perfil FINAL (mesmo conjunto, ordem não importa), grava vazio/null em vez
    // da lista — assim o usuário volta a herdar automaticamente do perfil se
    // PERMISSOES mudar no futuro, em vez de ficar "congelado" numa cópia.
    const doPerfilFinal = new Set(permissoesDe(perfilFinal));
    const igualAoPerfil = normalizadas.length === doPerfilFinal.size
      && normalizadas.every((c) => doPerfilFinal.has(c));
    customizadasFinal = (normalizadas.length === 0 || igualAoPerfil) ? null : normalizadas;
    mudancas.permissoes_customizadas = serializarPermissoesCustomizadas(customizadasFinal);
  }

  const efetivasAntes = permissoesEfetivasDe(perfilAntes, customizadasAntes);
  const efetivasDepois = permissoesEfetivasDe(perfilFinal, customizadasFinal);

  // Bloqueio de autoedição de permissão sensível: ninguém pode se trancar fora
  // removendo a própria permissão de gerenciar usuários/administração — nem
  // trocando o próprio perfil, nem customizando a própria lista de permissões.
  if (chamadorId && chamadorId === id) {
    const perdida = PERMISSOES_SENSIVEIS.find(
      (sensivel) => efetivasAntes.includes(sensivel) && !efetivasDepois.includes(sensivel),
    );
    if (perdida) {
      throw new Error(
        `Você não pode remover sua própria permissão "${perdida}" — peça pra outro usuário com acesso a "usuarios" fazer essa alteração.`,
      );
    }
  }

  // Conceder OU remover acesso a área sensível (admin/usuarios) — de si mesmo
  // ou de terceiros — exige que quem chama já tenha "admin". Sem isso, a
  // permissão "usuarios" (que só devia liberar a TELA de gestão de usuários)
  // valeria o mesmo que "admin": um usuário com só "usuarios" poderia se
  // promover, promover qualquer outro perfil, ou tirar acesso administrativo
  // de todo mundo que hoje é admin.
  const mudouSensivel = PERMISSOES_SENSIVEIS.some(
    (s) => efetivasAntes.includes(s) !== efetivasDepois.includes(s),
  );
  if (mudouSensivel && !(chamadorPermissoes ?? []).includes('admin')) {
    throw new Error('Só quem tem a permissão "admin" pode conceder ou remover acesso a áreas sensíveis (admin/usuarios).');
  }

  await atualizarLinha(ABAS.USUARIOS, alvo.__linha, mudancas, alvo);
  return true;
}

/**
 * Exclusão de verdade (remove a linha da planilha, não só marca `ativo=NAO`)
 * — pedido explícito do usuário, distinto do botão "Ativo"/desativar que já
 * existe no patch de atualizarUsuario. Duas travas, mesmo raciocínio de
 * atualizarUsuario: nunca a própria conta (senão a pessoa se tranca fora pra
 * sempre, pior que desativar — aqui não tem como desfazer) e, se o alvo tem
 * permissão sensível (admin/usuarios), só quem já tem "admin" pode excluir —
 * senão "usuarios" sozinho bastaria pra apagar qualquer admin do sistema.
 */
export async function excluirUsuario(
  id: string,
  chamadorId: string,
  chamadorPermissoes?: string[],
) {
  if (chamadorId && chamadorId === id) {
    throw new Error('Você não pode excluir a própria conta.');
  }
  const usuarios = await lerAba(ABAS.USUARIOS, { semCache: true });
  const alvo = usuarios.find((u) => u.usuario_id === id);
  if (!alvo) throw new Error('Usuário não encontrado');

  const efetivas = permissoesEfetivasDe(alvo.perfil, parsePermissoesCustomizadas(alvo.permissoes_customizadas));
  const temSensivel = PERMISSOES_SENSIVEIS.some((s) => efetivas.includes(s));
  if (temSensivel && !(chamadorPermissoes ?? []).includes('admin')) {
    throw new Error('Só quem tem a permissão "admin" pode excluir um usuário com acesso a áreas sensíveis (admin/usuarios).');
  }

  await excluirLinha(ABAS.USUARIOS, alvo.__linha);
}

export async function trocarSenha(usuarioId: string, senhaAtual: string, novaSenha: string) {
  if (String(novaSenha).length < 8) {
    return { ok: false as const, erro: 'A nova senha precisa de ao menos 8 caracteres' };
  }
  const usuarios = await lerAba(ABAS.USUARIOS, { semCache: true });
  const alvo = usuarios.find((u) => u.usuario_id === usuarioId);
  if (!alvo) return { ok: false as const, erro: 'Usuário não encontrado' };

  const confere = await bcrypt.compare(String(senhaAtual), alvo.senha_hash || '');
  if (!confere) return { ok: false as const, erro: 'Senha atual incorreta' };

  await atualizarLinha(ABAS.USUARIOS, alvo.__linha, {
    senha_hash: await bcrypt.hash(String(novaSenha), 12),
    precisa_redefinir_senha: 'NAO',
    atualizado_em: new Date().toISOString(),
  }, alvo);
  return { ok: true as const };
}

export async function getUsuarios() {
  const usuarios = await lerAba(ABAS.USUARIOS);
  return usuarios.map((u) => {
    const permissoesCustomizadas = parsePermissoesCustomizadas(u.permissoes_customizadas);
    return {
      id: u.usuario_id,
      usuario_id: u.usuario_id,
      nome: u.nome,
      email: u.email,
      perfil: u.perfil,
      ativo: String(u.ativo).toUpperCase() !== 'NAO',
      precisaRedefinirSenha: String(u.precisa_redefinir_senha).toUpperCase() === 'SIM',
      ultimoAcesso: u.ultimo_acesso,
      permissoesCustomizadas,
      permissoes: permissoesEfetivasDe(u.perfil, permissoesCustomizadas),
    };
  });
}

/** Sobe um admin se a aba estiver vazia. Não mexe em quem já existe. */
export async function garantirAdminInicial() {
  const usuarios = await lerAba(ABAS.USUARIOS, { semCache: true });
  if (usuarios.length) return;
  const email = process.env.ADMIN_EMAIL || 'admin@mecanizou.com';
  const senha = process.env.ADMIN_SENHA || 'Mudar@123';
  await criarUsuario({ nome: 'Administrador', email, perfil: PERFIL.ADMIN, senhaInicial: senha }, 'sistema', ['admin']);
  console.log(`[auth] admin inicial criado: ${email}`);
}
