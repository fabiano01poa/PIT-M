/**
 * API do PIT-M.
 *
 * Fluxo real: Importar -> Rota do dia (revisar/baixar/salvar) -> Quarentena
 * (pré-rota e pós-coleta) -> Dashboard financeiro. Cadastros/Usuários é admin.
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config();

import express from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';

import {
  assinar, atualizarUsuario, autenticar, criarUsuario, excluirUsuario, garantirAdminInicial, getUsuarios,
  limparCookieSessao, requireAuth, requirePermissao, requirerQualquerPermissao, setCookieSessao, trocarSenha,
} from './auth';
import { getSheetsAuthStatus, invalidarCache, lerAba } from './db';
import { ABAS, PERFIL, PERMISSOES, PERMISSOES_DISPONIVEIS, permissoesDe } from './schema';
import {
  aceitarCardQuarentena, adicionarEventoQuarentena, agruparRotaDoDia, alterarModalDevolucao, alterarModalItem,
  aprovarAuditoria, acionarLembreteLalamove, acionarLembretesLalamove, buscarLembretesAbertosPorCliente,
  cancelarLembreteLalamove, criarLembreteLalamoveAvulso,
  enviarItemParaLembreteLalamove, listarLembretesLalamove, buscarClientes, buscarFornecedores, buscarItemPorId, buscarPecasPorId, cancelarRascunhoLalamove,
  atualizarFornecedor, atualizarTarifa, criarFornecedor, criarTarifa,
  confirmarRotasLalamove, cancelarValidacaoEstoque, conciliarEstoqueAuditoria, confirmarPecaNoEstoque,
  enviarItemParaValidacaoEstoque,
  enviarValidacaoParaQuarentena, excluirItemDaOperacao, excluirItensDaOperacao, listarValidacoesEstoque, sugerirConciliacaoEstoqueAuditoria,
  editarEnderecoFornecedor, editarEnderecoItem,
  criarCardQuarentena, criarCardQuarentenaFornecedor, criarCorridaLalamoveAvulsa, decidirSolicitacaoAcesso, descartarPendentes,
  buscarRotasPorIdOuCliente, editarValorCorridaLalamoveConfirmada,
  excluirCardQuarentena, excluirCardQuarentenaFornecedor, excluirCorridaLalamoveConfirmada,
  extrairHistoricoDetalhadoRotas, extrairQuarentenas, extrairRelatorioRotas,
  comunicarClienteQuarentena, cancelarDevolucaoComunicada,
  atualizarChegadaMecanilog, atualizarMecanilog, confirmarRecebidoMecanilog, conferirChegadaMecanilog, conferirVolumesMecanilog,
  liberarAcionamentoMecanilog,
  criarMecanilogComumLog, criarMecanilogInteriorLog, despacharMecanilog, excluirMecanilog,
  criarGenerico, criarGenericoDeQuarentena, listarGenericos, reenviarGenerico,
  enviarEtiquetas,
  finalizarCardQuarentena, finalizarCardQuarentenaFornecedor, gerarRascunhoRotaLalamove, getAuditoria, getDashboard, getEventosQuarentena,
  getChegadasMecanilog, getComparativoTrimestral, getMecanilogCards, getPagamentosProvedores,
  getParadasDoDia, getParadasLalamoveSemRegistro, getQuarentenas, getQuarentenasFornecedor, getRotaDoDia, getSolicitacoesAcesso,
  importarFornecedorCSV, importarRotaCSV, cancelarImport, confirmarImportPraca,
  contarAguardandoImport,
  imprimirEtiquetaMecanilog, indicarEstoqueMecanilog,
  listarCorridasLalamoveAvulsas, marcarProntoEnvioMecanilog, registrarChegadaMecanilog,
  reatribuirCardQuarentenaFornecedor,
  registrarDespachoLalamove, salvarRota, solicitarAcesso,
} from './service';

/** Erro vira JSON com mensagem legível — nunca tela vazia sem explicação. */
const rota = (fn: (req: any, res: any) => Promise<any>) =>
  async (req: any, res: any) => {
    try {
      await fn(req, res);
    } catch (err: any) {
      const indisponivel = err?.name === 'SheetsIndisponivel';
      console.error(`[${req.method} ${req.path}]`, err?.message);
      res.status(indisponivel ? 503 : 400).json({
        success: false,
        error: err?.message || 'Erro interno',
        ...(indisponivel && { dica: 'Confira SPREADSHEET_ID e as credenciais da Service Account no .env' }),
      });
    }
  };

/**
 * Origens além do próprio host (mesmo processo serve API + frontend, então
 * same-origin não precisa estar aqui) que podem ter cookie/credential — ex.
 * preview hospedado do Google AI Studio, que roda o front numa origem
 * diferente da API. Refletir QUALQUER Origin com credentials:true (como
 * era antes) deixa qualquer site de terceiro ler a resposta da API pelo
 * navegador de uma vítima logada, sem precisar de XSS — por isso allowlist
 * fixa, nunca reflexo livre. `CORS_ORIGENS` (.env, separado por vírgula)
 * cobre domínio novo sem precisar mudar código (ex. se o iframe sandboxado
 * do AI Studio usar um subdomínio diferente do topo `aistudio.google.com`).
 */
const ORIGENS_PERMITIDAS = new Set([
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'https://aistudio.google.com',
  ...(process.env.CORS_ORIGENS || '').split(',').map((o) => o.trim()).filter(Boolean),
]);

/**
 * Limitador de tentativas em memória (1 processo só, sem Redis) — sem isso,
 * login e solicitar-acesso aceitavam tentativa ilimitada por e-mail/IP: além
 * de força bruta de senha, cada tentativa batia na cota de leitura do Sheets
 * (autenticar usa semCache:true), virando também vetor de DoS por cota.
 */
const JANELA_LIMITE_MS = 15 * 60 * 1000;
const LIMITE_TENTATIVAS = 8;
const tentativas = new Map<string, { contagem: number; desde: number }>();

function limiteExcedido(chave: string, limite = LIMITE_TENTATIVAS): boolean {
  const agora = Date.now();
  const atual = tentativas.get(chave);
  if (!atual || agora - atual.desde > JANELA_LIMITE_MS) {
    tentativas.set(chave, { contagem: 1, desde: agora });
    return false;
  }
  atual.contagem += 1;
  return atual.contagem > limite;
}

function limparTentativas(chave: string) {
  tentativas.delete(chave);
}

// Evita a Map crescer sem limite num processo de vida longa — poda entradas
// cuja janela já expirou, mesmo que ninguém tenha tentado de novo pra disparar o reset acima.
setInterval(() => {
  const agora = Date.now();
  for (const [chave, v] of tentativas) {
    if (agora - v.desde > JANELA_LIMITE_MS) tentativas.delete(chave);
  }
}, JANELA_LIMITE_MS).unref?.();

const RE_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT || 3000);

  // Necessário pra req.secure refletir a conexão real do navegador quando o
  // servidor roda atrás de um proxy/preview hospedado (ex: Cloud Run, AI Studio).
  app.set('trust proxy', 1);

  // Preview hospedado pode servir o front numa origem diferente da API —
  // sem isso, o cookie de sessão nunca chega de volta e cai em "Sessão
  // ausente" a cada navegação. SÓ reflete origem que está na allowlist (ver
  // ORIGENS_PERMITIDAS) — refletir qualquer Origin com credentials:true
  // deixaria qualquer site de terceiro ler a resposta da API pelo navegador
  // de uma vítima logada, sem precisar de XSS.
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && ORIGENS_PERMITIDAS.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      res.setHeader('Vary', 'Origin');
    }
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });

  // Rotas de auth são públicas e não precisam de payload grande — limite
  // menor aqui, ANTES do parser geral (body-parser só lê o stream uma vez;
  // o parser mais abaixo pula sem reler quando já tem req.body).
  app.use('/api/auth', express.json({ limit: '10kb' }));
  app.use(express.json({ limit: '20mb' }));
  // Sem express.urlencoded: a API só manda/recebe JSON (ver src/api.ts), e um
  // parser de form-urlencoded só serve pra viabilizar CSRF via <form> comum
  // (que o navegador manda sem precisar de JS nem de preflight de CORS) —
  // sem ele, um POST de fora chega com o body vazio pro parser de JSON.

  // Camada extra contra CSRF em método que muda estado: a allowlist de CORS
  // só impede o JS de um site de fora LER a resposta — não impede o
  // navegador de MANDAR a requisição com o cookie da vítima. Isso aqui
  // rejeita de cara qualquer Origin que não seja a allowlist nem o próprio
  // host, antes de chegar em qualquer rota de negócio.
  app.use('/api', (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const origin = req.headers.origin;
    if (!origin) return next(); // cliente não-browser (curl, server-to-server) não manda Origin.
    const proprioHost = `${req.protocol}://${req.get('host')}`;
    if (origin === proprioHost || ORIGENS_PERMITIDAS.has(origin)) return next();
    res.status(403).json({ success: false, error: 'Origem não permitida.' });
  });

  // ───────────────────────────────────────────────────────── público
  // Só confirma que o processo está de pé e minimamente configurado — nunca
  // detalhe de config (prefixo do spreadsheetId, modo de auth, se pode
  // escrever) pra quem não autenticou, isso é alvo de reconhecimento.
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', pronto: getSheetsAuthStatus().pronto, timestamp: new Date().toISOString() });
  });

  app.post('/api/auth/login', rota(async (req, res) => {
    const { email, senha } = req.body || {};
    if (!email || !senha) {
      return res.status(400).json({ success: false, error: 'E-mail e senha são obrigatórios' });
    }
    // Teto de tamanho ANTES de usar o e-mail em qualquer chave/comparação —
    // sem isso, um e-mail gigante (até o limite de body da rota) incha a Map
    // de tentativas na memória por toda a janela de 15min.
    if (String(email).length > 254) {
      return res.status(400).json({ success: false, error: 'E-mail e senha são obrigatórios' });
    }
    const emailNorm = String(email).toLowerCase().trim();
    // Duas chaves: por e-mail+IP (trava força bruta numa conta) E por IP
    // sozinho com limite mais alto (trava password spraying — mesmo IP
    // tentando senha em muitas contas diferentes, cada uma ficaria sob o
    // limite individual se só a primeira chave existisse).
    if (limiteExcedido(`login:ip:${req.ip}`, 30) || limiteExcedido(`login:${emailNorm}:${req.ip}`)) {
      return res.status(429).json({ success: false, error: 'Muitas tentativas. Aguarde alguns minutos e tente de novo.' });
    }
    const r = await autenticar(email, senha);
    if (r.ok === false) return res.status(401).json({ success: false, error: r.erro });
    limparTentativas(`login:${emailNorm}:${req.ip}`);
    setCookieSessao(req, res, r.token);
    res.json({
      success: true, token: r.token, usuario: r.sessao,
      permissoes: r.sessao.permissoes ?? permissoesDe(r.sessao.perfil),
      precisaRedefinirSenha: r.precisaRedefinirSenha,
    });
  }));

  app.post('/api/auth/logout', (_req, res) => {
    limparCookieSessao(res);
    res.json({ success: true });
  });

  // Pedido de acesso de quem ainda não tem login — cai numa fila que o admin decide.
  app.post('/api/auth/solicitar-acesso', rota(async (req, res) => {
    const { nome, email, justificativa, perfilSugerido } = req.body || {};
    // Tamanho ANTES do regex de e-mail — RE_EMAIL tem backtracking que fica
    // lento em string grande (ex. muitos "." sem "@"); numa rota pública sem
    // auth, isso é CPU-DoS (trava o event loop) se o regex rodar primeiro.
    if (String(nome || '').length > 200 || String(email || '').length > 254 || String(justificativa || '').length > 500) {
      return res.status(400).json({ success: false, error: 'Nome, e-mail ou justificativa muito longos.' });
    }
    if (!String(nome || '').trim() || !RE_EMAIL.test(String(email || '').trim())) {
      return res.status(400).json({ success: false, error: 'Informe nome e e-mail válidos.' });
    }
    if (limiteExcedido(`solicitar-acesso:${req.ip}`)) {
      return res.status(429).json({ success: false, error: 'Muitas tentativas. Aguarde alguns minutos e tente de novo.' });
    }
    res.json({ success: true, ...(await solicitarAcesso(nome, email, justificativa, perfilSugerido)) });
  }));

  app.get('/api/auth/me', requireAuth, (req, res) => {
    res.json({
      success: true, usuario: req.sessao,
      permissoes: req.sessao!.permissoes ?? permissoesDe(req.sessao!.perfil),
      // Sem fallback real possível pra token emitido antes deste campo
      // existir (não dá pra saber sem reler a planilha) — assume `false`
      // nesse caso; a pessoa só volta a ser bloqueada no próximo login.
      precisaRedefinirSenha: req.sessao!.precisaRedefinirSenha ?? false,
    });
  });

  app.post('/api/auth/trocar-senha', requireAuth, rota(async (req, res) => {
    const { senhaAtual, novaSenha } = req.body || {};
    const r = await trocarSenha(req.sessao!.usuario_id, senhaAtual || '', novaSenha || '');
    if (!r.ok) return res.status(400).json({ success: false, error: r.erro });
    // Reemite o token sem `precisaRedefinirSenha` — sem isso, o JWT antigo
    // (válido por até 12h) continua marcando a troca como pendente, e a
    // pessoa cai de novo na tela obrigatória a cada reload, presa num loop
    // mesmo já tendo trocado a senha com sucesso.
    const novoToken = assinar({ ...req.sessao!, precisaRedefinirSenha: false });
    setCookieSessao(req, res, novoToken);
    res.json({ success: true, token: novoToken });
  }));

  // Daqui pra baixo, tudo exige sessão.
  app.use('/api', requireAuth);

  // Enforcement de verdade da troca de senha obrigatória — a tela bloqueante
  // no frontend (TrocarSenhaObrigatoria) é só UX; sem isso no backend, quem
  // conhece a senha padrão (ex. "Mudar@123") loga e chama a API direto,
  // ignorando a tela. Fica antes de qualquer rota de negócio; as rotas de
  // /api/auth/* já passaram por cima (estão definidas antes deste ponto).
  app.use('/api', (req: any, res: any, next: any) => {
    if (req.sessao?.precisaRedefinirSenha) {
      return res.status(403).json({ success: false, error: 'Troque sua senha antes de continuar.', precisaRedefinirSenha: true });
    }
    next();
  });

  // Autocomplete de cliente já cadastrado (usado no card avulso da Quarentena).
  // Qualquer uma das 3 permissões porque a busca é compartilhada entre as
  // telas de Rota do dia, Quarentena e Mecanilog — exigir uma só travaria
  // perfil legítimo usando a busca a partir de outra tela (ex. CX, que tem
  // só 'quarentena', não 'rota').
  app.get('/api/clientes/buscar', requirerQualquerPermissao('rota', 'quarentena', 'mecanilog'), rota(async (req, res) => {
    res.json({ success: true, data: await buscarClientes(String(req.query.q || '')) });
  }));

  // Autocomplete de fornecedor já cadastrado (rota avulsa Lalamove, Envio/Coleta no Fornecedor).
  app.get('/api/fornecedores/buscar', requirerQualquerPermissao('rota', 'quarentena', 'mecanilog'), rota(async (req, res) => {
    res.json({ success: true, data: await buscarFornecedores(String(req.query.q || '')) });
  }));

  // ═══════════════════════════════════════════════ IMPORTAR
  // Import via CSV — usuário não precisa mais colar direto na planilha
  // (as rotas antigas de colagem, /rota e /fornecedor, saíram: ninguém mais
  // chama, tudo passa pelo CSV agora).
  // Rota de cliente vai com os 2 arquivos juntos: a extração nova e o relatório
  // da última rota da transportadora. Sem o segundo não importa — ver
  // importarRotaCSV em service.ts, onde a regra de verdade mora.
  app.post('/api/importar/rota-csv', requirePermissao('importar'), rota(async (req, res) => {
    const { linhas, pontosRetorno, arquivoRetorno, praca } = req.body || {};
    if (!Array.isArray(linhas) || !linhas.length) {
      return res.status(400).json({ success: false, error: 'Envie ao menos 1 linha do CSV.' });
    }
    if (!Array.isArray(pontosRetorno) || !pontosRetorno.length) {
      return res.status(400).json({
        success: false,
        error: 'Rota de cliente precisa do relatório da última rota da transportadora junto.',
      });
    }
    res.json({
      success: true,
      ...(await importarRotaCSV(linhas, req.sessao!.usuario_id, {
        pontos: pontosRetorno, arquivo: String(arquivoRetorno || ''),
      }, String(praca || 'TODOS'))),
    });
  }));
  app.post('/api/importar/fornecedor-csv', requirePermissao('importar'), rota(async (req, res) => {
    const { linhas } = req.body || {};
    if (!Array.isArray(linhas) || !linhas.length) {
      return res.status(400).json({ success: false, error: 'Envie ao menos 1 linha do CSV.' });
    }
    res.json({ success: true, ...(await importarFornecedorCSV(linhas, req.sessao!.usuario_id)) });
  }));
  // Desfaz o import: cancela o que está aguardando auditoria e esvazia a
  // aba de colagem, deixando tudo pronto pra uma extração nova.
  app.post('/api/importar/cancelar', requirePermissao('importar'), rota(async (req, res) => {
    const { praca, tipoRota } = req.body || {};
    res.json({
      success: true,
      ...(await cancelarImport(String(praca || 'SP'), String(tipoRota || 'CLIENTE'), req.sessao!.usuario_id)),
    });
  }));

  // ═══════════════════════════════════════════════ ROTA DO DIA
  app.get('/api/rota-do-dia', requirePermissao('rota'), rota(async (req, res) => {
    const praca = String(req.query.praca || 'SP');
    const tipoRota = String(req.query.tipoRota || 'CLIENTE');
    const data = await getRotaDoDia(praca, tipoRota);
    res.json({ success: true, data, count: data.length });
  }));

  app.get('/api/rota-do-dia/revisar', requirePermissao('rota'), rota(async (req, res) => {
    const praca = String(req.query.praca || 'SP');
    const tipoRota = String(req.query.tipoRota || 'CLIENTE');
    const grupos = await agruparRotaDoDia(praca, tipoRota);
    res.json({ success: true, data: grupos, paradas: grupos.length });
  }));

  app.post('/api/rota-do-dia/salvar', requirePermissao('rota'), rota(async (req, res) => {
    const { praca, tipoRota, provedor, dataRota, dataRoteirizacao } = req.body || {};
    if (!praca || !tipoRota || !provedor || !dataRota) {
      return res.status(400).json({ success: false, error: 'praca, tipoRota, provedor e dataRota são obrigatórios' });
    }
    res.json({
      success: true,
      ...(await salvarRota({ praca, tipoRota, provedor, dataRota, dataRoteirizacao }, req.sessao!.usuario_id)),
    });
  }));

  // Descarta o lote aberto (pendente, ainda não salvo) dessa praça/tipo.
  app.post('/api/rota-do-dia/descartar', requirePermissao('rota'), rota(async (req, res) => {
    const { praca, tipoRota } = req.body || {};
    if (!praca || !tipoRota) {
      return res.status(400).json({ success: false, error: 'praca e tipoRota são obrigatórios' });
    }
    res.json({ success: true, ...(await descartarPendentes(praca, tipoRota, req.sessao!.usuario_id)) });
  }));

  // Correção manual de modal. Além de arrumar o item, grava a decisão em
  // `modal_excecoes` — nenhuma lista de palavras separa "Mangueira Radiador"
  // (Moto) de "FIT 18/21 P/CHOQUE" (Carro), então o acerto de quem sabe vira
  // dado e a mesma peça nunca precisa ser corrigida duas vezes.
  app.post('/api/rota-do-dia/alterar-modal', requirePermissao('rota'), rota(async (req, res) => {
    const { itemId, modal } = req.body || {};
    if (!itemId || (modal !== 'CARRO' && modal !== 'MOTO')) {
      return res.status(400).json({ success: false, error: 'itemId e modal (CARRO ou MOTO) são obrigatórios' });
    }
    res.json({ success: true, ...(await alterarModalItem(itemId, modal, req.sessao!.usuario_id)) });
  }));

  // Mesma correção, mas pra devolução de fornecedor — sem peça pra aprender,
  // então é seleção manual direta (ver alterarModalDevolucao).
  app.post('/api/rota-do-dia/alterar-modal-fornecedor', requirePermissao('rota'), rota(async (req, res) => {
    const { devolucaoId, modal } = req.body || {};
    if (!devolucaoId || (modal !== 'CARRO' && modal !== 'MOTO')) {
      return res.status(400).json({ success: false, error: 'devolucaoId e modal (CARRO ou MOTO) são obrigatórios' });
    }
    res.json({ success: true, ...(await alterarModalDevolucao(devolucaoId, modal)) });
  }));

  app.post('/api/rota-do-dia/editar-endereco', requirePermissao('rota'), rota(async (req, res) => {
    const { itemId, endereco, bairro, cidade, uf, cep } = req.body || {};
    if (!itemId) return res.status(400).json({ success: false, error: 'itemId é obrigatório' });
    res.json({
      success: true,
      ...(await editarEnderecoItem(itemId, { endereco, bairro, cidade, uf, cep }, req.sessao!.usuario_id)),
    });
  }));

  // Endereço de devolução pra fornecedor vive no cadastro do fornecedor, não
  // no item — por isso é uma rota separada da de cima.
  app.post('/api/rota-do-dia/editar-endereco-fornecedor', requirePermissao('rota'), rota(async (req, res) => {
    const { fornecedorId, endereco, bairro, cidade, uf, cep } = req.body || {};
    if (!fornecedorId) return res.status(400).json({ success: false, error: 'fornecedorId é obrigatório' });
    res.json({ success: true, ...(await editarEnderecoFornecedor(fornecedorId, { endereco, bairro, cidade, uf, cep })) });
  }));

  // Enviar item da rota do dia direto pra Quarentena (auditoria pré-rota).
  app.post('/api/rota-do-dia/enviar-quarentena', requirePermissao('rota'), rota(async (req, res) => {
    const { itemId, motivo, observacao, clienteNome, endereco, identificadoEm } = req.body || {};
    if (!itemId || !motivo || !observacao) {
      return res.status(400).json({ success: false, error: 'itemId, motivo e observacao são obrigatórios' });
    }
    res.json({
      success: true,
      ...(await criarCardQuarentena({
        itemId, tipoAbertura: 'AUDITORIA_PRE_ROTA', motivoPrincipal: motivo,
        primeiraObservacao: observacao, clienteNome, endereco, identificadoEm,
      }, req.sessao!.usuario_id)),
    });
  }));

  // Tira 1 item da auditoria direto pra PENDENTE (fora de abrangência do
  // provedor padrão) — segue depois pelo fluxo normal de Rota do dia/Lalamove.
  app.post('/api/rota-do-dia/auditoria/acionar-lalamove', requirePermissao('rota'), rota(async (req, res) => {
    const { itemId } = req.body || {};
    if (!itemId) return res.status(400).json({ success: false, error: 'itemId é obrigatório' });
    res.json({ success: true, ...(await enviarItemParaLembreteLalamove(itemId, req.sessao!.usuario_id)) });
  }));

  // Lembretes de acionamento Lalamove (Operação > Lembretes).
  app.get('/api/lembretes-lalamove', requirePermissao('rota'), rota(async (req, res) => {
    const data = await listarLembretesLalamove(req.query.praca ? String(req.query.praca) : undefined);
    res.json({ success: true, data, count: data.filter((l: any) => l.status === 'ABERTO').length });
  }));
  // Só pra sugerir agrupamento no momento de abrir um lembrete novo (ver
  // buscarLembretesAbertosPorCliente em service.ts) — não é a listagem da tela.
  app.get('/api/lembretes-lalamove/aberto-do-cliente', requirePermissao('rota'), rota(async (req, res) => {
    res.json({ success: true, data: await buscarLembretesAbertosPorCliente(String(req.query.nome || '')) });
  }));
  app.post('/api/lembretes-lalamove', requirePermissao('rota'), rota(async (req, res) => {
    const { praca, tipoRota, clienteNome, endereco, itemId, peca, observacao } = req.body || {};
    res.json({
      success: true,
      ...(await criarLembreteLalamoveAvulso({ praca, tipoRota, clienteNome, endereco, itemId, peca, observacao }, req.sessao!.usuario_id)),
    });
  }));
  app.post('/api/lembretes-lalamove/:id/acionar', requirePermissao('rota'), rota(async (req, res) => {
    const b = req.body || {};
    res.json({
      success: true,
      ...(await acionarLembreteLalamove(req.params.id, {
        dataAcionamento: b.dataAcionamento, tipoLogistica: b.tipoLogistica, descricaoOutro: b.descricaoOutro,
        destinatario: b.destinatario, modal: b.modal, ids: b.ids, codigoLogistica: b.codigoLogistica,
        valorCorrida: Number(b.valorCorrida),
      }, req.sessao!.usuario_id)),
    });
  }));
  app.post('/api/lembretes-lalamove/:id/cancelar', requirePermissao('rota'), rota(async (req, res) => {
    res.json({ success: true, ...(await cancelarLembreteLalamove(req.params.id, req.sessao!.usuario_id)) });
  }));
  // Aciona vários lembretes juntos (mesmo cliente/praça) numa corrida só —
  // ver acionarLembretesLalamove em service.ts.
  app.post('/api/lembretes-lalamove/acionar-grupo', requirePermissao('rota'), rota(async (req, res) => {
    const b = req.body || {};
    if (!Array.isArray(b.lembreteIds) || !b.lembreteIds.length) {
      return res.status(400).json({ success: false, error: 'lembreteIds deve ter ao menos 1 item' });
    }
    res.json({
      success: true,
      ...(await acionarLembretesLalamove(b.lembreteIds, {
        dataAcionamento: b.dataAcionamento, tipoLogistica: b.tipoLogistica, descricaoOutro: b.descricaoOutro,
        destinatario: b.destinatario, modal: b.modal, ids: b.ids, codigoLogistica: b.codigoLogistica,
        valorCorrida: Number(b.valorCorrida),
      }, req.sessao!.usuario_id)),
    });
  }));

  // Tira 1 item da auditoria pra conferência no estoque físico (Operação >
  // Validação estoque). Não é quarentena — é o passo anterior a ela.
  app.post('/api/rota-do-dia/auditoria/validar-estoque', requirePermissao('rota'), rota(async (req, res) => {
    const { itemId, observacao } = req.body || {};
    if (!itemId) return res.status(400).json({ success: false, error: 'itemId é obrigatório' });
    res.json({ success: true, ...(await enviarItemParaValidacaoEstoque(itemId, req.sessao!.usuario_id, observacao)) });
  }));

  // Remove 1 ponto da auditoria sem abrir quarentena — peça que já está no
  // estoque e só não teve a entrada registrada. Fica registrado como validação
  // já resolvida, pra remoção não virar item sumido sem explicação.
  // Exclusão de um ID de coleta, usada tanto pela auditoria quanto pela rota do
  // dia. O destino vem da tela porque só quem está olhando sabe se o ID não
  // deveria existir (CANCELADO) ou se a peça já está no estoque (ESTOQUE).
  app.post('/api/rota-do-dia/item/excluir', requirePermissao('rota'), rota(async (req, res) => {
    const { itemId, destino, observacao } = req.body || {};
    if (!itemId) return res.status(400).json({ success: false, error: 'itemId é obrigatório' });
    if (destino !== 'CANCELADO' && destino !== 'ESTOQUE' && destino !== 'CLIENTE_MANTEVE_PECA') {
      return res.status(400).json({ success: false, error: 'destino deve ser CANCELADO, ESTOQUE ou CLIENTE_MANTEVE_PECA' });
    }
    res.json({ success: true, ...(await excluirItemDaOperacao(itemId, destino, req.sessao!.usuario_id, observacao)) });
  }));

  // Exclusão em lote (checkbox na auditoria): mesmos 3 desfechos do excluir
  // individual, gravados de uma vez — ver excluirItensDaOperacao.
  app.post('/api/rota-do-dia/item/excluir-lote', requirePermissao('rota'), rota(async (req, res) => {
    const { itemIds, destino, observacao } = req.body || {};
    if (!Array.isArray(itemIds) || !itemIds.length) {
      return res.status(400).json({ success: false, error: 'itemIds (lista) é obrigatório' });
    }
    if (itemIds.length > 500) return res.status(400).json({ success: false, error: 'Máximo de 500 IDs por vez.' });
    if (destino !== 'CANCELADO' && destino !== 'ESTOQUE' && destino !== 'CLIENTE_MANTEVE_PECA') {
      return res.status(400).json({ success: false, error: 'destino deve ser CANCELADO, ESTOQUE ou CLIENTE_MANTEVE_PECA' });
    }
    res.json({ success: true, ...(await excluirItensDaOperacao(itemIds, destino, req.sessao!.usuario_id, observacao)) });
  }));

  // Sugestão de conciliação com a planilha de estoque da operação (fora do
  // PIT-M): quais itens aguardando auditoria já aparecem lá pelo Item ID.
  // Só sugere — a tela decide o que confirmar.
  app.get('/api/rota-do-dia/auditoria/sugerir-conciliacao-estoque', requirePermissao('rota'), rota(async (req, res) => {
    const data = await sugerirConciliacaoEstoqueAuditoria(req.query.praca ? String(req.query.praca) : undefined);
    res.json({ success: true, data });
  }));
  // Aplica a conciliação nos itens que a revisão confirmou.
  app.post('/api/rota-do-dia/auditoria/conciliar-estoque', requirePermissao('rota'), rota(async (req, res) => {
    // Formato novo: itens = [{ itemId, idStock }] (o ID STOCK escolhido na
    // revisão). itemIds (só os IDs) continua aceito — usa o 1º candidato.
    const { itens, itemIds } = req.body || {};
    const selecao: { itemId: string; idStock?: string }[] = Array.isArray(itens)
      ? itens.filter((i: any) => i && i.itemId).map((i: any) => ({
        itemId: String(i.itemId), idStock: i.idStock ? String(i.idStock) : undefined }))
      : Array.isArray(itemIds) ? itemIds.filter(Boolean).map((itemId: any) => ({ itemId: String(itemId) })) : [];
    if (!selecao.length) {
      return res.status(400).json({ success: false, error: 'itens (lista de { itemId, idStock }) é obrigatório' });
    }
    const data = await conciliarEstoqueAuditoria(selecao, req.sessao!.usuario_id);
    res.json({ success: true, data });
  }));

  app.get('/api/validacao-estoque', requirePermissao('rota'), rota(async (req, res) => {
    const data = await listarValidacoesEstoque(req.query.praca ? String(req.query.praca) : undefined);
    res.json({ success: true, data, count: data.filter((v: any) => v.status === 'PENDENTE').length });
  }));
  app.post('/api/validacao-estoque/:id/encontrado', requirePermissao('rota'), rota(async (req, res) => {
    res.json({
      success: true,
      ...(await confirmarPecaNoEstoque(req.params.id, req.body?.observacao || '', req.sessao!.usuario_id)),
    });
  }));
  app.post('/api/validacao-estoque/:id/quarentena', requirePermissao('rota'), rota(async (req, res) => {
    const { motivo, observacao } = req.body || {};
    if (!motivo || !observacao) {
      return res.status(400).json({ success: false, error: 'motivo e observacao são obrigatórios' });
    }
    res.json({
      success: true,
      ...(await enviarValidacaoParaQuarentena(req.params.id, { motivo, observacao }, req.sessao!.usuario_id)),
    });
  }));
  app.post('/api/validacao-estoque/:id/cancelar', requirePermissao('rota'), rota(async (req, res) => {
    res.json({ success: true, ...(await cancelarValidacaoEstoque(req.params.id, req.sessao!.usuario_id)) });
  }));

  // Corrida avulsa do Lalamove: errança fora do fluxo de import/itens
  // (retirada no cliente, envio/coleta no fornecedor) — praca/tipoRota vêm
  // do contexto da tela em que foi lançada, não são reperguntados aqui.
  app.post('/api/rota-do-dia/lalamove-avulso', requirePermissao('rota'), rota(async (req, res) => {
    const { dataAcionamento, tipoLogistica, descricaoOutro, destinatario, modal, ids, codigoLogistica,
      valorCorrida, praca, tipoRota } = req.body || {};
    res.json({
      success: true,
      ...(await criarCorridaLalamoveAvulsa({
        dataAcionamento, tipoLogistica, descricaoOutro, destinatario, modal, ids, codigoLogistica,
        valorCorrida: Number(valorCorrida), praca, tipoRota,
      }, req.sessao!.nome)),
    });
  }));

  app.get('/api/rota-do-dia/lalamove-avulso', requirePermissao('rota'), rota(async (req, res) => {
    const data = await listarCorridasLalamoveAvulsas(filtroDashboard(req.query));
    res.json({ success: true, data });
  }));

  // Prévia da descrição pra colar na Lalamove — busca a peça de cada ID
  // digitado à mão na rota avulsa (mesmo texto que "Selecionar pontos" já
  // mostra pronto pra corrida agrupada).
  app.post('/api/itens/pecas-por-id', requirePermissao('rota'), rota(async (req, res) => {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(String) : [];
    const data = await buscarPecasPorId(ids, String(req.body?.tipoRota || ''));
    res.json({ success: true, data });
  }));

  // Autofill de peça/código pro motivo "Enviado outro Item" do card avulso da Quarentena.
  app.get('/api/itens/:id', requirePermissao('quarentena'), rota(async (req, res) => {
    res.json({ success: true, data: await buscarItemPorId(req.params.id) });
  }));

  // Gera um RASCUNHO de corrida Lalamove a partir de pontos escolhidos em
  // "Selecionar pontos" — valor real, mas só confirma de vez (item + dashboard)
  // quando "Salvar rota" rodar confirmarRotasLalamove, aqui embaixo.
  app.post('/api/rota-do-dia/lalamove-agrupada', requirePermissao('rota'), rota(async (req, res) => {
    const { itemIds, dataAcionamento, tipoLogistica, descricaoOutro, destinatario, modal, codigoLogistica,
      valorCorrida, praca, tipoRota } = req.body || {};
    if (!Array.isArray(itemIds) || !itemIds.length) {
      return res.status(400).json({ success: false, error: 'itemIds é obrigatório' });
    }
    res.json({
      success: true,
      ...(await gerarRascunhoRotaLalamove({
        itemIds, dataAcionamento, tipoLogistica, descricaoOutro, destinatario, modal, codigoLogistica,
        valorCorrida: Number(valorCorrida), praca, tipoRota,
      }, req.sessao!.nome)),
    });
  }));

  // "Salvar rota" do Lalamove: confirma de uma vez todos os rascunhos de
  // "Gerar rota" dessa praça/tipo — só a partir daqui entram no Dashboard.
  app.post('/api/rota-do-dia/lalamove-confirmar', requirePermissao('rota'), rota(async (req, res) => {
    const { praca, tipoRota } = req.body || {};
    if (!praca || !tipoRota) return res.status(400).json({ success: false, error: 'praca e tipoRota são obrigatórios' });
    res.json({ success: true, ...(await confirmarRotasLalamove(praca, tipoRota, req.sessao!.usuario_id)) });
  }));

  // Descarta um rascunho não confirmado — os pontos voltam pra "Selecionar pontos".
  app.post('/api/rota-do-dia/lalamove-cancelar-rascunho', requirePermissao('rota'), rota(async (req, res) => {
    const { corridaId } = req.body || {};
    if (!corridaId) return res.status(400).json({ success: false, error: 'corridaId é obrigatório' });
    res.json({ success: true, ...(await cancelarRascunhoLalamove(corridaId)) });
  }));

  // Apaga uma corrida JÁ CONFIRMADA (some do custo do Dashboard) — só ADMIN,
  // pra quando a Lalamove cancelou e não vai cobrar de verdade. Diferente de
  // "cancelar rascunho", que só existe pra corrida ainda não confirmada.
  app.post('/api/rota-do-dia/lalamove-excluir-confirmada', requirePermissao('admin'), rota(async (req, res) => {
    const { corridaId } = req.body || {};
    if (!corridaId) return res.status(400).json({ success: false, error: 'corridaId é obrigatório' });
    res.json({ success: true, ...(await excluirCorridaLalamoveConfirmada(corridaId, req.sessao!.usuario_id)) });
  }));

  // Corrige o valor de uma corrida JÁ CONFIRMADA (ex.: valor lançado na hora
  // não bateu com a fatura da Lalamove) — só ADMIN, recalcula valor por ID.
  app.post('/api/rota-do-dia/lalamove-editar-valor', requirePermissao('admin'), rota(async (req, res) => {
    const { corridaId, valorCorrida } = req.body || {};
    if (!corridaId) return res.status(400).json({ success: false, error: 'corridaId é obrigatório' });
    res.json({ success: true, ...(await editarValorCorridaLalamoveConfirmada(corridaId, Number(valorCorrida))) });
  }));

  // Auditoria lista por praça (não por lote): item aguardando auditoria não
  // tem lote nenhum até "Salvar Rota", então nunca fica preso apontando pra
  // um lote que sumiu.
  app.get('/api/importar/auditoria', requirePermissao('importar'), rota(async (req, res) => {
    const data = await getAuditoria(req.query.praca ? String(req.query.praca) : undefined);
    res.json({ success: true, data, count: data.length });
  }));
  app.post('/api/importar/auditoria/aprovar', requirePermissao('importar'), rota(async (req, res) => {
    const { praca } = req.body || {};
    res.json({ success: true, ...(await aprovarAuditoria(String(praca || 'TODOS'), req.sessao!.usuario_id)) });
  }));

  // Import de outra praça esperando confirmação: quantos são, e liberar.
  app.get('/api/importar/aguardando', requirePermissao('importar'), rota(async (_req, res) => {
    res.json({ success: true, porPraca: await contarAguardandoImport() });
  }));
  app.post('/api/importar/confirmar-praca', requirePermissao('importar'), rota(async (req, res) => {
    const { praca } = req.body || {};
    if (!praca) return res.status(400).json({ success: false, error: 'praca é obrigatória' });
    res.json({ success: true, ...(await confirmarImportPraca(String(praca), req.sessao!.usuario_id)) });
  }));

  // Não existe rota pra importar o relatório da transportadora sozinho: ele
  // entra junto da extração em /api/importar/rota-csv, e é lá que a
  // obrigatoriedade mora. Dois caminhos pra mesma coisa só criariam a dúvida de
  // qual usar — e um deles seria um jeito de furar a exigência.

  // Import de outra praça esperando confirmação: quantos são, e liberar.
  app.get('/api/importar/aguardando', requirePermissao('importar'), rota(async (_req, res) => {
    res.json({ success: true, porPraca: await contarAguardandoImport() });
  }));
  app.post('/api/importar/confirmar-praca', requirePermissao('importar'), rota(async (req, res) => {
    const { praca } = req.body || {};
    if (!praca) return res.status(400).json({ success: false, error: 'praca é obrigatória' });
    res.json({ success: true, ...(await confirmarImportPraca(String(praca), req.sessao!.usuario_id)) });
  }));

  // ═══════════════════════════════════════════════ QUARENTENA
  app.get('/api/quarentena', requirePermissao('quarentena'), rota(async (_req, res) => {
    res.json({ success: true, data: await getQuarentenas() });
  }));

  // Abrir card avulso (identificado no recebimento, sem passar pela auditoria da rota).
  app.post('/api/quarentena', requirePermissao('quarentena'), rota(async (req, res) => {
    const { itemId, motivo, observacao, clienteNome, endereco, identificadoEm, numeroPedido, enviarDiretoCX } = req.body || {};
    if (!motivo || !observacao) {
      return res.status(400).json({ success: false, error: 'motivo e observacao são obrigatórios' });
    }
    res.json({
      success: true,
      ...(await criarCardQuarentena({
        itemId, tipoAbertura: 'POS_COLETA_AVULSO', motivoPrincipal: motivo,
        primeiraObservacao: observacao, clienteNome, endereco, identificadoEm, numeroPedido,
        // Só ADMIN pode nascer o card já em EM_TRATATIVA direto pro CX — o
        // front esconde o botão pra CX, mas quem garante é aqui, nunca o
        // corpo da requisição por si só.
        enviarDiretoCX: Boolean(enviarDiretoCX) && req.sessao!.perfil === PERFIL.ADMIN,
      }, req.sessao!.usuario_id)),
    });
  }));

  app.post('/api/quarentena/:id/aceitar', requirePermissao('quarentena'), rota(async (req, res) => {
    await aceitarCardQuarentena(req.params.id, req.sessao!.usuario_id, req.sessao!.perfil);
    res.json({ success: true });
  }));

  app.get('/api/quarentena/:id/eventos', requirePermissao('quarentena'), rota(async (req, res) => {
    res.json({ success: true, data: await getEventosQuarentena(req.params.id) });
  }));

  app.post('/api/quarentena/:id/eventos', requirePermissao('quarentena'), rota(async (req, res) => {
    await adicionarEventoQuarentena(
      req.params.id, req.body?.texto, req.sessao!.nome, req.sessao!.perfil, Boolean(req.body?.enviar));
    res.json({ success: true });
  }));

  app.post('/api/quarentena/:id/finalizar', requirePermissao('quarentena'), rota(async (req, res) => {
    const { resolucaoTipo, texto } = req.body || {};
    if (resolucaoTipo !== 'RESOLVIDO' && resolucaoTipo !== 'REACIONAR') {
      return res.status(400).json({ success: false, error: 'resolucaoTipo deve ser RESOLVIDO ou REACIONAR' });
    }
    await finalizarCardQuarentena(req.params.id, resolucaoTipo, texto, req.sessao!.usuario_id);
    res.json({ success: true });
  }));

  app.post('/api/quarentena/:id/comunicar-cliente', requirePermissao('quarentena'), rota(async (req, res) => {
    await comunicarClienteQuarentena(req.params.id, req.body?.dataComunicacao, req.sessao!.usuario_id);
    res.json({ success: true });
  }));

  // Coluna COMUNICADO só é visível pro Admin (TabQuarentena.tsx) — ação de
  // cancelar a devolução no pedido também fica restrita a admin aqui.
  app.post('/api/quarentena/:id/cancelar-devolucao', requirePermissao('admin'), rota(async (req, res) => {
    await cancelarDevolucaoComunicada(req.params.id, req.sessao!.usuario_id);
    res.json({ success: true });
  }));

  // Apaga o card de vez (não é "finalizar" — some da tela e não deixa
  // histórico) — só ADMIN, pra card criado por engano/duplicado/teste.
  app.post('/api/quarentena/:id/excluir', requirePermissao('admin'), rota(async (req, res) => {
    await excluirCardQuarentena(req.params.id, req.sessao!.usuario_id);
    res.json({ success: true });
  }));

  // ═══════════════════════════════════════════════ GENÉRICOS (setor "Genéricos" da Quarentena)
  // Item que não volta pro fluxo nem pro cliente: vira entrada em
  // `estoque_generico`, enviada pra planilha de estoque EXTERNA (ver
  // schema.ts). 3 origens (ORIGEM_GENERICO) — QUARENTENA (card em Time-out,
  // rota abaixo), LOGISTICA (recebido fisicamente, rota em MECANILOG) e
  // AVULSO (lançamento manual, aqui) — a origem nunca vem do corpo da
  // requisição, sempre fixada pelo servidor.
  app.get('/api/genericos', requirePermissao('quarentena_genericos'), rota(async (_req, res) => {
    res.json({ success: true, data: await listarGenericos() });
  }));

  app.post('/api/genericos', requirePermissao('quarentena_genericos'), rota(async (req, res) => {
    res.json({ success: true, ...(await criarGenerico('AVULSO', req.body || {}, req.sessao!.usuario_id)) });
  }));

  app.post('/api/genericos/:id/reenviar', requirePermissao('quarentena_genericos'), rota(async (req, res) => {
    res.json({ success: true, ...(await reenviarGenerico(req.params.id, req.sessao!.usuario_id)) });
  }));

  app.post('/api/quarentena/:id/estoque-generico', requirePermissao('quarentena'), rota(async (req, res) => {
    res.json({
      success: true,
      ...(await criarGenericoDeQuarentena(req.params.id, req.body || {}, req.sessao!.usuario_id)),
    });
  }));

  // ═══════════════════════════════════════════════ QUARENTENA DE FORNECEDOR
  // Fluxo separado (ver comentário em schema.ts) — só Admin gerencia a lista
  // inteira e abre card novo; quem recebe (qualquer perfil) só vê os seus
  // próprios, por isso as 2 rotas abaixo não usam requirePermissao — o
  // filtro de autorização é "é seu" (atribuido_para), não perfil.
  app.get('/api/quarentena-fornecedor', requirePermissao('quarentena_fornecedor'), rota(async (_req, res) => {
    res.json({ success: true, data: await getQuarentenasFornecedor() });
  }));

  app.post('/api/quarentena-fornecedor', requirePermissao('quarentena_fornecedor'), rota(async (req, res) => {
    const { itemId, numeroNota, observacao, atribuidoPara } = req.body || {};
    if (!observacao || !atribuidoPara) {
      return res.status(400).json({ success: false, error: 'observacao e atribuidoPara são obrigatórios' });
    }
    res.json({
      success: true,
      ...(await criarCardQuarentenaFornecedor({ itemId, numeroNota, observacao, atribuidoPara }, req.sessao!.usuario_id)),
    });
  }));

  app.get('/api/quarentena-fornecedor/minhas', rota(async (req, res) => {
    const todos = await getQuarentenasFornecedor();
    res.json({ success: true, data: todos.filter((c) => c.atribuidoPara === req.sessao!.usuario_id) });
  }));

  app.post('/api/quarentena-fornecedor/:id/finalizar', rota(async (req, res) => {
    await finalizarCardQuarentenaFornecedor(req.params.id, req.body?.observacao, req.sessao!.usuario_id);
    res.json({ success: true });
  }));

  app.post('/api/quarentena-fornecedor/:id/reatribuir', requirePermissao('quarentena_fornecedor'), rota(async (req, res) => {
    const { atribuidoPara } = req.body || {};
    if (!atribuidoPara) return res.status(400).json({ success: false, error: 'atribuidoPara é obrigatório' });
    await reatribuirCardQuarentenaFornecedor(req.params.id, atribuidoPara);
    res.json({ success: true });
  }));

  // Permissão mais estrita que a da tela (requirePermissao('admin') em vez
  // de 'quarentena_fornecedor') de propósito — mesmo espírito do excluir de
  // Quarentena de cliente: apagar de vez é ação mais sensível que gerenciar.
  app.post('/api/quarentena-fornecedor/:id/excluir', requirePermissao('admin'), rota(async (req, res) => {
    res.json({ success: true, ...(await excluirCardQuarentenaFornecedor(req.params.id)) });
  }));

  // ═══════════════════════════════════════════════ ETIQUETAGEM
  // Universal — qualquer perfil logado usa (ver permissão "etiquetas" em
  // schema.ts). Sem GET: essa tela não lista nada, só monta e envia.
  app.post('/api/etiquetas', rota(async (req, res) => {
    const { modo, itens } = req.body || {};
    if (modo !== 'NORMAL' && modo !== 'AVULSA') {
      return res.status(400).json({ success: false, error: 'modo deve ser NORMAL ou AVULSA' });
    }
    await enviarEtiquetas(modo, Array.isArray(itens) ? itens : []);
    res.json({ success: true });
  }));

  // ═══════════════════════════════════════════════ MECANILOG
  // Crossdocking Comum Log (registro simples) / Interior Log (chegadas
  // parciais -> Estoque confere -> embalagem -> envio). Ver schema.ts
  // (TIPO_MECANILOG/STATUS_MECANILOG) e service.ts (seção "mecanilog").
  app.get('/api/mecanilog', requirePermissao('mecanilog'), rota(async (_req, res) => {
    res.json({ success: true, data: await getMecanilogCards() });
  }));

  app.post('/api/mecanilog', requirePermissao('mecanilog'), rota(async (req, res) => {
    const { tipo, ...campos } = req.body || {};
    if (tipo === 'COMUM_LOG') {
      return res.json({ success: true, ...(await criarMecanilogComumLog(campos, req.sessao!.usuario_id)) });
    }
    if (tipo === 'INTERIOR_LOG') {
      return res.json({
        success: true,
        ...(await criarMecanilogInteriorLog(
          { ...campos, idsVolumes: Array.isArray(campos.idsVolumes) ? campos.idsVolumes : [] },
          req.sessao!.usuario_id,
        )),
      });
    }
    res.status(400).json({ success: false, error: 'tipo deve ser COMUM_LOG ou INTERIOR_LOG' });
  }));

  // Editar/excluir: só perfil LOGISTICA (ou admin), e só antes de conferido
  // pelo Estoque — ver atualizarMecanilog/excluirMecanilog em service.ts.
  app.patch('/api/mecanilog/:id', requirePermissao('mecanilog'), rota(async (req, res) => {
    const { pedido, nomeMotorista, idInformado, peca, linkCorrida, observacao } = req.body || {};
    const permissoesChamador = req.sessao!.permissoes ?? permissoesDe(req.sessao!.perfil);
    res.json({
      success: true,
      ...(await atualizarMecanilog(
        req.params.id, { pedido, nomeMotorista, idInformado, peca, linkCorrida, observacao },
        req.sessao!.usuario_id, permissoesChamador, req.sessao!.perfil,
      )),
    });
  }));

  app.delete('/api/mecanilog/:id', requirePermissao('mecanilog'), rota(async (req, res) => {
    const permissoesChamador = req.sessao!.permissoes ?? permissoesDe(req.sessao!.perfil);
    res.json({
      success: true,
      ...(await excluirMecanilog(req.params.id, req.sessao!.usuario_id, permissoesChamador, req.sessao!.perfil)),
    });
  }));

  app.get('/api/mecanilog/:id/chegadas', requirePermissao('mecanilog'), rota(async (req, res) => {
    res.json({ success: true, data: await getChegadasMecanilog(req.params.id) });
  }));

  app.post('/api/mecanilog/:id/chegadas', requirePermissao('mecanilog'), rota(async (req, res) => {
    const { nomeMotorista, idsVolumes, linkCorrida, peca, observacao, nfAnexoBase64, nfAnexoNome, csvAnexoBase64, csvAnexoNome } = req.body || {};
    res.json({
      success: true,
      ...(await registrarChegadaMecanilog(req.params.id, {
        nomeMotorista, idsVolumes: Array.isArray(idsVolumes) ? idsVolumes : [], linkCorrida, peca, observacao,
        nfAnexoBase64, nfAnexoNome, csvAnexoBase64, csvAnexoNome,
      }, req.sessao!.usuario_id)),
    });
  }));

  // Corrige motorista/IDs/peça/link de uma chegada ainda não conferida pelo
  // Estoque (ex.: motorista cancelou e outro vai no lugar) — ver
  // atualizarChegadaMecanilog em service.ts.
  app.patch('/api/mecanilog/:id/chegadas/:chegadaId', requirePermissao('mecanilog'), rota(async (req, res) => {
    const { nomeMotorista, idsVolumes, linkCorrida, peca, observacao } = req.body || {};
    const permissoesChamador = req.sessao!.permissoes ?? permissoesDe(req.sessao!.perfil);
    res.json({
      success: true,
      ...(await atualizarChegadaMecanilog(req.params.id, req.params.chegadaId, {
        nomeMotorista, idsVolumes: Array.isArray(idsVolumes) ? idsVolumes : [], linkCorrida, peca, observacao,
      }, req.sessao!.usuario_id, permissoesChamador, req.sessao!.perfil)),
    });
  }));

  // Confirma 1 chegada (motorista) específica — gesto de "arrastar pra
  // confirmar" no frontend. "Recebido" (rota abaixo) só libera depois que
  // TODA chegada passar por aqui, ver confirmarRecebidoMecanilog.
  app.post('/api/mecanilog/:id/chegadas/:chegadaId/conferir', requirePermissao('mecanilog'), rota(async (req, res) => {
    res.json({ success: true, ...(await conferirChegadaMecanilog(req.params.id, req.params.chegadaId, req.sessao!.usuario_id)) });
  }));

  app.post('/api/mecanilog/:id/indicar-estoque', requirePermissao('mecanilog'), rota(async (req, res) => {
    res.json({ success: true, ...(await indicarEstoqueMecanilog(req.params.id, req.sessao!.usuario_id)) });
  }));

  // Etapa 2 do Estoque: conferir os volumes recebidos — só depois libera
  // "/recebido" (Etapa 3, indicar pra Logística), ver conferirVolumesMecanilog.
  app.post('/api/mecanilog/:id/conferir-volumes', requirePermissao('mecanilog'), rota(async (req, res) => {
    res.json({ success: true, ...(await conferirVolumesMecanilog(req.params.id, req.sessao!.usuario_id)) });
  }));

  app.post('/api/mecanilog/:id/recebido', requirePermissao('mecanilog'), rota(async (req, res) => {
    res.json({ success: true, ...(await confirmarRecebidoMecanilog(req.params.id, req.sessao!.usuario_id)) });
  }));

  app.post('/api/mecanilog/:id/imprimir-etiqueta', requirePermissao('mecanilog'), rota(async (req, res) => {
    const { codigoLoggi, qtdVolumesTexto } = req.body || {};
    res.json({
      success: true,
      ...(await imprimirEtiquetaMecanilog(req.params.id, { codigoLoggi, qtdVolumesTexto }, req.sessao!.usuario_id)),
    });
  }));

  // Estoque libera o pedido pro acionamento (depois da etiqueta impressa) —
  // só então a Logística pode confirmar que acionou, ver "/pronto-envio".
  app.post('/api/mecanilog/:id/liberar-acionamento', requirePermissao('mecanilog'), rota(async (req, res) => {
    res.json({ success: true, ...(await liberarAcionamentoMecanilog(req.params.id, req.sessao!.usuario_id)) });
  }));

  app.post('/api/mecanilog/:id/pronto-envio', requirePermissao('mecanilog'), rota(async (req, res) => {
    res.json({ success: true, ...(await marcarProntoEnvioMecanilog(req.params.id, req.sessao!.usuario_id)) });
  }));

  // Etapa 4 do Estoque, fim do fluxo: despachar quando o carro chega.
  app.post('/api/mecanilog/:id/despachar', requirePermissao('mecanilog'), rota(async (req, res) => {
    res.json({ success: true, ...(await despacharMecanilog(req.params.id, req.sessao!.usuario_id)) });
  }));

  // Recebimento físico sem card de quarentena (origem LOGISTICA do setor
  // "Genéricos" — ver schema.ts/service.ts). Mesma permissão de mecanilog:
  // quem recebe fisicamente é o mesmo time.
  app.post('/api/mecanilog/estoque-generico', requirePermissao('mecanilog'), rota(async (req, res) => {
    res.json({ success: true, ...(await criarGenerico('LOGISTICA', req.body || {}, req.sessao!.usuario_id)) });
  }));

  // ═══════════════════════════════════════════════ DASHBOARD
  const filtroDashboard = (q: any) => ({
    dataInicio: q.dataInicio ? String(q.dataInicio) : undefined,
    dataFim: q.dataFim ? String(q.dataFim) : undefined,
    tipoRota: q.tipoRota ? String(q.tipoRota) : undefined,
    praca: q.praca ? String(q.praca) : undefined,
    provedor: q.provedor ? String(q.provedor) : undefined,
  });

  app.get('/api/dashboard', requirePermissao('financeiro'), rota(async (req, res) => {
    res.json({ success: true, data: await getDashboard(filtroDashboard(req.query)) });
  }));

  // Drill-down: clicar numa barra do "custo por dia" e ver a relação daquele dia.
  app.get('/api/dashboard/dia/:data', requirePermissao('financeiro'), rota(async (req, res) => {
    const data = await getParadasDoDia(req.params.data, filtroDashboard(req.query));
    res.json({ success: true, data });
  }));

  // Extração das quarentenas do recorte, pra abrir em planilha. Mesmo filtro
  // dos gráficos: o arquivo tem que ter a mesma quantidade de casos que a tela.
  app.get('/api/dashboard/quarentenas', requirePermissao('financeiro'), rota(async (req, res) => {
    const data = await extrairQuarentenas(filtroDashboard(req.query));
    res.json({ success: true, data, count: data.length });
  }));

  // Aba "Pagamentos": fechamento de custo por provedor, por mês.
  app.get('/api/dashboard/pagamentos', requirePermissao('financeiro'), rota(async (req, res) => {
    res.json({ success: true, data: await getPagamentosProvedores(filtroDashboard(req.query)) });
  }));

  // "Custos de Rotas": comparativo trimestral (histórico pré-PIT-M vs. sistema), sempre SP + É Pra Já.
  app.get('/api/dashboard/comparativo-trimestral', requirePermissao('financeiro'), rota(async (_req, res) => {
    res.json({ success: true, data: await getComparativoTrimestral() });
  }));

  // Aba "Pagamentos": extração de rotas do recorte, pra abrir em planilha.
  app.get('/api/dashboard/relatorio-rotas', requirePermissao('financeiro'), rota(async (req, res) => {
    const data = await extrairRelatorioRotas(filtroDashboard(req.query));
    res.json({ success: true, data, count: data.length });
  }));

  // Aba "Pagamentos": mesmo recorte, só que 1 linha por ponto (não por lote) — pro relatório com abas (resumo + histórico detalhado).
  app.get('/api/dashboard/relatorio-rotas-detalhado', requirePermissao('financeiro'), rota(async (req, res) => {
    const data = await extrairHistoricoDetalhadoRotas(filtroDashboard(req.query));
    res.json({ success: true, data, count: data.length });
  }));

  // Busca por ID ou cliente: devolve as datas em que ele teve rota.
  app.get('/api/dashboard/buscar', requirePermissao('financeiro'), rota(async (req, res) => {
    const termo = String(req.query.q || '');
    if (termo.trim().length < 3) return res.status(400).json({ success: false, error: 'Digite ao menos 3 caracteres.' });
    res.json({ success: true, data: await buscarRotasPorIdOuCliente(termo) });
  }));

  // Paradas Lalamove ainda com valor estimado, aguardando o despacho real ser registrado.
  app.get('/api/dashboard/lalamove-pendentes', requirePermissao('financeiro'), rota(async (_req, res) => {
    res.json({ success: true, data: await getParadasLalamoveSemRegistro() });
  }));
  app.post('/api/dashboard/lalamove-despacho', requirePermissao('financeiro'), rota(async (req, res) => {
    const { paradaIds, valorTotal, codigo } = req.body || {};
    if (!Array.isArray(paradaIds) || !paradaIds.length || !valorTotal || !codigo) {
      return res.status(400).json({ success: false, error: 'paradaIds, valorTotal e codigo são obrigatórios' });
    }
    res.json({ success: true, ...(await registrarDespachoLalamove(paradaIds, Number(valorTotal), String(codigo))) });
  }));

  // Fila de pedidos de acesso, pro admin decidir.
  app.get('/api/solicitacoes-acesso', requirePermissao('usuarios'), rota(async (_req, res) => {
    res.json({ success: true, data: await getSolicitacoesAcesso() });
  }));
  app.post('/api/solicitacoes-acesso/:id/decidir', requirePermissao('usuarios'), rota(async (req, res) => {
    const { status } = req.body || {};
    if (status !== 'APROVADA' && status !== 'RECUSADA') {
      return res.status(400).json({ success: false, error: 'status deve ser APROVADA ou RECUSADA' });
    }
    await decidirSolicitacaoAcesso(req.params.id, status, req.sessao!.usuario_id);
    res.json({ success: true });
  }));

  // ═══════════════════════════════════════════════ CADASTROS
  app.get('/api/cadastros/fornecedores', requirePermissao('cadastros'), rota(async (_req, res) => {
    res.json({ success: true, data: await lerAba(ABAS.FORNECEDORES) });
  }));
  app.post('/api/cadastros/fornecedores', requirePermissao('cadastros'), rota(async (req, res) => {
    const { id, ...dados } = req.body || {};
    if (id) { await atualizarFornecedor(id, dados); return res.json({ success: true }); }
    const fornecedor = await criarFornecedor(dados);
    res.json({ success: true, fornecedor });
  }));

  app.get('/api/cadastros/tarifas', requirePermissao('cadastros'), rota(async (_req, res) => {
    res.json({ success: true, data: await lerAba(ABAS.TARIFAS) });
  }));
  app.post('/api/cadastros/tarifas', requirePermissao('cadastros'), rota(async (req, res) => {
    const { id, ...dados } = req.body || {};
    if (id) { await atualizarTarifa(id, dados); return res.json({ success: true }); }
    const tarifa = await criarTarifa(dados);
    res.json({ success: true, tarifa });
  }));

  // ═══════════════════════════════════════════════ USUÁRIOS / ADMIN
  // Catálogo de permissões granulares + mapa padrão por perfil — a tela de
  // edição de usuário usa isso pra montar os checkboxes de customização.
  app.get('/api/permissoes', requirePermissao('usuarios'), rota(async (_req, res) => {
    res.json({ success: true, data: { disponiveis: PERMISSOES_DISPONIVEIS, porPerfil: PERMISSOES } });
  }));

  app.get('/api/usuarios', requirePermissao('usuarios'), rota(async (_req, res) => {
    res.json({ success: true, data: await getUsuarios() });
  }));

  app.post('/api/usuarios', requirePermissao('usuarios'), rota(async (req, res) => {
    const { nome, email, perfil, senhaInicial, id, usuarioId } = req.body || {};
    const alvo = id || usuarioId;
    // Permissões efetivas de quem chama — exigido por atualizarUsuario/criarUsuario
    // pra decidir se pode conceder/remover acesso a área sensível (admin/usuarios).
    const permissoesChamador = req.sessao!.permissoes ?? permissoesDe(req.sessao!.perfil);
    if (alvo) {
      await atualizarUsuario(alvo, req.body, req.sessao!.usuario_id, permissoesChamador);
      return res.json({ success: true });
    }
    if (!nome || !email) {
      return res.status(400).json({ success: false, error: 'nome e email são obrigatórios' });
    }
    const u = await criarUsuario(
      { nome, email, perfil: perfil || PERFIL.LEITURA, senhaInicial },
      req.sessao!.usuario_id,
      permissoesChamador,
    );
    res.json({ success: true, usuario: { id: u.usuario_id, nome: u.nome, email: u.email } });
  }));

  app.delete('/api/usuarios/:id', requirePermissao('usuarios'), rota(async (req, res) => {
    const permissoesChamador = req.sessao!.permissoes ?? permissoesDe(req.sessao!.perfil);
    await excluirUsuario(req.params.id, req.sessao!.usuario_id, permissoesChamador);
    res.json({ success: true });
  }));

  app.post('/api/refresh-cache', requirePermissao('admin'), (_req, res) => {
    invalidarCache();
    res.json({ success: true });
  });

  // ───────────────────────────────────────────────────────── frontend
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({ server: { middlewareMode: true }, appType: 'spa' });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => res.sendFile(path.join(distPath, 'index.html')));
  }

  app.listen(PORT, '0.0.0.0', () => {
    const s = getSheetsAuthStatus();
    console.log(`Servidor em http://0.0.0.0:${PORT}`);
    console.log(`Sheets: ${s.pronto ? 'conectado' : 'NÃO configurado'} · ${s.modo} · schema ${s.schema}`);
    if (!s.podeEscrever) {
      console.warn('ATENÇÃO: sem Service Account. O app lê, mas nenhuma gravação vai funcionar.');
    }
  });

  garantirAdminInicial().catch((err) => {
    console.warn('[auth] não verificou admin inicial:', err?.message);
  });
}

startServer();
