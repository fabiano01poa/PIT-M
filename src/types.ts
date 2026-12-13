export type Perfil = 'ADMIN' | 'CX' | 'OPERACAO' | 'LEITURA' | 'ESTOQUE' | 'LOGISTICA';

export interface Sessao {
  usuario_id: string;
  nome: string;
  email: string;
  perfil: Perfil;
}

/**
 * O veredito da transportadora sobre uma tentativa, já classificado pelo
 * servidor (ver classificarRetornoRota em server/regras.ts). `status` e
 * `observacao` vêm crus, do jeito que o entregador deixou.
 */
export interface RetornoDaTentativa {
  classe: 'INSUCESSO' | 'PARCIAL' | 'CONTRADICAO' | 'SEM_STATUS';
  /** Cru, como a transportadora mandou: "Local fechado", "Coletado"... */
  status: string;
  /** Texto livre do entregador. Costuma vir vazio, ou repetindo o status. */
  observacao: string;
}

/** 1 tentativa anterior do item (ver historicoTentativas em ItemRota) — mais antiga primeiro, numeradas 1ª, 2ª... */
export interface TentativaAuditoria {
  numero: number;
  data: string;
  /** Vazio quando nenhum relatório de rota cobrindo essa tentativa foi importado ainda. */
  status: string;
  observacao: string;
}

export interface ItemRota {
  itemId: string;
  clienteId: string;
  cliente: string;
  endereco: string;
  bairro: string;
  cidade: string;
  uf: string;
  cep: string;
  peca: string;
  marca: string;
  modal: 'CARRO' | 'MOTO';
  qtdTentativas: number;
  alerta: boolean;
  acionamentosAnteriores?: number;
  ultimoAcionamentoEm?: string;
  /**
   * O que a transportadora devolveu sobre a ÚLTIMA tentativa desse item, vindo
   * do import do relatório de rota. Ausente quando nenhum relatório cobrindo
   * aquela tentativa foi importado. Nunca decide nada: só explica por que o
   * item está de volta na auditoria (ver classificarRetornoRota em regras.ts).
   */
  retorno?: RetornoDaTentativa;
  /** Todas as tentativas desse ID, da mais antiga pra mais nova (ver getAuditoria no service). */
  historicoTentativas?: TentativaAuditoria[];
  /** Código da corrida Lalamove (rascunho ou confirmada) que já organizou esse item, se houver. */
  rotaGeradaId?: string;
}

export interface GrupoParada {
  chave: string;
  clienteId: string;
  clienteNome: string;
  endereco: string;
  bairro: string;
  cidade: string;
  uf: string;
  cep: string;
  email: string;
  codSeguranca: string;
  itemIds: string[];
  descricaoItens: string;
  modal: 'CARRO' | 'MOTO';
  numeroNota: string;
  pecas: string[];
  pedidos: string[];
}

export type StatusQuarentena = 'NOVO' | 'EM_TRATATIVA' | 'TIME_OUT' | 'COMUNICADO' | 'FINALIZADO';

/** Card da tela Operação > Lembretes (acionamento Lalamove pendente). */
export interface LembreteLalamove {
  lembreteId: string;
  itemId: string;
  clienteNome: string;
  endereco: string;
  praca: string;
  tipoRota: string;
  peca: string;
  observacao: string;
  origem: 'AUDITORIA' | 'AVULSO' | 'QUARENTENA' | string;
  status: 'ABERTO' | 'ACIONADO' | string;
  abertoEm: string;
  acionadoEm: string;
  corridaId: string;
  diasNoStatusAtual: number;
  severidade: 'OK' | 'ATENCAO' | 'PRIORIDADE' | null;
}
/** Resumo de 1 lembrete aberto do mesmo cliente — só pra sugerir agrupamento ao abrir um lembrete novo. */
export interface LembreteAbertoResumo {
  lembreteId: string;
  itemId: string;
  peca: string;
  praca: string;
  tipoRota: string;
  abertoEm: string;
  diasNoStatusAtual: number;
}
export interface ValidacaoEstoque {
  validacaoId: string;
  itemId: string;
  clienteNome: string;
  endereco: string;
  praca: string;
  peca: string;
  observacao: string;
  status: 'PENDENTE' | 'ENCONTRADO' | 'NAO_ENCONTRADO' | string;
  abertoEm: string;
  resolvidoEm: string;
  resultadoObservacao: string;
  quarentenaId: string;
  diasNoStatusAtual: number;
  severidade: 'OK' | 'ATENCAO' | 'PRIORIDADE' | null;
}
export type Severidade = 'OK' | 'ATENCAO' | 'PRIORIDADE' | null;

export interface CardQuarentena {
  quarentenaId: string;
  itemId: string;
  tipoAbertura: string;
  motivoPrincipal: string;
  primeiraObservacao: string;
  clienteNome: string;
  endereco: string;
  status: StatusQuarentena;
  abertoEm: string;
  abertoPor: string;
  aceitoEm: string;
  aceitoPor: string;
  finalizadoEm: string;
  resolucaoTipo: string;
  dataReferencia: string;
  diasNoStatusAtual: number;
  severidade: Severidade;
  identificadoEm: string;
  diasDesdeIdentificacao: number | null;
  timeoutEm: string;
  comunicadoFinalEm: string;
  atualizadoEm: string;
  atualizadoPorPerfil: string;
  donoPerfil: string;
  numeroPedido: string;
  prioridade: boolean;
}

/** Card do fluxo separado de Quarentena de Fornecedor — ver schema.ts. */
export interface CardQuarentenaFornecedor {
  quarentenaFornecedorId: string;
  itemId: string;
  numeroNota: string;
  observacao: string;
  clienteNome: string;
  status: 'NOVO' | 'FINALIZADO';
  atribuidoPara: string;
  atribuidoParaNome: string;
  abertoEm: string;
  abertoPor: string;
  abertoPorNome: string;
  finalizadoEm: string;
  finalizadoPor: string;
  finalizadoPorNome: string;
  resolucaoObservacao: string;
  diasAberto: number;
}

/** Uma linha da tela de Etiquetagem — vira 1 linha do CSV enviado pra impressão. */
export interface ItemEtiqueta {
  id?: string;
  codigo: string;
  marca: string;
  descricao: string;
  qtd: number;
}

export interface ClienteBusca {
  clienteId: string;
  nome: string;
  endereco: string;
  enderecoCru: string;
}

/** Autocomplete de fornecedor já cadastrado — ver buscarFornecedores em server/service.ts. */
export interface FornecedorBusca {
  fornecedorId: string;
  nome: string;
  endereco: string;
  enderecoCru: string;
}

/** Autofill de peça/código pro motivo "Enviado outro Item" — ver buscarItemPorId em server/service.ts. */
export interface ItemConferencia {
  itemId: string;
  peca: string;
  codigoFabrica: string;
}

export interface EventoQuarentena {
  evento_id: string;
  quarentena_id: string;
  autor: string;
  texto: string;
  criado_em: string;
}

export interface ParadaLalamovePendente {
  paradaId: string;
  loteId: string;
  dataRota: string;
  clienteNome: string;
  endereco: string;
  modal: 'CARRO' | 'MOTO';
  valorEstimado: number;
}

type TipoLogisticaLalamove =
  'Retirada no Cliente' | 'Envio Para o Fornecedor' | 'Envio para o Cliente' | 'Coleta no Fornecedor' | 'Outro';
type ModalLalamove = 'Lalago' | 'LalaPro' | 'Carro' | 'Utilitario' | 'Van' | 'Caminhão';

export interface CorridaLalamoveAvulsa {
  corridaId: string;
  dataAcionamento: string;
  solicitante: string;
  tipoLogistica: TipoLogisticaLalamove;
  descricaoOutro: string;
  destinatario: string;
  modal: ModalLalamove;
  ids: string;
  quantidadeId: number;
  codigoLogistica: string;
  valorCorrida: number;
  valorPorId: number;
  praca: string;
  tipoRota: string;
  origem: 'MANUAL' | 'HISTORICO_IMPORTADO';
}

export interface DashboardData {
  custoTotal: number;
  custoMedio: number;
  custoLalamoveAvulso: number;
  quarentenaAberta: number;
  taxaReacionamento: number;
  quarentenaEmTimeout: number;
  quarentenaComunicadaCliente: number;
  valorTotalPecas: number;
  valorTotalEstornado: number;
  /** null quando o recorte não tem peça com valor pra comparar (ex.: só Lalamove avulso). */
  margemOperacional: number | null;
  /** Custo da corrida avulsa dividido pelos IDs transportados; null sem ID no recorte. */
  custoPorIdAvulso: number | null;
  idsAvulso: number;
  pontosComPrejuizo: number;
  exemplosPrejuizo: { endereco: string; cliente: string; custo: number; valorPecas: number }[];
  custoPorDia: { data: string; carro: number; moto: number; qtdIdsCarro: number; qtdIdsMoto: number }[];
  custoPorPraca: { praca: string; total: number }[];
  custoPorProvedor: { provedor: string; total: number; paradas: number }[];
  /** Corridas avulsas sem praça gravada — ficam fora de qualquer filtro de praça. */
  avulsasSemPraca: number;
  clientesComMaisDevolucao: { cliente: string; qtd: number }[];
  quarentenaPorMotivo: { motivo: string; qtd: number; clientes: { cliente: string; qtd: number }[] }[];
  clientesComMaisQuarentena: { cliente: string; qtd: number; porMotivo: { motivo: string; qtd: number }[] }[];
  /** Corridas Lalamove por tipo de logística (motivo do acionamento), com o valor somado de cada tipo. */
  lalamovePorMotivo: { motivo: string; qtd: number; valor: number }[];
}

/** 1 linha da aba "Pagamentos" do Dashboard — total de um provedor num mês (ver getPagamentosProvedores no service). */
export interface PagamentoProvedorMes {
  mes: string;
  provedor: string;
  total: number;
  paradas: number;
}

/** 1 trimestre do comparativo "Custos de Rotas" — histórico pré-PIT-M, sistema ou projeção (ver calcularComparativoTrimestral no service). */
export interface TrimestreComparativo {
  chave: string;
  rotulo: string;
  origem: 'HISTORICO' | 'SISTEMA' | 'PROJECAO';
  custoTotal: number;
  pontosTotal: number;
  custoMedioPorPonto: number;
  completo: boolean;
  meses: { mes: string; custo: number; pontos: number }[];
}

/** Comparativo trimestral de custo de rota (SP + É Pra Já) — ver getComparativoTrimestral no service. */
export interface ComparativoTrimestral {
  trimestres: TrimestreComparativo[];
  projecao: {
    baseChave: string;
    custoMedioPorTrimestre: number;
    pontosMedioPorTrimestre: number;
    economiaPorTrimestre: number;
    economiaAcumuladaProjetada: number;
    trimestresFuturos: TrimestreComparativo[];
  } | null;
}

/** 1 linha do relatório de rotas da aba "Pagamentos" (ver extrairRelatorioRotas no service). */
export interface RelatorioRota {
  loteId: string;
  dataAcionamento: string;
  praca: string;
  provedor: string;
  tipoRota: string;
  paradas: number;
  custoPorPonto: number;
  custoTotal: number;
}

/** 1 ponto (parada ou corrida avulsa) do relatório detalhado de rotas da aba "Pagamentos" — ver extrairHistoricoDetalhadoRotas no service. */
export interface PontoRelatorioRota {
  data: string;
  provedor: string;
  praca: string;
  clienteNome: string;
  endereco: string;
  bairro: string;
  cidade: string;
  uf: string;
  cep: string;
  email: string;
  modal: string;
  numeroNota: string;
  descricaoItens: string;
  valor: number;
}

/** Candidato de estoque sugerido pra 1 item aguardando auditoria (ver sugerirConciliacaoEstoqueAuditoria no service). */
export interface CandidatoEstoque {
  idStock: string;
  descricao: string;
  marca: string;
  dataRecebimento: string;
  /** Data de recebimento vazia ou ilegível na planilha — entrou sem o filtro de janela de dias. */
  semData?: boolean;
}

/** 1 sugestão de conciliação — item da auditoria + entradas de estoque que batem pelo Item ID. */
export interface SugestaoConciliacaoEstoque {
  itemId: string;
  cliente: string;
  peca: string;
  /**
   * EXATA: o ID da peça no ID STOCK (depois do último hífen) = item_id, com ou sem o mesmo pedido → confirmar vira COLETADO.
   * PROVAVEL: o item_id aparece no ID STOCK em outro formato (recebido de 2 dias antes até 30 dias
   * depois da solicitação) → confirmar abre card de Validação de estoque, pra conferir na prateleira.
   */
  confianca: 'EXATA' | 'PROVAVEL';
  candidatos: CandidatoEstoque[];
}

/**
 * Desfecho de um ID de coleta excluído na auditoria ou na rota do dia.
 * CANCELADO: o ID não deveria estar ali, some sem contar como coletado.
 * ESTOQUE: a peça já está no estoque físico, vira coletado e fica registrado
 * em Operação > Validação estoque.
 */
export type DestinoExclusao = 'CANCELADO' | 'ESTOQUE' | 'CLIENTE_MANTEVE_PECA';

/** 1 linha da extração de quarentenas do Dashboard (ver extrairQuarentenas no service). */
export interface QuarentenaExtraida {
  quarentenaId: string;
  itemId: string;
  cliente: string;
  endereco: string;
  praca: string;
  peca: string;
  tipoAbertura: string;
  motivo: string;
  primeiraObservacao: string;
  status: string;
  abertoEm: string;
  abertoPor: string;
  aceitoEm: string;
  aceitoPor: string;
  finalizadoEm: string;
  resolucao: string;
  identificadoEm: string;
}

export type TipoMecanilog = 'COMUM_LOG' | 'INTERIOR_LOG';
export type StatusMecanilog =
  | 'REGISTRADO' | 'EM_RECEBIMENTO' | 'AGUARDANDO_ESTOQUE' | 'PRONTO_EMBALAGEM' | 'LIBERADO_ACIONAMENTO'
  | 'PRONTO_ENVIO' | 'DESPACHADO';

/** Um ID com sua contagem de volumes — ver `ids_volumes` em server/schema.ts. `peca` vem resolvida pelo backend (buscarPecasPorId), não é gravada na planilha. */
export interface VolumeMecanilog { id: string; qtd: number; peca?: string }

/**
 * Card MECANILOG (Operação > Mecanilog) — crossdocking Comum Log (registro
 * simples, sem fluxo) ou Expansão Log (INTERIOR_LOG — várias chegadas
 * parciais, já com a 1ª embutida na criação, até Estoque conferir volumes +
 * indicar Logística / Logística imprimir etiqueta + indicar acionado /
 * Estoque despachar). Ver STATUS_MECANILOG em server/schema.ts.
 */
export interface CardMecanilog {
  mecanilogId: string;
  tipo: TipoMecanilog;
  pedido: string;
  status: StatusMecanilog;
  nomeMotorista?: string;
  idInformado?: string;
  peca?: string;
  linkCorrida?: string;
  observacao?: string;
  etiquetaLoggiCodigo?: string;
  qtdVolumesTexto?: string;
  criadoEm: string;
  criadoPor: string;
  criadoPorNome?: string;
  atualizadoEm?: string;
  indicadoEstoqueEm?: string;
  indicadoEstoquePor?: string;
  indicadoEstoquePorNome?: string;
  volumesConferidosEm?: string;
  volumesConferidosPor?: string;
  recebidoEm?: string;
  recebidoPor?: string;
  etiquetaImpressaEm?: string;
  etiquetaImpressaPor?: string;
  liberadoAcionamentoEm?: string;
  liberadoAcionamentoPor?: string;
  liberadoAcionamentoPorNome?: string;
  prontoEnvioEm?: string;
  prontoEnvioPor?: string;
  despachadoEm?: string;
  despachadoPor?: string;
  despachadoPorNome?: string;
}

/** Uma chegada parcial de um card INTERIOR_LOG — ver `mecanilog_chegadas` em server/schema.ts. */
export interface ChegadaMecanilog {
  chegadaId: string;
  mecanilogId: string;
  nomeMotorista: string;
  idsVolumes: VolumeMecanilog[];
  nfAnexoUrl?: string;
  nfAnexoNome?: string;
  csvAnexoUrl?: string;
  csvAnexoNome?: string;
  linkCorrida?: string;
  registradoPor: string;
  criadoEm: string;
  /** Confirmação do Estoque de que recebeu fisicamente ESSA chegada (gesto de arrastar — ver ChegadaConferir em PainelMecanilog.tsx). */
  conferidoEm?: string;
  conferidoPor?: string;
  /** Texto livre digitado pela Logística ao registrar a chegada — diferente de `idsVolumes[].peca` (resolvida automaticamente por ID). */
  pecaInformada?: string;
  observacao?: string;
}

/** De onde nasceu um lançamento de `estoque_generico` — ver ORIGEM_GENERICO em server/schema.ts. */
export type OrigemGenerico = 'QUARENTENA' | 'LOGISTICA' | 'AVULSO';

/** Situação do envio pra planilha de estoque EXTERNA — ver STATUS_ENVIO_GENERICO em server/schema.ts. */
export type StatusEnvioGenerico = 'PENDENTE' | 'ENVIADO' | 'ERRO';

/** As mesmas 3 opções fixas pros seletores de Embalagem/Condição da peça — ver ESTADOS_PECA_GENERICO em server/schema.ts. */
export type EstadoPecaGenerico = '1. Ok' | '2. Pequeno Dano' | '3. Danificado';

/**
 * 1 linha de `estoque_generico` (setor "Genéricos" da Quarentena) — ver
 * listarGenericos em server/service.ts. Tudo vem como string (até os campos
 * numéricos: quantidade, preço), exceto `tentativasEnvio`.
 */
export interface Generico {
  genericoId: string;
  origem: OrigemGenerico;
  quarentenaId: string;
  itemId: string;
  idStock: string;
  descricao: string;
  codigo: string;
  marca: string;
  quantOriginal: string;
  novaQtd: string;
  quantEstoque: string;
  cliente: string;
  fornecedor: string;
  novoFornecedorFilial: string;
  precoUnitCompra: string;
  precoTotalCompra: string;
  dataCompra: string;
  dataIncidencia: string;
  responsavelAbertura: string;
  recebedor: string;
  dataRecebimento: string;
  observacoes: string;
  embalagem: string;
  condicaoPeca: string;
  statusEnvio: StatusEnvioGenerico;
  erroEnvio: string;
  tentativasEnvio: number;
  ultimaTentativaEm: string;
  enviadoEm: string;
  faixaExterna: string;
  criadoPor: string;
  criadoPorNome: string;
  criadoEm: string;
}

/** 1 fornecedor cadastrado — ver GET /api/cadastros/fornecedores em server/service.ts. `ativo` vem cru da planilha ('SIM'/'NAO'). */
export interface Fornecedor {
  fornecedor_id: string;
  nome: string;
  endereco: string;
  numero: string;
  bairro: string;
  cidade: string;
  uf: string;
  cep: string;
  ativo: string;
  criado_em: string;
}

/** 1 tarifa por vigência — ver GET /api/cadastros/tarifas em server/service.ts. `vigencia_fim` vazia = vigente. */
export interface Tarifa {
  tarifa_id: string;
  modal: string;
  provedor: string;
  praca: string;
  valor: number;
  vigencia_inicio: string;
  vigencia_fim: string;
  criado_em: string;
}

export interface Usuario {
  id: string;
  usuario_id: string;
  nome: string;
  email: string;
  perfil: Perfil;
  ativo: boolean;
  precisaRedefinirSenha: boolean;
  ultimoAcesso: string;
  /** Lista de telas que o usuário efetivamente acessa (perfil + customização já resolvidos). */
  permissoes: string[];
  /** Bruta: null quando não há override (segue o padrão do perfil). */
  permissoesCustomizadas: string[] | null;
}

/** 1 item do catálogo de telas/permissões disponíveis — ver PERMISSOES_DISPONIVEIS em server/schema.ts. */
export interface PermissaoDisponivel {
  chave: string;
  rotulo: string;
  /** Libera ação administrativa/destrutiva (gerenciar usuários, admin) — não é só "mais uma tela". */
  sensivel?: boolean;
}
