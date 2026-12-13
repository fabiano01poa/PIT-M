/** Cliente HTTP simples: erro do backend vira Error com a mensagem, nunca falha em silêncio. */

import { DestinoExclusao, ItemEtiqueta, PermissaoDisponivel } from './types';

const CHAVE_TOKEN = 'pitm_token';

export function definirToken(token: string | null) {
  if (token) localStorage.setItem(CHAVE_TOKEN, token);
  else localStorage.removeItem(CHAVE_TOKEN);
}

async function chamar<T = any>(metodo: string, caminho: string, corpo?: unknown): Promise<T> {
  const token = localStorage.getItem(CHAVE_TOKEN);
  const headers: Record<string, string> = corpo !== undefined ? { 'Content-Type': 'application/json' } : {};
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const resp = await fetch(`/api${caminho}`, {
    method: metodo,
    headers,
    credentials: 'include',
    // Sem isso, um GET com a mesma URL (mesmos parâmetros de filtro) podia
    // ser respondido pelo CACHE HTTP do navegador em vez de ir ao servidor
    // de novo — inclusive repetindo pra sempre uma resposta ruim de uma
    // tentativa anterior (foi exatamente o que causou "Resposta vazia do
    // servidor" se repetir em toda tentativa de baixar o relatório detalhado
    // de rotas: o navegador nunca mais mandava a requisição, só reproduzia
    // o corpo vazio já cacheado). Esta API é toda dinâmica — nada aqui deve
    // ser servido do cache do navegador.
    cache: 'no-store',
    body: corpo !== undefined ? JSON.stringify(corpo) : undefined,
  });
  let dados: any = null;
  try { dados = await resp.json(); } catch { /* resposta sem corpo */ }
  if (!resp.ok || dados?.success === false) {
    throw new Error(dados?.error || `Erro ${resp.status} ao chamar ${caminho}`);
  }
  // resp.ok true mas corpo vazio/não-JSON não pode virar `return null` — toda
  // rota de sucesso deste backend sempre devolve um objeto, então null aqui
  // só quer dizer que a resposta não chegou inteira (ou foi uma resposta
  // ruim cacheada, agora evitado pelo `cache: 'no-store'` acima). Sem essa
  // checagem, quem chama via `const r: any = await Api...()` e acessa
  // `r.data` direto quebrava com "Cannot read properties of null" em vez de
  // um erro legível.
  if (dados === null) {
    throw new Error(`Resposta vazia do servidor ao chamar ${caminho} — tente de novo.`);
  }
  return dados as T;
}

function query(params: Record<string, string | undefined>): string {
  const partes = Object.entries(params).filter(([, v]) => v !== undefined && v !== '');
  return partes.length ? `?${partes.map(([k, v]) => `${k}=${encodeURIComponent(v!)}`).join('&')}` : '';
}

export interface FiltroDashboard {
  dataInicio?: string;
  dataFim?: string;
  tipoRota?: string;
  praca?: string;
  provedor?: string;
  [chave: string]: string | undefined;
}

export const Api = {
  login: (email: string, senha: string) => chamar('POST', '/auth/login', { email, senha }),
  logout: () => chamar('POST', '/auth/logout'),
  me: () => chamar('GET', '/auth/me'),
  trocarSenha: (senhaAtual: string, novaSenha: string) =>
    chamar('POST', '/auth/trocar-senha', { senhaAtual, novaSenha }),
  solicitarAcesso: (args: { nome: string; email: string; justificativa: string; perfilSugerido: string }) =>
    chamar('POST', '/auth/solicitar-acesso', args),

  // Rota de cliente sempre vai com a conciliacao: a extracao nova mais o
  // relatorio da ultima rota da transportadora. O servidor recusa sem o segundo.
  // `praca` é a que está na tela: só ela cai na auditoria, as outras ficam
  // esperando confirmação em /importar/confirmar-praca.
  importarRotaCSV: (
    linhas: Record<string, string>[], pontosRetorno: unknown[], arquivoRetorno: string, praca: string,
  ) => chamar('POST', '/importar/rota-csv', { linhas, pontosRetorno, arquivoRetorno, praca }),
  aguardandoImport: () => chamar('GET', '/importar/aguardando'),
  confirmarImportPraca: (praca: string) => chamar('POST', '/importar/confirmar-praca', { praca }),
  importarFornecedorCSV: (linhas: { fornecedor: string; oi: string; notas?: string }[]) =>
    chamar('POST', '/importar/fornecedor-csv', { linhas }),
  cancelarImport: (praca: string, tipoRota: string) =>
    chamar('POST', '/importar/cancelar', { praca, tipoRota }),
  auditoria: (praca: string) => chamar('GET', `/importar/auditoria${query({ praca })}`),
  aprovarAuditoria: (praca: string) => chamar('POST', '/importar/auditoria/aprovar', { praca }),

  rotaDoDia: (praca: string, tipoRota: string) =>
    chamar('GET', `/rota-do-dia${query({ praca, tipoRota })}`),
  revisarRota: (praca: string, tipoRota: string) =>
    chamar('GET', `/rota-do-dia/revisar${query({ praca, tipoRota })}`),
  salvarRota: (praca: string, tipoRota: string, provedor: string, dataRota: string, dataRoteirizacao?: string) =>
    chamar('POST', '/rota-do-dia/salvar', { praca, tipoRota, provedor, dataRota, dataRoteirizacao }),
  descartarPendentes: (praca: string, tipoRota: string) =>
    chamar('POST', '/rota-do-dia/descartar', { praca, tipoRota }),
  alterarModalItem: (itemId: string, modal: 'CARRO' | 'MOTO') =>
    chamar('POST', '/rota-do-dia/alterar-modal', { itemId, modal }),
  alterarModalDevolucao: (devolucaoId: string, modal: 'CARRO' | 'MOTO') =>
    chamar('POST', '/rota-do-dia/alterar-modal-fornecedor', { devolucaoId, modal }),
  editarEnderecoItem: (itemId: string, campos: { endereco?: string; bairro?: string; cidade?: string; uf?: string; cep?: string }) =>
    chamar('POST', '/rota-do-dia/editar-endereco', { itemId, ...campos }),
  editarEnderecoFornecedor: (fornecedorId: string, campos: { endereco?: string; bairro?: string; cidade?: string; uf?: string; cep?: string }) =>
    chamar('POST', '/rota-do-dia/editar-endereco-fornecedor', { fornecedorId, ...campos }),
  enviarQuarentenaDaRota: (args: { itemId: string; motivo: string; observacao: string; clienteNome?: string; endereco?: string; identificadoEm?: string }) =>
    chamar('POST', '/rota-do-dia/enviar-quarentena', args),
  acionarLalamoveDaAuditoria: (itemId: string) =>
    chamar('POST', '/rota-do-dia/auditoria/acionar-lalamove', { itemId }),
  lancarLalamoveAvulso: (args: {
    dataAcionamento: string; tipoLogistica: string; descricaoOutro?: string; destinatario: string;
    modal: string; ids: string; codigoLogistica?: string; valorCorrida: number; praca: string; tipoRota: string;
  }) => chamar('POST', '/rota-do-dia/lalamove-avulso', args),
  listarLalamoveAvulso: (f: FiltroDashboard) => chamar('GET', `/rota-do-dia/lalamove-avulso${query(f)}`),
  buscarPecasPorId: (ids: string[], tipoRota: string) => chamar('POST', '/itens/pecas-por-id', { ids, tipoRota }),
  gerarRascunhoRotaLalamove: (args: {
    itemIds: string[]; dataAcionamento: string; tipoLogistica: string; descricaoOutro?: string;
    destinatario?: string; modal: string; codigoLogistica?: string; valorCorrida: number; praca: string; tipoRota: string;
  }) => chamar('POST', '/rota-do-dia/lalamove-agrupada', args),
  confirmarRotasLalamove: (praca: string, tipoRota: string) =>
    chamar('POST', '/rota-do-dia/lalamove-confirmar', { praca, tipoRota }),
  cancelarRascunhoLalamove: (corridaId: string) =>
    chamar('POST', '/rota-do-dia/lalamove-cancelar-rascunho', { corridaId }),
  excluirCorridaLalamoveConfirmada: (corridaId: string) =>
    chamar('POST', '/rota-do-dia/lalamove-excluir-confirmada', { corridaId }),
  editarValorCorridaLalamoveConfirmada: (corridaId: string, valorCorrida: number) =>
    chamar('POST', '/rota-do-dia/lalamove-editar-valor', { corridaId, valorCorrida }),

  listarLembretesLalamove: (praca: string) => chamar('GET', `/lembretes-lalamove${query({ praca })}`),
  lembretesAbertosDoCliente: (nome: string) => chamar('GET', `/lembretes-lalamove/aberto-do-cliente${query({ nome })}`),
  abrirLembreteLalamove: (args: {
    praca: string; tipoRota: string; clienteNome: string; endereco?: string; itemId?: string; peca?: string; observacao: string;
  }) => chamar('POST', '/lembretes-lalamove', args),
  acionarLembreteLalamove: (lembreteId: string, args: {
    dataAcionamento: string; tipoLogistica: string; descricaoOutro?: string; destinatario: string;
    modal: string; ids?: string; codigoLogistica?: string; valorCorrida: number;
  }) => chamar('POST', `/lembretes-lalamove/${lembreteId}/acionar`, args),
  acionarLembretesLalamoveAgrupado: (lembreteIds: string[], args: {
    dataAcionamento: string; tipoLogistica: string; descricaoOutro?: string; destinatario: string;
    modal: string; ids?: string; codigoLogistica?: string; valorCorrida: number;
  }) => chamar('POST', '/lembretes-lalamove/acionar-grupo', { lembreteIds, ...args }),
  cancelarLembreteLalamove: (lembreteId: string) => chamar('POST', `/lembretes-lalamove/${lembreteId}/cancelar`),

  validarEstoqueDaAuditoria: (itemId: string, observacao?: string) =>
    chamar('POST', '/rota-do-dia/auditoria/validar-estoque', { itemId, observacao }),
  excluirItemDaOperacao: (itemId: string, destino: DestinoExclusao, observacao?: string) =>
    chamar('POST', '/rota-do-dia/item/excluir', { itemId, destino, observacao }),
  excluirItensDaOperacao: (itemIds: string[], destino: DestinoExclusao, observacao?: string) =>
    chamar('POST', '/rota-do-dia/item/excluir-lote', { itemIds, destino, observacao }),
  listarValidacoesEstoque: (praca: string) => chamar('GET', `/validacao-estoque${query({ praca })}`),
  confirmarPecaNoEstoque: (validacaoId: string, observacao?: string) =>
    chamar('POST', `/validacao-estoque/${validacaoId}/encontrado`, { observacao }),
  validacaoParaQuarentena: (validacaoId: string, args: { motivo: string; observacao: string }) =>
    chamar('POST', `/validacao-estoque/${validacaoId}/quarentena`, args),
  cancelarValidacaoEstoque: (validacaoId: string) => chamar('POST', `/validacao-estoque/${validacaoId}/cancelar`),

  clientesBuscar: (q: string) => chamar('GET', `/clientes/buscar${query({ q })}`),
  fornecedoresBuscar: (q: string) => chamar('GET', `/fornecedores/buscar${query({ q })}`),
  buscarItemPorId: (id: string) => chamar('GET', `/itens/${encodeURIComponent(id)}`),

  quarentena: () => chamar('GET', '/quarentena'),
  abrirCardQuarentena: (args: { itemId?: string; motivo: string; observacao: string; clienteNome?: string; endereco?: string;
    identificadoEm?: string; numeroPedido?: string; enviarDiretoCX?: boolean }) =>
    chamar('POST', '/quarentena', args),
  aceitarCardQuarentena: (id: string) => chamar('POST', `/quarentena/${id}/aceitar`),
  eventosQuarentena: (id: string) => chamar('GET', `/quarentena/${id}/eventos`),
  adicionarEventoQuarentena: (id: string, texto: string, enviar?: boolean) =>
    chamar('POST', `/quarentena/${id}/eventos`, { texto, enviar }),
  finalizarCardQuarentena: (id: string, resolucaoTipo: 'RESOLVIDO' | 'REACIONAR', texto: string) =>
    chamar('POST', `/quarentena/${id}/finalizar`, { resolucaoTipo, texto }),
  comunicarClienteQuarentena: (id: string, dataComunicacao: string) =>
    chamar('POST', `/quarentena/${id}/comunicar-cliente`, { dataComunicacao }),
  cancelarDevolucaoComunicada: (id: string) => chamar('POST', `/quarentena/${id}/cancelar-devolucao`),
  excluirCardQuarentena: (id: string) => chamar('POST', `/quarentena/${id}/excluir`),

  quarentenaFornecedor: () => chamar('GET', '/quarentena-fornecedor'),
  abrirCardQuarentenaFornecedor: (args: { itemId?: string; numeroNota?: string; observacao: string; atribuidoPara: string }) =>
    chamar('POST', '/quarentena-fornecedor', args),
  minhasQuarentenaFornecedor: () => chamar('GET', '/quarentena-fornecedor/minhas'),
  finalizarCardQuarentenaFornecedor: (id: string, observacao: string) =>
    chamar('POST', `/quarentena-fornecedor/${id}/finalizar`, { observacao }),
  reatribuirCardQuarentenaFornecedor: (id: string, atribuidoPara: string) =>
    chamar('POST', `/quarentena-fornecedor/${id}/reatribuir`, { atribuidoPara }),
  excluirCardQuarentenaFornecedor: (id: string) => chamar('POST', `/quarentena-fornecedor/${id}/excluir`),

  enviarEtiquetas: (modo: 'NORMAL' | 'AVULSA', itens: ItemEtiqueta[]) =>
    chamar('POST', '/etiquetas', { modo, itens }),

  dashboard: (f: FiltroDashboard) => chamar('GET', `/dashboard${query(f)}`),
  dashboardDia: (data: string, f: FiltroDashboard) => chamar('GET', `/dashboard/dia/${data}${query(f)}`),
  dashboardBuscar: (q: string) => chamar('GET', `/dashboard/buscar${query({ q })}`),
  dashboardQuarentenas: (f: FiltroDashboard) => chamar('GET', `/dashboard/quarentenas${query(f)}`),
  dashboardPagamentos: (f: FiltroDashboard) => chamar('GET', `/dashboard/pagamentos${query(f)}`),
  dashboardRelatorioRotas: (f: FiltroDashboard) => chamar('GET', `/dashboard/relatorio-rotas${query(f)}`),
  dashboardRelatorioRotasDetalhado: (f: FiltroDashboard) => chamar('GET', `/dashboard/relatorio-rotas-detalhado${query(f)}`),
  comparativoTrimestral: () => chamar('GET', '/dashboard/comparativo-trimestral'),
  sugerirConciliacaoEstoque: (praca: string) =>
    chamar('GET', `/rota-do-dia/auditoria/sugerir-conciliacao-estoque${query({ praca })}`),
  conciliarEstoqueAuditoria: (itens: { itemId: string; idStock: string }[]) =>
    chamar('POST', '/rota-do-dia/auditoria/conciliar-estoque', { itens }),
  lalamovePendentes: () => chamar('GET', '/dashboard/lalamove-pendentes'),
  registrarDespachoLalamove: (paradaIds: string[], valorTotal: number, codigo: string) =>
    chamar('POST', '/dashboard/lalamove-despacho', { paradaIds, valorTotal, codigo }),

  fornecedores: () => chamar('GET', '/cadastros/fornecedores'),
  salvarFornecedor: (dados: {
    id?: string; nome?: string; endereco?: string; numero?: string; bairro?: string;
    cidade?: string; uf?: string; cep?: string; ativo?: boolean;
  }) => chamar('POST', '/cadastros/fornecedores', dados),
  tarifas: () => chamar('GET', '/cadastros/tarifas'),
  salvarTarifa: (dados: {
    id?: string; modal?: string; provedor?: string; praca?: string; valor?: number;
    vigenciaInicio?: string; vigenciaFim?: string;
  }) => chamar('POST', '/cadastros/tarifas', dados),

  usuarios: () => chamar('GET', '/usuarios'),
  salvarUsuario: (dados: {
    id?: string; nome?: string; email?: string; perfil?: string; senhaInicial?: string;
    permissoesCustomizadas?: string[] | null;
  }) => chamar('POST', '/usuarios', dados),
  excluirUsuario: (id: string) => chamar('DELETE', `/usuarios/${id}`),
  permissoes: () => chamar<{ success: true; data: { disponiveis: PermissaoDisponivel[]; porPerfil: Record<string, string[]> } }>(
    'GET', '/permissoes',
  ),

  solicitacoesAcesso: () => chamar('GET', '/solicitacoes-acesso'),
  decidirSolicitacaoAcesso: (id: string, status: 'APROVADA' | 'RECUSADA') =>
    chamar('POST', `/solicitacoes-acesso/${id}/decidir`, { status }),

  // Mecanilog: crossdocking Comum Log (registro simples) / Expansão Log
  // (INTERIOR_LOG — já nasce com a 1ª chegada embutida, em AGUARDANDO_ESTOQUE;
  // depois Estoque confere volumes -> indica Logística -> Logística imprime
  // etiqueta/NFs -> indica acionado -> Estoque despacha) — ver
  // TIPO_MECANILOG/STATUS_MECANILOG em server/schema.ts.
  mecanilog: () => chamar('GET', '/mecanilog'),
  criarMecanilogComumLog: (args: {
    nomeMotorista: string; pedido: string; idInformado?: string; peca?: string; linkCorrida?: string; observacao?: string;
  }) => chamar('POST', '/mecanilog', { tipo: 'COMUM_LOG', ...args }),
  criarMecanilogInteriorLog: (args: {
    pedido: string; nomeMotorista: string; idsVolumes: { id: string; qtd: number }[]; linkCorrida?: string;
    peca?: string; observacao?: string;
    nfAnexoBase64?: string; nfAnexoNome?: string; csvAnexoBase64?: string; csvAnexoNome?: string;
  }) => chamar('POST', '/mecanilog', { tipo: 'INTERIOR_LOG', ...args }),
  // Editar/excluir: Comum Log sempre; Expansão Log só antes do Estoque
  // indicar pra Logística que está conferido (ver atualizarMecanilog
  // /excluirMecanilog em server/service.ts).
  atualizarMecanilog: (mecanilogId: string, args: {
    pedido: string; nomeMotorista?: string; idInformado?: string; peca?: string; linkCorrida?: string; observacao?: string;
  }) => chamar('PATCH', `/mecanilog/${mecanilogId}`, args),
  excluirMecanilog: (mecanilogId: string) => chamar('DELETE', `/mecanilog/${mecanilogId}`),
  chegadasMecanilog: (mecanilogId: string) => chamar('GET', `/mecanilog/${mecanilogId}/chegadas`),
  // Só usado pelo card legado ainda em EM_RECEBIMENTO (ver ModalDetalheMecanilog) —
  // registro novo já nasce com a 1ª chegada embutida, sem precisar disso.
  registrarChegadaMecanilog: (mecanilogId: string, args: {
    nomeMotorista: string; idsVolumes: { id: string; qtd: number }[]; linkCorrida?: string;
    peca?: string; observacao?: string;
    nfAnexoBase64?: string; nfAnexoNome?: string; csvAnexoBase64?: string; csvAnexoNome?: string;
  }) => chamar('POST', `/mecanilog/${mecanilogId}/chegadas`, args),
  // Corrige motorista/IDs/peça/link de uma chegada ainda não conferida pelo
  // Estoque (ex.: motorista cancelou e outro vai no lugar).
  atualizarChegadaMecanilog: (mecanilogId: string, chegadaId: string, args: {
    nomeMotorista: string; idsVolumes: { id: string; qtd: number }[]; linkCorrida?: string;
    peca?: string; observacao?: string;
  }) => chamar('PATCH', `/mecanilog/${mecanilogId}/chegadas/${chegadaId}`, args),
  // Confirma 1 chegada específica (gesto de arrastar — ver ChegadaConferir em
  // PainelMecanilog.tsx). "Conferir volumes" só libera depois que todas forem conferidas.
  conferirChegadaMecanilog: (mecanilogId: string, chegadaId: string) =>
    chamar('POST', `/mecanilog/${mecanilogId}/chegadas/${chegadaId}/conferir`),
  indicarEstoqueMecanilog: (mecanilogId: string) => chamar('POST', `/mecanilog/${mecanilogId}/indicar-estoque`),
  // Etapa 2 do Estoque: conferir volumes. Etapa 3: indicar pra Logística.
  conferirVolumesMecanilog: (mecanilogId: string) => chamar('POST', `/mecanilog/${mecanilogId}/conferir-volumes`),
  confirmarRecebidoMecanilog: (mecanilogId: string) => chamar('POST', `/mecanilog/${mecanilogId}/recebido`),
  imprimirEtiquetaMecanilog: (mecanilogId: string, args: { codigoLoggi: string; qtdVolumesTexto: string }) =>
    chamar('POST', `/mecanilog/${mecanilogId}/imprimir-etiqueta`, args),
  // Estoque libera o pedido pro acionamento (depois da etiqueta impressa).
  liberarAcionamentoMecanilog: (mecanilogId: string) => chamar('POST', `/mecanilog/${mecanilogId}/liberar-acionamento`),
  // Logística confirma que acionou (rota normal) — só depois de liberado pelo Estoque.
  marcarProntoEnvioMecanilog: (mecanilogId: string) => chamar('POST', `/mecanilog/${mecanilogId}/pronto-envio`),
  // Etapa final do Estoque: despachar quando o carro chega.
  despacharMecanilog: (mecanilogId: string) => chamar('POST', `/mecanilog/${mecanilogId}/despachar`),

  // Genéricos: setor dentro de Quarentena pra item que não volta pro cliente
  // nem pro fluxo normal — vira lançamento em estoque_generico, enviado pra
  // planilha de estoque EXTERNA (ver schema.ts/service.ts). 3 pontos de
  // entrada (QUARENTENA, LOGISTICA/Mecanilog, AVULSO), 1 listagem, 1 reenvio.
  listarGenericos: () => chamar('GET', '/genericos'),
  criarGenericoAvulso: (dados: Record<string, any>) => chamar('POST', '/genericos', dados),
  criarGenericoDeQuarentena: (quarentenaId: string, dados: Record<string, any>) =>
    chamar('POST', `/quarentena/${quarentenaId}/estoque-generico`, dados),
  criarGenericoLogistica: (dados: Record<string, any>) => chamar('POST', '/mecanilog/estoque-generico', dados),
  reenviarGenerico: (genericoId: string) => chamar('POST', `/genericos/${genericoId}/reenviar`),
};
