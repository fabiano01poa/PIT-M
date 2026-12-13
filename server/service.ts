/**
 * Regras de negócio do PIT-M: rota do dia, quarentena, importação e dashboard.
 */
import {
  agruparPor, anexar, atualizarLinha, atualizarVarias, calcularProximoId, excluirLinha, indexarPor,
  lerAba, lerAbas, lerPorChaves, limparDadosDaAba, proximoId, proximoIdComPrefixo, type Linha,
} from './db';
import { enviarArquivoParaPasta, enviarCsvParaPastaEtiquetas, PASTA_MECANILOG_ID } from './drive';
import {
  anexarLinhaEstoque, comFila, lerPlanilhaEstoque, PREFIXO_ERRO_ALINHAMENTO, proximoIdStockGenerico,
  type LinhaEstoque,
} from './estoqueExterno';
import {
  buscarTarifaVigente, calcularComparativoTrimestral, calcularValorPorId, chaveExcecaoModal, classificarModal, matrizDoFornecedor,
  classificarRetornoRota, contarIds, deveIgnorarItemRepetido, dividirIds, dividirValorEntreParadas,
  formatarDataExterna, formatarReaisBR, normalizar, normalizarGenerico, paraDataISO, paraNumero, paraNumeroDolar,
  protocoloEntraEmRota, valorPecasPorId,
} from './regras';
import {
  ABAS, MODAL_LALAMOVE, MOTIVOS_QUARENTENA_PRONTOS, ORIGEM_GENERICO, ORIGEM_LALAMOVE_AVULSO, ORIGEM_LEMBRETE,
  PERFIL, PREFIXOS, PREFIXOS_MECANILOG_POR_TIPO, PROVEDOR, RESOLUCAO_QUARENTENA, STATUS_LEMBRETE,
  STATUS_DEVOLUCAO_FORNECEDOR, STATUS_ENVIO_GENERICO, STATUS_ITEM, STATUS_LOTE, STATUS_MECANILOG, STATUS_QUARENTENA,
  STATUS_QUARENTENA_FORNECEDOR, STATUS_SOLICITACAO_ACESSO, STATUS_VALIDACAO, TIPO_ABERTURA_QUARENTENA,
  TIPO_LOGISTICA_LALAMOVE, TIPO_MECANILOG,
} from './schema';

const agora = () => new Date().toISOString();
const hojeISO = () => new Date().toISOString().slice(0, 10);

// ─────────────────────────────────────────────────────────── clientes/pedidos

type CacheClientes = { linhas: Record<string, any>[]; porNome: Map<string, Record<string, any>> };

/**
 * Recebe um cache de clientes carregado 1x fora do loop de importação, em
 * vez de reler a aba inteira a cada linha — um lote de 100+ linhas relendo
 * `clientes` por linha estoura a cota de leitura do Sheets em segundos.
 */
async function obterOuCriarCliente(
  nome: string, extra: Partial<Record<string, string>>, cache: CacheClientes, novosClientes: Record<string, any>[],
) {
  const nomeTrim = String(nome || '').trim();
  if (!nomeTrim) return null;
  const chave = nomeTrim.toUpperCase();
  const existente = cache.porNome.get(chave);
  if (existente) {
    const preencher: Record<string, string> = {};
    for (const campo of ['endereco', 'numero', 'bairro', 'cidade', 'uf', 'cep', 'email', 'cod_seguranca', 'nivel']) {
      if (!existente[campo] && extra[campo]) preencher[campo] = extra[campo]!;
    }
    if (Object.keys(preencher).length) {
      await atualizarLinha(ABAS.CLIENTES, existente.__linha, { ...preencher, atualizado_em: agora() }, existente as Linha);
      Object.assign(existente, preencher);
    }
    return existente.cliente_id;
  }
  const [id] = calcularProximoId(cache.linhas, PREFIXOS.clientes, 1);
  const novo = {
    cliente_id: id, nome: nomeTrim,
    endereco: extra.endereco || '', numero: extra.numero || '', bairro: extra.bairro || '',
    cidade: extra.cidade || '', uf: extra.uf || '', cep: extra.cep || '',
    email: extra.email || '', cod_seguranca: extra.cod_seguranca || '', nivel: extra.nivel || '',
    criado_em: agora(), atualizado_em: agora(),
  };
  // Não grava aqui — só entra na lista, pra o loop de import gravar tudo
  // junto no final (1 escrita no Sheets em vez de 1 por cliente novo, que
  // estoura a cota de gravação em lotes com muitos clientes novos).
  cache.linhas.push(novo);
  cache.porNome.set(chave, novo);
  novosClientes.push(novo);
  return id;
}

/** Mesmo motivo do cache de clientes acima: pedidos existentes carregados 1x fora do loop. */
async function obterOuCriarPedido(
  numeroPedido: string, clienteId: string, pedidosExistentes: Set<string>, novosPedidos: Record<string, any>[],
) {
  const key = String(numeroPedido || '').trim();
  if (!key) return '';
  if (pedidosExistentes.has(key)) return key;
  pedidosExistentes.add(key);
  novosPedidos.push({ pedido_id: key, cliente_id: clienteId, criado_em: agora() });
  return key;
}

const LIMITE_SUGESTOES_CLIENTE = 8;

/**
 * Cliente já cadastrado que combina com o texto digitado — preenche endereço
 * automático na tela. Cliente com mais de 1 endereço de verdade (rede tipo
 * Turbi/Kavak, que manda devolução de unidades diferentes) aparece 1 vez por
 * endereço distinto já usado numa coleta real, não só o primeiro que ficou
 * congelado no cadastro — sem precisar de um cadastro de filial à parte, já
 * que o endereço certo de cada coleta já mora em cada item (itens.endereco_coleta).
 */
export async function buscarClientes(termo: string) {
  const t = String(termo || '').trim().toUpperCase();
  if (t.length < 2) return [];
  const [clientes, itens] = await lerAbas([ABAS.CLIENTES, ABAS.ITENS]);
  const combinam = clientes.filter((c) => c.nome.toUpperCase().includes(t));
  if (!combinam.length) return [];

  const clienteIds = new Set(combinam.map((c) => c.cliente_id));
  const itensPorCliente = new Map<string, Record<string, any>[]>();
  for (const item of itens) {
    if (!clienteIds.has(item.cliente_id)) continue;
    const lista = itensPorCliente.get(item.cliente_id);
    if (lista) lista.push(item); else itensPorCliente.set(item.cliente_id, [item]);
  }

  const sugestoes: { clienteId: string; nome: string; endereco: string; enderecoCru: string }[] = [];
  for (const c of combinam) {
    if (sugestoes.length >= LIMITE_SUGESTOES_CLIENTE) break;
    const vistos = new Set<string>();
    const adicionar = (enderecoCru: string, bairro: string, cidade: string, uf: string) => {
      const cru = String(enderecoCru || '').trim();
      if (!cru || sugestoes.length >= LIMITE_SUGESTOES_CLIENTE) return;
      const chave = [cru, bairro, cidade, uf].map((s) => String(s || '').trim().toUpperCase()).join('|');
      if (vistos.has(chave)) return;
      vistos.add(chave);
      sugestoes.push({
        clienteId: c.cliente_id, nome: c.nome,
        endereco: [cru, bairro, cidade, uf].filter(Boolean).join(' - '),
        enderecoCru: cru,
      });
    };

    adicionar(c.endereco, c.bairro, c.cidade, c.uf);
    const historico = [...(itensPorCliente.get(c.cliente_id) || [])]
      .sort((a, b) => (paraDataISO(a.data_solicitacao) < paraDataISO(b.data_solicitacao) ? 1 : -1));
    for (const item of historico) adicionar(item.endereco_coleta, item.bairro, item.cidade, item.uf);
  }

  return sugestoes;
}

const LIMITE_SUGESTOES_FORNECEDOR = 8;

/**
 * Fornecedor já cadastrado que combina com o texto digitado — autocomplete
 * do destinatário na rota avulsa Lalamove quando o tipo é "Envio Para o
 * Fornecedor"/"Coleta no Fornecedor" (ver ModalRotaAvulsaLalamove). Ao
 * contrário de buscarClientes, fornecedor tem 1 endereço só por cadastro
 * (ver FORNECEDORES em schema.ts), não precisa variar por histórico de item.
 */
export async function buscarFornecedores(termo: string) {
  const t = String(termo || '').trim().toUpperCase();
  if (t.length < 2) return [];
  const fornecedores = await lerAba(ABAS.FORNECEDORES);
  return fornecedores
    .filter((f) => String(f.ativo).toUpperCase() !== 'NAO' && String(f.nome).toUpperCase().includes(t))
    .slice(0, LIMITE_SUGESTOES_FORNECEDOR)
    .map((f) => {
      const enderecoCru = [f.endereco, f.numero].filter(Boolean).join(', ');
      return {
        fornecedorId: f.fornecedor_id, nome: f.nome, enderecoCru,
        endereco: [enderecoCru, f.bairro, f.cidade, f.uf].filter(Boolean).join(' - '),
      };
    });
}

/**
 * Cadastro de fornecedor (tela de Cadastros, CRUD administrativo — ver
 * `ABAS.FORNECEDORES` em schema.ts). `ativo: 'SIM'` por padrão: fornecedor
 * desativado via `atualizarFornecedor` some do autocomplete de
 * `buscarFornecedores` sem precisar excluir a linha.
 */
export async function criarFornecedor(dados: {
  nome: string; endereco?: string; numero?: string; bairro?: string; cidade?: string; uf?: string; cep?: string;
}) {
  const nome = String(dados?.nome || '').trim();
  if (!nome) throw new Error('Nome do fornecedor é obrigatório.');

  const [id] = await proximoId(ABAS.FORNECEDORES);
  const registro = {
    fornecedor_id: id,
    nome,
    endereco: dados.endereco || '',
    numero: dados.numero || '',
    bairro: dados.bairro || '',
    cidade: dados.cidade || '',
    uf: dados.uf || '',
    cep: dados.cep || '',
    ativo: 'SIM',
    criado_em: agora(),
  };
  await anexar(ABAS.FORNECEDORES, [registro]);
  return registro;
}

/**
 * Edita cadastro de fornecedor existente, incluindo reativar/desativar
 * (`ativo`). Só aplica os campos que vierem em `patch` — o resto da linha
 * fica como estava.
 */
export async function atualizarFornecedor(id: string, patch: any) {
  const fornecedores = await lerAba(ABAS.FORNECEDORES, { semCache: true });
  const linha = fornecedores.find((f) => f.fornecedor_id === id);
  if (!linha) throw new Error('Fornecedor não encontrado.');

  const mudancas: Record<string, any> = {};
  if (patch.nome !== undefined) {
    const nome = String(patch.nome).trim();
    if (!nome) throw new Error('Nome do fornecedor é obrigatório.');
    mudancas.nome = nome;
  }
  for (const campo of ['endereco', 'numero', 'bairro', 'cidade', 'uf', 'cep'] as const) {
    if (patch[campo] !== undefined) mudancas[campo] = patch[campo];
  }
  if (patch.ativo !== undefined) {
    if (typeof patch.ativo !== 'boolean') throw new Error('ativo precisa ser true ou false.');
    mudancas.ativo = patch.ativo ? 'SIM' : 'NAO';
  }

  await atualizarLinha(ABAS.FORNECEDORES, linha.__linha, mudancas, linha);
}

/**
 * Cadastro de tarifa por vigência (tela de Cadastros — ver `ABAS.TARIFAS` em
 * schema.ts). Uma tarifa nova com `vigenciaInicio` mais recente já sobrepõe
 * a antiga automaticamente em `buscarTarifaVigente` (regras.ts), então não
 * precisa "fechar" a vigência anterior aqui. `provedor`/`modal`/`praca` são
 * string livre — não validados contra o enum `PROVEDOR` (que é usado só pra
 * lógica de corrida em outro lugar deste arquivo).
 */
/** AAAA-MM-DD — mesmo formato que o DatePicker do frontend já produz em
 * todo o resto do sistema. Exigir isso aqui evita que "01/02/2026" e
 * "2026-02-01" convivam na mesma coluna: buscarTarifaVigente (regras.ts)
 * compara data como STRING, então formato misto compara errado sem avisar. */
const RE_DATA_ISO = /^\d{4}-\d{2}-\d{2}$/;

export async function criarTarifa(dados: {
  modal: string; provedor: string; praca: string; valor: number | string;
  vigenciaInicio: string; vigenciaFim?: string;
}) {
  // Maiúsculo+trim: provedor/modal/praça são texto livre (de propósito, ver
  // comentário da função), mas buscarTarifaVigente compara com `===` exato —
  // sem normalizar, "epj" e "EPJ" (ou um espaço sobrando) nunca combinam, e a
  // tarifa simplesmente não é encontrada, sem erro nenhum pra avisar.
  const modal = String(dados?.modal || '').trim().toUpperCase();
  const provedor = String(dados?.provedor || '').trim().toUpperCase();
  const praca = String(dados?.praca || '').trim().toUpperCase();
  const vigenciaInicio = String(dados?.vigenciaInicio || '').trim();
  if (!modal) throw new Error('Modal é obrigatório.');
  if (!provedor) throw new Error('Provedor é obrigatório.');
  if (!praca) throw new Error('Praça é obrigatória.');
  if (!vigenciaInicio) throw new Error('Início da vigência é obrigatório.');
  if (!RE_DATA_ISO.test(vigenciaInicio)) throw new Error('Início da vigência precisa estar no formato AAAA-MM-DD.');

  const valor = paraNumero(dados.valor);
  if (!Number.isFinite(valor) || valor <= 0) throw new Error('Valor da tarifa precisa ser um número maior que zero.');

  const vigenciaFim = String(dados?.vigenciaFim || '').trim();
  if (vigenciaFim && !RE_DATA_ISO.test(vigenciaFim)) throw new Error('Fim da vigência precisa estar no formato AAAA-MM-DD.');
  if (vigenciaFim && vigenciaFim < vigenciaInicio) {
    throw new Error('O fim da vigência não pode ser antes do início.');
  }

  const [id] = await proximoId(ABAS.TARIFAS);
  const registro = {
    tarifa_id: id,
    modal,
    provedor,
    praca,
    valor,
    vigencia_inicio: vigenciaInicio,
    vigencia_fim: vigenciaFim,
    criado_em: agora(),
  };
  await anexar(ABAS.TARIFAS, [registro]);
  return registro;
}

/** Edita cadastro de tarifa existente — mesma validação de valor/datas de `criarTarifa` se vierem no patch. */
export async function atualizarTarifa(id: string, patch: any) {
  const tarifas = await lerAba(ABAS.TARIFAS, { semCache: true });
  const linha = tarifas.find((t) => t.tarifa_id === id);
  if (!linha) throw new Error('Tarifa não encontrada.');

  const mudancas: Record<string, any> = {};
  for (const campo of ['modal', 'provedor', 'praca'] as const) {
    // Mesma normalização de criarTarifa — ver RE_DATA_ISO/comentário acima.
    if (patch[campo] !== undefined) mudancas[campo] = String(patch[campo]).trim().toUpperCase();
  }
  if (patch.valor !== undefined) {
    const valor = paraNumero(patch.valor);
    if (!Number.isFinite(valor) || valor <= 0) throw new Error('Valor da tarifa precisa ser um número maior que zero.');
    mudancas.valor = valor;
  }

  // Mesmo nome de campo (camelCase) que criarTarifa espera — a tela usa o
  // mesmo formulário pra criar e editar, então o patch tem que aceitar a
  // mesma chave nos dois casos.
  const vigenciaInicioFinal = patch.vigenciaInicio !== undefined
    ? String(patch.vigenciaInicio || '').trim() : linha.vigencia_inicio;
  if (patch.vigenciaInicio !== undefined) {
    if (!vigenciaInicioFinal) throw new Error('Início da vigência é obrigatório.');
    if (!RE_DATA_ISO.test(vigenciaInicioFinal)) throw new Error('Início da vigência precisa estar no formato AAAA-MM-DD.');
    mudancas.vigencia_inicio = vigenciaInicioFinal;
  }
  if (patch.vigenciaFim !== undefined) {
    const vigenciaFim = String(patch.vigenciaFim || '').trim();
    if (vigenciaFim && !RE_DATA_ISO.test(vigenciaFim)) throw new Error('Fim da vigência precisa estar no formato AAAA-MM-DD.');
    if (vigenciaFim && vigenciaFim < vigenciaInicioFinal) {
      throw new Error('O fim da vigência não pode ser antes do início.');
    }
    mudancas.vigencia_fim = vigenciaFim;
  }

  await atualizarLinha(ABAS.TARIFAS, linha.__linha, mudancas, linha);
}

// ─────────────────────────────────────────────────────────── importação

/**
 * Lê `entrada_rota` (colagem diária) e materializa cliente + pedido + item.
 * Idempotente por Item ID. NÃO cria lote nenhum: o item nasce só com
 * `status_item = AGUARDANDO_AUDITORIA` e `lote_id_atual` vazio — o lote só
 * passa a existir quando "Salvar Rota" roda, já direto como FECHADO.
 *
 * Antes o import abria um lote ABERTO aqui, e isso criava uma classe inteira
 * de item órfão: se aquele lote sumisse ou fosse fechado sem levar todos os
 * itens junto, o que sobrava em AGUARDANDO_AUDITORIA ficava apontando pra um
 * lote inexistente — inalcançável pela tela de auditoria (que abria por
 * lote_id) e bloqueado pra reimportar (já existe). Sem lote nessa etapa, a
 * auditoria lista por status/praça e não tem como ficar preso.
 */
// ─────────────────────────────────────────────────────────── exceções de modal

/**
 * Correções manuais de modal, prontas pra passar em classificarModal().
 *
 * Tolera a aba não existir: enquanto o script que cria `modal_excecoes` não
 * for rodado na planilha, o sistema segue classificando só pela lista de
 * palavras em vez de quebrar a importação inteira.
 */
async function lerExcecoesModal(): Promise<Map<string, 'CARRO' | 'MOTO'>> {
  let linhas: Linha[];
  try {
    linhas = await lerAba(ABAS.MODAL_EXCECOES);
  } catch {
    return new Map();
  }
  const mapa = new Map<string, 'CARRO' | 'MOTO'>();
  for (const l of linhas) {
    const chave = String(l.peca_chave || '').trim();
    const modal = String(l.modal || '').trim().toUpperCase();
    if (chave && (modal === 'CARRO' || modal === 'MOTO')) mapa.set(chave, modal);
  }
  return mapa;
}

/**
 * Grava (ou atualiza) a decisão de uma pessoa sobre o modal de uma peça, pra
 * que a próxima importação dessa mesma peça já nasça certa. É a contrapartida
 * de classificarModal ser deliberadamente conservador: em vez de afrouxar a
 * regra e trazer falso positivo de volta, o acerto vira dado.
 */
export async function registrarExcecaoModal(peca: string, modal: 'CARRO' | 'MOTO', usuarioId: string) {
  const chave = chaveExcecaoModal(peca);
  if (!chave) return;
  const linhas = await lerAba(ABAS.MODAL_EXCECOES, { semCache: true });
  const existente = linhas.find((l) => String(l.peca_chave || '').trim() === chave);
  if (existente) {
    if (String(existente.modal || '').toUpperCase() === modal) return;
    await atualizarLinha(ABAS.MODAL_EXCECOES, existente.__linha, {
      modal, definido_por: usuarioId, definido_em: agora(),
    });
    return;
  }
  await anexar(ABAS.MODAL_EXCECOES, [{
    peca_chave: chave, peca_exemplo: String(peca || '').trim(), modal,
    definido_por: usuarioId, definido_em: agora(),
  }]);
}

/**
 * `pracaConfirmada` é a praça que estava na tela quando o import foi
 * confirmado. Só os itens dela entram na auditoria; os das outras ficam em
 * AGUARDANDO_IMPORT, esperando quem cuida daquela praça confirmar (ver o
 * comentário de AGUARDANDO_IMPORT em schema.ts). 'TODOS' libera tudo de uma
 * vez, que é o comportamento antigo — usado só por chamada interna.
 */
export async function importarEntradaRota(usuarioId: string, pracaConfirmada = 'TODOS') {
  const linhas = await lerAba(ABAS.ENTRADA_ROTA, { semCache: true });
  const itensExistentes = indexarPor(await lerAba(ABAS.ITENS, { semCache: true }), 'item_id');

  // Carregados 1x fora do loop — ver comentário em obterOuCriarCliente.
  const clientesCarregados: Record<string, any>[] = await lerAba(ABAS.CLIENTES, { semCache: true });
  const cacheClientes: CacheClientes = {
    linhas: clientesCarregados,
    porNome: new Map(clientesCarregados.map((c) => [c.nome.trim().toUpperCase(), c])),
  };
  const pedidosExistentes = new Set((await lerAba(ABAS.PEDIDOS, { semCache: true })).map((p) => p.pedido_id));
  const excecoesModal = await lerExcecoesModal();

  let novos = 0;
  let ignorados = 0;
  let foraDoEscopo = 0;
  const novosRegistros: Record<string, any>[] = [];
  const novosClientes: Record<string, any>[] = [];
  const novosPedidos: Record<string, any>[] = [];
  const reativacoes: { linha: number; patch: Record<string, any> }[] = [];

  for (const l of linhas) {
    const itemId = String(l['Item ID'] || '').trim();
    if (!itemId) continue;
    const protocoloNovo = String(l['Protocolo'] || '').trim();
    // Só "RET-" (retirada) é desse sistema — "DEV-" (devolução) é outro tipo
    // de solicitação, nem chega a virar item (ver protocoloEntraEmRota em
    // regras.ts).
    if (!protocoloEntraEmRota(protocoloNovo)) { foraDoEscopo++; continue; }
    const existente = itensExistentes.get(itemId);
    // Regra de negócio isolada em deveIgnorarItemRepetido (regras.ts): item já
    // acionado que volta na extração é tentativa que falhou e cai na Auditoria;
    // só é ignorado o que está em QUARENTENA ou ainda no fluxo com o mesmo protocolo.
    if (existente && deveIgnorarItemRepetido(existente.status_item, existente.protocolo, protocoloNovo)) {
      ignorados++; continue;
    }

    const oficina = l['Oficina'] || '';
    const uf = (l['UF'] || '').toUpperCase();
    const cliente = await obterOuCriarCliente(oficina, {
      endereco: l['Endereço de Coleta'], bairro: l['Bairro'], cidade: l['Cidade'], uf,
    }, cacheClientes, novosClientes);
    const pedido = await obterOuCriarPedido(l['Pedido'], cliente || '', pedidosExistentes, novosPedidos);
    const peca = l['Peça'] || '';
    const modal = classificarModal(peca, excecoesModal);
    const praca = uf === 'MG' ? 'MG' : 'SP';

    // A extração vem SEMPRE em formato de "Dólar" (ponto é decimal, vírgula é
    // milhar) — usa paraNumeroDolar() em vez do paraNumero() genérico, que
    // assume formato BR (vírgula decimal) e tratava "159.486" como 159486
    // (achando que era separador de milhar) quando na verdade é 159,486.
    const valorSolicitadoRaw = String(l['Valor Solicitado'] || '').trim();
    const valorEstornadoRaw = String(l['Valor Estornado'] || '').trim();
    const valorSolicitado = valorSolicitadoRaw ? paraNumeroDolar(valorSolicitadoRaw).toFixed(2) : '';
    const valorEstornado = valorEstornadoRaw ? paraNumeroDolar(valorEstornadoRaw).toFixed(2) : '';

    const dados = {
      origem: 'CLIENTE', protocolo: l['Protocolo'] || '', pedido: l['Pedido'] || '',
      cliente_id: cliente || '', pedido_id: pedido, oficina, nivel: l['Nível'] || '',
      peca, marca: l['Marca'] || '', codigo_fabrica: l['Código de Fábrica'] || '',
      motivo: l['Motivo'] || '', descricao_motivo: l['Descrição do Motivo'] || '',
      status_solicitacao: l['Status'] || '', metodo_estorno: l['Método de Estorno'] || '',
      valor_solicitado: valorSolicitado, valor_estornado: valorEstornado,
      data_solicitacao: l['Data Solicitação'] || '', endereco_coleta: l['Endereço de Coleta'] || '',
      bairro: l['Bairro'] || '', cidade: l['Cidade'] || '', uf, cep: l['CEP'] || '',
      praca, modal,
      status_item: pracaConfirmada === 'TODOS' || praca === pracaConfirmada
        ? STATUS_ITEM.AGUARDANDO_AUDITORIA
        : STATUS_ITEM.AGUARDANDO_IMPORT,
      atualizado_em: agora(), atualizado_por: usuarioId,
    };

    if (existente) {
      reativacoes.push({ linha: existente.__linha, patch: dados });
    } else {
      novosRegistros.push({
        item_id: itemId, ...dados, lote_id_atual: '', qtd_tentativas: 0, criado_em: agora(),
      });
    }
    novos++;
  }

  // Nenhum lote é criado aqui de propósito — item novo/reativado fica com
  // lote_id_atual vazio até "Salvar Rota" criar o lote de verdade.
  for (const r of novosRegistros) r.lote_id_atual = '';
  for (const r of reativacoes) r.patch.lote_id_atual = '';

  // Quebra por praça: uma colagem quase sempre mistura SP e MG, e a tela de
  // auditoria mostra uma praça por vez — sem esse detalhe, importar 312 e ver
  // "286 aguardando (SP)" parece que sumiram 26.
  const porPraca: Record<string, number> = {};
  for (const r of novosRegistros) porPraca[r.praca] = (porPraca[r.praca] || 0) + 1;
  for (const r of reativacoes) {
    const p = r.patch.praca as string;
    porPraca[p] = (porPraca[p] || 0) + 1;
  }

  // Grava clientes/pedidos novos antes dos itens que apontam pra eles — e
  // cada aba numa única chamada, não 1 por linha (senão estoura a cota de
  // gravação do Sheets em lotes com muitos clientes/pedidos novos).
  if (novosClientes.length) await anexar(ABAS.CLIENTES, novosClientes);
  if (novosPedidos.length) await anexar(ABAS.PEDIDOS, novosPedidos);
  if (novosRegistros.length) await anexar(ABAS.ITENS, novosRegistros);
  if (reativacoes.length) await atualizarVarias(ABAS.ITENS, reativacoes);

  // Quantos ficaram esperando confirmação em CADA outra praça. É o que a tela
  // usa pra avisar "tem import de MG disponível" enquanto se trabalha em SP.
  const aguardandoImport: Record<string, number> = {};
  const contarEspera = (praca: string, status: string) => {
    if (status === STATUS_ITEM.AGUARDANDO_IMPORT) aguardandoImport[praca] = (aguardandoImport[praca] || 0) + 1;
  };
  for (const r of novosRegistros) contarEspera(r.praca, r.status_item);
  for (const r of reativacoes) contarEspera(r.patch.praca as string, r.patch.status_item as string);

  const coletadosConfirmados = await confirmarColetasPelaExtracao(linhas, [...itensExistentes.values()], usuarioId);
  return { lidas: linhas.length, novos, ignorados, foraDoEscopo, porPraca, aguardandoImport, coletadosConfirmados };
}

/**
 * Libera pra auditoria o que ficou em AGUARDANDO_IMPORT numa praça.
 *
 * É a confirmação do import daquela praça: a extração já foi lida (os itens
 * existem, com todos os dados), mas quem cuida de MG ainda não disse que quer
 * tratar aquele lote hoje. Enquanto não disser, MG não aparece na auditoria nem
 * na rota, e a operação de SP segue sem ver nada de MG no caminho.
 *
 * Não relê arquivo nenhum e não cria item: só muda o status. Por isso não pede
 * a conciliação da transportadora de novo — ela já foi exigida no import que
 * trouxe essas linhas.
 */
export async function confirmarImportPraca(praca: string, usuarioId: string) {
  const itens = await lerAba(ABAS.ITENS, { semCache: true });
  const esperando = itens.filter((i) =>
    i.status_item === STATUS_ITEM.AGUARDANDO_IMPORT && i.praca === praca);
  if (!esperando.length) {
    throw new Error(`Não há import de ${praca} esperando confirmação.`);
  }
  await atualizarVarias(ABAS.ITENS, esperando.map((i) => ({
    linha: i.__linha,
    patch: {
      status_item: STATUS_ITEM.AGUARDANDO_AUDITORIA,
      atualizado_em: agora(), atualizado_por: usuarioId,
    },
  })));
  return { confirmados: esperando.length, praca };
}

/** Quantos itens estão esperando confirmação de import, por praça. */
export async function contarAguardandoImport() {
  const itens = await lerAba(ABAS.ITENS);
  const porPraca: Record<string, number> = {};
  for (const i of itens) {
    if (i.status_item !== STATUS_ITEM.AGUARDANDO_IMPORT) continue;
    porPraca[i.praca] = (porPraca[i.praca] || 0) + 1;
  }
  return porPraca;
}

/**
 * Confirma a coleta dos itens em rota que SAÍRAM da extração.
 *
 * O sistema não tem integração com o estoque. A única prova de coleta que
 * existe é indireta: a extração só traz solicitações com status "Solicitação
 * Aprovada", e quando o estoque registra o ID esse status muda — o item some
 * da próxima extração. Então, a cada import:
 * - item EM_ROTA que NÃO está na extração -> foi recebido: vira COLETADO e o
 *   último acionamento dele ganha data_finalizado;
 * - item EM_ROTA que CONTINUA na extração -> não foi coletado: é reativado pra
 *   Auditoria no próprio import (deveIgnorarItemRepetido), com a sinalização.
 *
 * Não existe folga de dias pra isso, e não deve ser criada: a operação não
 * aciona rota nova sem o estoque ter finalizado o recebimento da rota anterior.
 * Quando a extração da rota nova chega, todo item recebido já saiu dela — o que
 * continua lá não foi coletado, sem ambiguidade.
 *
 * Só confirma item de praça que APARECE na extração importada. Um arquivo só
 * com SP não pode "confirmar" as coletas de MG só porque MG não veio nele.
 *
 * O custo do ponto não depende disso: o provedor cobra a corrida dando certo
 * ou não, e o dashboard conta toda parada registrada.
 */
async function confirmarColetasPelaExtracao(
  linhas: Record<string, any>[], itensAntesDoImport: Linha[], usuarioId: string,
): Promise<number> {
  const idsNaExtracao = new Set(linhas.map((l) => String(l['Item ID'] || '').trim()).filter(Boolean));
  if (!idsNaExtracao.size) return 0;
  const pracasNaExtracao = new Set<string>(linhas
    .filter((l) => String(l['Item ID'] || '').trim())
    .map((l) => (String(l['UF'] || '').toUpperCase() === 'MG' ? 'MG' : 'SP')));

  const sairam = itensAntesDoImport.filter((i) =>
    i.status_item === STATUS_ITEM.EM_ROTA && i.origem !== 'FORNECEDOR'
    && pracasNaExtracao.has(i.praca) && !idsNaExtracao.has(String(i.item_id).trim()));
  if (!sairam.length) return 0;

  const hoje = hojeISO();
  await atualizarVarias(ABAS.ITENS, sairam.map((i) => ({
    linha: i.__linha,
    patch: { status_item: STATUS_ITEM.COLETADO, atualizado_em: agora(), atualizado_por: usuarioId },
  })));

  // Data em que a coleta ficou confirmada, no acionamento mais recente de cada item.
  const ids = new Set(sairam.map((i) => i.item_id));
  const ultimoPorItem = new Map<string, Linha>();
  for (const a of await lerAba(ABAS.ACIONAMENTOS, { semCache: true })) {
    if (!ids.has(a.item_id)) continue;
    const atual = ultimoPorItem.get(a.item_id);
    if (!atual || `${a.data_acionamento}|${a.acionamento_id}` > `${atual.data_acionamento}|${atual.acionamento_id}`) {
      ultimoPorItem.set(a.item_id, a);
    }
  }
  const semData = [...ultimoPorItem.values()].filter((a) => !String(a.data_finalizado || '').trim());
  if (semData.length) {
    await atualizarVarias(ABAS.ACIONAMENTOS, semData.map((a) => ({ linha: a.__linha, patch: { data_finalizado: hoje } })));
  }
  return sairam.length;
}

/**
 * Import de rota de cliente: a extração nova de solicitações MAIS o relatório
 * da última rota da transportadora, num import só.
 *
 * Os dois arquivos são obrigatórios, e é regra de negócio, não conveniência de
 * tela: sem a conciliação, a auditoria volta a ser uma lista de itens
 * repetidos sem explicação, e a pessoa tem que caçar no site da transportadora
 * por que cada um voltou. Por isso a exigência mora aqui, na função que grava,
 * e não só no botão — se ficasse só no front, qualquer chamada direta na rota
 * furaria a regra.
 *
 * Ordem importa: a conciliação vai primeiro. Se ela falhar, nada foi importado
 * e a pessoa tenta de novo. Se fosse o contrário, um erro no meio deixaria itens
 * novos na auditoria sem o motivo do lado deles, que é justamente o que esse
 * import existe pra evitar.
 *
 * Não é atômico (Sheets não tem transação), mas é seguro repetir: a conciliação
 * é idempotente por (provedor, O.S., ponto, data) e a extração é idempotente por
 * Item ID. Reimportar os dois arquivos depois de uma falha no meio termina o
 * trabalho em vez de duplicar.
 *
 * A parte da extração continua igual: substitui (não soma) o que estava na aba
 * de colagem, como se a pessoa apagasse e colasse de novo, e dali em diante
 * segue exatamente o mesmo caminho do import manual.
 *
 * `pracaConfirmada` é a praça que estava na tela. Só ela cai na auditoria; as
 * outras ficam em AGUARDANDO_IMPORT esperando confirmação de quem cuida delas
 * (ver importarEntradaRota e o comentário de AGUARDANDO_IMPORT em schema.ts).
 */
export async function importarRotaCSV(
  linhas: Record<string, any>[], usuarioId: string,
  conciliacao: { pontos: PontoRetornoRecebido[]; arquivo: string },
  pracaConfirmada = 'TODOS',
) {
  const validas = linhas.filter((l) => String(l['Item ID'] || '').trim());
  if (!validas.length) {
    throw new Error('Nenhuma linha válida no CSV — confira se a coluna "Item ID" está preenchida.');
  }
  const pontos = conciliacao?.pontos || [];
  if (!pontos.length) {
    throw new Error(
      'Rota de cliente precisa do relatório da última rota da transportadora junto. '
      + 'Sem ele a auditoria não tem como dizer por que cada item voltou.',
    );
  }

  const retorno = await importarRetornoRota(pontos, conciliacao.arquivo, usuarioId);

  await limparDadosDaAba(ABAS.ENTRADA_ROTA);
  await anexar(ABAS.ENTRADA_ROTA, validas);

  return { ...(await importarEntradaRota(usuarioId, pracaConfirmada)), retorno };
}

/**
 * Lê `entrada_rota_fornecedor` e materializa fornecedor + devolução pendente.
 * Idempotente por O.I. Igual ao import de cliente, não cria lote nenhum —
 * ver comentário em importarEntradaRota.
 */
async function importarEntradaRotaFornecedor(usuarioId: string) {
  const linhas = await lerAba(ABAS.ENTRADA_ROTA_FORNECEDOR, { semCache: true });
  const devolucoesExistentes: Record<string, any>[] = await lerAba(ABAS.DEVOLUCOES_FORNECEDOR, { semCache: true });
  const devolucoesPorChave = new Map(devolucoesExistentes.map((d) => [`${d.fornecedor_id}|${d.ordens_internas}`, d]));

  // Carregado 1x fora do loop — mesmo motivo do cache de clientes em
  // obterOuCriarCliente: reler a aba a cada linha estoura a cota do Sheets.
  const fornecedoresCarregados: Record<string, any>[] = await lerAba(ABAS.FORNECEDORES, { semCache: true });
  const fornecedoresPorNome = new Map(fornecedoresCarregados.map((f) => [f.nome.trim().toUpperCase(), f]));

  let novos = 0;
  let ignorados = 0;
  const novosFornecedores: Record<string, any>[] = [];
  const novasDevolucoes: { registro: Record<string, any>; praca: string }[] = [];
  const reativacoesDevolucoes: { linha: number; patch: Record<string, any>; praca: string }[] = [];
  const pracasTocadas = new Set<string>();

  for (const l of linhas) {
    const nomeFornecedor = String(l['Fornecedor'] || '').trim();
    const ordensInternas = String(l['O.I'] || '').trim();
    if (!nomeFornecedor || !ordensInternas) continue;

    let fornecedor = fornecedoresPorNome.get(nomeFornecedor.toUpperCase());
    let fornecedorId = fornecedor?.fornecedor_id;
    if (!fornecedorId) {
      const [id] = calcularProximoId(fornecedoresCarregados, PREFIXOS.fornecedores, 1);
      const novoFornecedor = {
        fornecedor_id: id, nome: nomeFornecedor, endereco: '', numero: '', bairro: '', cidade: '',
        uf: '', cep: '', ativo: 'SIM', criado_em: agora(),
      };
      fornecedoresCarregados.push(novoFornecedor);
      fornecedoresPorNome.set(nomeFornecedor.toUpperCase(), novoFornecedor);
      novosFornecedores.push(novoFornecedor);
      fornecedor = novoFornecedor;
      fornecedorId = id;
    }
    const pracaFornecedor = fornecedor?.uf || 'SP';
    pracasTocadas.add(pracaFornecedor);

    const existente = devolucoesPorChave.get(`${fornecedorId}|${ordensInternas}`);
    // Devolução descartada (CANCELADA) não bloqueia reimportar — mesmo motivo
    // da reativação no import de cliente, ver comentário lá.
    if (existente && existente.status_devolucao !== STATUS_DEVOLUCAO_FORNECEDOR.CANCELADA) {
      ignorados++; continue;
    }

    if (existente) {
      reativacoesDevolucoes.push({
        linha: existente.__linha, praca: pracaFornecedor,
        patch: { status_devolucao: STATUS_DEVOLUCAO_FORNECEDOR.PENDENTE, lote_id: '', atualizado_em: agora(), notas: l['Notas'] || '' },
      });
    } else {
      const [devId] = calcularProximoId(devolucoesExistentes, PREFIXOS.devolucoes_fornecedor, 1);
      const novaDevolucao: Record<string, any> = {
        devolucao_id: devId, fornecedor_id: fornecedorId, ordens_internas: ordensInternas,
        notas: l['Notas'] || '', status_devolucao: STATUS_DEVOLUCAO_FORNECEDOR.PENDENTE, lote_id: '',
        criado_em: agora(), atualizado_em: agora(),
        // Fornecedor não vem com peça pra classificar — Carro é o padrão pra
        // carga de devolução em lote; dá pra trocar manualmente depois.
        modal: 'CARRO',
      };
      devolucoesExistentes.push(novaDevolucao);
      novasDevolucoes.push({ registro: novaDevolucao, praca: pracaFornecedor });
    }
    novos++;
  }

  // Sem lote nessa etapa — a devolução fica com lote_id vazio até "Salvar
  // Rota" criar o lote (mesmo motivo do import de cliente).
  const novasDevolucoesFinais = novasDevolucoes.map(({ registro }) => ({ ...registro, lote_id: '' }));
  const reativacoesFinais = reativacoesDevolucoes.map(({ linha, patch }) => ({
    linha, patch: { ...patch, lote_id: '' },
  }));

  // Mesmo motivo do import de cliente: 1 gravação por aba, não 1 por linha.
  if (novosFornecedores.length) await anexar(ABAS.FORNECEDORES, novosFornecedores);
  if (novasDevolucoesFinais.length) await anexar(ABAS.DEVOLUCOES_FORNECEDOR, novasDevolucoesFinais);
  if (reativacoesFinais.length) await atualizarVarias(ABAS.DEVOLUCOES_FORNECEDOR, reativacoesFinais);

  return { lidas: linhas.length, novos, ignorados };
}

/**
 * Import de devolução pra fornecedor via arquivo CSV, em vez de colar direto
 * na aba `entrada_rota_fornecedor` do Sheets — usuário não precisa mais abrir
 * a planilha pra rodar essa importação. Substitui (não soma) o que estava na
 * aba de colagem antes, igual seria se a pessoa apagasse e colasse de novo;
 * dali em diante segue exatamente o mesmo caminho do import manual.
 */
export async function importarFornecedorCSV(
  linhas: { fornecedor: string; oi: string; notas?: string }[],
  usuarioId: string,
) {
  const validas = linhas.filter((l) => l.fornecedor?.trim() && l.oi?.trim());
  if (!validas.length) {
    throw new Error('Nenhuma linha válida no CSV — confira se as colunas "Fornecedor" e "O.I" estão preenchidas.');
  }

  await limparDadosDaAba(ABAS.ENTRADA_ROTA_FORNECEDOR);
  await anexar(ABAS.ENTRADA_ROTA_FORNECEDOR, validas.map((l) => ({
    Fornecedor: l.fornecedor.trim(), 'O.I': l.oi.trim(), Notas: l.notas?.trim() || '',
  })));

  return importarEntradaRotaFornecedor(usuarioId);
}

/**
 * Desfaz um import inteiro: cancela o que entrou e ainda está esperando
 * auditoria naquela praça, E esvazia a aba de colagem. Depois disso, o
 * estado é o mesmo de antes de importar — auditoria vazia, entrada vazia,
 * pronto pra colar uma extração nova.
 *
 * Os itens viram CANCELADO em vez de sumir da planilha: nada se perde, e é
 * justamente o único status que a reimportação enxerga como "pode voltar"
 * (ver deveIgnorarItemRepetido), então colar a mesma extração de novo traz
 * tudo de volta pra auditoria normalmente.
 *
 * Não toca em item já aprovado (PENDENTE) nem em rota já salva — quem já
 * passou da auditoria não faz mais parte do "import" que está sendo desfeito.
 */
export async function cancelarImport(praca: string, tipoRota: string, usuarioId: string) {
  const aba = tipoRota === 'FORNECEDOR' ? ABAS.ENTRADA_ROTA_FORNECEDOR : ABAS.ENTRADA_ROTA;

  let itensCancelados = 0;
  const sobrouEmOutraPraca: Record<string, number> = {};
  if (tipoRota === 'FORNECEDOR') {
    const devolucoes = await lerAba(ABAS.DEVOLUCOES_FORNECEDOR, { semCache: true });
    const pendentes = devolucoes.filter((d) =>
      d.status_devolucao === STATUS_DEVOLUCAO_FORNECEDOR.PENDENTE && !d.lote_id);
    if (pendentes.length) {
      await atualizarVarias(ABAS.DEVOLUCOES_FORNECEDOR, pendentes.map((d) => ({
        linha: d.__linha,
        patch: { status_devolucao: STATUS_DEVOLUCAO_FORNECEDOR.CANCELADA, atualizado_em: agora() },
      })));
    }
    itensCancelados = pendentes.length;
  } else {
    const itens = await lerAba(ABAS.ITENS, { semCache: true });
    const daPraca = (i: Record<string, any>) => !praca || praca === 'TODOS' || i.praca === praca;
    // Cancela os dois estados da praça: o que já está na auditoria e o que
    // ainda espera confirmação. Desfazer o import de SP tem que apagar SP
    // inteiro, não metade.
    const aguardando = itens.filter((i) =>
      (i.status_item === STATUS_ITEM.AGUARDANDO_AUDITORIA
        || i.status_item === STATUS_ITEM.AGUARDANDO_IMPORT) && daPraca(i));
    if (aguardando.length) {
      await atualizarVarias(ABAS.ITENS, aguardando.map((item) => ({
        linha: item.__linha,
        patch: { status_item: STATUS_ITEM.CANCELADO, atualizado_em: agora(), atualizado_por: usuarioId },
      })));
    }
    itensCancelados = aguardando.length;

    // O que sobrou esperando em OUTRA praça. Sem isso, cancelar o import de SP
    // deixaria MG parado sem ninguém saber — e a pessoa acha que desfez tudo.
    const cancelados = new Set(aguardando.map((i) => i.item_id));
    for (const i of itens) {
      if (cancelados.has(i.item_id)) continue;
      if (i.status_item !== STATUS_ITEM.AGUARDANDO_IMPORT) continue;
      sobrouEmOutraPraca[i.praca] = (sobrouEmOutraPraca[i.praca] || 0) + 1;
    }
  }

  const linhasApagadas = await limparDadosDaAba(aba);
  return { itensCancelados, linhasApagadas, aba, sobrouEmOutraPraca };
}

// ─────────────────────────────────────────────────────────── rota do dia (cliente)

/**
 * Rascunhos de "Gerar rota" ainda não confirmados — mapeia cada item pro
 * código da corrida (LLA-XXXXXX) que já foi gerada pra ele, mesmo o item
 * continuando PENDENTE de verdade até "Salvar rota" confirmar.
 */
async function rascunhosLalamovePorItem(): Promise<Map<string, string>> {
  const linhas = await lerAba(ABAS.LALAMOVE_AVULSO);
  const mapa = new Map<string, string>();
  for (const l of linhas) {
    if (l.confirmada === 'SIM') continue;
    for (const id of dividirIds(l.ids)) mapa.set(id, l.corrida_id);
  }
  return mapa;
}

export async function getRotaDoDia(praca: string, tipoRota: string) {
  if (tipoRota === 'FORNECEDOR') return getRotaDoDiaFornecedor(praca);

  const [itens, clientes, rascunhos] = await Promise.all([
    lerAba(ABAS.ITENS), lerAba(ABAS.CLIENTES), rascunhosLalamovePorItem(),
  ]);
  const clientesPorId = indexarPor(clientes, 'cliente_id');

  const pendentes = itens.filter((i) =>
    i.status_item === STATUS_ITEM.PENDENTE && i.praca === praca && i.origem !== 'FORNECEDOR');

  return pendentes.map((i) => ({
    itemId: i.item_id,
    clienteId: i.cliente_id,
    cliente: clientesPorId.get(i.cliente_id)?.nome || i.oficina,
    endereco: i.endereco_coleta,
    bairro: i.bairro, cidade: i.cidade, uf: i.uf, cep: i.cep,
    peca: i.peca, marca: i.marca, modal: i.modal,
    qtdTentativas: Number(i.qtd_tentativas || 0),
    alerta: Number(i.qtd_tentativas || 0) > 2,
    rotaGeradaId: rascunhos.get(i.item_id) || '',
  }));
}

/**
 * Troca o modal de um item na mão e guarda a decisão em `modal_excecoes`, pra
 * que a próxima importação da mesma peça já venha certa sem ninguém precisar
 * corrigir de novo. É por isso que a correção é por PEÇA e não só por item:
 * corrigir "FIT 18/21 P/CHOQUE TRAS" uma vez ensina o sistema pra sempre.
 */
export async function alterarModalItem(itemId: string, modal: 'CARRO' | 'MOTO', usuarioId: string) {
  const itens = await lerAba(ABAS.ITENS, { semCache: true });
  const item = itens.find((i) => i.item_id === itemId);
  if (!item) throw new Error(`Item ${itemId} não encontrado.`);

  await atualizarLinha(ABAS.ITENS, item.__linha, {
    modal, atualizado_em: agora(), atualizado_por: usuarioId,
  });
  await registrarExcecaoModal(item.peca, modal, usuarioId);
  return { itemId, modal, peca: item.peca };
}

/**
 * Troca o modal de uma devolução pra fornecedor — sem peça pra classificar
 * (ao contrário do item de cliente), então é seleção manual direta, sem
 * gravar exceção nenhuma pra aprender sozinho da próxima vez.
 */
export async function alterarModalDevolucao(devolucaoId: string, modal: 'CARRO' | 'MOTO') {
  const devolucoes = await lerAba(ABAS.DEVOLUCOES_FORNECEDOR, { semCache: true });
  const devolucao = devolucoes.find((d) => d.devolucao_id === devolucaoId);
  if (!devolucao) throw new Error(`Devolução ${devolucaoId} não encontrada.`);

  await atualizarLinha(ABAS.DEVOLUCOES_FORNECEDOR, devolucao.__linha, { modal });
  return { devolucaoId, modal };
}

/**
 * Corrige o endereço de coleta de um item já importado. Mexe só no item — o
 * cadastro do cliente fica como está, porque endereço errado costuma ser da
 * solicitação, não do cliente inteiro.
 */
export async function editarEnderecoItem(
  itemId: string,
  campos: { endereco?: string; bairro?: string; cidade?: string; uf?: string; cep?: string },
  usuarioId: string,
) {
  const itens = await lerAba(ABAS.ITENS, { semCache: true });
  const item = itens.find((i) => i.item_id === itemId);
  if (!item) throw new Error(`Item ${itemId} não encontrado.`);

  const patch: Record<string, any> = { atualizado_em: agora(), atualizado_por: usuarioId };
  if (campos.endereco !== undefined) patch.endereco_coleta = String(campos.endereco).trim();
  if (campos.bairro !== undefined) patch.bairro = String(campos.bairro).trim();
  if (campos.cidade !== undefined) patch.cidade = String(campos.cidade).trim();
  if (campos.uf !== undefined) patch.uf = String(campos.uf).trim().toUpperCase();
  if (campos.cep !== undefined) patch.cep = String(campos.cep).trim();

  await atualizarLinha(ABAS.ITENS, item.__linha, patch);
  return { itemId };
}

/**
 * Endereço de devolução pra fornecedor não vive no item (na devolução) — vive
 * no cadastro do fornecedor (FORNECEDORES), reaproveitado por todas as
 * devoluções dele. Fornecedor criado automaticamente pelo import de rota de
 * fornecedor (ver importarEntradaRotaFornecedor acima) sempre nasce com
 * endereço vazio, então é aqui que se preenche.
 */
export async function editarEnderecoFornecedor(
  fornecedorId: string,
  campos: { endereco?: string; bairro?: string; cidade?: string; uf?: string; cep?: string },
) {
  const fornecedores = await lerAba(ABAS.FORNECEDORES, { semCache: true });
  const fornecedor = fornecedores.find((f) => f.fornecedor_id === fornecedorId);
  if (!fornecedor) throw new Error(`Fornecedor ${fornecedorId} não encontrado.`);

  const patch: Record<string, any> = {};
  if (campos.endereco !== undefined) patch.endereco = String(campos.endereco).trim();
  if (campos.bairro !== undefined) patch.bairro = String(campos.bairro).trim();
  if (campos.cidade !== undefined) patch.cidade = String(campos.cidade).trim();
  if (campos.uf !== undefined) patch.uf = String(campos.uf).trim().toUpperCase();
  if (campos.cep !== undefined) patch.cep = String(campos.cep).trim();

  await atualizarLinha(ABAS.FORNECEDORES, fornecedor.__linha, patch);
  return { fornecedorId };
}

/** Um ponto do relatório da transportadora, como chega da tela (ver src/utils/retornoRota.ts). */
type PontoRetornoRecebido = {
  os?: string; ponto?: number; dataRota?: string; horaChegada?: string; horaFinalizado?: string;
  itemIds?: string[]; clienteNome?: string; endereco?: string; statusTransportadora?: string;
  ocorrencia?: string; observacao?: string; recebidoPor?: string; entregador?: string;
};

/**
 * Importa o relatório de rota da transportadora e pendura o veredito dela na
 * tentativa correspondente de cada item.
 *
 * O que este import NÃO faz, e é o mais importante: não mexe em `itens`, não
 * muda `status_item`, não abre quarentena, não tira nem coloca ninguém na
 * Auditoria. Quem decide que uma tentativa falhou continua sendo a extração do
 * estoque. Aqui só se grava a explicação. Rodar este import duas vezes, ou com
 * um arquivo todo mal preenchido, não pode mudar nenhuma decisão do sistema —
 * é essa garantia que permite confiar num arquivo que vem com entregador
 * marcando status errado (ver classificarRetornoRota em regras.ts).
 *
 * Idempotente por (provedor, O.S., ponto, data): reimportar o mesmo arquivo
 * ignora tudo. A transportadora manda o relatório de um período, então o
 * arquivo de amanhã repete os dias já importados.
 *
 * O casamento com a tentativa é por Item ID mais data: de todas as vezes que o
 * item foi acionado, vale a última cujo `data_acionamento` é anterior ou igual
 * ao dia da rota. Um arquivo antigo importado depois de um recente casa com a
 * tentativa certa por causa dessa comparação, e não com a mais nova.
 */
export async function importarRetornoRota(
  pontos: PontoRetornoRecebido[], arquivo: string, usuarioId: string,
) {
  const [jaGravados, acionamentos] = await Promise.all([
    lerAba(ABAS.RETORNO_ROTA, { semCache: true }),
    lerAba(ABAS.ACIONAMENTOS, { semCache: true }),
  ]);

  const chave = (provedor: string, os: string, ponto: unknown, data: string) =>
    `${provedor}|${os}|${ponto}|${data}`;
  const existentes = new Set(jaGravados.map((r) =>
    chave(r.provedor, r.os, r.ponto, r.data_rota)));

  const validos = pontos.filter((p) => p && p.os && p.ponto && p.dataRota);
  const novos: Record<string, any>[] = [];
  // Um ponto só é gravado uma vez, mas pode aparecer repetido dentro do próprio
  // arquivo; o Set cresce junto pra não gravar duplicata na mesma leva.
  for (const p of validos) {
    const k = chave(PROVEDOR.EPJ, String(p.os), p.ponto, String(p.dataRota));
    if (existentes.has(k)) continue;
    existentes.add(k);
    novos.push({
      provedor: PROVEDOR.EPJ, os: String(p.os), ponto: String(p.ponto),
      data_rota: String(p.dataRota), hora_chegada: p.horaChegada || '',
      hora_finalizado: p.horaFinalizado || '',
      item_ids: (p.itemIds || []).join(' - '),
      cliente_nome: p.clienteNome || '', endereco: p.endereco || '',
      status_transportadora: p.statusTransportadora || '', ocorrencia: p.ocorrencia || '',
      observacao: p.observacao || '', recebido_por: p.recebidoPor || '',
      entregador: p.entregador || '', arquivo_origem: arquivo || '',
      importado_em: agora(), importado_por: usuarioId,
    });
  }

  const ids = novos.length ? await proximoId(ABAS.RETORNO_ROTA, novos.length) : [];
  novos.forEach((linha, i) => { linha.retorno_id = ids[i]; });

  // Veredito pendurado na tentativa: 1 patch por acionamento, e o último ponto
  // do arquivo que casar com aquela tentativa é o que vale.
  const acionamentosPorItem = agruparPor(acionamentos, 'item_id');
  const patches = new Map<number, Record<string, any>>();
  let semItem = 0;
  let semAcionamento = 0;
  for (const linha of novos) {
    const itemIds = String(linha.item_ids || '').split(' - ').filter(Boolean);
    if (!itemIds.length) { semItem++; continue; }
    for (const itemId of itemIds) {
      const doItem = (acionamentosPorItem.get(itemId) || [])
        .filter((a) => a.data_acionamento && a.data_acionamento <= linha.data_rota)
        .sort((a, b) => (a.data_acionamento < b.data_acionamento ? 1 : -1));
      const alvo = doItem[0];
      if (!alvo) { semAcionamento++; continue; }
      patches.set(alvo.__linha, {
        retorno_status: linha.status_transportadora, retorno_ocorrencia: linha.ocorrencia,
        retorno_observacao: linha.observacao, retorno_id: linha.retorno_id,
      });
    }
  }

  if (novos.length) await anexar(ABAS.RETORNO_ROTA, novos);
  if (patches.size) {
    await atualizarVarias(ABAS.ACIONAMENTOS,
      [...patches].map(([linha, patch]) => ({ linha, patch })));
  }

  return {
    lidos: pontos.length,
    gravados: novos.length,
    ignorados: validos.length - novos.length,
    casados: patches.size,
    semItem,
    semAcionamento,
  };
}

/**
 * Todos os itens de uma praça ainda aguardando auditoria — a relação inteira,
 * não só os que têm mais de 2 tentativas (esses só ganham um destaque visual
 * no front). Enquanto não passar por `aprovarAuditoria`, esses itens não
 * aparecem na Rota do dia (getRotaDoDia só lista status PENDENTE).
 *
 * Lista por PRAÇA, não por lote: item aguardando auditoria não tem lote
 * nenhum (o lote só nasce no "Salvar Rota"), então não existe mais o caso de
 * item preso apontando pra um lote que sumiu.
 */
export async function getAuditoria(praca?: string) {
  const [itens, clientes, acionamentos] = await Promise.all([
    lerAba(ABAS.ITENS), lerAba(ABAS.CLIENTES), lerAba(ABAS.ACIONAMENTOS),
  ]);
  const clientesPorId = indexarPor(clientes, 'cliente_id');
  const acionamentosPorItem = agruparPor(acionamentos, 'item_id');

  const aguardando = itens.filter((i) =>
    i.status_item === STATUS_ITEM.AGUARDANDO_AUDITORIA &&
    (!praca || praca === 'TODOS' || i.praca === praca));

  return aguardando.map((i) => {
    // Histórico vem de `acionamentos` (nunca é sobrescrito) em vez do próprio
    // item — quando um Item ID repetido reativa com protocolo diferente, o
    // registro em `itens` já foi trocado pelos dados novos antes da auditoria
    // rodar, então é só ali que dá pra saber que ele já rodou antes.
    const historico = (acionamentosPorItem.get(i.item_id) || [])
      .sort((a, b) => (a.data_acionamento < b.data_acionamento ? 1 : -1));
    // O que a transportadora disse sobre a ÚLTIMA tentativa. É o que responde,
    // na própria tela, a pergunta que antes obrigava a abrir o site da
    // transportadora: por que esse item está voltando? Ausente quando nenhum
    // relatório de rota cobrindo aquela tentativa foi importado ainda.
    const ultimo = historico[0];
    const temRetorno = Boolean(ultimo && (ultimo.retorno_status || ultimo.retorno_observacao));
    return {
      itemId: i.item_id,
      clienteId: i.cliente_id,
      cliente: clientesPorId.get(i.cliente_id)?.nome || i.oficina,
      endereco: i.endereco_coleta,
      bairro: i.bairro, cidade: i.cidade, uf: i.uf, cep: i.cep,
      peca: i.peca, marca: i.marca, modal: i.modal,
      qtdTentativas: Number(i.qtd_tentativas || 0),
      alerta: Number(i.qtd_tentativas || 0) > 2,
      acionamentosAnteriores: historico.length,
      ultimoAcionamentoEm: historico[0]?.data_acionamento || '',
      retorno: temRetorno ? {
        classe: classificarRetornoRota(ultimo.retorno_status, ultimo.retorno_ocorrencia),
        status: ultimo.retorno_status || '',
        observacao: ultimo.retorno_observacao || '',
      } : undefined,
      // Mesma fonte do `retorno` acima (acionamentos, nunca sobrescrito), só
      // que TODAS as tentativas, da mais antiga pra mais nova — pra mostrar
      // "1ª Local fechado · 2ª Cliente ausente" tanto aqui na Auditoria quanto
      // no card de Quarentena quando o item for enviado pra lá (ver
      // ModalEnviarQuarentena.tsx no front).
      historicoTentativas: [...historico].reverse().map((a, idx) => ({
        numero: idx + 1, data: a.data_acionamento || '',
        status: a.retorno_status || '', observacao: a.retorno_observacao || '',
      })),
    };
  });
}

/**
 * Aprova a auditoria de uma praça: todo item que ainda estava
 * AGUARDANDO_AUDITORIA vira PENDENTE de uma vez (1 chamada, não 1 por item) —
 * só a partir daqui a Rota do dia passa a mostrar esses itens. Quem já foi
 * mandado pra quarentena durante a auditoria não é tocado aqui (já saiu
 * desse status).
 */
export async function aprovarAuditoria(praca: string, usuarioId: string) {
  const itens = await lerAba(ABAS.ITENS, { semCache: true });
  const aguardando = itens.filter((i) =>
    i.status_item === STATUS_ITEM.AGUARDANDO_AUDITORIA &&
    (!praca || praca === 'TODOS' || i.praca === praca));

  if (aguardando.length) {
    await atualizarVarias(ABAS.ITENS, aguardando.map((item) => ({
      linha: item.__linha,
      patch: { status_item: STATUS_ITEM.PENDENTE, atualizado_em: agora(), atualizado_por: usuarioId },
    })));
  }
  return { aprovados: aguardando.length };
}

// ─────────────────────────────────────────────────────────── lembretes lalamove

/**
 * "Acionar como Lalamove" na auditoria: tira o item da auditoria e abre um
 * card de Lembrete pra ele.
 *
 * Antes isso só deixava o item PENDENTE, e a decisão se perdia: pendente entra
 * na rota do provedor padrão, então o item marcado pra Lalamove ia parar na
 * rota da É Pra Já no "Salvar rota" — sem nenhum registro de que tinha sido
 * separado. Agora o item fica em LEMBRETE_LALAMOVE (fora de qualquer rota) até
 * o card ser acionado ou cancelado.
 */
/** Abre o card de Lembrete a partir de um item real — mesmo formato pros 3 jeitos de chegar aqui (auditoria, quarentena reacionada, avulso com item). */
async function abrirLembreteParaItem(item: Linha, origem: string, observacao: string, usuarioId: string): Promise<string> {
  const clientes = await lerAba(ABAS.CLIENTES);
  const cliente = indexarPor(clientes, 'cliente_id').get(item.cliente_id);
  const [id] = await proximoId(ABAS.LEMBRETES_LALAMOVE);
  await anexar(ABAS.LEMBRETES_LALAMOVE, [{
    lembrete_id: id, item_id: item.item_id, cliente_nome: cliente?.nome || item.oficina || '',
    endereco: item.endereco_coleta || '', praca: item.praca || '', tipo_rota: 'CLIENTE',
    peca: [item.peca, item.marca].filter(Boolean).join(' '),
    observacao, origem, status: STATUS_LEMBRETE.ABERTO,
    aberto_em: agora(), aberto_por: usuarioId, acionado_em: '', acionado_por: '', corrida_id: '',
    criado_em: agora(),
  }]);
  return id;
}

export async function enviarItemParaLembreteLalamove(itemId: string, usuarioId: string) {
  const itens = await lerAba(ABAS.ITENS, { semCache: true });
  const item = itens.find((i) => i.item_id === itemId);
  if (!item) throw new Error(`Item "${itemId}" não encontrado.`);
  if (item.status_item !== STATUS_ITEM.AGUARDANDO_AUDITORIA) {
    throw new Error('Esse item não está mais aguardando auditoria.');
  }
  // O card é gravado antes de o item sair da auditoria: se a segunda escrita
  // falhar, sobra um card a mais (visível e cancelável), nunca um item sumido.
  const lembreteId = await abrirLembreteParaItem(
    item, ORIGEM_LEMBRETE.AUDITORIA, 'Tirado da auditoria pra acionar via Lalamove.', usuarioId);
  await atualizarLinha(ABAS.ITENS, item.__linha,
    { status_item: STATUS_ITEM.LEMBRETE_LALAMOVE, atualizado_em: agora(), atualizado_por: usuarioId }, item);
  return { itemId, lembreteId };
}

/** Lembrete anotado à mão, sem vir da auditoria (ex. um ponto que a operação quer lembrar de acionar). */
export async function criarLembreteLalamoveAvulso(
  args: { praca: string; tipoRota?: string; clienteNome: string; endereco?: string; itemId?: string; peca?: string; observacao: string },
  usuarioId: string,
) {
  if (!args.clienteNome?.trim()) throw new Error('Informe o cliente ou destinatário.');
  if (!args.observacao?.trim()) throw new Error('Descreva o que precisa ser acionado.');
  if (args.praca !== 'SP' && args.praca !== 'MG') throw new Error('Praça inválida.');

  const [id] = await proximoId(ABAS.LEMBRETES_LALAMOVE);
  await anexar(ABAS.LEMBRETES_LALAMOVE, [{
    lembrete_id: id, item_id: String(args.itemId || '').trim(), cliente_nome: args.clienteNome.trim(),
    endereco: String(args.endereco || '').trim(), praca: args.praca, tipo_rota: args.tipoRota || 'CLIENTE',
    peca: String(args.peca || '').trim(), observacao: args.observacao.trim(),
    origem: ORIGEM_LEMBRETE.AVULSO, status: STATUS_LEMBRETE.ABERTO,
    aberto_em: agora(), aberto_por: usuarioId, acionado_em: '', acionado_por: '', corrida_id: '',
    criado_em: agora(),
  }]);
  return { lembreteId: id };
}

/**
 * Lembretes da praça pra tela. Tolera a aba ainda não existir (ambiente onde
 * o script de criação não rodou): a Operação abre normalmente, só sem cards.
 */
export async function listarLembretesLalamove(praca?: string) {
  let linhas: Linha[];
  try {
    linhas = await lerAba(ABAS.LEMBRETES_LALAMOVE);
  } catch {
    return [];
  }
  return linhas
    .filter((l) => l.status !== STATUS_LEMBRETE.CANCELADO && (!praca || l.praca === praca))
    .sort((a, b) => (a.aberto_em < b.aberto_em ? 1 : -1))
    .map((l) => {
      const dias = diasDesde(l.status === STATUS_LEMBRETE.ACIONADO ? l.acionado_em || l.aberto_em : l.aberto_em);
      return {
        lembreteId: l.lembrete_id, itemId: l.item_id, clienteNome: l.cliente_nome, endereco: l.endereco,
        praca: l.praca, tipoRota: l.tipo_rota, peca: l.peca, observacao: l.observacao, origem: l.origem,
        status: l.status, abertoEm: l.aberto_em, acionadoEm: l.acionado_em, corridaId: l.corrida_id,
        diasNoStatusAtual: dias,
        severidade: l.status === STATUS_LEMBRETE.ABERTO ? severidade(dias) : null,
      };
    });
}

/**
 * Lembretes ABERTOS do mesmo cliente (sem acento/caixa), dentre as linhas
 * já carregadas — função pura, separada de `buscarLembretesAbertosPorCliente`
 * só pra dar pra testar sem depender do Sheets.
 */
export function lembretesAbertosDoClienteEm(linhas: any[], nomeCliente: string) {
  if (!nomeCliente?.trim()) return [];
  const alvo = semAcento(nomeCliente);
  return linhas
    .filter((l) => l.status === STATUS_LEMBRETE.ABERTO && semAcento(l.cliente_nome) === alvo)
    .sort((a, b) => (a.aberto_em < b.aberto_em ? -1 : 1))
    .map((l) => ({
      lembreteId: l.lembrete_id, itemId: l.item_id || '', peca: l.peca || '',
      praca: l.praca || '', tipoRota: l.tipo_rota || 'CLIENTE', abertoEm: l.aberto_em,
      diasNoStatusAtual: diasDesde(l.aberto_em),
    }));
}

/**
 * Lembretes ABERTOS do mesmo cliente — só pra sugerir agrupamento no
 * momento de abrir um lembrete novo (Auditoria, Quarentena "Reacionar",
 * avulso). Não filtra praça de propósito: a checagem de verdade (mesma
 * praça) já existe dentro de acionarLembretesLalamove e dá erro claro se a
 * sugestão levar a tentar combinar praças diferentes — não precisa
 * duplicar a regra aqui.
 */
export async function buscarLembretesAbertosPorCliente(nomeCliente: string) {
  let linhas: Linha[];
  try {
    linhas = await lerAba(ABAS.LEMBRETES_LALAMOVE);
  } catch {
    return [];
  }
  return lembretesAbertosDoClienteEm(linhas, nomeCliente);
}

/**
 * "Acionar" de 1 ou mais cards juntos: gera UMA corrida avulsa do Lalamove
 * (o mesmo registro do formulário de rota avulsa — é ele que leva o custo
 * pro Dashboard) com os IDs de todos os lembretes combinados, e fecha todos
 * os cards selecionados com essa mesma corrida_id.
 *
 * Agrupar só faz sentido pro MESMO destino: uma corrida do Lalamove vai pra
 * 1 endereço só, então só deixa combinar lembretes da mesma praça e do
 * mesmo cliente (ex: 2 IDs do mesmo cliente esperando acionamento não
 * precisam virar 2 corridas/2 custos separados).
 *
 * Cada card com item real também é registrado como tentativa: acionamento
 * sem lote + item EM_ROTA, igual a rota Lalamove agrupada já faz em
 * confirmarRotasLalamove. Sem isso a peça nunca contaria no valor das peças
 * (que sai dos acionamentos) e a próxima extração não teria como confirmar a
 * coleta nem devolver o item pra auditoria se falhar. O custo NÃO é somado de
 * novo pelo acionamento — o Dashboard tira custo das paradas e das corridas,
 * e calcularValorPorId já divide o valor da corrida entre todos os IDs.
 */
export async function acionarLembretesLalamove(
  lembreteIds: string[],
  args: {
    dataAcionamento: string; tipoLogistica: string; descricaoOutro?: string; destinatario: string;
    modal: string; ids?: string; codigoLogistica?: string; valorCorrida: number;
  },
  usuarioId: string,
) {
  if (!lembreteIds?.length) throw new Error('Selecione ao menos 1 lembrete.');

  const lembretes = await lerAba(ABAS.LEMBRETES_LALAMOVE, { semCache: true });
  const selecionados = lembreteIds.map((id) => {
    const l = lembretes.find((x) => x.lembrete_id === id);
    if (!l) throw new Error(`Lembrete "${id}" não encontrado.`);
    if (l.status !== STATUS_LEMBRETE.ABERTO) throw new Error(`Lembrete "${id}" já foi acionado ou cancelado.`);
    return l;
  });

  if (selecionados.length > 1) {
    const pracas = new Set(selecionados.map((l) => l.praca));
    const clientes = new Set(selecionados.map((l) => semAcento(l.cliente_nome)));
    if (pracas.size > 1 || clientes.size > 1) {
      throw new Error('Só dá pra acionar junto lembrete do mesmo cliente e da mesma praça.');
    }
  }

  // O ID de cada lembrete entra na corrida pelo que está gravado NO
  // LEMBRETE (não pela busca em `itens` abaixo) — senão um lembrete cujo
  // item já não existe mais, ou que está misturado com um lembrete avulso
  // sem item, perderia o próprio ID da corrida combinada mesmo continuando
  // marcado como acionado. Os IDs do formulário só valem quando NENHUM dos
  // lembretes selecionados tem item cadastrado (lembrete avulso puro).
  const idsDosLembretes = selecionados.map((l) => l.item_id).filter(Boolean);
  const ids = idsDosLembretes.length ? idsDosLembretes.join(';') : String(args.ids || '').trim();

  // Item real (pra virar acionamento + EM_ROTA) é uma decisão separada:
  // precisa existir em `itens` e ainda estar esperando esse acionamento.
  const itens = await lerAba(ABAS.ITENS, { semCache: true });
  const itensVinculados = selecionados
    .map((l) => (l.item_id ? itens.find((i) => i.item_id === l.item_id) : undefined))
    .filter((i): i is Linha => !!i);

  const primeiro = selecionados[0];
  const corrida = await criarCorridaLalamoveAvulsa({
    ...args, ids, praca: primeiro.praca, tipoRota: primeiro.tipo_rota || 'CLIENTE',
  }, usuarioId, true);

  const paraAcionar = itensVinculados.filter((item) => item.status_item === STATUS_ITEM.LEMBRETE_LALAMOVE);
  if (paraAcionar.length) {
    const acionamentoIds = await proximoId(ABAS.ACIONAMENTOS, paraAcionar.length);
    const novosAcionamentos = paraAcionar.map((item, i) => {
      const tentativa = Number(item.qtd_tentativas || 0) + 1;
      return {
        acionamento: {
          acionamento_id: acionamentoIds[i], item_id: item.item_id, lote_id: '', parada_id: '',
          tentativa_numero: tentativa, modal: args.modal, data_acionamento: args.dataAcionamento,
          data_finalizado: '', valor_corrida: corrida.valorPorId.toFixed(2), conciliacao_estoque: '',
          id_externo_provedor: args.codigoLogistica || corrida.corridaId, origem_historico: '', criado_em: agora(),
        },
        item, tentativa,
      };
    });
    await anexar(ABAS.ACIONAMENTOS, novosAcionamentos.map((n) => n.acionamento));
    await atualizarVarias(ABAS.ITENS, novosAcionamentos.map(({ item, tentativa }) => ({
      linha: item.__linha,
      patch: { status_item: STATUS_ITEM.EM_ROTA, qtd_tentativas: tentativa, atualizado_em: agora(), atualizado_por: usuarioId },
    })));
  }

  await atualizarVarias(ABAS.LEMBRETES_LALAMOVE, selecionados.map((l) => ({
    linha: l.__linha,
    patch: { status: STATUS_LEMBRETE.ACIONADO, acionado_em: agora(), acionado_por: usuarioId, corrida_id: corrida.corridaId },
  })));

  return { lembreteIds, corridaId: corrida.corridaId };
}

/** Atalho de 1 card só — a tela antiga continua chamando exatamente isso. */
export async function acionarLembreteLalamove(
  lembreteId: string,
  args: {
    dataAcionamento: string; tipoLogistica: string; descricaoOutro?: string; destinatario: string;
    modal: string; ids?: string; codigoLogistica?: string; valorCorrida: number;
  },
  usuarioId: string,
) {
  const { corridaId } = await acionarLembretesLalamove([lembreteId], args, usuarioId);
  return { lembreteId, corridaId };
}

/**
 * Cancela um lembrete aberto. O item volta pra onde ele veio: auditoria se o
 * lembrete nasceu de lá, PENDENTE se nasceu de reacionamento da Quarentena
 * (mesmo destino que "Reacionar" tinha antes desse card existir) — sem essa
 * saída, um clique errado prenderia o item fora de qualquer rota.
 */
export async function cancelarLembreteLalamove(lembreteId: string, usuarioId: string) {
  const lembretes = await lerAba(ABAS.LEMBRETES_LALAMOVE, { semCache: true });
  const lembrete = lembretes.find((l) => l.lembrete_id === lembreteId);
  if (!lembrete) throw new Error('Lembrete não encontrado.');
  if (lembrete.status !== STATUS_LEMBRETE.ABERTO) throw new Error('Só dá pra cancelar lembrete ainda não acionado.');

  await atualizarLinha(ABAS.LEMBRETES_LALAMOVE, lembrete.__linha, { status: STATUS_LEMBRETE.CANCELADO }, lembrete);
  let itemVoltouPara: string | null = null;
  if (lembrete.item_id) {
    const itens = await lerAba(ABAS.ITENS, { semCache: true });
    const item = itens.find((i) => i.item_id === lembrete.item_id);
    if (item && item.status_item === STATUS_ITEM.LEMBRETE_LALAMOVE) {
      const statusVolta = lembrete.origem === ORIGEM_LEMBRETE.QUARENTENA
        ? STATUS_ITEM.PENDENTE : STATUS_ITEM.AGUARDANDO_AUDITORIA;
      await atualizarLinha(ABAS.ITENS, item.__linha, {
        status_item: statusVolta, atualizado_em: agora(), atualizado_por: usuarioId,
      }, item);
      itemVoltouPara = statusVolta;
    }
  }
  return { lembreteId, itemVoltouPara };
}

// ─────────────────────────────────────────────── validação de estoque físico

/**
 * "Validar no estoque" da auditoria: a suspeita é que a peça JÁ está no
 * estoque e a solicitação só não foi baixada no sistema de devolução — caso
 * clássico do item que reaparece na extração depois de acionado.
 *
 * Não é quarentena: é o passo anterior a ela. Enquanto a conferência física
 * não acontece o item fica em VALIDACAO_ESTOQUE, fora de qualquer rota, pra
 * não pagar uma coleta de peça que já chegou. Depois vira COLETADO (achada)
 * ou QUARENTENA (não achada).
 */
export async function enviarItemParaValidacaoEstoque(itemId: string, usuarioId: string, observacao?: string) {
  const [itens, clientes] = await Promise.all([
    lerAba(ABAS.ITENS, { semCache: true }), lerAba(ABAS.CLIENTES),
  ]);
  const item = itens.find((i) => i.item_id === itemId);
  if (!item) throw new Error(`Item "${itemId}" não encontrado.`);
  if (item.status_item !== STATUS_ITEM.AGUARDANDO_AUDITORIA) {
    throw new Error('Esse item não está mais aguardando auditoria.');
  }
  const cliente = indexarPor(clientes, 'cliente_id').get(item.cliente_id);

  const [id] = await proximoId(ABAS.VALIDACAO_ESTOQUE);
  await anexar(ABAS.VALIDACAO_ESTOQUE, [{
    validacao_id: id, item_id: item.item_id, cliente_nome: cliente?.nome || item.oficina || '',
    endereco: item.endereco_coleta || '', praca: item.praca || '',
    peca: [item.peca, item.marca].filter(Boolean).join(' '),
    observacao: String(observacao || '').trim() || 'Conferir se a peça já está no estoque físico.',
    status: STATUS_VALIDACAO.PENDENTE, aberto_em: agora(), aberto_por: usuarioId,
    resolvido_em: '', resolvido_por: '', resultado_observacao: '', quarentena_id: '', criado_em: agora(),
  }]);
  // Card gravado antes de o item sair da auditoria: se a segunda escrita
  // falhar, sobra um card a mais (visível e cancelável), nunca um item sumido.
  await atualizarLinha(ABAS.ITENS, item.__linha,
    { status_item: STATUS_ITEM.VALIDACAO_ESTOQUE, atualizado_em: agora(), atualizado_por: usuarioId }, item);
  return { itemId, validacaoId: id };
}

/**
 * Excluir um ID de coleta, na auditoria ou na rota do dia. São 3 desfechos
 * diferentes e quem opera escolhe qual na hora, porque o sistema não tem como
 * adivinhar a diferença:
 *
 * CANCELADO: o ID não deveria estar ali (duplicado, extração errada, pedido
 * cancelado). Some da auditoria/rota sem contar como coletado, sem abrir
 * quarentena e sem entrar no financeiro. Mesmo desfecho de "Descartar
 * pendentes", só que de um ID por vez.
 *
 * CLIENTE_MANTEVE_PECA: o pedido é válido, mas o cliente decidiu ficar com a
 * peça em vez de devolver. Mesmo efeito prático de CANCELADO (some sem
 * contar como coletado, sem quarentena, sem financeiro), só com status
 * próprio — não é erro de dado, é desfecho do cliente, e misturar os dois
 * no mesmo CANCELADO perderia essa diferença num relatório futuro.
 *
 * ESTOQUE: a peça está no estoque físico, só não teve a entrada registrada. O
 * item vira COLETADO e a exclusão fica gravada em `validacao_estoque` já
 * resolvida, pra não virar um ID que sumiu sem explicação. Pular a quarentena
 * aqui é o ponto: abrir caso por falha de registro interno suja o histórico do
 * cliente com um problema que não é dele.
 *
 * Errou no ESTOQUE? A peça não estando lá de verdade, a extração seguinte
 * relista o item (COLETADO não é ignorado na reimportação) e ele volta sozinho.
 *
 * ID já preso num rascunho de corrida Lalamove é recusado: o rascunho guarda a
 * lista de IDs, e tirar o item por baixo dele deixaria a corrida apontando pra
 * um ID que não está mais na rota.
 */
export async function excluirItemDaOperacao(
  itemId: string, destino: 'CANCELADO' | 'ESTOQUE' | 'CLIENTE_MANTEVE_PECA', usuarioId: string, observacao?: string,
) {
  const [itens, clientes, rascunhos] = await Promise.all([
    lerAba(ABAS.ITENS, { semCache: true }), lerAba(ABAS.CLIENTES), rascunhosLalamovePorItem(),
  ]);
  const item = itens.find((i) => i.item_id === itemId);
  if (!item) throw new Error(`Item "${itemId}" não encontrado.`);
  if (item.status_item !== STATUS_ITEM.AGUARDANDO_AUDITORIA && item.status_item !== STATUS_ITEM.PENDENTE) {
    throw new Error('Esse ID não está mais na auditoria nem na rota do dia, então não dá pra excluir por aqui.');
  }
  const rascunho = rascunhos.get(itemId);
  if (rascunho) {
    throw new Error(`Esse ID já está no rascunho de corrida ${rascunho}. Cancele o rascunho antes de excluir.`);
  }

  if (destino === 'CANCELADO' || destino === 'CLIENTE_MANTEVE_PECA') {
    const statusFinal = destino === 'CANCELADO' ? STATUS_ITEM.CANCELADO : STATUS_ITEM.CLIENTE_MANTEVE_PECA;
    await atualizarLinha(ABAS.ITENS, item.__linha,
      { status_item: statusFinal, atualizado_em: agora(), atualizado_por: usuarioId }, item);
    return { itemId, destino };
  }

  const cliente = indexarPor(clientes, 'cliente_id').get(item.cliente_id);
  const onde = item.status_item === STATUS_ITEM.AGUARDANDO_AUDITORIA ? 'na auditoria' : 'na rota do dia';
  const [id] = await proximoId(ABAS.VALIDACAO_ESTOQUE);
  await anexar(ABAS.VALIDACAO_ESTOQUE, [{
    validacao_id: id, item_id: item.item_id, cliente_nome: cliente?.nome || item.oficina || '',
    endereco: item.endereco_coleta || '', praca: item.praca || '',
    peca: [item.peca, item.marca].filter(Boolean).join(' '),
    observacao: `Excluído direto ${onde}: peça já está no estoque, sem registro de entrada.`,
    status: STATUS_VALIDACAO.ENCONTRADO, aberto_em: agora(), aberto_por: usuarioId,
    resolvido_em: agora(), resolvido_por: usuarioId,
    resultado_observacao: String(observacao || '').trim(), quarentena_id: '', criado_em: agora(),
  }]);
  await atualizarLinha(ABAS.ITENS, item.__linha,
    { status_item: STATUS_ITEM.COLETADO, atualizado_em: agora(), atualizado_por: usuarioId }, item);
  return { itemId, destino, validacaoId: id };
}

/**
 * Excluir VÁRIOS IDs de uma vez (seleção com checkbox na auditoria) — mesmos
 * 3 desfechos e mesmas regras de excluirItemDaOperacao, mas lendo as abas 1
 * vez só e gravando em lote: 50 IDs um por um seriam ~150 leituras do Sheets
 * e estourariam a cota por minuto no meio do caminho.
 *
 * ID que não pode sair (não está mais na auditoria/rota, ou preso num
 * rascunho Lalamove) volta como erro só dele; o resto segue.
 *
 * ESTOQUE: os cards de Validação estoque (já resolvidos) são gravados ANTES
 * de mexer nos itens — se a 2ª gravação falhar, sobra card visível, nunca
 * item sumido sem explicação (mesma ordem do excluir individual).
 */
export async function excluirItensDaOperacao(
  itemIds: string[], destino: 'CANCELADO' | 'ESTOQUE' | 'CLIENTE_MANTEVE_PECA', usuarioId: string, observacao?: string,
) {
  const ids = [...new Set(itemIds.map((i) => String(i ?? '').trim()).filter(Boolean))];
  const [itens, clientes, rascunhos] = await Promise.all([
    lerAba(ABAS.ITENS, { semCache: true }), lerAba(ABAS.CLIENTES), rascunhosLalamovePorItem(),
  ]);
  const porId = new Map(itens.map((i) => [i.item_id, i]));
  const clientesPorId = indexarPor(clientes, 'cliente_id');

  const resultados: { itemId: string; ok: boolean; erro?: string }[] = [];
  const validos: Record<string, any>[] = [];
  for (const itemId of ids) {
    const item = porId.get(itemId);
    if (!item) { resultados.push({ itemId, ok: false, erro: 'Item não encontrado.' }); continue; }
    if (item.status_item !== STATUS_ITEM.AGUARDANDO_AUDITORIA && item.status_item !== STATUS_ITEM.PENDENTE) {
      resultados.push({ itemId, ok: false, erro: 'Não está mais na auditoria nem na rota do dia.' }); continue;
    }
    const rascunho = rascunhos.get(itemId);
    if (rascunho) {
      resultados.push({ itemId, ok: false, erro: `Está no rascunho de corrida ${rascunho}.` }); continue;
    }
    validos.push(item);
  }
  if (!validos.length) return { destino, resultados };

  let statusFinal: string;
  if (destino === 'ESTOQUE') {
    statusFinal = STATUS_ITEM.COLETADO;
    const existentes = await lerAba(ABAS.VALIDACAO_ESTOQUE, { semCache: true });
    const novosIds = calcularProximoId(existentes, PREFIXOS[ABAS.VALIDACAO_ESTOQUE], validos.length);
    const obs = String(observacao || '').trim();
    await anexar(ABAS.VALIDACAO_ESTOQUE, validos.map((item, n) => {
      const onde = item.status_item === STATUS_ITEM.AGUARDANDO_AUDITORIA ? 'na auditoria' : 'na rota do dia';
      return {
        validacao_id: novosIds[n], item_id: item.item_id,
        cliente_nome: clientesPorId.get(item.cliente_id)?.nome || item.oficina || '',
        endereco: item.endereco_coleta || '', praca: item.praca || '',
        peca: [item.peca, item.marca].filter(Boolean).join(' '),
        observacao: `Excluído em lote ${onde}: peça já está no estoque, sem registro de entrada.`,
        status: STATUS_VALIDACAO.ENCONTRADO, aberto_em: agora(), aberto_por: usuarioId,
        resolvido_em: agora(), resolvido_por: usuarioId,
        resultado_observacao: obs, quarentena_id: '', criado_em: agora(),
      };
    }));
  } else {
    statusFinal = destino === 'CANCELADO' ? STATUS_ITEM.CANCELADO : STATUS_ITEM.CLIENTE_MANTEVE_PECA;
  }

  await atualizarVarias(ABAS.ITENS, validos.map((item) => ({
    linha: item.__linha,
    patch: { status_item: statusFinal, atualizado_em: agora(), atualizado_por: usuarioId },
  })));
  for (const item of validos) resultados.push({ itemId: item.item_id, ok: true });
  return { destino, resultados };
}

// ─────────────────────────────────────── conciliação com a planilha de estoque

/**
 * Sugestão (nunca resolve sozinho) de quais itens aguardando auditoria já
 * aparecem na planilha de estoque da operação — a transportadora só não
 * retornou nada ainda sobre a tentativa, então o item fica preso na
 * auditoria sem motivo.
 *
 * O match é SÓ pelo Item ID (decisão do Fabiano, 2026-12-01). O match antigo
 * por nome de cliente foi removido: oficina recorrente sempre tinha alguma
 * peça recebida na janela, e a sugestão "batia" com peça que não era a do
 * item — o item virava COLETADO sem a peça estar lá.
 *
 * EXATA: o "ID da peça" do ID STOCK — o pedaço depois do último hífen
 * (`184609204-600003` → `600003`), ou o ID STOCK inteiro quando não tem
 * hífen — é igual ao item_id. O número do pedido antes do hífen NÃO precisa
 * bater (decisão do Fabiano, 2026-12-08): o item_id já identifica a peça
 * sozinho, e pedido digitado diferente não pode esconder um match. Sem
 * janela de datas. Na confirmação vira COLETADO direto, gravando qual ID
 * STOCK foi usado.
 *
 * PROVAVEL: o item_id aparece no ID STOCK em outra posição (não no fim) —
 * formato fora da convenção. Só vale se o recebimento estiver entre
 * JANELA_DIAS_ANTES_CONCILIACAO dias antes e JANELA_DIAS_DEPOIS_CONCILIACAO
 * dias depois da solicitação. Linha sem data legível entra marcada
 * `semData`. Na confirmação NÃO vira COLETADO: abre um card de Validação de
 * estoque pra alguém conferir na prateleira.
 *
 * item_id com menos de TAMANHO_MIN_ITEM_ID caracteres não entra em nenhum
 * dos dois: ID curto ("12") bate por acaso com o fim de muito ID STOCK.
 */
const JANELA_DIAS_ANTES_CONCILIACAO = 2;
const JANELA_DIAS_DEPOIS_CONCILIACAO = 30;
const TAMANHO_MIN_ITEM_ID = 4;

export type CandidatoConciliacao = {
  idStock: string; descricao: string; marca: string; dataRecebimento: string; semData: boolean;
};
export type SugestaoConciliacao = {
  itemId: string; cliente: string; peca: string; confianca: 'EXATA' | 'PROVAVEL';
  candidatos: CandidatoConciliacao[];
};

const normalizarIdStock = (s: unknown) => String(s ?? '').toUpperCase().replace(/\s+/g, '').trim();
/** "ID da peça" dentro do ID STOCK: o que vem depois do último hífen (ou tudo, se não tiver hífen). */
const idDaPecaNoIdStock = (s: unknown) => {
  const n = normalizarIdStock(s);
  const i = n.lastIndexOf('-');
  return i >= 0 ? n.slice(i + 1) : n;
};
const pedacosIdStock = (s: unknown) => String(s ?? '').toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);

/** Diferença em dias (recebimento − solicitação); null se uma das datas não for legível. */
function diasEntre(dataSolicitacao: string, dataRecebimento: string): number | null {
  const a = paraDataISO(dataSolicitacao);
  const b = paraDataISO(dataRecebimento);
  if (!a || !b) return null;
  return Math.round((new Date(`${b}T00:00:00Z`).getTime() - new Date(`${a}T00:00:00Z`).getTime()) / 86_400_000);
}

export function sugerirConciliacaoEstoque(
  itens: { itemId: string; cliente: string; peca: string; dataSolicitacao: string; pedido: string }[],
  estoque: LinhaEstoque[],
): SugestaoConciliacao[] {
  const porIdDaPeca = new Map<string, LinhaEstoque[]>();
  const porPedaco = new Map<string, LinhaEstoque[]>();
  for (const l of estoque) {
    if (!l.idStock) continue;
    const peca = idDaPecaNoIdStock(l.idStock);
    if (peca) {
      if (!porIdDaPeca.has(peca)) porIdDaPeca.set(peca, []);
      porIdDaPeca.get(peca)!.push(l);
    }
    for (const p of new Set(pedacosIdStock(l.idStock))) {
      if (!porPedaco.has(p)) porPedaco.set(p, []);
      porPedaco.get(p)!.push(l);
    }
  }
  const paraCandidato = (c: LinhaEstoque): CandidatoConciliacao => ({
    idStock: c.idStock, descricao: c.descricao, marca: c.marca, dataRecebimento: c.dataRecebimento,
    semData: !paraDataISO(c.dataRecebimento),
  });

  const resultado: SugestaoConciliacao[] = [];
  for (const item of itens) {
    const itemId = normalizarIdStock(item.itemId);
    if (itemId.length < TAMANHO_MIN_ITEM_ID || /[^A-Z0-9]/.test(itemId)) continue;

    const exatos = porIdDaPeca.get(itemId);
    if (exatos?.length) {
      // Se houver mais de uma linha, a que bate também o pedido vem primeiro.
      const chavePedido = item.pedido ? normalizarIdStock(`${item.pedido}-${item.itemId}`) : '';
      const ordenados = [...exatos].sort((a, b) =>
        Number(normalizarIdStock(b.idStock) === chavePedido) - Number(normalizarIdStock(a.idStock) === chavePedido));
      resultado.push({
        itemId: item.itemId, cliente: item.cliente, peca: item.peca, confianca: 'EXATA',
        candidatos: ordenados.map(paraCandidato),
      });
      continue;
    }

    const candidatos = (porPedaco.get(itemId) || []).filter((l) => {
      const dias = diasEntre(item.dataSolicitacao, l.dataRecebimento);
      if (dias === null) return true; // sem data legível: entra marcado semData
      return dias >= -JANELA_DIAS_ANTES_CONCILIACAO && dias <= JANELA_DIAS_DEPOIS_CONCILIACAO;
    });
    if (!candidatos.length) continue;
    resultado.push({
      itemId: item.itemId, cliente: item.cliente, peca: item.peca, confianca: 'PROVAVEL',
      candidatos: candidatos.map(paraCandidato),
    });
  }
  return resultado;
}

export async function sugerirConciliacaoEstoqueAuditoria(praca?: string, opts: { semCache?: boolean } = {}) {
  const [itens, clientes, estoque] = await Promise.all([
    lerAba(ABAS.ITENS, opts), lerAba(ABAS.CLIENTES), lerPlanilhaEstoque(opts),
  ]);
  const clientesPorId = indexarPor(clientes, 'cliente_id');
  const aguardando = itens.filter((i) =>
    i.status_item === STATUS_ITEM.AGUARDANDO_AUDITORIA && (!praca || praca === 'TODOS' || i.praca === praca));
  const entrada = aguardando.map((i) => ({
    itemId: i.item_id,
    cliente: clientesPorId.get(i.cliente_id)?.nome || i.oficina || '',
    peca: [i.peca, i.marca].filter(Boolean).join(' '),
    dataSolicitacao: i.data_solicitacao,
    pedido: i.pedido || '',
  }));
  return sugerirConciliacaoEstoque(entrada, estoque);
}

const descreverCandidato = (c: CandidatoConciliacao) =>
  `ID STOCK ${c.idStock}${c.descricao ? ` (${c.descricao}${c.marca ? ` ${c.marca}` : ''})` : ''}` +
  (c.dataRecebimento ? `, recebido em ${c.dataRecebimento}` : ', sem data de recebimento');

/**
 * Aplica a conciliação nos itens que a revisão confirmou. Não confia no que
 * a tela mandou: recalcula as sugestões na hora (leitura fresca) e só aceita
 * o par item + ID STOCK que ainda aparece lá — e é o recálculo, não a tela,
 * que decide o desfecho:
 *
 * EXATA → mesmo caminho do "Excluir > já está no estoque"
 * (excluirItemDaOperacao): item vira COLETADO, com o ID STOCK usado gravado
 * no resultado da validação (dá pra auditar/desfazer depois).
 *
 * PROVAVEL → abre card de Validação de estoque (enviarItemParaValidacaoEstoque)
 * com o ID STOCK candidato na observação: alguém confere na prateleira e lá
 * decide COLETADO (achou) ou Quarentena (não achou).
 *
 * Erro num item não derruba os outros.
 */
export async function conciliarEstoqueAuditoria(
  selecao: { itemId: string; idStock?: string }[], usuarioId: string,
) {
  const sugestoes = await sugerirConciliacaoEstoqueAuditoria(undefined, { semCache: true });
  const porItem = new Map(sugestoes.map((s) => [s.itemId, s]));
  const resultados: { itemId: string; ok: boolean; destino?: 'COLETADO' | 'VALIDACAO_ESTOQUE'; erro?: string }[] = [];
  for (const { itemId, idStock } of selecao) {
    try {
      const sug = porItem.get(itemId);
      if (!sug) throw new Error('Esse item não bate mais com a planilha de estoque (ou já saiu da auditoria).');
      const cand = idStock
        ? sug.candidatos.find((c) => normalizarIdStock(c.idStock) === normalizarIdStock(idStock))
        : sug.candidatos[0];
      if (!cand) throw new Error(`O ID STOCK ${idStock} não é mais candidato pra esse item.`);

      if (sug.confianca === 'EXATA') {
        await excluirItemDaOperacao(itemId, 'ESTOQUE', usuarioId,
          `Conciliado com a planilha de estoque — match exato: ${descreverCandidato(cand)}.`);
        resultados.push({ itemId, ok: true, destino: 'COLETADO' });
      } else {
        await enviarItemParaValidacaoEstoque(itemId, usuarioId,
          `Conciliação com a planilha de estoque (match possível pelo Item ID): ${descreverCandidato(cand)}. ` +
          'Conferir na prateleira antes de dar como encontrada.');
        resultados.push({ itemId, ok: true, destino: 'VALIDACAO_ESTOQUE' });
      }
    } catch (err: any) {
      resultados.push({ itemId, ok: false, erro: err?.message || 'Falha ao conciliar.' });
    }
  }
  return resultados;
}

/**
 * Cards da praça pra tela. Tolera a aba ainda não existir (ambiente onde o
 * script de criação não rodou): a Operação abre normalmente, só sem cards.
 */
export async function listarValidacoesEstoque(praca?: string) {
  let linhas: Linha[];
  try {
    linhas = await lerAba(ABAS.VALIDACAO_ESTOQUE);
  } catch {
    return [];
  }
  return linhas
    .filter((l) => l.status !== STATUS_VALIDACAO.CANCELADO && (!praca || l.praca === praca))
    .sort((a, b) => (a.aberto_em < b.aberto_em ? 1 : -1))
    .map((l) => {
      const pendente = l.status === STATUS_VALIDACAO.PENDENTE;
      const dias = diasDesde(pendente ? l.aberto_em : l.resolvido_em || l.aberto_em);
      return {
        validacaoId: l.validacao_id, itemId: l.item_id, clienteNome: l.cliente_nome, endereco: l.endereco,
        praca: l.praca, peca: l.peca, observacao: l.observacao, status: l.status,
        abertoEm: l.aberto_em, resolvidoEm: l.resolvido_em,
        resultadoObservacao: l.resultado_observacao, quarentenaId: l.quarentena_id,
        diasNoStatusAtual: dias,
        severidade: pendente ? severidade(dias) : null,
      };
    });
}

/** Carrega um card pendente e o item ligado a ele — as 3 ações abaixo partem daqui. */
async function validacaoPendente(validacaoId: string) {
  const cards = await lerAba(ABAS.VALIDACAO_ESTOQUE, { semCache: true });
  const card = cards.find((c) => c.validacao_id === validacaoId);
  if (!card) throw new Error('Card de validação não encontrado.');
  if (card.status !== STATUS_VALIDACAO.PENDENTE) throw new Error('Essa validação já foi resolvida.');
  const itens = await lerAba(ABAS.ITENS, { semCache: true });
  const item = card.item_id ? itens.find((i) => i.item_id === card.item_id) : undefined;
  return { card, item };
}

/**
 * Peça achada na prateleira: a coleta já tinha dado certo, só não foi baixada
 * na origem. O item vira COLETADO — mesmo desfecho que a extração daria ao
 * deixar de listá-lo — e não volta pra rota. Nada muda no custo: o custo sai
 * dos acionamentos já registrados, e nenhum é criado ou apagado aqui.
 */
export async function confirmarPecaNoEstoque(validacaoId: string, observacao: string, usuarioId: string) {
  const { card, item } = await validacaoPendente(validacaoId);
  if (item && item.status_item === STATUS_ITEM.VALIDACAO_ESTOQUE) {
    await atualizarLinha(ABAS.ITENS, item.__linha, {
      status_item: STATUS_ITEM.COLETADO, atualizado_em: agora(), atualizado_por: usuarioId,
    }, item);
  }
  await atualizarLinha(ABAS.VALIDACAO_ESTOQUE, card.__linha, {
    status: STATUS_VALIDACAO.ENCONTRADO, resolvido_em: agora(), resolvido_por: usuarioId,
    resultado_observacao: String(observacao || '').trim(),
  }, card);
  return { validacaoId, itemId: card.item_id };
}

/**
 * Peça NÃO achada: aí sim vira caso de Quarentena, com o card normal (é o
 * mesmo `criarCardQuarentena` da auditoria, então o item passa a QUARENTENA e
 * o caso entra na fila do CX). O `quarentena_id` fica gravado no card de
 * validação pra dar pra seguir a linha do tempo depois.
 */
export async function enviarValidacaoParaQuarentena(
  validacaoId: string, args: { motivo: string; observacao: string }, usuarioId: string,
) {
  const { card, item } = await validacaoPendente(validacaoId);
  // O item saiu da auditoria pra cá: criarCardQuarentena só troca o status de
  // quem existe, então um card sem item (ou com item já movido) segue valendo.
  const { quarentenaId } = await criarCardQuarentena({
    itemId: item ? card.item_id : undefined, tipoAbertura: TIPO_ABERTURA_QUARENTENA.AUDITORIA_PRE_ROTA,
    motivoPrincipal: args.motivo, primeiraObservacao: args.observacao,
    clienteNome: card.cliente_nome, endereco: card.endereco,
  }, usuarioId);
  await atualizarLinha(ABAS.VALIDACAO_ESTOQUE, card.__linha, {
    status: STATUS_VALIDACAO.NAO_ENCONTRADO, resolvido_em: agora(), resolvido_por: usuarioId,
    resultado_observacao: args.observacao, quarentena_id: quarentenaId,
  }, card);
  return { validacaoId, quarentenaId };
}

/**
 * Desfaz um "validar no estoque" clicado por engano — sem essa saída o item
 * ficaria preso fora de qualquer rota, igual acontecia com o lembrete.
 */
export async function cancelarValidacaoEstoque(validacaoId: string, usuarioId: string) {
  const { card, item } = await validacaoPendente(validacaoId);
  await atualizarLinha(ABAS.VALIDACAO_ESTOQUE, card.__linha, { status: STATUS_VALIDACAO.CANCELADO }, card);
  let voltouPraAuditoria = false;
  if (item && item.status_item === STATUS_ITEM.VALIDACAO_ESTOQUE) {
    await atualizarLinha(ABAS.ITENS, item.__linha, {
      status_item: STATUS_ITEM.AGUARDANDO_AUDITORIA, atualizado_em: agora(), atualizado_por: usuarioId,
    }, item);
    voltouPraAuditoria = true;
  }
  return { validacaoId, voltouPraAuditoria };
}

/** Devolução para fornecedor usa a UF cadastrada do fornecedor como praça (toggle SP/MG). */
async function getRotaDoDiaFornecedor(praca: string) {
  const [devolucoes, fornecedores] = await Promise.all([
    lerAba(ABAS.DEVOLUCOES_FORNECEDOR), lerAba(ABAS.FORNECEDORES),
  ]);
  const fornecedoresPorId = indexarPor(fornecedores, 'fornecedor_id');
  const pendentes = devolucoes.filter((d) =>
    d.status_devolucao === STATUS_DEVOLUCAO_FORNECEDOR.PENDENTE &&
    (fornecedoresPorId.get(d.fornecedor_id)?.uf || 'SP') === praca);

  return pendentes.map((d) => {
    const f = fornecedoresPorId.get(d.fornecedor_id);
    return {
      itemId: d.devolucao_id,
      clienteId: d.fornecedor_id,
      cliente: f?.nome || d.fornecedor_id,
      endereco: [f?.endereco, f?.numero].filter(Boolean).join(', '),
      bairro: f?.bairro || '', cidade: f?.cidade || '', uf: f?.uf || '', cep: f?.cep || '',
      peca: `O.I ${d.ordens_internas}`, marca: '', modal: d.modal || 'CARRO',
      qtdTentativas: 0, alerta: false,
    };
  });
}

type GrupoParada = {
  chave: string; clienteId: string; clienteNome: string;
  endereco: string; bairro: string; cidade: string; uf: string; cep: string;
  email: string; codSeguranca: string;
  itemIds: string[]; descricaoItens: string; modal: 'CARRO' | 'MOTO'; numeroNota: string;
  pecas: string[]; pedidos: string[];
};

/** Agrupa itens pendentes por cliente+endereço — usado tanto na prévia (Revisar) quanto no Salvar. */
export async function agruparRotaDoDia(praca: string, tipoRota: string): Promise<GrupoParada[]> {
  if (tipoRota === 'FORNECEDOR') return agruparRotaFornecedor(praca);

  const [itens, clientes, rascunhos] = await Promise.all([
    lerAba(ABAS.ITENS), lerAba(ABAS.CLIENTES), rascunhosLalamovePorItem(),
  ]);
  const clientesPorId = indexarPor(clientes, 'cliente_id');

  // Item que já tem rascunho de "Gerar rota" some daqui — já foi organizado
  // numa corrida, não pode entrar em outra até "Salvar rota" confirmar (ou o
  // rascunho ser descartado).
  const pendentes = itens.filter((i) =>
    i.status_item === STATUS_ITEM.PENDENTE && i.praca === praca && i.origem !== 'FORNECEDOR' &&
    !rascunhos.has(i.item_id));

  const grupos = new Map<string, GrupoParada>();
  for (const item of pendentes) {
    const chave = `${item.cliente_id}|${item.endereco_coleta}`;
    if (!grupos.has(chave)) {
      const cliente = clientesPorId.get(item.cliente_id);
      grupos.set(chave, {
        chave, clienteId: item.cliente_id, clienteNome: cliente?.nome || item.oficina,
        endereco: item.endereco_coleta, bairro: item.bairro, cidade: item.cidade, uf: item.uf,
        cep: item.cep, email: cliente?.email || '', codSeguranca: cliente?.cod_seguranca || '',
        itemIds: [], descricaoItens: '', modal: 'MOTO', numeroNota: '', pecas: [], pedidos: [],
      });
    }
    const g = grupos.get(chave)!;
    g.itemIds.push(item.item_id);
    if (item.modal === 'CARRO') g.modal = 'CARRO';
  }

  for (const g of grupos.values()) {
    const itensDoGrupo = g.itemIds.map((id) => pendentes.find((i) => i.item_id === id)!);
    g.descricaoItens = itensDoGrupo.map((i) => [i.peca, i.marca].filter(Boolean).join(' ')).join(' | ');
    g.numeroNota = g.itemIds.join(' - ');
    // Únicos e na ordem de primeira aparição — usado na descrição pro site da
    // Lalamove (ver gerarDescricaoLalamove no front), que lista peça e pedido
    // por ponto sem repetir.
    g.pecas = [...new Set(itensDoGrupo.map((i) => i.peca).filter(Boolean))];
    g.pedidos = [...new Set(itensDoGrupo.map((i) => i.pedido).filter(Boolean))];
  }

  // Carro primeiro na lista, como pedido pra conferência/exportação.
  return [...grupos.values()].sort((a, b) => (a.modal === b.modal ? 0 : a.modal === 'CARRO' ? -1 : 1));
}

async function agruparRotaFornecedor(praca: string): Promise<GrupoParada[]> {
  const [devolucoes, fornecedores] = await Promise.all([
    lerAba(ABAS.DEVOLUCOES_FORNECEDOR), lerAba(ABAS.FORNECEDORES),
  ]);
  const fornecedoresPorId = indexarPor(fornecedores, 'fornecedor_id');
  const pendentes = devolucoes.filter((d) =>
    d.status_devolucao === STATUS_DEVOLUCAO_FORNECEDOR.PENDENTE &&
    (fornecedoresPorId.get(d.fornecedor_id)?.uf || 'SP') === praca);

  const grupos = new Map<string, GrupoParada>();
  for (const d of pendentes) {
    const atual = fornecedoresPorId.get(d.fornecedor_id);
    // Filiais do mesmo fornecedor (ver matrizDoFornecedor) viram UM ponto: mesma
    // chave de grupo, e nome/endereço/cadastro da matriz — não os da filial.
    const matriz = matrizDoFornecedor(atual?.nome || '');
    const chave = matriz ? `MATRIZ:${matriz}` : d.fornecedor_id;
    if (!grupos.has(chave)) {
      const f = (matriz && fornecedores.find((x) => String(x.nome || '').trim().toUpperCase() === matriz)) || atual;
      grupos.set(chave, {
        chave, clienteId: f?.fornecedor_id || d.fornecedor_id, clienteNome: matriz || f?.nome || d.fornecedor_id,
        endereco: [f?.endereco, f?.numero].filter(Boolean).join(', '), bairro: f?.bairro || '',
        cidade: f?.cidade || '', uf: f?.uf || '', cep: f?.cep || '', email: '', codSeguranca: '',
        itemIds: [], descricaoItens: '', modal: (d.modal as 'CARRO' | 'MOTO') || 'CARRO', numeroNota: '',
        pecas: [], pedidos: [],
      });
    }
    const g = grupos.get(chave)!;
    g.itemIds.push(d.devolucao_id);
    // Ponto único com modais diferentes: vai o maior (Carro).
    if (d.modal === 'CARRO') g.modal = 'CARRO';
  }

  for (const g of grupos.values()) {
    const doGrupo = pendentes.filter((d) => g.itemIds.includes(d.devolucao_id));
    g.descricaoItens = `Devolução de compra da Mecanizou para o fornecedor ${g.clienteNome}`;
    g.numeroNota = doGrupo.map((d) => d.ordens_internas).join(', ');
  }
  return [...grupos.values()];
}

/**
 * Descarta o que está pendente pra essa praça/tipo — os itens viram
 * CANCELADO em vez de sumir, então nada se perde de fato, só param de
 * aparecer na Rota do dia. Também pega o que ainda está em
 * AGUARDANDO_AUDITORIA: como não existe mais lote aberto, esse é o único
 * jeito de limpar uma leva importada que o usuário decidiu não auditar.
 */
export async function descartarPendentes(praca: string, tipoRota: string, usuarioId: string) {
  if (tipoRota === 'FORNECEDOR') {
    const [devolucoes, fornecedores] = await Promise.all([
      lerAba(ABAS.DEVOLUCOES_FORNECEDOR, { semCache: true }), lerAba(ABAS.FORNECEDORES),
    ]);
    const fornecedoresPorId = indexarPor(fornecedores, 'fornecedor_id');
    const pendentes = devolucoes.filter((d) =>
      d.status_devolucao === STATUS_DEVOLUCAO_FORNECEDOR.PENDENTE &&
      (fornecedoresPorId.get(d.fornecedor_id)?.uf || 'SP') === praca);
    // 1 chamada pra todas as linhas, não 1 por devolução — evita estourar a
    // cota de escrita do Sheets ao descartar um lote grande de uma vez.
    if (pendentes.length) {
      await atualizarVarias(ABAS.DEVOLUCOES_FORNECEDOR, pendentes.map((d) => ({
        linha: d.__linha,
        patch: { status_devolucao: STATUS_DEVOLUCAO_FORNECEDOR.CANCELADA, atualizado_em: agora() },
      })));
    }
    return { descartados: pendentes.length };
  }

  const itens = await lerAba(ABAS.ITENS, { semCache: true });
  const pendentes = itens.filter((i) =>
    (i.status_item === STATUS_ITEM.PENDENTE || i.status_item === STATUS_ITEM.AGUARDANDO_AUDITORIA) &&
    i.praca === praca && i.origem !== 'FORNECEDOR');
  if (pendentes.length) {
    await atualizarVarias(ABAS.ITENS, pendentes.map((item) => ({
      linha: item.__linha,
      patch: { status_item: STATUS_ITEM.CANCELADO, atualizado_em: agora(), atualizado_por: usuarioId },
    })));
  }
  return { descartados: pendentes.length };
}

/**
 * Fecha a rota: cria o lote (já FECHADO — é aqui que ele nasce, não no
 * import) + paradas (agrupado) + acionamentos (fracionado) e baixa os itens
 * pra COLETADO. As 2 datas vêm do formulário desta tela, não de um lote
 * aberto anterior.
 */
export async function salvarRota(
  args: { praca: string; tipoRota: string; provedor: string; dataRota: string; dataRoteirizacao?: string },
  usuarioId: string,
) {
  if (args.tipoRota === 'FORNECEDOR') return salvarRotaFornecedor(args, usuarioId);

  const grupos = await agruparRotaDoDia(args.praca, args.tipoRota);
  if (!grupos.length) throw new Error('Não há itens pendentes para salvar nessa rota.');

  const dataRota = args.dataRota;

  const itens = await lerAba(ABAS.ITENS, { semCache: true });
  const itensPorId = indexarPor(itens, 'item_id');

  const paradasNovas: Record<string, any>[] = [];
  const acionamentosNovos: Record<string, any>[] = [];
  const atualizacoesItens: { item: Linha; tentativa: number }[] = [];

  // Os 3 blocos de ID saem numa leitura cada, ANTES do laço. Reservar dentro
  // do laço (1 chamada por parada) tinha dois problemas: estourava a cota de
  // leitura do Sheets numa rota grande, e como as linhas novas ainda não
  // foram gravadas, toda chamada devolvia a mesma faixa — acionamentos de
  // paradas diferentes acabavam com o mesmo acionamento_id.
  const [loteId] = await proximoId(ABAS.LOTES);
  const paradaIds = await proximoId(ABAS.PARADAS, grupos.length);
  const totalItens = grupos.reduce((soma, g) => soma + g.itemIds.length, 0);
  const acionamentoIds = await proximoId(ABAS.ACIONAMENTOS, totalItens);
  let proximoAcionamento = 0;

  for (let i = 0; i < grupos.length; i++) {
    const g = grupos[i];
    const paradaId = paradaIds[i];
    const valorCorrida = await buscarTarifaVigente(g.modal, args.provedor, args.praca, dataRota);

    paradasNovas.push({
      parada_id: paradaId, lote_id: loteId, item_ids: g.itemIds.join(';'), endereco: g.endereco,
      bairro: g.bairro, cidade: g.cidade, uf: g.uf, cep: g.cep, nome_cliente: g.clienteNome,
      cod_seguranca: g.codSeguranca, email: g.email, numero_nota: g.numeroNota,
      descricao_itens: g.descricaoItens, modal: g.modal, valor_corrida_total: valorCorrida ?? '',
      data_finalizado: '', origem_historico: '', criado_em: agora(), valor_estimado_tarifa: valorCorrida ?? '',
    });

    for (const itemId of g.itemIds) {
      const item = itensPorId.get(itemId);
      if (!item) continue;
      const tentativa = Number(item.qtd_tentativas || 0) + 1;

      acionamentosNovos.push({
        acionamento_id: acionamentoIds[proximoAcionamento++], item_id: itemId, lote_id: loteId, parada_id: paradaId,
        tentativa_numero: tentativa, modal: g.modal, data_acionamento: dataRota,
        data_finalizado: '', valor_corrida: valorCorrida ?? '', conciliacao_estoque: '',
        id_externo_provedor: '', origem_historico: '', criado_em: agora(),
      });

      atualizacoesItens.push({ item, tentativa });
    }
  }

  // O lote só é gravado agora, depois que tudo que podia falhar (leituras,
  // busca de tarifa, montagem das linhas) já passou. Criá-lo logo no início
  // deixava um lote vazio na planilha toda vez que o Sheets falhava no meio —
  // aparecia no dashboard sem nenhuma parada dentro.
  await anexar(ABAS.LOTES, [{
    lote_id: loteId, data_rota: dataRota, tipo_rota: args.tipoRota, praca: args.praca,
    provedor: args.provedor, status_lote: STATUS_LOTE.FECHADO, motoristas: '', km_total: '',
    observacao: '', criado_em: agora(), atualizado_em: agora(), atualizado_por: usuarioId,
    data_roteirizacao: args.dataRoteirizacao || dataRota,
  }]);

  // Grava o histórico (paradas + acionamentos) ANTES de baixar os itens: se o
  // Sheets falhar no meio, nenhum item fica COLETADO sem seu registro correspondente.
  await anexar(ABAS.PARADAS, paradasNovas);
  await anexar(ABAS.ACIONAMENTOS, acionamentosNovos);

  // 1 chamada pra todos os itens do lote, não 1 por item — evita estourar a
  // cota de escrita do Sheets ao salvar uma rota com muitos pontos/itens.
  if (atualizacoesItens.length) {
    // EM_ROTA, não COLETADO: salvar a rota só registra que o item foi acionado.
    // Ninguém confirmou coleta aqui — quem confirma é a próxima extração, quando
    // o item some dela (ver confirmarColetasPelaExtracao no import).
    await atualizarVarias(ABAS.ITENS, atualizacoesItens.map(({ item, tentativa }) => ({
      linha: item.__linha,
      patch: {
        status_item: STATUS_ITEM.EM_ROTA, lote_id_atual: loteId, qtd_tentativas: tentativa,
        atualizado_em: agora(), atualizado_por: usuarioId,
      },
    })));
  }

  return {
    loteId, paradas: paradasNovas.length, itens: acionamentosNovos.length,
    resumo: `${paradasNovas.length} parada(s) agrupada(s) e ${acionamentosNovos.length} item(ns) fracionado(s) registrados.`,
  };
}

async function salvarRotaFornecedor(
  args: { praca: string; tipoRota: string; provedor: string; dataRota: string; dataRoteirizacao?: string },
  usuarioId: string,
) {
  const grupos = await agruparRotaFornecedor(args.praca);
  if (!grupos.length) throw new Error('Não há devoluções pendentes para salvar.');

  const dataRota = args.dataRota;
  const [loteId] = await proximoId(ABAS.LOTES);

  const devolucoes = await lerAba(ABAS.DEVOLUCOES_FORNECEDOR, { semCache: true });
  const devolucoesPorId = indexarPor(devolucoes, 'devolucao_id');

  const paradasNovas: Record<string, any>[] = [];
  const atualizacoesDevolucoes: Linha[] = [];
  const paradaIds = await proximoId(ABAS.PARADAS, grupos.length);

  for (let i = 0; i < grupos.length; i++) {
    const g = grupos[i];
    const paradaId = paradaIds[i];
    const valorCorrida = await buscarTarifaVigente(g.modal, args.provedor, args.praca, dataRota);

    paradasNovas.push({
      parada_id: paradaId, lote_id: loteId, item_ids: g.itemIds.join(';'), endereco: g.endereco,
      bairro: g.bairro, cidade: g.cidade, uf: g.uf, cep: g.cep, nome_cliente: g.clienteNome,
      cod_seguranca: '', email: '', numero_nota: g.numeroNota, descricao_itens: g.descricaoItens,
      modal: g.modal, valor_corrida_total: valorCorrida ?? '', data_finalizado: '',
      origem_historico: '', criado_em: agora(), valor_estimado_tarifa: valorCorrida ?? '',
    });

    for (const devId of g.itemIds) {
      const dev = devolucoesPorId.get(devId);
      if (dev) atualizacoesDevolucoes.push(dev);
    }
  }

  // Mesmo motivo do salvarRota: o lote só nasce depois que tudo que podia
  // falhar já passou, pra não sobrar lote vazio na planilha.
  await anexar(ABAS.LOTES, [{
    lote_id: loteId, data_rota: dataRota, tipo_rota: 'FORNECEDOR', praca: args.praca,
    provedor: args.provedor, status_lote: STATUS_LOTE.FECHADO, motoristas: '', km_total: '',
    observacao: '', criado_em: agora(), atualizado_em: agora(), atualizado_por: usuarioId,
    data_roteirizacao: args.dataRoteirizacao || dataRota,
  }]);

  // Mesma ordem do fluxo cliente: grava o histórico antes de baixar as devoluções.
  await anexar(ABAS.PARADAS, paradasNovas);

  // Mesmo motivo do salvarRota: 1 chamada pra todas, não 1 por devolução.
  if (atualizacoesDevolucoes.length) {
    await atualizarVarias(ABAS.DEVOLUCOES_FORNECEDOR, atualizacoesDevolucoes.map((dev) => ({
      linha: dev.__linha,
      patch: { status_devolucao: STATUS_DEVOLUCAO_FORNECEDOR.ROTEIRIZADA, lote_id: loteId, atualizado_em: agora() },
    })));
  }

  return {
    loteId, paradas: paradasNovas.length, itens: 0,
    resumo: `${paradasNovas.length} devolução(ões) de fornecedor registrada(s) na rota.`,
  };
}

// ─────────────────────────────────────────────────────────── despacho Lalamove

/**
 * Paradas de provedor Lalamove que "Salvar Rota" já criou com o valor
 * estimado da tarifa, mas ainda não tiveram o despacho real registrado
 * (sem `codigo_lalamove`) — fica aparecendo aqui até ser registrado, então
 * também cobre despacho antigo esquecido, não só o de hoje.
 */
export async function getParadasLalamoveSemRegistro() {
  const [paradas, lotes] = await lerAbas([ABAS.PARADAS, ABAS.LOTES]);
  const lotesPorId = indexarPor(lotes, 'lote_id');

  return paradas
    .filter((p) => lotesPorId.get(p.lote_id)?.provedor === 'LALAMOVE' && !p.codigo_lalamove)
    .map((p) => {
      const lote = lotesPorId.get(p.lote_id)!;
      return {
        paradaId: p.parada_id, loteId: p.lote_id, dataRota: lote.data_rota,
        clienteNome: p.nome_cliente, endereco: p.endereco, modal: p.modal,
        valorEstimado: Number(p.valor_corrida_total) || 0,
      };
    })
    .sort((a, b) => (a.dataRota < b.dataRota ? 1 : -1));
}

/**
 * Registra um despacho real da Lalamove pra 1 ou mais paradas selecionadas
 * juntas (podem ter saído no mesmo pedido, mesmo sendo de dias diferentes) —
 * divide o valor total cobrado entre elas (ajusta o centavo de arredondamento
 * na primeira, pra a soma bater exatamente com o valor digitado) e grava o
 * mesmo código em todas, substituindo o valor estimado da tarifa pelo real.
 */
export async function registrarDespachoLalamove(paradaIds: string[], valorTotal: number, codigo: string) {
  if (!paradaIds.length) throw new Error('Selecione ao menos 1 parada.');
  if (!(valorTotal > 0)) throw new Error('Informe o valor total cobrado pela Lalamove.');
  if (!codigo.trim()) throw new Error('Informe o código do pedido na Lalamove.');

  const paradas = await lerAba(ABAS.PARADAS, { semCache: true });
  const paradasPorId = indexarPor(paradas, 'parada_id');
  const alvos = paradaIds.map((id) => {
    const p = paradasPorId.get(id);
    if (!p) throw new Error(`Parada "${id}" não encontrada.`);
    return p;
  });

  const valores = dividirValorEntreParadas(valorTotal, alvos.length);

  await atualizarVarias(ABAS.PARADAS, alvos.map((p, i) => ({
    linha: p.__linha,
    patch: {
      valor_corrida_total: valores[i].toFixed(2),
      codigo_lalamove: codigo.trim(),
    },
  })));

  return { paradas: alvos.length, valorTotal, codigo: codigo.trim() };
}

// ─────────────────────────────────────────────────────────── lalamove avulso

/**
 * Corrida avulsa do Lalamove: errança que não passa pelo fluxo de
 * import/itens (retirada no cliente, envio/coleta no fornecedor). Lançamento
 * manual, tipo o card avulso da Quarentena — praca/tipoRota vêm do contexto
 * da tela (não são perguntados de novo no formulário).
 */
export async function criarCorridaLalamoveAvulsa(
  args: {
    dataAcionamento: string; tipoLogistica: string; descricaoOutro?: string; destinatario: string;
    modal: string; ids: string; codigoLogistica?: string; valorCorrida: number;
    praca: string; tipoRota: string;
  },
  solicitante: string,
  confirmada = true,
) {
  if (!args.dataAcionamento || args.dataAcionamento > hojeISO()) {
    throw new Error('Data do acionamento inválida ou no futuro.');
  }
  if (!Object.values(TIPO_LOGISTICA_LALAMOVE).includes(args.tipoLogistica as any)) {
    throw new Error('Tipo de logística inválido.');
  }
  if (args.tipoLogistica === TIPO_LOGISTICA_LALAMOVE.OUTRO && !args.descricaoOutro?.trim()) {
    throw new Error('Descreva o tipo de logística quando escolher "Outro".');
  }
  if (!args.destinatario?.trim()) throw new Error('Informe o destinatário.');
  if (!Object.values(MODAL_LALAMOVE).includes(args.modal as any)) throw new Error('Modal inválido.');
  const quantidadeId = contarIds(args.ids);
  // "Outro" é a errança que não se encaixa nos demais tipos — às vezes não
  // tem Item ID/nota nenhum envolvido (ex: taxa, corrida de suporte).
  if (!quantidadeId && args.tipoLogistica !== TIPO_LOGISTICA_LALAMOVE.OUTRO) {
    throw new Error(args.tipoLogistica === TIPO_LOGISTICA_LALAMOVE.ENVIO_FORNECEDOR
      ? 'Informe ao menos 1 número de nota.' : 'Informe ao menos 1 ID.');
  }
  if (!(args.valorCorrida > 0)) throw new Error('Informe o valor da corrida.');

  const valorPorId = calcularValorPorId(args.valorCorrida, quantidadeId);
  const [id] = await proximoId(ABAS.LALAMOVE_AVULSO);
  await anexar(ABAS.LALAMOVE_AVULSO, [{
    corrida_id: id, data_acionamento: args.dataAcionamento, solicitante,
    tipo_logistica: args.tipoLogistica, descricao_outro: args.descricaoOutro || '',
    destinatario: args.destinatario.trim(), modal: args.modal, ids: args.ids.trim(),
    quantidade_id: quantidadeId, codigo_logistica: args.codigoLogistica || '',
    valor_corrida: args.valorCorrida.toFixed(2), valor_por_id: valorPorId.toFixed(2),
    praca: args.praca || '', tipo_rota: args.tipoRota || '',
    origem: ORIGEM_LALAMOVE_AVULSO.MANUAL, criado_em: agora(), confirmada: confirmada ? 'SIM' : '',
  }]);
  return { corridaId: id, quantidadeId, valorPorId };
}

/**
 * Gera um RASCUNHO de corrida Lalamove a partir de pontos escolhidos em
 * "Selecionar pontos" — pra quando um subconjunto dos pendentes de MG vai
 * junto numa única corrida (ou sozinho). Só cria o registro com o código
 * (LLA-XXXXXX) e o valor real digitado; NÃO mexe em item nem em
 * `acionamentos` ainda, e não entra no Dashboard — isso só acontece quando
 * `confirmarRotasLalamove` roda (botão "Salvar rota"). Enquanto for
 * rascunho, o item continua PENDENTE mas sai da lista de "Selecionar
 * pontos" (rascunhosLalamovePorItem), pra não ser organizado 2x.
 */
export async function gerarRascunhoRotaLalamove(
  args: {
    itemIds: string[]; dataAcionamento: string; tipoLogistica: string; descricaoOutro?: string;
    destinatario?: string; modal: string; codigoLogistica?: string; valorCorrida: number;
    praca: string; tipoRota: string;
  },
  solicitante: string,
) {
  if (!args.itemIds?.length) throw new Error('Selecione ao menos 1 ponto.');
  if (!(args.valorCorrida > 0)) throw new Error('Informe o valor da corrida.');

  const itens = await lerAba(ABAS.ITENS, { semCache: true });
  const itensPorId = indexarPor(itens, 'item_id');
  for (const id of args.itemIds) {
    const item = itensPorId.get(id);
    if (!item) throw new Error(`Item "${id}" não encontrado.`);
    if (item.status_item !== STATUS_ITEM.PENDENTE) throw new Error(`Item "${id}" não está mais pendente — a lista de pontos pode estar desatualizada.`);
  }

  const corrida = await criarCorridaLalamoveAvulsa({
    dataAcionamento: args.dataAcionamento, tipoLogistica: args.tipoLogistica, descricaoOutro: args.descricaoOutro,
    destinatario: args.destinatario?.trim() || `${args.itemIds.length} ponto(s) agrupado(s)`, modal: args.modal,
    ids: args.itemIds.join('\n'), codigoLogistica: args.codigoLogistica, valorCorrida: args.valorCorrida,
    praca: args.praca, tipoRota: args.tipoRota,
  }, solicitante, false);

  return { corridaId: corrida.corridaId, itens: args.itemIds.length };
}

/**
 * Confirma de vez todos os rascunhos pendentes de uma praça/tipo — é o
 * "Salvar rota" do Lalamove. Pra cada rascunho: divide o valor real entre os
 * itens (mesma lógica de registrarDespachoLalamove), grava 1 acionamento por
 * item, marca os itens como COLETADO e vira `confirmada='SIM'` — só a partir
 * daqui entra no Dashboard. Item pendente sem rascunho nenhum (ninguém
 * organizou ele numa rota ainda) fica de fora, sem erro — só não é tocado.
 */
export async function confirmarRotasLalamove(praca: string, tipoRota: string, usuarioId: string) {
  const rascunhos = (await lerAba(ABAS.LALAMOVE_AVULSO, { semCache: true }))
    .filter((l) => l.confirmada !== 'SIM' && l.praca === praca && l.tipo_rota === tipoRota);
  if (!rascunhos.length) return { confirmadas: 0, itens: 0 };

  let totalItens = 0;
  for (const rascunho of rascunhos) {
    const itens = await lerAba(ABAS.ITENS, { semCache: true });
    const itensPorId = indexarPor(itens, 'item_id');
    // Item pode ter mudado de status entre o rascunho e agora (ex. alguém
    // mandou pra quarentena) — nesse caso ele só é ignorado, não trava a
    // confirmação dos outros rascunhos.
    const alvos = dividirIds(rascunho.ids)
      .map((id) => itensPorId.get(id))
      .filter((item): item is NonNullable<typeof item> => !!item && item.status_item === STATUS_ITEM.PENDENTE);
    if (!alvos.length) continue;

    const valores = dividirValorEntreParadas(Number(rascunho.valor_corrida) || 0, alvos.length);
    const acionamentoIds = await proximoId(ABAS.ACIONAMENTOS, alvos.length);

    await anexar(ABAS.ACIONAMENTOS, alvos.map((item, i) => ({
      acionamento_id: acionamentoIds[i], item_id: item.item_id, lote_id: '', parada_id: '',
      tentativa_numero: Number(item.qtd_tentativas || 0) + 1, modal: rascunho.modal,
      data_acionamento: rascunho.data_acionamento, data_finalizado: '', valor_corrida: valores[i].toFixed(2),
      conciliacao_estoque: '', id_externo_provedor: rascunho.codigo_logistica || '', origem_historico: '', criado_em: agora(),
    })));

    await atualizarVarias(ABAS.ITENS, alvos.map((item) => ({
      linha: item.__linha,
      patch: {
        // EM_ROTA pelo mesmo motivo do salvarRota: acionar não é coletar.
        status_item: STATUS_ITEM.EM_ROTA, qtd_tentativas: Number(item.qtd_tentativas || 0) + 1,
        atualizado_em: agora(), atualizado_por: usuarioId,
      },
    })));

    await atualizarLinha(ABAS.LALAMOVE_AVULSO, rascunho.__linha, { confirmada: 'SIM' });
    totalItens += alvos.length;
  }

  return { confirmadas: rascunhos.length, itens: totalItens };
}

/**
 * Descarta um rascunho de "Gerar rota" que ainda não foi confirmado — apaga
 * a linha de vez (nunca chegou a virar acionamento/Dashboard, então não
 * sobra rastro) e os itens voltam a aparecer em "Selecionar pontos" pra
 * serem organizados de novo. Não dá pra cancelar rota já confirmada.
 */
export async function cancelarRascunhoLalamove(corridaId: string) {
  const linhas = await lerAba(ABAS.LALAMOVE_AVULSO, { semCache: true });
  const rascunho = linhas.find((l) => l.corrida_id === corridaId);
  if (!rascunho) throw new Error(`Rota "${corridaId}" não encontrada.`);
  if (rascunho.confirmada === 'SIM') throw new Error('Essa rota já foi confirmada — não dá mais pra cancelar.');

  await excluirLinha(ABAS.LALAMOVE_AVULSO, rascunho.__linha);
  return { corridaId, itens: dividirIds(rascunho.ids).length };
}

/**
 * Apaga uma corrida JÁ CONFIRMADA — só ADMIN, pra quando o valor foi lançado
 * mas a Lalamove cancelou/não vai sair de verdade, então não foi cobrado e
 * não pode continuar contando no Custo Total do Dashboard. Diferente de
 * cancelarRascunhoLalamove (que só existe enquanto a corrida não confirmou).
 *
 * Item que "Salvar rota" tiver deixado EM_ROTA por causa dessa corrida volta
 * pra PENDENTE — senão fica travado "saindo pra entrega" pra sempre, já que
 * o acionamento correspondente nunca vai se confirmar nem devolver o item
 * pra Auditoria pela extração. Não existe um jeito confiável de ligar um
 * ACIONAMENTOS de volta à corrida que o gerou (não há corrida_id na aba), só
 * o item_id e a data — então esse registro de histórico fica como está; ele
 * não soma no custo (só as paradas e o lalamove_avulso somam), então a
 * imprecisão que sobra é só no valor de peça por ID, não no Dashboard financeiro.
 */
export async function excluirCorridaLalamoveConfirmada(corridaId: string, usuarioId: string) {
  const linhas = await lerAba(ABAS.LALAMOVE_AVULSO, { semCache: true });
  const corrida = linhas.find((l) => l.corrida_id === corridaId);
  if (!corrida) throw new Error(`Corrida "${corridaId}" não encontrada.`);
  if (corrida.confirmada !== 'SIM') {
    throw new Error('Essa corrida ainda é um rascunho — use "cancelar" em "Selecionar pontos" em vez disso.');
  }

  const ids = dividirIds(corrida.ids);
  if (ids.length && corrida.tipo_rota !== 'FORNECEDOR') {
    const itens = await lerAba(ABAS.ITENS, { semCache: true });
    const itensPorId = indexarPor(itens, 'item_id');
    const alvos = ids
      .map((id) => itensPorId.get(id))
      .filter((i): i is NonNullable<typeof i> => !!i && i.status_item === STATUS_ITEM.EM_ROTA);
    if (alvos.length) {
      await atualizarVarias(ABAS.ITENS, alvos.map((item) => ({
        linha: item.__linha,
        patch: { status_item: STATUS_ITEM.PENDENTE, atualizado_em: agora(), atualizado_por: usuarioId },
      })));
    }
  }

  await excluirLinha(ABAS.LALAMOVE_AVULSO, corrida.__linha);
  return { corridaId };
}

/**
 * Corrige o valor de uma corrida JÁ CONFIRMADA — só ADMIN, pra quando o
 * valor lançado na hora não bateu com o que a Lalamove cobrou de verdade
 * (conciliação com nota/fatura). Recalcula valor_por_id junto. Mesma
 * restrição de escopo de excluirCorridaLalamoveConfirmada — rascunho usa
 * o fluxo de "Selecionar pontos"/"Salvar rota", não esse.
 */
export async function editarValorCorridaLalamoveConfirmada(corridaId: string, novoValor: number) {
  if (!(novoValor > 0)) throw new Error('Informe um valor maior que zero.');
  const linhas = await lerAba(ABAS.LALAMOVE_AVULSO, { semCache: true });
  const corrida = linhas.find((l) => l.corrida_id === corridaId);
  if (!corrida) throw new Error(`Corrida "${corridaId}" não encontrada.`);
  if (corrida.confirmada !== 'SIM') {
    throw new Error('Essa corrida ainda é um rascunho — confirme em "Salvar rota" antes de editar o valor.');
  }

  const valorPorId = calcularValorPorId(novoValor, contarIds(corrida.ids));
  await atualizarLinha(ABAS.LALAMOVE_AVULSO, corrida.__linha, {
    valor_corrida: String(novoValor), valor_por_id: String(valorPorId),
  }, corrida);
  return { corridaId, valorCorrida: novoValor, valorPorId };
}

function corridaLalamoveAtendeFiltro(l: Record<string, any>, f: FiltroDashboard): boolean {
  // Rascunho de "Gerar rota" ainda não confirmado não conta em lugar nenhum —
  // só o "Salvar rota" (confirmarRotasLalamove) faz ele virar de verdade.
  if (l.confirmada !== 'SIM') return false;
  // Corrida avulsa é, por definição, Lalamove — filtrar por outro provedor
  // tira todas elas da conta.
  if (f.provedor && f.provedor !== 'TODOS' && f.provedor !== PROVEDOR.LALAMOVE) return false;
  // As corridas importadas do histórico não têm praça (a planilha de origem
  // não tinha essa coluna). Elas ficam de fora de qualquer filtro de praça em
  // vez de serem chutadas pra SP — quem quiser vê-las usa praça "Todas", e o
  // dashboard informa quantas estão nessa situação (avulsasSemPraca).
  if (f.praca && f.praca !== 'TODOS' && l.praca !== f.praca) return false;
  if (f.tipoRota && f.tipoRota !== 'TODOS' && l.tipo_rota !== f.tipoRota) return false;
  if (f.dataInicio && l.data_acionamento < f.dataInicio) return false;
  if (f.dataFim && l.data_acionamento > f.dataFim) return false;
  return true;
}

export async function listarCorridasLalamoveAvulsas(filtros: FiltroDashboard) {
  const linhas = await lerAba(ABAS.LALAMOVE_AVULSO);
  return linhas
    .filter((l) => corridaLalamoveAtendeFiltro(l, filtros))
    .sort((a, b) => (a.data_acionamento < b.data_acionamento ? 1 : -1))
    .map((l) => ({
      corridaId: l.corrida_id, dataAcionamento: l.data_acionamento, solicitante: l.solicitante,
      tipoLogistica: l.tipo_logistica, descricaoOutro: l.descricao_outro, destinatario: l.destinatario,
      modal: l.modal, ids: l.ids, quantidadeId: Number(l.quantidade_id) || 0,
      codigoLogistica: l.codigo_logistica, valorCorrida: Number(l.valor_corrida) || 0,
      valorPorId: Number(l.valor_por_id) || 0, praca: l.praca, tipoRota: l.tipo_rota, origem: l.origem,
    }));
}

/**
 * Peça de cada ID digitado à mão na rota avulsa do Lalamove — usado só pra
 * montar a prévia da descrição (mesmo padrão de gerarDescricaoLalamove no
 * front), pra quem lança avulso poder colar a mesma mensagem pronta que já
 * usa em "Selecionar pontos". ID que não existir (ou de FORNECEDOR sem
 * ordens_internas) fica de fora do resultado, sem erro — a prévia só mostra
 * o que encontrar.
 */
export async function buscarPecasPorId(ids: string[], tipoRota: string): Promise<Record<string, string>> {
  if (!ids.length) return {};
  const resultado: Record<string, string> = {};
  if (tipoRota === 'FORNECEDOR') {
    const devolucoes = await lerAba(ABAS.DEVOLUCOES_FORNECEDOR);
    const porId = indexarPor(devolucoes, 'devolucao_id');
    for (const id of ids) {
      const d = porId.get(id);
      if (d?.ordens_internas) resultado[id] = `Devolução ${d.ordens_internas}`;
    }
    return resultado;
  }
  const itens = await lerPorChaves(ABAS.ITENS, 'item_id', ids);
  const porId = indexarPor(itens, 'item_id');
  for (const id of ids) {
    const item = porId.get(id);
    if (item?.peca) resultado[id] = item.peca;
  }
  return resultado;
}

/**
 * 1 item pela ID exata, com peça e código de fábrica — autofill do motivo
 * "Enviado outro Item" na Quarentena (ModalAvulso): confere o que deveria
 * ter sido coletado sem precisar digitar peça/código à mão.
 */
export async function buscarItemPorId(itemId: string) {
  const id = String(itemId || '').trim();
  if (!id) return null;
  const itens = await lerAba(ABAS.ITENS);
  const item = itens.find((i) => i.item_id === id);
  if (!item) return null;
  return { itemId: item.item_id, peca: item.peca || '', codigoFabrica: item.codigo_fabrica || '' };
}

// ─────────────────────────────────────────────────────────── quarentena

function diasDesde(dataISO: string): number {
  if (!dataISO) return 1;
  const ms = Date.now() - new Date(dataISO).getTime();
  return Math.max(1, Math.floor(ms / 86_400_000) + 1);
}

function severidade(dias: number): 'OK' | 'ATENCAO' | 'PRIORIDADE' {
  if (dias <= 1) return 'OK';
  if (dias === 2) return 'ATENCAO';
  return 'PRIORIDADE';
}

const LIMITE_DIAS_TIMEOUT = 15;

/**
 * Regra pura do card EM_TRATATIVA -> TIME_OUT, separada da escrita pra dar
 * pra testar sem tocar no Sheets. Vale pra qualquer motivo, inclusive "Mais
 * de 2 tentativas de coleta" — só muda o texto da mensagem de encerramento
 * (gerarMensagemEncerramento em TabQuarentena.tsx), não a regra de quando
 * entra em TIME_OUT.
 */
export function precisaTimeout(linha: Record<string, any>, temRegistroCX: boolean): boolean {
  if (!temRegistroCX) return false;
  return prazoTimeoutVencido(linha);
}

/** Só o critério de tempo (15 dias em tratativa), sem olhar quem registrou. */
function prazoTimeoutVencido(linha: Record<string, any>): boolean {
  if (linha.status !== STATUS_QUARENTENA.EM_TRATATIVA) return false;
  return diasDesde(linha.aceito_em || linha.aberto_em) > LIMITE_DIAS_TIMEOUT;
}

/**
 * Sem scheduler no app (confirmado — tudo aqui é request-time), então a
 * transição EM_TRATATIVA -> TIME_OUT depois de 15 dias é "self-healing no
 * read": toda leitura de `quarentena` passa por aqui antes de virar
 * resposta, e quem se qualifica já sai com o status corrigido — tanto na
 * tela de Quarentena quanto no Dashboard (os dois chamam essa função em vez
 * de ler a aba direto, senão a regra teria que ser duplicada nos dois
 * lugares e podia divergir). Muta e devolve as mesmas linhas em memória pra
 * quem chamou não precisar reler a aba depois de escrever.
 */
async function sincronizarTimeoutsQuarentena(linhas: Linha[]): Promise<Linha[]> {
  const vencidos = linhas.filter(prazoTimeoutVencido);
  if (!vencidos.length) return linhas;

  // Time-out só vale pra card em que a CX já registrou algo: o histórico
  // (quarentena_eventos) guarda o nome de quem escreveu (ou o usuario_id, em
  // alguns fechamentos), então cruza com os usuários de perfil CX.
  const [eventos, usuarios] = await Promise.all([lerAba(ABAS.QUARENTENA_EVENTOS), lerAba(ABAS.USUARIOS)]);
  const autoresCX = new Set<string>();
  for (const u of usuarios) {
    if (u.perfil !== PERFIL.CX) continue;
    if (u.nome) autoresCX.add(u.nome);
    if (u.usuario_id) autoresCX.add(u.usuario_id);
  }
  const cardsComRegistroCX = new Set(
    eventos.filter((e) => autoresCX.has(e.autor)).map((e) => e.quarentena_id));

  const agoraStr = agora();
  for (const l of vencidos) {
    if (!precisaTimeout(l, cardsComRegistroCX.has(l.quarentena_id))) continue;
    await atualizarLinha(ABAS.QUARENTENA, l.__linha,
      { status: STATUS_QUARENTENA.TIME_OUT, timeout_em: agoraStr }, l);
    l.status = STATUS_QUARENTENA.TIME_OUT;
    l.timeout_em = agoraStr;
  }
  return linhas;
}

export async function getQuarentenas() {
  // Só os itens/clientes dos cards (busca por chave), não as tabelas inteiras:
  // esta rota é chamada pelo sino de notificações o tempo todo.
  const cardsBrutos = await lerAba(ABAS.QUARENTENA);
  const itens = await lerPorChaves(ABAS.ITENS, 'item_id', cardsBrutos.map((c) => c.item_id));
  const clientes = await lerPorChaves(ABAS.CLIENTES, 'cliente_id', itens.map((i) => i.cliente_id));
  // Devolve TODO card, mesmo o que dono_perfil não é de quem pediu — quem
  // filtra por "é meu card" é o front (ver cardEhMeu em
  // src/utils/quarentenaVistos.ts), porque a busca da tela de Quarentena
  // precisa achar um card mesmo depois dele ter sido enviado pro outro
  // perfil (ver TabQuarentena.tsx). Esconder aqui deixava o card impossível
  // de achar por busca depois de enviado.
  const cards = await sincronizarTimeoutsQuarentena(cardsBrutos);
  const itensPorId = indexarPor(itens, 'item_id');
  const clientesPorId = indexarPor(clientes, 'cliente_id');

  return cards.map((c) => {
    const item = itensPorId.get(c.item_id);
    const cliente = item ? clientesPorId.get(item.cliente_id) : undefined;

    // A data de referência muda com o status: NOVO conta desde a abertura,
    // EM_TRATATIVA desde que foi aceito, TIME_OUT desde que entrou nesse
    // status, FINALIZADO desde que fechou — assim dá pra ver de cara há
    // quanto tempo o card está no estado atual.
    let dataReferencia = c.aberto_em;
    if (c.status === STATUS_QUARENTENA.EM_TRATATIVA) dataReferencia = c.aceito_em || c.aberto_em;
    if (c.status === STATUS_QUARENTENA.TIME_OUT) dataReferencia = c.timeout_em || c.aceito_em || c.aberto_em;
    if (c.status === STATUS_QUARENTENA.COMUNICADO) dataReferencia = c.comunicado_final_em || c.timeout_em || c.aceito_em || c.aberto_em;
    if (c.status === STATUS_QUARENTENA.FINALIZADO) dataReferencia = c.finalizado_em || c.aceito_em || c.aberto_em;
    const dias = diasDesde(dataReferencia);

    return {
      quarentenaId: c.quarentena_id, itemId: c.item_id, tipoAbertura: c.tipo_abertura,
      motivoPrincipal: c.motivo_principal, primeiraObservacao: c.primeira_observacao,
      clienteNome: c.cliente_nome || cliente?.nome || '', endereco: c.endereco || item?.endereco_coleta || '',
      status: c.status, abertoEm: c.aberto_em, abertoPor: c.aberto_por,
      aceitoEm: c.aceito_em, aceitoPor: c.aceito_por, finalizadoEm: c.finalizado_em,
      resolucaoTipo: c.resolucao_tipo, timeoutEm: c.timeout_em || '', comunicadoFinalEm: c.comunicado_final_em || '',
      atualizadoEm: c.atualizado_em || c.criado_em || c.aberto_em,
      atualizadoPorPerfil: c.atualizado_por_perfil || '',
      donoPerfil: c.dono_perfil || '',
      // Card ligado a item usa o número gravado em `itens.pedido` no import;
      // card avulso não tem item, então usa o que foi digitado na hora (ver
      // criarCardQuarentena abaixo).
      numeroPedido: c.numero_pedido || item?.pedido || '',
      prioridade: c.prioridade === 'SIM',
      dataReferencia, diasNoStatusAtual: dias,
      severidade: c.status === STATUS_QUARENTENA.FINALIZADO ? null : severidade(dias),
      // Informativo — não entra na severidade nem no dataReferencia acima:
      // cards retroativos (item parado há semanas/meses, aberto no sistema
      // só hoje) precisam mostrar desde quando o problema existe de verdade,
      // sem mexer no cálculo de "dias no status atual" já usado no dashboard.
      identificadoEm: c.identificado_em || '',
      diasDesdeIdentificacao: c.identificado_em ? diasDesde(c.identificado_em) : null,
    };
  });
}

export async function criarCardQuarentena(
  args: { itemId?: string; tipoAbertura: string; motivoPrincipal: string; primeiraObservacao: string;
    clienteNome?: string; endereco?: string; identificadoEm?: string; numeroPedido?: string;
    enviarDiretoCX?: boolean },
  usuarioId: string,
) {
  if (!args.motivoPrincipal || !args.primeiraObservacao) {
    throw new Error('Motivo e primeira observação são obrigatórios.');
  }
  if (args.identificadoEm && args.identificadoEm > agora().slice(0, 10)) {
    throw new Error('Data de identificação não pode ser no futuro.');
  }
  // 1 leitura só, reaproveitada pro dedup (abaixo) E pro próximo ID — pedir
  // isso em 2 chamadas (dedup aqui + proximoId logo depois) lia a mesma aba
  // 2x seguidas à toa, e cada leitura extra conta contra a cota de "read
  // requests por minuto" do Sheets (compartilhada entre todo mundo usando o
  // sistema ao mesmo tempo, já que é 1 Service Account só).
  const quarentenaAtual = await lerAba(ABAS.QUARENTENA, { semCache: true });

  // Mesmo item não pode ter 2 cards de quarentena abertos ao mesmo tempo —
  // sem item (ex: card avulso sem ID, ou validação de estoque com item já
  // movido) não dá pra checar, segue igual antes. "Aberto" é qualquer status
  // que não seja FINALIZADO (NOVO/EM_TRATATIVA/TIME_OUT contam).
  if (args.itemId) {
    const jaAberto = quarentenaAtual.find((c) => c.item_id === args.itemId && c.status !== STATUS_QUARENTENA.FINALIZADO);
    if (jaAberto) {
      throw new Error(`O item ${args.itemId} já tem o card ${jaAberto.quarentena_id} aberto na quarentena — finalize antes de abrir outro.`);
    }
  }
  // Atalho do Admin pra caso urgente: nasce direto em EM_TRATATIVA, já com
  // dono_perfil = CX (some da tela do Admin, aparece na do CX, mesma regra
  // de "enviar" — ver adicionarEventoQuarentena) e marcado como prioridade.
  // Quem garante que só ADMIN chega aqui com enviarDiretoCX=true é a rota
  // (ver POST /api/quarentena em server.ts) — aqui dentro é só o efeito.
  const direto = Boolean(args.enviarDiretoCX);
  const [id] = calcularProximoId(quarentenaAtual, PREFIXOS[ABAS.QUARENTENA], 1);
  await anexar(ABAS.QUARENTENA, [{
    quarentena_id: id, item_id: args.itemId || '', tipo_abertura: args.tipoAbertura,
    motivo_principal: args.motivoPrincipal, primeira_observacao: args.primeiraObservacao,
    cliente_nome: args.clienteNome || '', endereco: args.endereco || '',
    status: direto ? STATUS_QUARENTENA.EM_TRATATIVA : STATUS_QUARENTENA.NOVO,
    aberto_em: agora(), aberto_por: usuarioId,
    aceito_em: direto ? agora() : '', aceito_por: direto ? usuarioId : '',
    finalizado_em: '', resolucao_tipo: '',
    criado_em: agora(), atualizado_em: agora(), identificado_em: args.identificadoEm || '',
    numero_pedido: args.numeroPedido || '', dono_perfil: direto ? PERFIL.CX : '',
    prioridade: direto ? 'SIM' : '',
  }]);

  if (args.itemId) {
    const itens = await lerAba(ABAS.ITENS, { semCache: true });
    const item = itens.find((i) => i.item_id === args.itemId);
    if (item) {
      await atualizarLinha(ABAS.ITENS, item.__linha,
        { status_item: STATUS_ITEM.QUARENTENA, atualizado_em: agora(), atualizado_por: usuarioId }, item);
    }
  }
  return { quarentenaId: id };
}

export async function aceitarCardQuarentena(quarentenaId: string, usuarioId: string, perfilUsuario?: string) {
  const cards = await lerAba(ABAS.QUARENTENA, { semCache: true });
  const card = cards.find((c) => c.quarentena_id === quarentenaId);
  if (!card) throw new Error('Card não encontrado.');
  if (card.status !== STATUS_QUARENTENA.NOVO) throw new Error('Só é possível aceitar um card em NOVO.');
  // Quem aceita já vira o dono do card (ver podeVerCardQuarentena) — some da
  // tela do outro perfil até ser enviado de propósito. dono_perfil só pode
  // valer 'ADMIN'/'CX'/'' por construção — gravar o perfil literal de quem
  // aceitou (ex: um 3º perfil como ESTOQUE) quebraria a comparação por
  // igualdade estrita no frontend (cardEhMeu), fazendo o card desaparecer da
  // fila de quem devia vê-lo. Normaliza pro mesmo par: só CX fica do lado CX,
  // qualquer outro perfil (Admin ou Estoque) fica do lado ADMIN.
  await atualizarLinha(ABAS.QUARENTENA, card.__linha, {
    status: STATUS_QUARENTENA.EM_TRATATIVA, aceito_em: agora(), aceito_por: usuarioId,
    atualizado_em: agora(),
    dono_perfil: perfilUsuario ? (perfilUsuario === PERFIL.CX ? PERFIL.CX : PERFIL.ADMIN) : '',
  }, card);
}

export async function adicionarEventoQuarentena(
  quarentenaId: string, texto: string, autor: string, perfilAutor?: string, enviarParaOutroPerfil?: boolean,
) {
  if (!texto?.trim()) throw new Error('Descreva a observação.');
  const [id] = await proximoId(ABAS.QUARENTENA_EVENTOS);
  await anexar(ABAS.QUARENTENA_EVENTOS, [{
    evento_id: id, quarentena_id: quarentenaId, autor, texto: texto.trim(), criado_em: agora(),
  }]);

  // Bate atualizado_em (e o perfil de quem registrou) do card pai: é o que faz
  // ele subir pro topo da coluna "Em tratativa" e notificar o OUTRO perfil —
  // CX registrou avisa ADMIN, ADMIN registrou avisa CX (ver
  // selecionarNotificacoes em Notificacoes.tsx e temAtualizacaoNova). Sem
  // isso, registrar uma observação não deixava rastro nenhum fora do
  // histórico do próprio card.
  //
  // "Enviar" (em vez de só registrar) também troca dono_perfil pro outro
  // perfil — é o que faz o card sumir da tela de quem mandou e aparecer na
  // de quem recebeu (ver podeVerCardQuarentena). Só ADMIN e CX têm permissão
  // de quarentena, então "o outro" nunca é ambíguo. Registrar sem enviar
  // nunca mexe em dono_perfil: o card continua exatamente com quem já era o
  // dono.
  const cards = await lerAba(ABAS.QUARENTENA, { semCache: true });
  const card = cards.find((c) => c.quarentena_id === quarentenaId);
  if (card) {
    const campos: Record<string, any> = { atualizado_em: agora(), atualizado_por_perfil: perfilAutor || '' };
    if (enviarParaOutroPerfil && perfilAutor) {
      // Só CX manda pro Admin; qualquer outro perfil (Admin ou Estoque) manda
      // pro CX — o par continua sendo só CX↔ADMIN mesmo com um 3º perfil.
      campos.dono_perfil = perfilAutor === PERFIL.CX ? PERFIL.ADMIN : PERFIL.CX;
    }
    await atualizarLinha(ABAS.QUARENTENA, card.__linha, campos, card);
  }
}

export async function getEventosQuarentena(quarentenaId: string) {
  const eventos = await lerAba(ABAS.QUARENTENA_EVENTOS);
  return eventos.filter((e) => e.quarentena_id === quarentenaId)
    .sort((a, b) => (a.criado_em < b.criado_em ? -1 : 1));
}

export async function finalizarCardQuarentena(
  quarentenaId: string, resolucaoTipo: 'RESOLVIDO' | 'REACIONAR' | 'ESTOQUE_GENERICO', textoFinal: string, usuarioId: string,
) {
  const cards = await lerAba(ABAS.QUARENTENA, { semCache: true });
  const card = cards.find((c) => c.quarentena_id === quarentenaId);
  if (!card) throw new Error('Card não encontrado.');
  if (card.status === STATUS_QUARENTENA.FINALIZADO) throw new Error('Esse card já está finalizado.');

  if (textoFinal?.trim()) await adicionarEventoQuarentena(quarentenaId, textoFinal, usuarioId);

  await atualizarLinha(ABAS.QUARENTENA, card.__linha, {
    status: STATUS_QUARENTENA.FINALIZADO, resolucao_tipo: resolucaoTipo,
    finalizado_em: agora(), atualizado_em: agora(),
  }, card);

  if (!card.item_id) return { quarentenaId };
  const itens = await lerAba(ABAS.ITENS, { semCache: true });
  const item = itens.find((i) => i.item_id === card.item_id);
  if (!item) return { quarentenaId };

  if (resolucaoTipo !== RESOLUCAO_QUARENTENA.REACIONAR) {
    await atualizarLinha(ABAS.ITENS, item.__linha,
      { status_item: STATUS_ITEM.BAIXADO, atualizado_em: agora(), atualizado_por: usuarioId }, item);
    return { quarentenaId };
  }

  // REACIONAR não volta mais pra PENDENTE genérico — pendente entra na rota
  // do provedor padrão sem ninguém decidir de novo, e um item que já deu
  // problema uma vez (endereço não localizado, mais de 2 tentativas...)
  // merece acionamento deliberado, não a esteira normal. Vira Lembrete
  // Lalamove, mesmo caminho de "Acionar como Lalamove" na Auditoria.
  const lembreteId = await abrirLembreteParaItem(
    item, ORIGEM_LEMBRETE.QUARENTENA,
    `Reacionado da Quarentena ${quarentenaId} — ${card.motivo_principal || 'sem motivo'}.`, usuarioId);
  await atualizarLinha(ABAS.ITENS, item.__linha,
    { status_item: STATUS_ITEM.LEMBRETE_LALAMOVE, atualizado_em: agora(), atualizado_por: usuarioId }, item);
  return { quarentenaId, lembreteId };
}

/**
 * Marca um card TIME_OUT como comunicado: a CX já copiou e mandou a
 * mensagem padrão de encerramento por falta de retorno (o texto em si é
 * montado no front, TabQuarentena.tsx — aqui só grava o desfecho). Não
 * finaliza na hora — vai pra COMUNICADO, uma coluna só de Admin, esperando
 * alguém cancelar a devolução no pedido antes de fechar de vez (ver
 * cancelarDevolucaoComunicada). Diferente de finalizarCardQuarentena: não
 * aceita texto livre (mensagem já é fixa) e só parte de TIME_OUT, nunca
 * direto de EM_TRATATIVA — só faz sentido depois do prazo de 15 dias já
 * ter estourado.
 */
export async function comunicarClienteQuarentena(
  quarentenaId: string, dataComunicacao: string, usuarioId: string,
) {
  if (!dataComunicacao) throw new Error('Informe a data da comunicação final.');
  if (dataComunicacao > agora().slice(0, 10)) throw new Error('Data da comunicação não pode ser no futuro.');

  const cards = await lerAba(ABAS.QUARENTENA, { semCache: true });
  const card = cards.find((c) => c.quarentena_id === quarentenaId);
  if (!card) throw new Error('Card não encontrado.');
  if (card.status !== STATUS_QUARENTENA.TIME_OUT) {
    throw new Error('Só é possível registrar "Cliente Comunicado" num card em Time-out.');
  }

  await adicionarEventoQuarentena(
    quarentenaId, 'Cliente comunicado sobre o encerramento da tratativa por falta de retorno dentro do prazo.',
    usuarioId);

  await atualizarLinha(ABAS.QUARENTENA, card.__linha, {
    status: STATUS_QUARENTENA.COMUNICADO, comunicado_final_em: dataComunicacao, atualizado_em: agora(),
  }, card);

  return { quarentenaId };
}

/**
 * Fecha de vez um card COMUNICADO depois do Admin cancelar a devolução no
 * pedido (ação de fora do sistema — aqui só registra que já foi feito).
 * Só então grava resolucao_tipo CLIENTE_COMUNICADO e finalizado_em, igual o
 * fluxo antigo fazia de uma vez só.
 */
export async function cancelarDevolucaoComunicada(quarentenaId: string, usuarioId: string) {
  const cards = await lerAba(ABAS.QUARENTENA, { semCache: true });
  const card = cards.find((c) => c.quarentena_id === quarentenaId);
  if (!card) throw new Error('Card não encontrado.');
  if (card.status !== STATUS_QUARENTENA.COMUNICADO) {
    throw new Error('Só é possível cancelar a devolução de um card em Comunicado.');
  }

  await adicionarEventoQuarentena(quarentenaId, 'Devolução cancelada no sistema de pedidos.', usuarioId);

  await atualizarLinha(ABAS.QUARENTENA, card.__linha, {
    status: STATUS_QUARENTENA.FINALIZADO, resolucao_tipo: RESOLUCAO_QUARENTENA.CLIENTE_COMUNICADO,
    finalizado_em: agora(), atualizado_em: agora(),
  }, card);

  return { quarentenaId };
}

/**
 * Apaga o card de vez — diferente de "finalizar", que sempre deixa um
 * registro em FINALIZADO. Só ADMIN, pra card criado por engano/duplicado/de
 * teste. Item vinculado que ainda estiver em QUARENTENA por causa desse card
 * volta pra PENDENTE (mesmo destino do "Reacionar") — senão fica travado sem
 * card nenhum pra reagir. Card já FINALIZADO não mexe no item: ele já saiu
 * de QUARENTENA há muito, e reverter agora seria efeito colateral de uma
 * limpeza de histórico, não da decisão que já foi tomada.
 */
export async function excluirCardQuarentena(quarentenaId: string, usuarioId: string) {
  const cards = await lerAba(ABAS.QUARENTENA, { semCache: true });
  const card = cards.find((c) => c.quarentena_id === quarentenaId);
  if (!card) throw new Error('Card não encontrado.');

  if (card.item_id) {
    const itens = await lerAba(ABAS.ITENS, { semCache: true });
    const item = itens.find((i) => i.item_id === card.item_id);
    if (item && item.status_item === STATUS_ITEM.QUARENTENA) {
      await atualizarLinha(ABAS.ITENS, item.__linha,
        { status_item: STATUS_ITEM.PENDENTE, atualizado_em: agora(), atualizado_por: usuarioId }, item);
    }
  }

  // Maior linha primeiro: excluir uma linha desloca o índice das que vêm
  // depois dela na mesma aba, então de trás pra frente cada índice ainda
  // pendente continua válido.
  const eventos = (await lerAba(ABAS.QUARENTENA_EVENTOS, { semCache: true }))
    .filter((e) => e.quarentena_id === quarentenaId)
    .sort((a, b) => b.__linha - a.__linha);
  for (const evento of eventos) await excluirLinha(ABAS.QUARENTENA_EVENTOS, evento.__linha);

  await excluirLinha(ABAS.QUARENTENA, card.__linha);
  return { quarentenaId };
}

// ─────────────────────────────────────────────────────────── estoque genérico (setor "Genéricos" da Quarentena)

/**
 * Histórico LOCAL de `estoque_generico` (ver schema.ts pro porquê a aba
 * existe separada da planilha de estoque EXTERNA) — mais recente primeiro.
 */
export async function listarGenericos() {
  const [linhas, usuarios] = await lerAbas([ABAS.ESTOQUE_GENERICO, ABAS.USUARIOS]);
  const usuariosPorId = indexarPor(usuarios, 'usuario_id');
  const nomeDe = (usuarioId: string) => usuariosPorId.get(usuarioId)?.nome || usuarioId || '';
  return linhas
    .map((l) => ({
      genericoId: l.generico_id,
      origem: l.origem,
      quarentenaId: l.quarentena_id || '',
      itemId: l.item_id || '',
      idStock: l.id_stock || '',
      descricao: l.descricao || '',
      codigo: l.codigo || '',
      marca: l.marca || '',
      quantOriginal: l.quant_original || '',
      novaQtd: l.nova_qtd || '',
      quantEstoque: l.quant_estoque || '',
      cliente: l.cliente || '',
      fornecedor: l.fornecedor || '',
      novoFornecedorFilial: l.novo_fornecedor_filial || '',
      precoUnitCompra: l.preco_unit_compra || '',
      precoTotalCompra: l.preco_total_compra || '',
      dataCompra: l.data_compra || '',
      dataIncidencia: l.data_incidencia || '',
      responsavelAbertura: l.responsavel_abertura || '',
      recebedor: l.recebedor || '',
      dataRecebimento: l.data_recebimento || '',
      observacoes: l.observacoes || '',
      embalagem: l.embalagem || '',
      condicaoPeca: l.condicao_peca || '',
      statusEnvio: l.status_envio || '',
      erroEnvio: l.erro_envio || '',
      tentativasEnvio: Number(l.tentativas_envio) || 0,
      ultimaTentativaEm: l.ultima_tentativa_em || '',
      enviadoEm: l.enviado_em || '',
      faixaExterna: l.faixa_externa || '',
      criadoPor: l.criado_por || '',
      criadoPorNome: nomeDe(l.criado_por),
      criadoEm: l.criado_em || '',
    }))
    .sort((a, b) => (a.criadoEm < b.criadoEm ? 1 : -1));
}

/**
 * Marca gravada em `erro_envio` quando o append anterior saiu desalinhado na
 * planilha externa (ver PREFIXO_ERRO_ALINHAMENTO/anexarLinhaEstoque em
 * estoqueExterno.ts): a linha PODE já ter sido gravada, só na posição
 * errada — a reconciliação por id_stock (ver enviarGenerico) não acha essa
 * linha (ela não está na coluna esperada), então reenviar automaticamente
 * duplicaria a linha errada. `reenviarGenerico` recusa quando vê essa marca
 * (pede conferência manual primeiro); `enviarGenerico` também se protege
 * direto (a retomada de `criarGenericoDeQuarentena` chama `enviarGenerico`
 * sem passar por `reenviarGenerico`).
 */
const MARCA_CONFERENCIA_MANUAL = 'CONFERÊNCIA MANUAL NECESSÁRIA: ';

/**
 * Texto de orientação quando o envio pra planilha externa falha, variando
 * por origem: o perfil LOGISTICA só tem a permissão `mecanilog` (ver
 * PERMISSOES em schema.ts) — não `quarentena` —, então não vê a tela
 * "Genéricos" nem pode chamar `/api/genericos/:id/reenviar`. Pra essa
 * origem a orientação pede pra OUTRA pessoa (Admin/Estoque) reenviar, nunca
 * instrui a própria pessoa LOGISTICA a ir numa tela que ela não alcança.
 */
function orientacaoFalhaEnvioGenerico(origem: string): string {
  return origem === ORIGEM_GENERICO.LOGISTICA
    ? 'fale com o Admin ou Estoque pra reenviar no setor Genéricos'
    : 'use "Reenviar" no setor Genéricos';
}

/**
 * Cria 1 lançamento local de estoque genérico e já tenta enviar pra planilha
 * externa. O registro local é o que resolve o caso (card de quarentena
 * finalizado, recebimento da logística registrado, lançamento avulso feito)
 * — se a escrita AQUI (aba `estoque_generico`, do próprio PIT-M) falhar,
 * propaga o erro normalmente (SheetsIndisponivel): nada foi criado, sem
 * fingir sucesso. Já com o registro local gravado, o envio externo
 * (`enviarGenerico`) pode falhar sem desfazer nada — só fica `ERRO`,
 * esperando "Reenviar".
 *
 * A geração do `generico_id` + o `anexar` local andam dentro do MESMO mutex
 * (`comFila`, de estoqueExterno.ts) usado pela reserva/append externo —
 * serializar tudo numa fila só evita 2 criações concorrentes colidindo no
 * mesmo `generico_id` (efeito pior aqui do que noutras abas: enviarGenerico/
 * reenviarGenerico fazem `find` por esse id e sempre acham a 1ª linha igual).
 */
export async function criarGenerico(
  origem: 'QUARENTENA' | 'LOGISTICA' | 'AVULSO',
  dadosBrutos: Record<string, any>,
  usuarioId: string,
  vinculo?: { quarentenaId?: string; itemId?: string; abertoEmCard?: string },
): Promise<{ genericoId: string; envio: { ok: boolean; idStock?: string; erro?: string }; aviso?: string }> {
  const usuarios = await lerAba(ABAS.USUARIOS);
  const nomeUsuario = usuarios.find((u) => u.usuario_id === usuarioId)?.nome || usuarioId;

  const normalizado = normalizarGenerico(dadosBrutos, {
    origem, nomeUsuario, hoje: hojeISO(), abertoEmCard: vinculo?.abertoEmCard,
  });

  const genericoId = await comFila(async () => {
    const [id] = await proximoId(ABAS.ESTOQUE_GENERICO);
    await anexar(ABAS.ESTOQUE_GENERICO, [{
      generico_id: id, origem, quarentena_id: vinculo?.quarentenaId || '', item_id: vinculo?.itemId || '',
      id_stock: '',
      ...normalizado,
      preco_unit_compra: formatarReaisBR(normalizado.preco_unit_compra),
      preco_total_compra: formatarReaisBR(normalizado.preco_total_compra),
      status_envio: STATUS_ENVIO_GENERICO.PENDENTE, erro_envio: '', tentativas_envio: 0, ultima_tentativa_em: '',
      enviado_em: '', faixa_externa: '',
      criado_por: usuarioId, criado_em: agora(), atualizado_em: agora(),
    }]);
    return id;
  });

  const envio = await enviarGenerico(genericoId, usuarioId);
  const aviso = envio.ok
    ? undefined
    : `Lançamento registrado, mas o envio pra planilha externa falhou — ${orientacaoFalhaEnvioGenerico(origem)}.`;
  return { genericoId, envio, aviso };
}

/**
 * Envia (ou reenvia) 1 lançamento local pra planilha de estoque EXTERNA.
 * Nunca rejeita pro caller sem antes ter gravado o estado final (ENVIADO ou
 * ERRO) localmente — quem chama sempre recebe `{ ok, idStock?, erro? }`,
 * nunca uma exception que faria o `rota()` devolver 500 escondendo que o
 * registro local já existe. A ÚNICA exceção é a gravação da RESERVA de
 * id_stock (ver dentro): se ela falhar, devolve `ok:false` sem ter gravado
 * nada — nesse caso o append nunca foi tentado, não há nada a reconciliar.
 *
 * TUDO que depende do estado ATUAL do registro (short-circuit se já
 * ENVIADO, reconciliação por id_stock antigo, cálculo de
 * `reservasLocaisPendentes`, reserva de novo id_stock, gravação local da
 * reserva e o append externo) mora DENTRO do mesmo `comFila` (mutex),
 * relendo `estoque_generico` com `semCache: true` assim que a vez desta
 * chamada chega na fila — nunca usando um `registro`/`linhas` capturado
 * ANTES de entrar nela, porque entre o momento da chamada e a vez dela na
 * fila outra chamada concorrente pro MESMO genericoId pode ter avançado o
 * estado (2 cliques em "Reenviar", 2 abas, ou "Reenviar" enquanto o envio
 * automático de `criarGenerico` ainda está rodando) — sem isso, as 2
 * passariam pela checagem como se nada estivesse em andamento e duplicariam
 * a linha na planilha externa.
 */
export async function enviarGenerico(
  genericoId: string, usuarioId: string,
): Promise<{ ok: boolean; idStock?: string; erro?: string }> {
  // Só a EXISTÊNCIA do registro não depende de concorrência (um generico_id
  // não aparece do nada) — pode ficar fora da fila.
  const existeAntes = (await lerAba(ABAS.ESTOQUE_GENERICO, { semCache: true }))
    .some((l) => l.generico_id === genericoId);
  if (!existeAntes) return { ok: false, erro: 'Registro de estoque genérico não encontrado.' };

  return comFila(async () => {
    // Relido AQUI DENTRO, na vez desta chamada — nunca reaproveitar leitura
    // de fora da fila (ver comentário da função).
    const linhas = await lerAba(ABAS.ESTOQUE_GENERICO, { semCache: true });
    const registro = linhas.find((l) => l.generico_id === genericoId);
    if (!registro) return { ok: false, erro: 'Registro de estoque genérico não encontrado.' };
    if (registro.status_envio === STATUS_ENVIO_GENERICO.ENVIADO) {
      return { ok: true, idStock: registro.id_stock };
    }
    // Tentativa anterior gravou fora de alinhamento na planilha externa —
    // não tenta de novo sozinho, precisa de conferência manual (ver
    // MARCA_CONFERENCIA_MANUAL acima e reenviarGenerico abaixo).
    if (String(registro.erro_envio || '').startsWith(MARCA_CONFERENCIA_MANUAL)) {
      return {
        ok: false,
        erro: 'Esse lançamento foi gravado fora de alinhamento na planilha externa — precisa de conferência ' +
          'manual do Admin antes de qualquer nova tentativa. Resolva na planilha de estoque antes de tentar de novo.',
      };
    }

    // Já tem id_stock de uma tentativa anterior (reservado, mas sem
    // confirmação de que o append chegou a acontecer — ex: timeout de rede
    // depois do append, antes da resposta voltar). Relê a planilha externa:
    // se achar a mesma linha lá (mesmo id_stock, mesma descrição/cliente), o
    // envio anterior deu certo — só marca ENVIADO, sem anexar de novo. Se não
    // achar (ou achar algo de outra coisa), descarta a reserva antiga e segue.
    if (registro.id_stock) {
      const externas = await lerPlanilhaEstoque({ semCache: true });
      const correspondente = externas.find((e) => e.idStock === registro.id_stock
        && normalizar(e.descricao) === normalizar(registro.descricao)
        && normalizar(e.cliente) === normalizar(registro.cliente));
      if (correspondente) {
        await atualizarLinha(ABAS.ESTOQUE_GENERICO, registro.__linha, {
          status_envio: STATUS_ENVIO_GENERICO.ENVIADO, erro_envio: '', enviado_em: agora(), atualizado_em: agora(),
        }, registro);
        return { ok: true, idStock: registro.id_stock };
      }
    }

    // Outras linhas locais ainda PENDENTE/ERRO que já reservaram um id_stock —
    // entram em `reservasLocaisPendentes` pra proximoIdStockGenerico não dar o
    // mesmo número pra 2 pendentes concorrentes (ver estoqueExterno.ts).
    const reservasLocaisPendentes = linhas
      .filter((l) => l.generico_id !== genericoId && l.id_stock
        && (l.status_envio === STATUS_ENVIO_GENERICO.PENDENTE || l.status_envio === STATUS_ENVIO_GENERICO.ERRO))
      .map((l) => l.id_stock);

    let idStock: string;
    try {
      idStock = await proximoIdStockGenerico(reservasLocaisPendentes);
    } catch (err: any) {
      return { ok: false, erro: err?.message || 'Falha ao calcular o próximo ID STOCK.' };
    }

    const tentativas = String((Number(registro.tentativas_envio) || 0) + 1);
    try {
      await atualizarLinha(ABAS.ESTOQUE_GENERICO, registro.__linha, {
        id_stock: idStock, tentativas_envio: tentativas, ultima_tentativa_em: agora(), atualizado_em: agora(),
      }, registro);
    } catch (err: any) {
      // Gravação da RESERVA falhou ANTES do append — nada foi tentado na
      // planilha externa, não há nada pra reconciliar depois.
      return { ok: false, erro: err?.message || 'Falha ao reservar o próximo ID STOCK localmente.' };
    }
    Object.assign(registro, { id_stock: idStock, tentativas_envio: tentativas, ultima_tentativa_em: agora() });

    let faixaExterna: string;
    try {
      ({ faixaExterna } = await anexarLinhaEstoque({
        id_stock: idStock,
        descricao: registro.descricao, codigo: registro.codigo, marca: registro.marca,
        quant_original: registro.quant_original, nova_qtd: registro.nova_qtd, quant_estoque: registro.quant_estoque,
        cliente: registro.cliente, fornecedor: registro.fornecedor,
        novo_fornecedor_filial: registro.novo_fornecedor_filial,
        preco_unit_compra: formatarReaisBR(registro.preco_unit_compra),
        preco_total_compra: formatarReaisBR(registro.preco_total_compra),
        data_compra: formatarDataExterna(registro.data_compra),
        data_incidencia: formatarDataExterna(registro.data_incidencia),
        responsavel_abertura: registro.responsavel_abertura, recebedor: registro.recebedor,
        data_recebimento: formatarDataExterna(registro.data_recebimento),
        observacoes: registro.observacoes, embalagem: registro.embalagem, condicao_peca: registro.condicao_peca,
      }));
    } catch (err: any) {
      const bruta = err?.message || 'Falha ao enviar pra planilha de estoque externa.';
      let erro: string;
      if (bruta.startsWith(PREFIXO_ERRO_ALINHAMENTO)) {
        erro = `${MARCA_CONFERENCIA_MANUAL}Linha gravada fora de alinhamento na planilha externa — precisa de ` +
          'conferência manual do Admin antes de qualquer nova tentativa. Não use "Reenviar" sem checar a planilha primeiro.';
      } else {
        const semPermissao = /403|permission|forbidden/i.test(bruta);
        erro = semPermissao
          ? 'Service Account sem permissão de Editora na planilha de estoque — promova o acesso no Google Sheets e tente reenviar.'
          : bruta;
      }
      try {
        await atualizarLinha(ABAS.ESTOQUE_GENERICO, registro.__linha, {
          status_envio: STATUS_ENVIO_GENERICO.ERRO, erro_envio: erro, atualizado_em: agora(),
        }, registro);
      } catch {
        // Gravação local do status ERRO falhou — devolve mesmo assim a
        // causa REAL do append: quem chama precisa saber, mesmo que a
        // marcação local não tenha persistido.
      }
      return { ok: false, idStock, erro };
    }

    try {
      await atualizarLinha(ABAS.ESTOQUE_GENERICO, registro.__linha, {
        status_envio: STATUS_ENVIO_GENERICO.ENVIADO, erro_envio: '', enviado_em: agora(),
        faixa_externa: faixaExterna, atualizado_em: agora(),
      }, registro);
    } catch {
      // O append externo já foi confirmado — não rejeita por uma falha de
      // gravação LOCAL do status; a reconciliação por id_stock (acima)
      // corrige isso sozinha na próxima vez que alguém chamar
      // enviarGenerico/reenviarGenerico pra esse registro.
    }
    return { ok: true, idStock };
  });
}

/**
 * Fecha um card de Quarentena mandando o item pro estoque genérico — só a
 * partir de TIME_OUT. Quando já existe um `estoque_generico` vinculado a
 * esse `quarentena_id`:
 * - card já FINALIZADO -> recusa (já terminou de verdade; é duplicata de
 *   clique, não tem o que retomar).
 * - card ainda TIME_OUT -> RETOMA em vez de travar pra sempre (ex.: uma
 *   tentativa anterior criou o `estoque_generico` mas caiu antes de
 *   finalizar o card — SheetsIndisponivel no meio do caminho): garante o
 *   envio do lançamento já existente e finaliza o card normalmente.
 * - nenhum dos dois -> mantém o erro de sempre ("só em Time-out").
 * O registro local resolve o card mesmo que o envio externo falhe: a falha
 * de um sistema de terceiro não pode travar a resolução da quarentena —
 * existe "Reenviar" (`reenviarGenerico`) pra depois.
 */
export async function criarGenericoDeQuarentena(
  quarentenaId: string, dadosBrutos: Record<string, any>, usuarioId: string,
) {
  const cards = await lerAba(ABAS.QUARENTENA, { semCache: true });
  const card = cards.find((c) => c.quarentena_id === quarentenaId);
  if (!card) throw new Error('Card não encontrado.');

  const existentes = await lerAba(ABAS.ESTOQUE_GENERICO, { semCache: true });
  const jaExiste = existentes.find((e) => e.quarentena_id === quarentenaId);

  if (jaExiste) {
    if (card.status === STATUS_QUARENTENA.FINALIZADO) {
      throw new Error(`O card ${quarentenaId} já gerou o lançamento ${jaExiste.generico_id} no estoque genérico.`);
    }
    if (card.status !== STATUS_QUARENTENA.TIME_OUT) {
      throw new Error('Só é possível enviar pro estoque genérico um card em Time-out.');
    }

    const envio = jaExiste.status_envio === STATUS_ENVIO_GENERICO.ENVIADO
      ? { ok: true, idStock: jaExiste.id_stock }
      : await enviarGenerico(jaExiste.generico_id, usuarioId);

    const textoRetomada = envio.ok
      ? `Retomado: enviado pro estoque genérico (${jaExiste.generico_id}, ID STOCK ${envio.idStock}).`
      : `Retomado: o lançamento ${jaExiste.generico_id} já existia no estoque genérico, mas o envio pra planilha ` +
        `externa falhou: ${envio.erro} — ${orientacaoFalhaEnvioGenerico(ORIGEM_GENERICO.QUARENTENA)}.`;

    const quarentena = await finalizarCardQuarentena(
      quarentenaId, RESOLUCAO_QUARENTENA.ESTOQUE_GENERICO, textoRetomada, usuarioId,
    );
    return { genericoId: jaExiste.generico_id, envio, quarentena };
  }

  if (card.status !== STATUS_QUARENTENA.TIME_OUT) {
    throw new Error('Só é possível enviar pro estoque genérico um card em Time-out.');
  }

  const resultado = await criarGenerico(
    ORIGEM_GENERICO.QUARENTENA, dadosBrutos, usuarioId,
    { quarentenaId, itemId: card.item_id || undefined, abertoEmCard: card.aberto_em },
  );

  const textoEvento = resultado.envio.ok
    ? `Enviado pro estoque genérico (${resultado.genericoId}, ID STOCK ${resultado.envio.idStock}).`
    : `Lançado no estoque genérico (${resultado.genericoId}), mas o envio pra planilha externa falhou: ` +
      `${resultado.envio.erro} — ${orientacaoFalhaEnvioGenerico(ORIGEM_GENERICO.QUARENTENA)}.`;

  const quarentena = await finalizarCardQuarentena(
    quarentenaId, RESOLUCAO_QUARENTENA.ESTOQUE_GENERICO, textoEvento, usuarioId,
  );

  return { ...resultado, quarentena };
}

/**
 * Reenvia um lançamento PENDENTE/ERRO — recusa se já estiver ENVIADO (nada a
 * fazer) ou se o erro guardado tiver a marca de desalinhamento (ver
 * MARCA_CONFERENCIA_MANUAL acima): nesse caso a linha pode já estar gravada
 * fora de posição na planilha externa, e reenviar sem checar manualmente
 * primeiro duplicaria a linha errada.
 */
export async function reenviarGenerico(genericoId: string, usuarioId: string) {
  const linhas = await lerAba(ABAS.ESTOQUE_GENERICO, { semCache: true });
  const registro = linhas.find((l) => l.generico_id === genericoId);
  if (!registro) throw new Error('Registro de estoque genérico não encontrado.');
  if (registro.status_envio !== STATUS_ENVIO_GENERICO.PENDENTE && registro.status_envio !== STATUS_ENVIO_GENERICO.ERRO) {
    throw new Error('Esse lançamento já foi enviado — reenviar só é possível em Pendente ou Erro.');
  }
  if (String(registro.erro_envio || '').startsWith(MARCA_CONFERENCIA_MANUAL)) {
    throw new Error(
      'Esse lançamento foi gravado fora de alinhamento na planilha externa — precisa de conferência manual do ' +
      'Admin antes de qualquer nova tentativa. Resolva na planilha de estoque antes de usar "Reenviar" de novo.',
    );
  }
  return enviarGenerico(genericoId, usuarioId);
}

// ─────────────────────────────────────────────────────────── quarentena de fornecedor

/**
 * Fluxo separado da quarentena de cliente acima (ver comentário de
 * ABAS.QUARENTENA_FORNECEDOR em schema.ts): item que voltou pro estoque
 * porque o fornecedor recusou a devolução. Devolve TODO card — quem só pode
 * ver os que são seus é o chamador (rota `/minhas` em server.ts filtra por
 * atribuido_para; a tela de gestão do Admin usa a lista inteira).
 */
export async function getQuarentenasFornecedor() {
  const [cards, usuarios] = await Promise.all([
    lerAba(ABAS.QUARENTENA_FORNECEDOR), lerAba(ABAS.USUARIOS),
  ]);
  // Busca por chave (não a tabela inteira) — chamada pelo sino o tempo todo.
  const itens = await lerPorChaves(ABAS.ITENS, 'item_id', cards.map((c) => c.item_id));
  const clientes = await lerPorChaves(ABAS.CLIENTES, 'cliente_id', itens.map((i) => i.cliente_id));
  const itensPorId = indexarPor(itens, 'item_id');
  const clientesPorId = indexarPor(clientes, 'cliente_id');
  const usuariosPorId = indexarPor(usuarios, 'usuario_id');
  const nomeDe = (usuarioId: string) => usuariosPorId.get(usuarioId)?.nome || usuarioId || '';

  return cards.map((c) => {
    const item = itensPorId.get(c.item_id);
    const cliente = item ? clientesPorId.get(item.cliente_id) : undefined;
    return {
      quarentenaFornecedorId: c.quarentena_fornecedor_id, itemId: c.item_id || '',
      numeroNota: c.numero_nota || '', observacao: c.observacao,
      clienteNome: cliente?.nome || '', status: c.status,
      atribuidoPara: c.atribuido_para, atribuidoParaNome: nomeDe(c.atribuido_para),
      abertoEm: c.aberto_em, abertoPor: c.aberto_por, abertoPorNome: nomeDe(c.aberto_por),
      finalizadoEm: c.finalizado_em || '', finalizadoPor: c.finalizado_por || '',
      finalizadoPorNome: c.finalizado_por ? nomeDe(c.finalizado_por) : '',
      resolucaoObservacao: c.resolucao_observacao || '',
      diasAberto: diasDesde(c.aberto_em),
    };
  });
}

export async function criarCardQuarentenaFornecedor(
  args: { itemId?: string; numeroNota?: string; observacao: string; atribuidoPara: string },
  usuarioId: string,
) {
  if (!args.observacao?.trim()) throw new Error('Descreva a observação.');
  if (!args.atribuidoPara?.trim()) throw new Error('Escolha pra quem transferir o card.');
  // Mesma regra de criarCardQuarentena (cliente): item com card de fornecedor
  // ainda NOVO não pode abrir outro — finaliza o que já existe primeiro.
  if (args.itemId) {
    const existentes = await lerAba(ABAS.QUARENTENA_FORNECEDOR, { semCache: true });
    const jaAberto = existentes.find((c) => c.item_id === args.itemId && c.status !== STATUS_QUARENTENA_FORNECEDOR.FINALIZADO);
    if (jaAberto) {
      throw new Error(`O item ${args.itemId} já tem o card ${jaAberto.quarentena_fornecedor_id} aberto na quarentena de fornecedor — finalize antes de abrir outro.`);
    }
  }
  const [id] = await proximoId(ABAS.QUARENTENA_FORNECEDOR);
  await anexar(ABAS.QUARENTENA_FORNECEDOR, [{
    quarentena_fornecedor_id: id, item_id: args.itemId || '', numero_nota: args.numeroNota || '',
    observacao: args.observacao.trim(), status: STATUS_QUARENTENA_FORNECEDOR.NOVO,
    atribuido_para: args.atribuidoPara, aberto_em: agora(), aberto_por: usuarioId,
    finalizado_em: '', finalizado_por: '', resolucao_observacao: '',
    criado_em: agora(), atualizado_em: agora(),
  }]);
  return { quarentenaFornecedorId: id };
}

/** Só quem o card foi atribuído pode finalizar — nem o Admin que criou tem esse atalho. */
export async function finalizarCardQuarentenaFornecedor(
  quarentenaFornecedorId: string, observacao: string, usuarioId: string,
) {
  if (!observacao?.trim()) throw new Error('Descreva como foi resolvido.');
  const cards = await lerAba(ABAS.QUARENTENA_FORNECEDOR, { semCache: true });
  const card = cards.find((c) => c.quarentena_fornecedor_id === quarentenaFornecedorId);
  if (!card) throw new Error('Card não encontrado.');
  if (card.atribuido_para !== usuarioId) throw new Error('Esse card não está atribuído a você.');
  if (card.status !== STATUS_QUARENTENA_FORNECEDOR.NOVO) throw new Error('Esse card já foi finalizado.');
  await atualizarLinha(ABAS.QUARENTENA_FORNECEDOR, card.__linha, {
    status: STATUS_QUARENTENA_FORNECEDOR.FINALIZADO, finalizado_em: agora(), finalizado_por: usuarioId,
    resolucao_observacao: observacao.trim(), atualizado_em: agora(),
  }, card);
}

/**
 * Reatribui um card NOVO pra outro usuário, direto da tela — mesma regra do
 * script scripts/transferir-quarentena-fornecedor.ts (só card ainda NOVO;
 * FINALIZADO já foi resolvido por quem era responsável, reatribuir não
 * cabe mais).
 */
export async function reatribuirCardQuarentenaFornecedor(quarentenaFornecedorId: string, novoAtribuidoPara: string) {
  if (!novoAtribuidoPara?.trim()) throw new Error('Escolha pra quem transferir o card.');
  const cards = await lerAba(ABAS.QUARENTENA_FORNECEDOR, { semCache: true });
  const card = cards.find((c) => c.quarentena_fornecedor_id === quarentenaFornecedorId);
  if (!card) throw new Error('Card não encontrado.');
  if (card.status !== STATUS_QUARENTENA_FORNECEDOR.NOVO) throw new Error('Esse card já foi finalizado.');
  await atualizarLinha(ABAS.QUARENTENA_FORNECEDOR, card.__linha,
    { atribuido_para: novoAtribuidoPara, atualizado_em: agora() }, card);
}

/**
 * Apaga o card de vez — mesmo espírito de excluirCardQuarentena (cliente),
 * mas sem item pra reverter: criarCardQuarentenaFornecedor nunca muda
 * status_item do item vinculado, então não há nada a devolver pra PENDENTE
 * aqui. Só Admin (ver permissão na rota em server.ts).
 */
export async function excluirCardQuarentenaFornecedor(quarentenaFornecedorId: string) {
  const cards = await lerAba(ABAS.QUARENTENA_FORNECEDOR, { semCache: true });
  const card = cards.find((c) => c.quarentena_fornecedor_id === quarentenaFornecedorId);
  if (!card) throw new Error('Card não encontrado.');
  await excluirLinha(ABAS.QUARENTENA_FORNECEDOR, card.__linha);
  return { quarentenaFornecedorId };
}

// ─────────────────────────────────────────────────────────── solicitação de acesso

export async function solicitarAcesso(nome: string, email: string, justificativa: string, perfilSugerido: string) {
  if (!nome?.trim() || !email?.trim()) throw new Error('Nome e e-mail são obrigatórios.');
  const [id] = await proximoId(ABAS.SOLICITACOES_ACESSO);
  await anexar(ABAS.SOLICITACOES_ACESSO, [{
    solicitacao_id: id, nome: nome.trim(), email: email.trim().toLowerCase(),
    justificativa: justificativa || '', perfil_sugerido: perfilSugerido || '',
    status: STATUS_SOLICITACAO_ACESSO.PENDENTE, criado_em: agora(), decidido_em: '', decidido_por: '',
  }]);
  return { solicitacaoId: id };
}

export async function getSolicitacoesAcesso() {
  const solicitacoes = await lerAba(ABAS.SOLICITACOES_ACESSO);
  return solicitacoes.sort((a, b) => (a.criado_em < b.criado_em ? 1 : -1));
}

export async function decidirSolicitacaoAcesso(id: string, status: 'APROVADA' | 'RECUSADA', usuarioId: string) {
  const solicitacoes = await lerAba(ABAS.SOLICITACOES_ACESSO, { semCache: true });
  const alvo = solicitacoes.find((s) => s.solicitacao_id === id);
  if (!alvo) throw new Error('Solicitação não encontrada.');
  await atualizarLinha(ABAS.SOLICITACOES_ACESSO, alvo.__linha,
    { status, decidido_em: agora(), decidido_por: usuarioId }, alvo);
}

// ─────────────────────────────────────────────────────────── dashboard

export type FiltroDashboard = {
  dataInicio?: string; dataFim?: string; tipoRota?: string; praca?: string; provedor?: string;
};

export function loteAtendeFiltro(lote: any, f: FiltroDashboard): boolean {
  // Só lote FECHADO ("Salvar Rota" já rodou) é histórico de verdade — um lote
  // ABERTO (import feito, rota ainda não salva) não pode entrar em nenhuma
  // conta do dashboard, senão dado que nem foi roteirizado ainda infla custo/
  // margem/valor de peças.
  if (lote.status_lote !== STATUS_LOTE.FECHADO) return false;
  if (f.tipoRota && f.tipoRota !== 'TODOS' && lote.tipo_rota !== f.tipoRota) return false;
  if (f.praca && f.praca !== 'TODOS' && lote.praca !== f.praca) return false;
  if (f.provedor && f.provedor !== 'TODOS' && lote.provedor !== f.provedor) return false;
  if (f.dataInicio && lote.data_rota < f.dataInicio) return false;
  if (f.dataFim && lote.data_rota > f.dataFim) return false;
  return true;
}

/**
 * Recorte de quarentena do Dashboard, usado tanto pelos gráficos quanto pela
 * extração. Vive separado justamente pra que o arquivo baixado nunca mostre um
 * total diferente do que a tela mostra.
 *
 * Quarentena é sempre fluxo de cliente (não existe abertura de quarentena pra
 * devolução de fornecedor), então tipoRota=FORNECEDOR zera a lista. Praça só dá
 * pra checar quando o card tem item_id vinculado (veio da auditoria da rota):
 * card avulso não tem cliente_id/praça, então fica visível em qualquer praça
 * selecionada em vez de sumir por falta de dado.
 */
export function quarentenaNoFiltro(
  q: Record<string, any>, item: Record<string, any> | undefined, f: FiltroDashboard,
): boolean {
  if (f.tipoRota === 'FORNECEDOR') return false;
  // Card avulso (item_id não bate com nenhum item ativo — ex: identificado no
  // recebimento sem passar pela rota) não tem como saber a praça real. Um
  // filtro "Todos" (SP+MG) ainda mostra ele, mas escolher SP ou MG
  // especificamente exclui, senão ele conta pro ranking da praça errada
  // (achado com HAWKS Repair aparecendo em MG sendo cliente de SP).
  if (f.praca && f.praca !== 'TODOS' && (!item || item.praca !== f.praca)) return false;
  const data = String(q.aberto_em || '').slice(0, 10);
  if (f.dataInicio && data && data < f.dataInicio) return false;
  if (f.dataFim && data && data > f.dataFim) return false;
  return true;
}

export async function getDashboard(filtros: FiltroDashboard) {
  const [lotes, paradas, itens, clientes, quarentenaBruta, lalamoveAvulso, acionamentos] = await lerAbas([
    ABAS.LOTES, ABAS.PARADAS, ABAS.ITENS, ABAS.CLIENTES, ABAS.QUARENTENA, ABAS.LALAMOVE_AVULSO, ABAS.ACIONAMENTOS,
  ]);
  // Mesma sincronização de sincronizarTimeoutsQuarentena usada em getQuarentenas
  // — sem ela, um card que já devia estar em TIME_OUT (15+ dias) ainda contaria
  // como EM_TRATATIVA aqui, e "Em time-out" do Dashboard divergiria da tela.
  const quarentena = await sincronizarTimeoutsQuarentena(quarentenaBruta);

  const lotesFiltrados = lotes.filter((l) => loteAtendeFiltro(l, filtros));
  const loteIdsValidos = new Set(lotesFiltrados.map((l) => l.lote_id));
  const lotesPorId = indexarPor(lotesFiltrados, 'lote_id');
  const clientesPorId = indexarPor(clientes, 'cliente_id');

  const paradasFiltradas = paradas.filter((p) => loteIdsValidos.has(p.lote_id));
  const custoParadas = paradasFiltradas.reduce((s, p) => s + (Number(p.valor_corrida_total) || 0), 0);

  // Corridas avulsas do Lalamove (não passam por lote/parada) somam no mesmo
  // Custo Total/Margem que as rotas normais, mas ficam expostas à parte em
  // custoLalamoveAvulso pra dar transparência de quanto disso é avulso.
  const lalamoveAvulsoFiltrado = lalamoveAvulso.filter((l) => corridaLalamoveAtendeFiltro(l, filtros));
  const custoLalamoveAvulso = lalamoveAvulsoFiltrado.reduce((s, l) => s + (Number(l.valor_corrida) || 0), 0);

  const custoTotal = custoParadas + custoLalamoveAvulso;
  const custoMedio = (paradasFiltradas.length + lalamoveAvulsoFiltrado.length)
    ? custoTotal / (paradasFiltradas.length + lalamoveAvulsoFiltrado.length) : 0;

  // Valor das peças do recorte: cada Item ID uma vez só, na primeira tentativa
  // (regra em valorPecasPorId). Sai dos ACIONAMENTOS, a mesma base de pontos
  // registrados do custo — antes seguia `lote_id_atual`, que muda quando o item
  // volta na extração e nunca é preenchido em rota Lalamove confirmada.
  const itemPorIdDash = indexarPor(itens, 'item_id');
  const acionamentoNoRecorte = (a: Linha) => {
    if (a.lote_id) return loteIdsValidos.has(a.lote_id);
    // Sem lote = rota Lalamove confirmada. Aplica os mesmos filtros da tela.
    const item = itemPorIdDash.get(a.item_id);
    if (filtros.provedor && filtros.provedor !== 'TODOS' && filtros.provedor !== PROVEDOR.LALAMOVE) return false;
    if (filtros.tipoRota && filtros.tipoRota !== 'TODOS' && filtros.tipoRota !== 'CLIENTE') return false;
    if (filtros.praca && filtros.praca !== 'TODOS' && item?.praca !== filtros.praca) return false;
    if (filtros.dataInicio && a.data_acionamento < filtros.dataInicio) return false;
    if (filtros.dataFim && a.data_acionamento > filtros.dataFim) return false;
    return true;
  };
  const pecas = valorPecasPorId(acionamentos, itemPorIdDash, acionamentoNoRecorte);
  const valorTotalPecas = pecas.valorPecas;
  const valorTotalEstornado = pecas.valorEstornado;

  // Margem é null — não zero, não negativa — quando o recorte não tem NENHUMA
  // peça com valor pra comparar. É o caso de um recorte só de corridas avulsas
  // do Lalamove: elas não passam por `itens`, então o sistema conhece o custo
  // da logística mas não o valor do que foi movido. Calcular 0 - custo ali
  // publicava um prejuízo que ninguém apurou: R$ -805,16 de "margem" que na
  // verdade é "não dá pra saber". Quem consome tem que tratar o null.
  const margemOperacional = valorTotalPecas > 0 ? valorTotalPecas - custoTotal : null;

  // Para corrida avulsa o indicador que existe é custo por ID transportado —
  // é assim que a operação compara uma corrida com a outra, já que o valor da
  // peça não vem nesse fluxo.
  const idsAvulso = lalamoveAvulsoFiltrado.reduce((s, l) => s + (Number(l.quantidade_id) || 0), 0);
  const custoPorIdAvulso = idsAvulso > 0 ? custoLalamoveAvulso / idsAvulso : null;

  // Pontos onde o custo da coleta superou o valor das peças coletadas ali — não compensou.
  const itensPorId = indexarPor(itens, 'item_id');
  let pontosComPrejuizo = 0;
  const exemplosPrejuizo: { endereco: string; cliente: string; custo: number; valorPecas: number }[] = [];
  for (const p of paradasFiltradas) {
    const ids = String(p.item_ids || '').split(';').filter(Boolean);
    const valorPecas = ids.reduce((s, id) => s + paraNumero(itensPorId.get(id)?.valor_solicitado), 0);
    const custo = Number(p.valor_corrida_total) || 0;
    // valorPecas === 0 quase sempre é dado faltando (item sem valor_solicitado
    // preenchido), não peça realmente sem valor — contar isso como "não
    // compensou" é comparar custo real contra um zero que não significa nada.
    if (ids.length && custo > 0 && valorPecas > 0 && custo > valorPecas) {
      pontosComPrejuizo++;
      if (exemplosPrejuizo.length < 5) {
        exemplosPrejuizo.push({ endereco: p.endereco, cliente: p.nome_cliente, custo, valorPecas });
      }
    }
  }

  const porData = new Map<string, { data: string; carro: number; moto: number; qtdIdsCarro: number; qtdIdsMoto: number }>();
  const porPraca = new Map<string, number>();
  for (const p of paradasFiltradas) {
    const lote = lotesPorId.get(p.lote_id);
    if (!lote) continue;
    const valor = Number(p.valor_corrida_total) || 0;
    const qtd = String(p.item_ids || '').split(';').filter(Boolean).length;
    if (!porData.has(lote.data_rota)) {
      porData.set(lote.data_rota, { data: lote.data_rota, carro: 0, moto: 0, qtdIdsCarro: 0, qtdIdsMoto: 0 });
    }
    const registro = porData.get(lote.data_rota)!;
    if (p.modal === 'CARRO') { registro.carro += valor; registro.qtdIdsCarro += qtd; }
    else { registro.moto += valor; registro.qtdIdsMoto += qtd; }
    porPraca.set(lote.praca, (porPraca.get(lote.praca) || 0) + valor);
  }
  // As corridas avulsas entram nos MESMOS dois gráficos que as rotas. Ficaram
  // de fora quando o recurso nasceu, e o efeito só aparecia ao filtrar por
  // Lalamove: o KPI mostrava R$ 805,16 e os dois gráficos vinham vazios, como
  // se o custo não tivesse data nem praça. Todo número do dashboard tem que
  // sair da mesma base, senão um contradiz o outro na mesma tela.
  //
  // Lalago e LalaPro são os 2 níveis de moto do Lalamove (ver MODAL_LALAMOVE
  // no schema); Carro/Utilitário/Van/Caminhão contam como carro. É o que
  // permite empilhar avulso e rota na mesma barra de carro/moto.
  for (const l of lalamoveAvulsoFiltrado) {
    const valor = Number(l.valor_corrida) || 0;
    const data = l.data_acionamento;
    const qtd = Number(l.quantidade_id) || 0;
    if (data) {
      if (!porData.has(data)) porData.set(data, { data, carro: 0, moto: 0, qtdIdsCarro: 0, qtdIdsMoto: 0 });
      const registro = porData.get(data)!;
      const ehMoto = l.modal === MODAL_LALAMOVE.LALAGO || l.modal === MODAL_LALAMOVE.LALAPRO;
      if (ehMoto) { registro.moto += valor; registro.qtdIdsMoto += qtd; }
      else { registro.carro += valor; registro.qtdIdsCarro += qtd; }
    }
    if (l.praca) porPraca.set(l.praca, (porPraca.get(l.praca) || 0) + valor);
  }

  const custoPorDia = [...porData.values()].sort((a, b) => (a.data < b.data ? -1 : 1));
  const custoPorPraca = [...porPraca.entries()].map(([praca, total]) => ({ praca, total }));

  // Custo por provedor: rota sai do lote (que carrega o provedor) e a corrida
  // avulsa entra sempre como Lalamove. Sem isso não dava pra responder "quanto
  // eu gastei de Lalamove no período", que é o que a operação pergunta na hora
  // de negociar tarifa com cada provedor.
  const porProvedor = new Map<string, { provedor: string; total: number; paradas: number }>();
  const somar = (provedor: string, valor: number) => {
    if (!porProvedor.has(provedor)) porProvedor.set(provedor, { provedor, total: 0, paradas: 0 });
    const r = porProvedor.get(provedor)!;
    r.total += valor;
    r.paradas += 1;
  };
  for (const p of paradasFiltradas) {
    const lote = lotesPorId.get(p.lote_id);
    if (lote) somar(lote.provedor || '(sem provedor)', Number(p.valor_corrida_total) || 0);
  }
  for (const l of lalamoveAvulsoFiltrado) somar(PROVEDOR.LALAMOVE, Number(l.valor_corrida) || 0);
  const custoPorProvedor = [...porProvedor.values()].sort((a, b) => b.total - a.total);

  // "Motivo de acionamento" do Lalamove = o tipo da logística escolhido ao
  // lançar a corrida (retirada no cliente, envio pro fornecedor...). Só as
  // corridas de lalamove_avulso têm esse dado; rota importada do provedor
  // antigo não passa por esse formulário, então não entra aqui.
  const porTipoLalamove = new Map<string, { motivo: string; qtd: number; valor: number }>();
  for (const l of lalamoveAvulsoFiltrado) {
    const motivo = String(l.tipo_logistica || '').trim() || 'Sem tipo';
    if (!porTipoLalamove.has(motivo)) porTipoLalamove.set(motivo, { motivo, qtd: 0, valor: 0 });
    const r = porTipoLalamove.get(motivo)!;
    r.qtd += 1;
    r.valor += Number(l.valor_corrida) || 0;
  }
  const lalamovePorMotivo = [...porTipoLalamove.values()].sort((a, b) => b.qtd - a.qtd);

  // Quantas avulsas o filtro de praça está escondendo por não terem praça
  // gravada. Vai pra tela pra ninguém olhar "Lalamove + SP" e achar que o
  // custo é zero quando na verdade é dado sem classificação.
  const avulsasSemPraca = lalamoveAvulso.filter((l) => {
    if (String(l.praca || '').trim()) return false;
    if (filtros.dataInicio && l.data_acionamento < filtros.dataInicio) return false;
    if (filtros.dataFim && l.data_acionamento > filtros.dataFim) return false;
    return true;
  }).length;

  const itensDoRecorte = itens.filter((i) => {
    if (filtros.tipoRota === 'FORNECEDOR') return false; // itens são sempre de cliente
    if (filtros.praca && filtros.praca !== 'TODOS' && i.praca !== filtros.praca) return false;
    // data_solicitacao vem da extração em texto BR (dd/mm/aaaa) — precisa
    // virar ISO antes de comparar com o filtro (sempre aaaa-mm-dd), senão a
    // comparação de string dá resultado sem sentido pra qualquer mês.
    const dataISO = paraDataISO(i.data_solicitacao);
    if (filtros.dataInicio && dataISO && dataISO < filtros.dataInicio) return false;
    if (filtros.dataFim && dataISO && dataISO > filtros.dataFim) return false;
    return true;
  });
  const contagemClientes = agruparPor(itensDoRecorte, 'cliente_id');
  const clientesComMaisDevolucao = [...contagemClientes.entries()]
    .map(([clienteId, lista]) => ({ cliente: clientesPorId.get(clienteId)?.nome || clienteId, qtd: lista.length }))
    .sort((a, b) => b.qtd - a.qtd)
    .slice(0, 5);

  const quarentenaNoRecorte = quarentena.filter(
    (q) => quarentenaNoFiltro(q, itensPorId.get(q.item_id), filtros));
  const abertos = quarentenaNoRecorte.filter((q) => q.status !== STATUS_QUARENTENA.FINALIZADO);
  // "finalizados" é por STATUS, não por resolucao_tipo — RESOLVIDO,
  // REACIONAR, CLIENTE_COMUNICADO e ESTOQUE_GENERICO (setor "Genéricos")
  // todos terminam em status FINALIZADO. Importante: um card enviado pro
  // estoque genérico tem que continuar contando aqui como "finalizado" (base
  // de taxaReacionamento abaixo), mesmo sem ganhar categoria própria no
  // gráfico — por isso nenhum filtro extra de resolucao_tipo nesta linha.
  const finalizados = quarentenaNoRecorte.filter((q) => q.status === STATUS_QUARENTENA.FINALIZADO);
  const reacionados = finalizados.filter((q) => q.resolucao_tipo === RESOLUCAO_QUARENTENA.REACIONAR);
  const taxaReacionamento = finalizados.length ? reacionados.length / finalizados.length : 0;
  const quarentenaEmTimeout = abertos.filter((q) => q.status === STATUS_QUARENTENA.TIME_OUT).length;
  const quarentenaComunicadaCliente = finalizados
    .filter((q) => q.resolucao_tipo === RESOLUCAO_QUARENTENA.CLIENTE_COMUNICADO).length;

  // Motivo digitado à mão ("Outro (especifique)" nos 2 formulários) é texto
  // livre — cada card carrega um valor único de motivo_principal. Sem
  // agrupar isso, o gráfico "Quarentena por motivo" ganha 1 barra por card
  // manual em vez de 1 por causa real, e fica comprido demais pra ler.
  const motivosProntos = new Set<string>(MOTIVOS_QUARENTENA_PRONTOS);
  const quarentenaMotivoAgrupado: Record<string, any>[] = quarentenaNoRecorte.map((q) => ({
    ...q, motivo_principal: motivosProntos.has(q.motivo_principal) ? q.motivo_principal : 'Outro',
  }));
  // Card avulso sem cliente identificado fica de fora dessas 2 listagens
  // (mesmo critério de clientesComMaisDevolucao) — juntar vários "sem
  // cliente" faria parecer 1 cliente recorrente quando são casos sem
  // relação nenhuma entre si.
  const resolverClienteQuarentena = (q: Record<string, any>): string => {
    const item = itensPorId.get(q.item_id);
    return String(q.cliente_nome || clientesPorId.get(item?.cliente_id || '')?.nome || '').trim();
  };

  const porMotivo = agruparPor(quarentenaMotivoAgrupado, 'motivo_principal');
  const quarentenaPorMotivo = [...porMotivo.entries()]
    .map(([motivo, lista]) => {
      const porCliente = new Map<string, number>();
      for (const q of lista) {
        const cliente = resolverClienteQuarentena(q);
        if (!cliente) continue;
        porCliente.set(cliente, (porCliente.get(cliente) || 0) + 1);
      }
      return {
        motivo, qtd: lista.length,
        clientes: [...porCliente.entries()].map(([cliente, qtd]) => ({ cliente, qtd })).sort((a, b) => b.qtd - a.qtd),
      };
    })
    .sort((a, b) => b.qtd - a.qtd);

  // Clientes que mais abrem quarentena, com o detalhe de motivo já pronto pra
  // quando a tela abrir o gráfico de 1 cliente só.
  const quarentenaPorCliente = new Map<string, Record<string, any>[]>();
  for (const q of quarentenaMotivoAgrupado) {
    const cliente = resolverClienteQuarentena(q);
    if (!cliente) continue;
    const lista = quarentenaPorCliente.get(cliente);
    if (lista) lista.push(q); else quarentenaPorCliente.set(cliente, [q]);
  }
  const clientesComMaisQuarentena = [...quarentenaPorCliente.entries()]
    .map(([cliente, lista]) => ({
      cliente, qtd: lista.length,
      porMotivo: [...agruparPor(lista, 'motivo_principal').entries()]
        .map(([motivo, l]) => ({ motivo, qtd: l.length }))
        .sort((a, b) => b.qtd - a.qtd),
    }))
    .sort((a, b) => b.qtd - a.qtd)
    .slice(0, 5);

  return {
    custoTotal, custoMedio, custoLalamoveAvulso, custoPorProvedor, avulsasSemPraca,
    idsAvulso, custoPorIdAvulso,
    quarentenaAberta: abertos.length, taxaReacionamento, quarentenaEmTimeout, quarentenaComunicadaCliente,
    valorTotalPecas, valorTotalEstornado, margemOperacional, pontosComPrejuizo, exemplosPrejuizo,
    custoPorDia, custoPorPraca, clientesComMaisDevolucao, quarentenaPorMotivo, clientesComMaisQuarentena,
    lalamovePorMotivo,
  };
}

/**
 * Fechamento de custo por provedor, por mês — aba "Pagamentos" do Dashboard.
 * Mesmo par de fontes e o mesmo join que `custoPorProvedor` em getDashboard
 * (paradas ligadas ao lote pelo `lote_id`, mais as corridas avulsas do
 * Lalamove), só que em vez de somar tudo num total só, agrupa por mês
 * (`YYYY-MM`, fatiado de `data_rota`/`data_acionamento`) — é o que dá pra
 * comparar um mês com o outro.
 *
 * `filtros.tipoRota` é ignorado de propósito: pagamento ao provedor não
 * distingue rota de cliente de rota de fornecedor, o provedor cobra pelo
 * ponto de qualquer jeito.
 *
 * Separado de `getPagamentosProvedores` (que só busca as 3 abas e chama
 * isto) pra dar pra testar sem tocar no Sheets — mesmo padrão de
 * `loteAtendeFiltro`/`quarentenaNoFiltro`.
 */
export function calcularPagamentosPorMes(
  lotes: Record<string, any>[], paradas: Record<string, any>[], lalamoveAvulso: Record<string, any>[],
  filtros: FiltroDashboard,
): { mes: string; provedor: string; total: number; paradas: number }[] {
  const semTipoRota = { ...filtros, tipoRota: undefined };
  const lotesFiltrados = lotes.filter((l) => loteAtendeFiltro(l, semTipoRota));
  const lotesPorId = indexarPor(lotesFiltrados, 'lote_id');
  const loteIdsValidos = new Set(lotesFiltrados.map((l) => l.lote_id));
  const paradasFiltradas = paradas.filter((p) => loteIdsValidos.has(p.lote_id));
  const lalamoveAvulsoFiltrado = lalamoveAvulso.filter((l) => corridaLalamoveAtendeFiltro(l, semTipoRota));

  const porMesProvedor = new Map<string, { mes: string; provedor: string; total: number; paradas: number }>();
  const somar = (mes: string, provedor: string, valor: number) => {
    if (!mes || !provedor) return;
    const chave = `${mes}|${provedor}`;
    if (!porMesProvedor.has(chave)) porMesProvedor.set(chave, { mes, provedor, total: 0, paradas: 0 });
    const r = porMesProvedor.get(chave)!;
    r.total += valor;
    r.paradas += 1;
  };
  for (const p of paradasFiltradas) {
    const lote = lotesPorId.get(p.lote_id);
    if (!lote) continue;
    somar(String(lote.data_rota || '').slice(0, 7), lote.provedor || '(sem provedor)', Number(p.valor_corrida_total) || 0);
  }
  for (const l of lalamoveAvulsoFiltrado) {
    somar(String(l.data_acionamento || '').slice(0, 7), PROVEDOR.LALAMOVE, Number(l.valor_corrida) || 0);
  }

  return [...porMesProvedor.values()].sort((a, b) => (a.mes < b.mes ? -1 : a.mes > b.mes ? 1 : a.provedor.localeCompare(b.provedor)));
}

export async function getPagamentosProvedores(filtros: FiltroDashboard) {
  const [lotes, paradas, lalamoveAvulso] = await lerAbas([ABAS.LOTES, ABAS.PARADAS, ABAS.LALAMOVE_AVULSO]);
  return calcularPagamentosPorMes(lotes, paradas, lalamoveAvulso, filtros);
}

/**
 * Comparativo trimestral de custo de rota — Centro de Custos > Custos de
 * Rotas. Sempre travado em SP + É Pra Já, o mesmo escopo do histórico
 * pré-PIT-M em TRIMESTRE_PRE_SISTEMA (ver regras.ts): Lalamove não teve
 * histórico apurado e MG não existia nesse levantamento, então misturar
 * qualquer um dos dois no lado "sistema" inflaria a comparação com algo
 * que o histórico não tem. Ignora os filtros de praça/provedor da tela de
 * propósito.
 */
export async function getComparativoTrimestral() {
  const porMesProvedor = await getPagamentosProvedores({ praca: 'SP', provedor: PROVEDOR.EPJ });
  const porMes = new Map<string, { mes: string; custo: number; pontos: number }>();
  for (const r of porMesProvedor) {
    const atual = porMes.get(r.mes) || { mes: r.mes, custo: 0, pontos: 0 };
    atual.custo += r.total;
    atual.pontos += r.paradas;
    porMes.set(r.mes, atual);
  }
  const hoje = new Date().toISOString().slice(0, 7);
  return calcularComparativoTrimestral([...porMes.values()], hoje);
}

/**
 * Relatório de rotas salvas no recorte — aba "Pagamentos" do Centro de
 * Custos, extração pra planilha. 1 linha por lote FECHADO (mesmo
 * `loteAtendeFiltro` dos outros gráficos, então a quantidade de linhas bate
 * com o resto da tela pro mesmo filtro), com a quantidade de paradas e o
 * custo (total do lote e médio por parada — não necessariamente o valor
 * exato de cada parada, já que `dividirValorEntreParadas` pode deixar o
 * resto do arredondamento todo na primeira). Mais recente primeiro.
 */
export function calcularRelatorioRotas(
  lotes: Record<string, any>[], paradas: Record<string, any>[], filtros: FiltroDashboard,
): { loteId: string; dataAcionamento: string; praca: string; provedor: string; tipoRota: string;
  paradas: number; custoPorPonto: number; custoTotal: number }[] {
  const lotesFiltrados = lotes.filter((l) => loteAtendeFiltro(l, filtros));
  const loteIdsValidos = new Set(lotesFiltrados.map((l) => l.lote_id));
  const paradasFiltradas = paradas.filter((p) => loteIdsValidos.has(p.lote_id));

  const porLote = new Map<string, { paradas: number; custoTotal: number }>();
  for (const p of paradasFiltradas) {
    if (!porLote.has(p.lote_id)) porLote.set(p.lote_id, { paradas: 0, custoTotal: 0 });
    const r = porLote.get(p.lote_id)!;
    r.paradas += 1;
    r.custoTotal += Number(p.valor_corrida_total) || 0;
  }

  return lotesFiltrados
    .map((l) => {
      const agregado = porLote.get(l.lote_id) || { paradas: 0, custoTotal: 0 };
      return {
        loteId: l.lote_id, dataAcionamento: l.data_rota || '', praca: l.praca || '',
        provedor: l.provedor || '', tipoRota: l.tipo_rota || '',
        paradas: agregado.paradas, custoTotal: agregado.custoTotal,
        custoPorPonto: agregado.paradas ? agregado.custoTotal / agregado.paradas : 0,
      };
    })
    .sort((a, b) => (a.dataAcionamento < b.dataAcionamento ? 1
      : a.dataAcionamento > b.dataAcionamento ? -1 : a.loteId.localeCompare(b.loteId)));
}

export async function extrairRelatorioRotas(filtros: FiltroDashboard) {
  const [lotes, paradas] = await lerAbas([ABAS.LOTES, ABAS.PARADAS]);
  return calcularRelatorioRotas(lotes, paradas, filtros);
}

/** Relação de paradas de um dia específico — usado no drill-down ao clicar numa barra do gráfico. */
/**
 * Extração das quarentenas do recorte atual do Dashboard: 1 linha por card,
 * com o que a aba `quarentena` guarda mais o que só aparece cruzando com o
 * item (praça e peça) e com os usuários (quem abriu e quem aceitou, por nome
 * em vez do usuario_id, que não diz nada pra quem abre a planilha).
 *
 * Passa pelo mesmo `quarentenaNoFiltro` dos gráficos, então a quantidade de
 * linhas do arquivo bate com o número que está na tela. Mais recente primeiro.
 */
export async function extrairQuarentenas(filtros: FiltroDashboard) {
  const [cards, itens, clientes, usuarios] = await Promise.all([
    lerAba(ABAS.QUARENTENA), lerAba(ABAS.ITENS), lerAba(ABAS.CLIENTES), lerAba(ABAS.USUARIOS),
  ]);
  const itensPorId = indexarPor(itens, 'item_id');
  const clientesPorId = indexarPor(clientes, 'cliente_id');
  const usuariosPorId = indexarPor(usuarios, 'usuario_id');
  const nomeDe = (id: string) => usuariosPorId.get(id)?.nome || id || '';

  return cards
    .filter((c) => quarentenaNoFiltro(c, itensPorId.get(c.item_id), filtros))
    .map((c) => {
      const item = itensPorId.get(c.item_id);
      const cliente = item ? clientesPorId.get(item.cliente_id) : undefined;
      return {
        quarentenaId: c.quarentena_id || '',
        itemId: c.item_id || '',
        cliente: c.cliente_nome || cliente?.nome || '',
        endereco: c.endereco || item?.endereco_coleta || '',
        praca: item?.praca || '',
        peca: [item?.peca, item?.marca].filter(Boolean).join(' '),
        tipoAbertura: c.tipo_abertura || '',
        motivo: c.motivo_principal || '',
        primeiraObservacao: c.primeira_observacao || '',
        status: c.status || '',
        abertoEm: c.aberto_em || '',
        abertoPor: nomeDe(c.aberto_por),
        aceitoEm: c.aceito_em || '',
        aceitoPor: nomeDe(c.aceito_por),
        finalizadoEm: c.finalizado_em || '',
        resolucao: c.resolucao_tipo || '',
        identificadoEm: c.identificado_em || '',
      };
    })
    .sort((a, b) => (a.abertoEm < b.abertoEm ? 1 : -1));
}

export async function getParadasDoDia(dataISO: string, filtros: FiltroDashboard) {
  const [lotes, paradas, lalamoveAvulso, itens, clientes, devolucoes, fornecedores] = await lerAbas([
    ABAS.LOTES, ABAS.PARADAS, ABAS.LALAMOVE_AVULSO, ABAS.ITENS, ABAS.CLIENTES, ABAS.DEVOLUCOES_FORNECEDOR, ABAS.FORNECEDORES,
  ]);
  const lotesDoDia = lotes.filter((l) => l.data_rota === dataISO && loteAtendeFiltro(l, filtros));
  const loteIds = new Set(lotesDoDia.map((l) => l.lote_id));
  const paradasDoDia = paradas.filter((p) => loteIds.has(p.lote_id));

  const doLote = paradasDoDia.map((p) => ({
    chave: p.parada_id, clienteId: '', clienteNome: p.nome_cliente,
    endereco: p.endereco, bairro: p.bairro, cidade: p.cidade, uf: p.uf, cep: p.cep,
    email: p.email, codSeguranca: p.cod_seguranca,
    itemIds: String(p.item_ids || '').split(';').filter(Boolean),
    descricaoItens: p.descricao_itens, modal: p.modal, numeroNota: p.numero_nota,
    valorCorrida: Number(p.valor_corrida_total) || 0,
  }));

  // Corridas Lalamove confirmadas ("Salvar rota") não passam por lote/parada
  // — vivem só em lalamove_avulso — então sem isso elas somam certo no total
  // do Dashboard mas nunca apareciam aqui no drill-down do dia. 1 linha por
  // ID da corrida, buscando endereço/cliente/peça de onde o ID realmente
  // mora (ITENS pra CLIENTE, DEVOLUCOES_FORNECEDOR pra FORNECEDOR).
  const mapas = mapasDeCorridaLalamove(itens, clientes, devolucoes, fornecedores);
  const corridasDoDia = lalamoveAvulso.filter((l) => l.data_acionamento === dataISO && corridaLalamoveAtendeFiltro(l, filtros));
  const doLalamove = corridasDoDia.flatMap((corrida) => linhasDeCorridaLalamove(corrida, mapas));

  return [...doLote, ...doLalamove];
}

function mapasDeCorridaLalamove(itens: Linha[], clientes: Linha[], devolucoes: Linha[], fornecedores: Linha[]) {
  return {
    itensPorId: indexarPor(itens, 'item_id'),
    clientesPorId: indexarPor(clientes, 'cliente_id'),
    devolucoesPorId: indexarPor(devolucoes, 'devolucao_id'),
    fornecedoresPorId: indexarPor(fornecedores, 'fornecedor_id'),
  };
}

/**
 * 1 linha por ID da corrida, buscando endereço/cliente/peça de onde o ID
 * realmente mora (ITENS pra CLIENTE, DEVOLUCOES_FORNECEDOR pra FORNECEDOR).
 * Compartilhado pela relação do dia e pela busca por ID/cliente do Dashboard,
 * pra os dois sempre mostrarem o mesmo nome de cliente pro mesmo ID.
 */
function linhasDeCorridaLalamove(corrida: Linha, mapas: ReturnType<typeof mapasDeCorridaLalamove>) {
  const { itensPorId, clientesPorId, devolucoesPorId, fornecedoresPorId } = mapas;
  return dividirIds(corrida.ids).map((id) => {
    if (corrida.tipo_rota === 'FORNECEDOR') {
      const d = devolucoesPorId.get(id);
      const f = d ? fornecedoresPorId.get(d.fornecedor_id) : undefined;
      return {
        chave: `${corrida.corrida_id}-${id}`, clienteId: d?.fornecedor_id || '',
        clienteNome: f?.nome || corrida.destinatario || id,
        endereco: f ? [f.endereco, f.numero].filter(Boolean).join(', ') : '',
        bairro: f?.bairro || '', cidade: f?.cidade || '', uf: f?.uf || '', cep: f?.cep || '',
        email: '', codSeguranca: '', itemIds: [id],
        descricaoItens: d?.ordens_internas ? `Devolução ${d.ordens_internas}` : 'Devolução para fornecedor',
        modal: d?.modal || corrida.modal, numeroNota: id,
        valorCorrida: Number(corrida.valor_por_id) || 0,
      };
    }
    const item = itensPorId.get(id);
    const cliente = item ? clientesPorId.get(item.cliente_id) : undefined;
    return {
      chave: `${corrida.corrida_id}-${id}`, clienteId: item?.cliente_id || '',
      clienteNome: cliente?.nome || item?.oficina || corrida.destinatario || id,
      endereco: item?.endereco_coleta || '', bairro: item?.bairro || '', cidade: item?.cidade || '',
      uf: item?.uf || '', cep: item?.cep || '', email: cliente?.email || '', codSeguranca: cliente?.cod_seguranca || '',
      itemIds: [id], descricaoItens: item ? [item.peca, item.marca].filter(Boolean).join(' ') : '',
      modal: item?.modal || corrida.modal, numeroNota: id,
      valorCorrida: Number(corrida.valor_por_id) || 0,
    };
  });
}

/**
 * Histórico detalhado de rotas no recorte da tela "Pagamentos" — 1 linha
 * por PONTO (parada de lote FECHADO + corrida avulsa Lalamove confirmada),
 * com a data de cada ponto, pra reconciliar o pagamento do transportador no
 * nível de detalhe que ele cobra (endereço/modal por ponto), não só o
 * agregado por lote que calcularRelatorioRotas dá. Mesmo escopo de
 * loteAtendeFiltro/corridaLalamoveAtendeFiltro do resto da tela — reaproveita
 * a montagem de linha de getParadasDoDia, só que pro filtro inteiro (período
 * + praça/provedor/tipo de rota), não 1 dia só.
 */
export async function extrairHistoricoDetalhadoRotas(filtros: FiltroDashboard) {
  const [lotes, paradas, lalamoveAvulso, itens, clientes, devolucoes, fornecedores] = await lerAbas([
    ABAS.LOTES, ABAS.PARADAS, ABAS.LALAMOVE_AVULSO, ABAS.ITENS, ABAS.CLIENTES, ABAS.DEVOLUCOES_FORNECEDOR, ABAS.FORNECEDORES,
  ]);

  const lotesFiltrados = lotes.filter((l) => loteAtendeFiltro(l, filtros));
  const lotesPorId = indexarPor(lotesFiltrados, 'lote_id');
  const loteIds = new Set(lotesFiltrados.map((l) => l.lote_id));
  const paradasFiltradas = paradas.filter((p) => loteIds.has(p.lote_id));

  const doLote = paradasFiltradas.map((p) => {
    const lote = lotesPorId.get(p.lote_id)!;
    return {
      data: lote.data_rota || '', provedor: lote.provedor || '', praca: lote.praca || '',
      clienteNome: p.nome_cliente || '', endereco: p.endereco || '', bairro: p.bairro || '',
      cidade: p.cidade || '', uf: p.uf || '', cep: p.cep || '', email: p.email || '',
      modal: p.modal || '', numeroNota: p.numero_nota || '', descricaoItens: p.descricao_itens || '',
      valor: Number(p.valor_corrida_total) || 0,
    };
  });

  const mapas = mapasDeCorridaLalamove(itens, clientes, devolucoes, fornecedores);
  const corridasFiltradas = lalamoveAvulso.filter((l) => corridaLalamoveAtendeFiltro(l, filtros));
  const doLalamove = corridasFiltradas.flatMap((corrida) => linhasDeCorridaLalamove(corrida, mapas).map((linha) => ({
    data: corrida.data_acionamento || '', provedor: PROVEDOR.LALAMOVE, praca: corrida.praca || '',
    clienteNome: linha.clienteNome, endereco: linha.endereco, bairro: linha.bairro, cidade: linha.cidade,
    uf: linha.uf, cep: linha.cep, email: linha.email, modal: linha.modal, numeroNota: linha.numeroNota,
    descricaoItens: linha.descricaoItens, valor: linha.valorCorrida,
  })));

  return [...doLote, ...doLalamove].sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0));
}

const semAcento = (s: unknown) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

const LIMITE_DATAS_BUSCA = 120;

/**
 * Busca do Dashboard: em que datas um ID ou um cliente teve rota. Olha as
 * mesmas duas fontes da relação do dia (paradas de lote FECHADO e corridas
 * Lalamove confirmadas), sem aplicar os filtros da tela — é uma consulta
 * "quando isso já saiu?", não um recorte do painel. Clicar numa data no
 * front abre a relação daquele dia.
 */
export async function buscarRotasPorIdOuCliente(termoBruto: string) {
  const termo = semAcento(termoBruto);
  if (termo.length < 3) throw new Error('Digite ao menos 3 caracteres.');

  const [lotes, paradas, lalamoveAvulso, itens, clientes, devolucoes, fornecedores] = await lerAbas([
    ABAS.LOTES, ABAS.PARADAS, ABAS.LALAMOVE_AVULSO, ABAS.ITENS, ABAS.CLIENTES, ABAS.DEVOLUCOES_FORNECEDOR, ABAS.FORNECEDORES,
  ]);

  type Ocorrencia = { provedor: string; praca: string; tipoRota: string; cliente: string; ids: string[]; modal: string };
  const porData = new Map<string, Ocorrencia[]>();
  const adicionar = (data: string, o: Ocorrencia) => {
    if (!data) return;
    const lista = porData.get(data);
    if (lista) lista.push(o); else porData.set(data, [o]);
  };

  const lotesValidos = new Map(lotes.filter((l) => loteAtendeFiltro(l, {})).map((l) => [l.lote_id, l]));
  for (const p of paradas) {
    const lote = lotesValidos.get(p.lote_id);
    if (!lote) continue;
    const ids = String(p.item_ids || '').split(';').filter(Boolean);
    if (!semAcento(p.nome_cliente).includes(termo) && !ids.some((id) => id.toLowerCase().includes(termo))) continue;
    adicionar(lote.data_rota, {
      provedor: lote.provedor, praca: lote.praca, tipoRota: lote.tipo_rota,
      cliente: p.nome_cliente, ids, modal: p.modal,
    });
  }

  const mapas = mapasDeCorridaLalamove(itens, clientes, devolucoes, fornecedores);
  for (const corrida of lalamoveAvulso) {
    if (!corridaLalamoveAtendeFiltro(corrida, {})) continue;
    const destinatarioCasa = semAcento(corrida.destinatario).includes(termo);
    const casadas = linhasDeCorridaLalamove(corrida, mapas).filter((linha) =>
      destinatarioCasa || semAcento(linha.clienteNome).includes(termo) || linha.itemIds[0].toLowerCase().includes(termo));
    if (!casadas.length) continue;
    adicionar(corrida.data_acionamento, {
      provedor: PROVEDOR.LALAMOVE, praca: corrida.praca, tipoRota: corrida.tipo_rota,
      cliente: [...new Set(casadas.map((c) => c.clienteNome))].join(', '),
      ids: casadas.map((c) => c.itemIds[0]), modal: corrida.modal,
    });
  }

  const todas = [...porData.entries()]
    .map(([data, ocorrencias]) => ({ data, ocorrencias }))
    .sort((a, b) => (a.data < b.data ? 1 : -1));
  return { termo: termoBruto.trim(), datas: todas.slice(0, LIMITE_DATAS_BUSCA), totalDatas: todas.length };
}

// ─────────────────────────────────────────────────────────── etiquetagem

export interface ItemEtiqueta { id?: string; codigo: string; marca: string; descricao: string; qtd: number }

/**
 * Antes isso era uma planilha: alguém preenchia as linhas e clicava um
 * botão (Apps Script) que exportava pra um CSV nessa pasta do Drive. Essa
 * tela substitui só o "preencher planilha" — o restante do caminho (pasta
 * do Drive -> watcher.js -> impressora Brother via b-PAC) continua
 * idêntico, sem precisar tocar no computador da impressora. Por isso o
 * nome do arquivo e as colunas do CSV têm que casar exatamente com o que
 * o `index.js` de lá já espera (ID, CODIGO, MARCA, DESCRICAO ITEM, Qtd.).
 */
const NOME_CSV_ETIQUETAS: Record<'NORMAL' | 'AVULSA', string> = {
  NORMAL: 'impressao-etiquetas-qrcode - etiquetas-brother.csv',
  AVULSA: 'impressao-etiquetas-qrcode - etiquetas-avulsa-brother.csv',
};

function escaparCampoCsv(valor: string): string {
  const v = String(valor ?? '');
  return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

export function gerarCsvEtiquetas(itens: ItemEtiqueta[]): string {
  const cabecalho = ['ID', 'CODIGO', 'MARCA', 'DESCRICAO ITEM', 'Qtd.'];
  const linhas = itens.map((i) =>
    [i.id || '', i.codigo, i.marca, i.descricao, String(i.qtd || 1)].map(escaparCampoCsv).join(','));
  return [cabecalho.join(','), ...linhas].join('\r\n') + '\r\n';
}

export async function enviarEtiquetas(modo: 'NORMAL' | 'AVULSA', itens: ItemEtiqueta[]) {
  if (!itens.length) throw new Error('Adicione pelo menos uma etiqueta antes de enviar.');
  // Nenhum campo é obrigatório por si só — às vezes só quer imprimir 1
  // informação (ex: só o código). Só exige que a linha não vá totalmente
  // em branco, o que não imprimiria nada na etiqueta.
  const semNenhumCampo = itens.find((i) => !i.id?.trim() && !i.codigo?.trim() && !i.marca?.trim() && !i.descricao?.trim());
  if (semNenhumCampo) throw new Error('Preencha pelo menos um campo em cada etiqueta.');
  await enviarCsvParaPastaEtiquetas(NOME_CSV_ETIQUETAS[modo], gerarCsvEtiquetas(itens));
}

// ─────────────────────────────────────────────────────────── mecanilog

/**
 * Pedido MECANILOG — crossdocking Comum Log (registro simples) / Interior Log
 * (chegadas parciais -> Estoque confere -> embalagem -> envio). Ver schema.ts
 * (ABAS.MECANILOG/MECANILOG_CHEGADAS, TIPO_MECANILOG, STATUS_MECANILOG) pro
 * desenho completo das 2 abas e dos status.
 */

export interface ParIdVolume { id: string; qtd: number; peca?: string }

/**
 * "ID1:2;ID2:1" <-> [{id:'ID1',qtd:2},{id:'ID2',qtd:1}]. qtd ausente/0 cai
 * pra 1 — mesma regra de gerarCsvEtiquetas pra não imprimir/contar 0 volume
 * por engano.
 */
export function serializarIdsVolumes(pares: ParIdVolume[]): string {
  return pares
    .filter((p) => p.id?.trim())
    .map((p) => `${p.id.trim()}:${p.qtd > 0 ? p.qtd : 1}`)
    .join(';');
}

export function parsearIdsVolumes(texto: string): ParIdVolume[] {
  return (texto || '')
    .split(';')
    .map((t) => t.trim())
    .filter(Boolean)
    .map((t) => {
      const [id, qtdTexto] = t.split(':');
      const qtd = Number(qtdTexto);
      return { id: (id || '').trim(), qtd: qtd > 0 ? qtd : 1 };
    })
    .filter((p) => p.id);
}

/**
 * Soma a quantidade do MESMO id em várias chegadas (chegada parcial do
 * mesmo ID em dias diferentes) — é a "contagem automática de volumes por
 * ID" do pedido. Ordem de saída = ordem em que cada ID apareceu primeiro.
 */
export function somarVolumesPorId(chegadas: { idsVolumes: string }[]): ParIdVolume[] {
  const totais = new Map<string, number>();
  for (const chegada of chegadas) {
    for (const par of parsearIdsVolumes(chegada.idsVolumes)) {
      totais.set(par.id, (totais.get(par.id) || 0) + par.qtd);
    }
  }
  return [...totais.entries()].map(([id, qtd]) => ({ id, qtd }));
}

/** "1/2 2/2" -> ['1/2','2/2']; "1/1" -> ['1/1']; vazio/undefined -> [] (não lança). */
export function tokensQtdVolumes(texto: string | undefined): string[] {
  return (texto || '').split(/\s+/).map((t) => t.trim()).filter(Boolean);
}

/**
 * 1 ItemEtiqueta por token de qtdVolumesTexto — cada volume = 1 etiqueta.
 * marca fixo 'CROSSDOCKING' (reaproveita o pipeline de Etiquetagem já
 * existente — ver imprimirEtiquetaMecanilog abaixo e gerarCsvEtiquetas).
 */
export function gerarLinhasEtiquetaMecanilog(
  args: { pedido: string; codigoLoggi: string; qtdVolumesTexto: string },
): ItemEtiqueta[] {
  const tokens = tokensQtdVolumes(args.qtdVolumesTexto);
  if (!tokens.length) throw new Error('Informe a quantidade de volumes.');
  return tokens.map((token) => ({
    id: args.pedido, codigo: args.codigoLoggi, marca: 'CROSSDOCKING', descricao: token, qtd: 1,
  }));
}

function mimeTypePorNome(nome: string, fallback: string): string {
  const ext = (nome.split('.').pop() || '').toLowerCase();
  const mapa: Record<string, string> = {
    pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png',
    csv: 'text/csv', xml: 'application/xml',
  };
  return mapa[ext] || fallback;
}

/**
 * Devolve TODO card, sem calcular volumes por ID — mesmo espírito de
 * getQuarentenas separado de getEventosQuarentena: quem precisa do resumo de
 * volumes de um Interior Log específico (ver getResumoChegadasMecanilog
 * abaixo) busca ao abrir o detalhe, não a cada load da lista.
 */
export async function getMecanilogCards() {
  const [cards, usuarios, chegadas] = await lerAbas([ABAS.MECANILOG, ABAS.USUARIOS, ABAS.MECANILOG_CHEGADAS]);
  const usuariosPorId = indexarPor(usuarios, 'usuario_id');
  const nomeDe = (usuarioId: string) => usuariosPorId.get(usuarioId)?.nome || usuarioId || '';

  // Expansão Log não guarda a peça no card — vive nas chegadas. Pro card da lista
  // mostrar "pedido - peça": usa o texto que a Logística digitou nas chegadas e,
  // sem texto, a peça resolvida pelos IDs (1 busca em lote pra todos os cards).
  const chegadasPorCard = new Map<string, typeof chegadas>();
  for (const ch of chegadas) {
    const lista = chegadasPorCard.get(ch.mecanilog_id) || [];
    lista.push(ch);
    chegadasPorCard.set(ch.mecanilog_id, lista);
  }
  const textoPeca = (id: string) => [...new Set((chegadasPorCard.get(id) || []).map((ch) => (ch.peca || '').trim()).filter(Boolean))].join(' / ');
  const idsSemTexto = [...new Set(cards
    .filter((c) => c.tipo === TIPO_MECANILOG.INTERIOR_LOG && !textoPeca(c.mecanilog_id))
    .flatMap((c) => (chegadasPorCard.get(c.mecanilog_id) || []).flatMap((ch) => parsearIdsVolumes(ch.ids_volumes || '').map((v) => v.id))))];
  const pecasPorId = idsSemTexto.length ? await buscarPecasPorId(idsSemTexto, 'CLIENTE') : {};
  const pecaDoCard = (c: typeof cards[number]) => {
    if (c.tipo !== TIPO_MECANILOG.INTERIOR_LOG) return c.peca || '';
    return textoPeca(c.mecanilog_id) || [...new Set((chegadasPorCard.get(c.mecanilog_id) || [])
      .flatMap((ch) => parsearIdsVolumes(ch.ids_volumes || '').map((v) => pecasPorId[v.id] || '')).filter(Boolean))].join(' / ');
  };

  return cards.map((c) => ({
    mecanilogId: c.mecanilog_id, tipo: c.tipo, pedido: c.pedido, status: c.status,
    nomeMotorista: c.nome_motorista || '', idInformado: c.id_informado || '', peca: pecaDoCard(c),
    linkCorrida: c.link_corrida || '', observacao: c.observacao || '',
    etiquetaLoggiCodigo: c.etiqueta_loggi_codigo || '', qtdVolumesTexto: c.qtd_volumes_texto || '',
    criadoEm: c.criado_em, criadoPor: c.criado_por, criadoPorNome: nomeDe(c.criado_por),
    atualizadoEm: c.atualizado_em || c.criado_em,
    indicadoEstoqueEm: c.indicado_estoque_em || '', indicadoEstoquePor: c.indicado_estoque_por || '',
    indicadoEstoquePorNome: c.indicado_estoque_por ? nomeDe(c.indicado_estoque_por) : '',
    recebidoEm: c.recebido_em || '', recebidoPor: c.recebido_por || '',
    volumesConferidosEm: c.volumes_conferidos_em || '', volumesConferidosPor: c.volumes_conferidos_por || '',
    etiquetaImpressaEm: c.etiqueta_impressa_em || '', etiquetaImpressaPor: c.etiqueta_impressa_por || '',
    liberadoAcionamentoEm: c.liberado_acionamento_em || '', liberadoAcionamentoPor: c.liberado_acionamento_por || '',
    liberadoAcionamentoPorNome: c.liberado_acionamento_por ? nomeDe(c.liberado_acionamento_por) : '',
    prontoEnvioEm: c.pronto_envio_em || '', prontoEnvioPor: c.pronto_envio_por || '',
    despachadoEm: c.despachado_em || '', despachadoPor: c.despachado_por || '',
    despachadoPorNome: c.despachado_por ? nomeDe(c.despachado_por) : '',
  }));
}

/** Chegadas de 1 pedido Interior Log, cruas (snake_case) e ordenadas. */
async function lerChegadasCruas(mecanilogId: string) {
  const chegadas = await lerAba(ABAS.MECANILOG_CHEGADAS);
  return chegadas.filter((c) => c.mecanilog_id === mecanilogId)
    .sort((a, b) => (a.criado_em < b.criado_em ? -1 : 1));
}

/**
 * Chegadas de 1 pedido Interior Log pro frontend — igual getMecanilogCards,
 * convertida pra camelCase, com `idsVolumes` já parseado (lista de {id,qtd})
 * em vez da string compacta crua da planilha. `peca` de cada ID vem de
 * buscarPecasPorId (mesma busca de `itens` que a Quarentena já usa pro
 * autofill) — 1 lookup em lote pra TODOS os IDs de TODAS as chegadas, não 1
 * por ID, pra não multiplicar leitura do Sheets. ID que não bate com nenhum
 * item (ex.: peça que nunca entrou em devolução) fica sem `peca` — não é
 * erro, só não tem como descrever o que é.
 */
export async function getChegadasMecanilog(mecanilogId: string) {
  const chegadas = await lerChegadasCruas(mecanilogId);
  const parseadas = chegadas.map((c) => ({ cru: c, idsVolumes: parsearIdsVolumes(c.ids_volumes || '') }));
  const todosIds = [...new Set(parseadas.flatMap((p) => p.idsVolumes.map((v) => v.id)))];
  const pecasPorId = await buscarPecasPorId(todosIds, 'CLIENTE');

  return parseadas.map(({ cru: c, idsVolumes }) => ({
    chegadaId: c.chegada_id, mecanilogId: c.mecanilog_id, nomeMotorista: c.nome_motorista || '',
    idsVolumes: idsVolumes.map((v) => ({ ...v, peca: pecasPorId[v.id] || '' })),
    nfAnexoUrl: c.nf_anexo_url || '', nfAnexoNome: c.nf_anexo_nome || '',
    csvAnexoUrl: c.csv_anexo_url || '', csvAnexoNome: c.csv_anexo_nome || '',
    linkCorrida: c.link_corrida || '', registradoPor: c.registrado_por, criadoEm: c.criado_em,
    conferidoEm: c.conferido_em || '', conferidoPor: c.conferido_por || '',
    // Texto livre digitado pela Logística — diferente de `idsVolumes[].peca`
    // (resolvida automaticamente por ID, ver buscarPecasPorId acima).
    pecaInformada: c.peca || '', observacao: c.observacao || '',
  }));
}

/** Resumo "quantos volumes de cada ID já chegaram" pro detalhe de um Interior Log. */
export async function getResumoChegadasMecanilog(mecanilogId: string): Promise<ParIdVolume[]> {
  const chegadas = await lerChegadasCruas(mecanilogId);
  return somarVolumesPorId(chegadas.map((c) => ({ idsVolumes: c.ids_volumes || '' })));
}

export async function criarMecanilogComumLog(
  args: {
    nomeMotorista: string; pedido: string; idInformado?: string; peca?: string;
    linkCorrida?: string; observacao?: string;
  },
  usuarioId: string,
): Promise<{ mecanilogId: string }> {
  if (!args.nomeMotorista?.trim() || !args.pedido?.trim()) {
    throw new Error('Motorista e pedido são obrigatórios.');
  }
  const [id] = await proximoIdComPrefixo(ABAS.MECANILOG, PREFIXOS_MECANILOG_POR_TIPO.COMUM_LOG, PREFIXOS[ABAS.MECANILOG].largura);
  await anexar(ABAS.MECANILOG, [{
    mecanilog_id: id, tipo: TIPO_MECANILOG.COMUM_LOG, pedido: args.pedido.trim(),
    status: STATUS_MECANILOG.REGISTRADO,
    nome_motorista: args.nomeMotorista.trim(), id_informado: args.idInformado || '', peca: args.peca || '',
    link_corrida: args.linkCorrida || '',
    etiqueta_loggi_codigo: '', qtd_volumes_texto: '',
    criado_em: agora(), criado_por: usuarioId, atualizado_em: agora(),
    indicado_estoque_em: '', indicado_estoque_por: '',
    recebido_em: '', recebido_por: '',
    etiqueta_impressa_em: '', etiqueta_impressa_por: '',
    pronto_envio_em: '', pronto_envio_por: '',
    observacao: args.observacao?.trim() || '',
    volumes_conferidos_em: '', volumes_conferidos_por: '', despachado_em: '', despachado_por: '',
  }]);
  return { mecanilogId: id };
}

/**
 * Sobe NF/CSV duma chegada (usado tanto na criação de Expansão Log, que já
 * nasce com a 1ª chegada embutida, quanto em registrarChegadaMecanilog pra
 * motorista extra) — nome prefixado com `chegadaId` pra eliminar colisão
 * entre anexos de pedidos diferentes (ver enviarArquivoParaPasta em drive.ts).
 */
async function uploadAnexosChegada(
  chegadaId: string,
  args: { nfAnexoBase64?: string; nfAnexoNome?: string; csvAnexoBase64?: string; csvAnexoNome?: string },
): Promise<{ nfAnexoUrl: string; csvAnexoUrl: string }> {
  let nfAnexoUrl = '';
  if (args.nfAnexoBase64) {
    const nome = `${chegadaId}-${args.nfAnexoNome || 'nf'}`;
    const up = await enviarArquivoParaPasta(
      PASTA_MECANILOG_ID, nome, args.nfAnexoBase64, mimeTypePorNome(args.nfAnexoNome || '', 'application/octet-stream'));
    nfAnexoUrl = up.link;
  }
  let csvAnexoUrl = '';
  if (args.csvAnexoBase64) {
    const nome = `${chegadaId}-${args.csvAnexoNome || 'corrida'}.csv`;
    const up = await enviarArquivoParaPasta(
      PASTA_MECANILOG_ID, nome, args.csvAnexoBase64, mimeTypePorNome(args.csvAnexoNome || '', 'text/csv'));
    csvAnexoUrl = up.link;
  }
  return { nfAnexoUrl, csvAnexoUrl };
}

/**
 * Expansão Log (TIPO_MECANILOG.INTERIOR_LOG) já nasce com a 1ª chegada
 * embutida (motorista, IDs/volumes, peça, link da corrida, observação,
 * anexos) — direto em AGUARDANDO_ESTOQUE, sem passar por EM_RECEBIMENTO:
 * Logística lança tudo de uma vez (Etapa 1) e o Estoque já pode começar a
 * conferir chegada por chegada (ver conferirChegadaMecanilog). Motorista
 * extra do mesmo pedido continua entrando por registrarChegadaMecanilog,
 * agora liberado também com o card em AGUARDANDO_ESTOQUE.
 */
export async function criarMecanilogInteriorLog(
  args: {
    pedido: string; nomeMotorista: string; idsVolumes: ParIdVolume[]; linkCorrida?: string; peca?: string;
    observacao?: string; nfAnexoBase64?: string; nfAnexoNome?: string; csvAnexoBase64?: string; csvAnexoNome?: string;
  },
  usuarioId: string,
): Promise<{ mecanilogId: string }> {
  if (!args.pedido?.trim()) throw new Error('Pedido é obrigatório.');
  if (!args.nomeMotorista?.trim()) throw new Error('Motorista é obrigatório.');

  const [id] = await proximoIdComPrefixo(ABAS.MECANILOG, PREFIXOS_MECANILOG_POR_TIPO.INTERIOR_LOG, PREFIXOS[ABAS.MECANILOG].largura);
  const [chegadaId] = await proximoId(ABAS.MECANILOG_CHEGADAS);
  const { nfAnexoUrl, csvAnexoUrl } = await uploadAnexosChegada(chegadaId, args);
  const agoraIso = agora();

  await anexar(ABAS.MECANILOG, [{
    mecanilog_id: id, tipo: TIPO_MECANILOG.INTERIOR_LOG, pedido: args.pedido.trim(),
    status: STATUS_MECANILOG.AGUARDANDO_ESTOQUE,
    nome_motorista: '', id_informado: '', peca: '', link_corrida: '',
    etiqueta_loggi_codigo: '', qtd_volumes_texto: '',
    criado_em: agoraIso, criado_por: usuarioId, atualizado_em: agoraIso,
    indicado_estoque_em: agoraIso, indicado_estoque_por: usuarioId,
    recebido_em: '', recebido_por: '',
    etiqueta_impressa_em: '', etiqueta_impressa_por: '',
    pronto_envio_em: '', pronto_envio_por: '',
    observacao: '', volumes_conferidos_em: '', volumes_conferidos_por: '', despachado_em: '', despachado_por: '',
  }]);

  await anexar(ABAS.MECANILOG_CHEGADAS, [{
    chegada_id: chegadaId, mecanilog_id: id, nome_motorista: args.nomeMotorista.trim(),
    ids_volumes: serializarIdsVolumes(args.idsVolumes || []),
    nf_anexo_url: nfAnexoUrl, nf_anexo_nome: args.nfAnexoNome || '',
    csv_anexo_url: csvAnexoUrl, csv_anexo_nome: args.csvAnexoNome || '',
    link_corrida: args.linkCorrida || '', registrado_por: usuarioId, criado_em: agoraIso,
    peca: args.peca?.trim() || '', observacao: args.observacao?.trim() || '',
  }]);

  return { mecanilogId: id };
}

/**
 * Edita um card ainda não conferido pelo Estoque — só perfil LOGISTICA (ou
 * um admin) pode mexer, e dentro disso só quem criou (ou um admin). Comum
 * Log bloqueia em `indicado_estoque_em` (nunca é
 * preenchido pra esse tipo, então fica sempre editável). Interior Log
 * (Expansão Log) já nasce com `indicado_estoque_em` preenchido (ver
 * criarMecanilogInteriorLog — não existe mais um "Indicar Estoque" manual
 * separado), então bloqueia em `recebido_em` (Etapa 3 do Estoque, "indicar
 * pra Logística que está conferido") — o pedido ainda pode ter o número
 * corrigido enquanto o Estoque está conferindo as chegadas. Interior Log só
 * edita `pedido`: motorista/ID/peça de cada chegada parcial vivem em
 * `mecanilog_chegadas`, não aqui — ver criarMecanilogInteriorLog.
 */
export async function atualizarMecanilog(
  mecanilogId: string,
  args: {
    pedido: string; nomeMotorista?: string; idInformado?: string; peca?: string;
    linkCorrida?: string; observacao?: string;
  },
  usuarioId: string,
  permissoes: string[] = [],
  perfil?: string,
): Promise<{ mecanilogId: string }> {
  if (perfil !== PERFIL.LOGISTICA && !permissoes.includes('admin')) {
    throw new Error('Só a Logística (ou um admin) pode editar registros do Mecanilog.');
  }
  const cards = await lerAba(ABAS.MECANILOG, { semCache: true });
  const card = cards.find((c) => c.mecanilog_id === mecanilogId);
  if (!card) throw new Error('Card não encontrado.');
  if (card.criado_por !== usuarioId && !permissoes.includes('admin')) {
    throw new Error('Só quem criou o registro (ou um admin) pode editá-lo.');
  }
  const bloqueado = card.tipo === TIPO_MECANILOG.INTERIOR_LOG ? !!card.recebido_em : !!card.indicado_estoque_em;
  if (bloqueado) {
    throw new Error('Esse registro já foi conferido pelo estoque e não pode mais ser editado.');
  }
  if (!args.pedido?.trim()) throw new Error('Informe o pedido.');

  const mudancas: Record<string, any> = { pedido: args.pedido.trim(), atualizado_em: agora() };
  if (card.tipo === TIPO_MECANILOG.COMUM_LOG) {
    if (!args.nomeMotorista?.trim()) throw new Error('Informe o nome do motorista.');
    mudancas.nome_motorista = args.nomeMotorista.trim();
    mudancas.id_informado = args.idInformado?.trim() || '';
    mudancas.peca = args.peca?.trim() || '';
    mudancas.link_corrida = args.linkCorrida?.trim() || '';
    mudancas.observacao = args.observacao?.trim() || '';
  }

  await atualizarLinha(ABAS.MECANILOG, card.__linha, mudancas, card);
  return { mecanilogId };
}

/**
 * Exclui um card ainda não indicado pro estoque (mesma régua de
 * atualizarMecanilog acima) — cobre o caso de uma corrida lançada por engano
 * ou cancelada antes de chegar no Estoque, sem precisar passar pelo fluxo
 * inteiro só pra "sumir" com um registro que nunca devia existir. Interior
 * Log arrasta as chegadas junto (maior linha primeiro, mesma regra de
 * excluirCardQuarentena: excluir uma linha desloca o índice das que vêm
 * depois, na mesma aba).
 */
export async function excluirMecanilog(
  mecanilogId: string, usuarioId: string, permissoes: string[] = [], perfil?: string,
): Promise<{ mecanilogId: string }> {
  if (perfil !== PERFIL.LOGISTICA && !permissoes.includes('admin')) {
    throw new Error('Só a Logística (ou um admin) pode excluir registros do Mecanilog.');
  }
  const cards = await lerAba(ABAS.MECANILOG, { semCache: true });
  const card = cards.find((c) => c.mecanilog_id === mecanilogId);
  if (!card) throw new Error('Card não encontrado.');
  if (card.criado_por !== usuarioId && !permissoes.includes('admin')) {
    throw new Error('Só quem criou o registro (ou um admin) pode excluí-lo.');
  }
  // Mesma régua de atualizarMecanilog (ver comentário lá) — Interior Log
  // bloqueia em `recebido_em`, não em `indicado_estoque_em`.
  const bloqueado = card.tipo === TIPO_MECANILOG.INTERIOR_LOG ? !!card.recebido_em : !!card.indicado_estoque_em;
  if (bloqueado) {
    throw new Error('Esse registro já foi conferido pelo estoque e não pode mais ser excluído.');
  }

  const chegadas = (await lerAba(ABAS.MECANILOG_CHEGADAS, { semCache: true }))
    .filter((c) => c.mecanilog_id === mecanilogId)
    .sort((a, b) => b.__linha - a.__linha);
  for (const chegada of chegadas) await excluirLinha(ABAS.MECANILOG_CHEGADAS, chegada.__linha);

  await excluirLinha(ABAS.MECANILOG, card.__linha);
  return { mecanilogId };
}

export async function registrarChegadaMecanilog(
  mecanilogId: string,
  args: { nomeMotorista: string; idsVolumes: ParIdVolume[]; linkCorrida?: string; peca?: string; observacao?: string;
    nfAnexoBase64?: string; nfAnexoNome?: string; csvAnexoBase64?: string; csvAnexoNome?: string },
  usuarioId: string,
): Promise<{ chegadaId: string }> {
  if (!args.nomeMotorista?.trim()) throw new Error('Motorista é obrigatório.');
  const cards = await lerAba(ABAS.MECANILOG, { semCache: true });
  const card = cards.find((c) => c.mecanilog_id === mecanilogId);
  if (!card) throw new Error('Card não encontrado.');
  if (card.tipo !== TIPO_MECANILOG.INTERIOR_LOG) {
    throw new Error('Só é possível registrar chegada em um pedido Interior Log.');
  }
  // Só existe por compatibilidade com card aberto antes da 1ª chegada passar
  // a nascer junto da criação (ver criarMecanilogInteriorLog) — registro
  // novo nunca passa por EM_RECEBIMENTO, então nunca chama isso.
  if (card.status !== STATUS_MECANILOG.EM_RECEBIMENTO) {
    throw new Error('Só é possível registrar chegada enquanto o pedido está em recebimento.');
  }

  const [chegadaId] = await proximoId(ABAS.MECANILOG_CHEGADAS);
  const { nfAnexoUrl, csvAnexoUrl } = await uploadAnexosChegada(chegadaId, args);

  await anexar(ABAS.MECANILOG_CHEGADAS, [{
    chegada_id: chegadaId, mecanilog_id: mecanilogId, nome_motorista: args.nomeMotorista.trim(),
    ids_volumes: serializarIdsVolumes(args.idsVolumes || []),
    nf_anexo_url: nfAnexoUrl, nf_anexo_nome: args.nfAnexoNome || '',
    csv_anexo_url: csvAnexoUrl, csv_anexo_nome: args.csvAnexoNome || '',
    link_corrida: args.linkCorrida || '', registrado_por: usuarioId, criado_em: agora(),
    peca: args.peca?.trim() || '', observacao: args.observacao?.trim() || '',
  }]);

  return { chegadaId };
}

/**
 * Edita motorista/IDs-volumes/peça/link da corrida/observação de UMA
 * chegada já registrada — cobre o caso de motorista cancelar e Logística
 * precisar trocar o nome por outro antes do Estoque confirmar a chegada.
 * Só quem registrou (ou um admin) pode editar, e só enquanto `conferido_em`
 * estiver vazio — depois que o Estoque já confirmou fisicamente aquela
 * chegada (arrastar, ver conferirChegadaMecanilog), editar o motorista
 * desmentiria uma confirmação que já aconteceu. Anexos (NF/CSV) não são
 * editáveis por aqui — só na criação da chegada.
 */
export async function atualizarChegadaMecanilog(
  mecanilogId: string, chegadaId: string,
  args: { nomeMotorista: string; idsVolumes: ParIdVolume[]; linkCorrida?: string; peca?: string; observacao?: string },
  usuarioId: string,
  permissoes: string[] = [],
  perfil?: string,
): Promise<{ chegadaId: string }> {
  if (perfil !== PERFIL.LOGISTICA && !permissoes.includes('admin')) {
    throw new Error('Só a Logística (ou um admin) pode editar chegadas do Mecanilog.');
  }
  if (!args.nomeMotorista?.trim()) throw new Error('Motorista é obrigatório.');
  const chegadas = await lerChegadasCruas(mecanilogId);
  const chegada = chegadas.find((c) => c.chegada_id === chegadaId);
  if (!chegada) throw new Error('Chegada não encontrada.');
  if (chegada.registrado_por !== usuarioId && !permissoes.includes('admin')) {
    throw new Error('Só quem registrou a chegada (ou um admin) pode editá-la.');
  }
  if (chegada.conferido_em) {
    throw new Error('Essa chegada já foi conferida pelo estoque e não pode mais ser editada.');
  }

  await atualizarLinha(ABAS.MECANILOG_CHEGADAS, chegada.__linha, {
    nome_motorista: args.nomeMotorista.trim(), ids_volumes: serializarIdsVolumes(args.idsVolumes || []),
    link_corrida: args.linkCorrida?.trim() || '', peca: args.peca?.trim() || '',
    observacao: args.observacao?.trim() || '',
  }, chegada);
  return { chegadaId };
}

export async function indicarEstoqueMecanilog(
  mecanilogId: string, usuarioId: string,
): Promise<{ mecanilogId: string }> {
  const cards = await lerAba(ABAS.MECANILOG, { semCache: true });
  const card = cards.find((c) => c.mecanilog_id === mecanilogId);
  if (!card) throw new Error('Card não encontrado.');
  if (card.status !== STATUS_MECANILOG.EM_RECEBIMENTO) {
    throw new Error('Só é possível indicar pro estoque um pedido em recebimento.');
  }
  const chegadas = await lerChegadasCruas(mecanilogId);
  if (!chegadas.length) throw new Error('Registre pelo menos 1 chegada antes de indicar pro estoque.');

  await atualizarLinha(ABAS.MECANILOG, card.__linha, {
    status: STATUS_MECANILOG.AGUARDANDO_ESTOQUE, atualizado_em: agora(),
    indicado_estoque_em: agora(), indicado_estoque_por: usuarioId,
  }, card);
  return { mecanilogId };
}

/**
 * Confirma UMA chegada específica como já conferida fisicamente pelo Estoque
 * — gesto de "arrastar pra confirmar" no detalhe do card (ver
 * ChegadaConferir em PainelMecanilog.tsx). Idempotente: chegada já conferida
 * não lança erro nem regrava, só devolve como já estava — importante porque
 * o gesto de swipe pode disparar 2x em cliques/toques rápidos.
 */
export async function conferirChegadaMecanilog(
  mecanilogId: string, chegadaId: string, usuarioId: string,
): Promise<{ chegadaId: string }> {
  const cards = await lerAba(ABAS.MECANILOG, { semCache: true });
  const card = cards.find((c) => c.mecanilog_id === mecanilogId);
  if (!card) throw new Error('Card não encontrado.');
  if (card.status !== STATUS_MECANILOG.AGUARDANDO_ESTOQUE) {
    throw new Error('Só é possível conferir chegada de um pedido aguardando estoque.');
  }
  const chegadas = await lerChegadasCruas(mecanilogId);
  const chegada = chegadas.find((c) => c.chegada_id === chegadaId);
  if (!chegada) throw new Error('Chegada não encontrada.');
  if (chegada.conferido_em) return { chegadaId };

  await atualizarLinha(ABAS.MECANILOG_CHEGADAS, chegada.__linha, {
    conferido_em: agora(), conferido_por: usuarioId,
  }, chegada);
  return { chegadaId };
}

/**
 * Etapa 2 do Estoque: conferir os volumes recebidos — só depois que TODA
 * chegada (motorista) já foi conferida individualmente (ver
 * conferirChegadaMecanilog). Idempotente, mesmo motivo de
 * conferirChegadaMecanilog (clique duplo não deve lançar erro).
 */
export async function conferirVolumesMecanilog(
  mecanilogId: string, usuarioId: string,
): Promise<{ mecanilogId: string }> {
  const cards = await lerAba(ABAS.MECANILOG, { semCache: true });
  const card = cards.find((c) => c.mecanilog_id === mecanilogId);
  if (!card) throw new Error('Card não encontrado.');
  if (card.status !== STATUS_MECANILOG.AGUARDANDO_ESTOQUE) {
    throw new Error('Só é possível conferir volumes de um pedido aguardando estoque.');
  }
  const chegadas = await lerChegadasCruas(mecanilogId);
  if (!chegadas.length || chegadas.some((c) => !c.conferido_em)) {
    throw new Error('Confirme o recebimento de cada motorista antes de conferir os volumes.');
  }
  if (card.volumes_conferidos_em) return { mecanilogId };

  await atualizarLinha(ABAS.MECANILOG, card.__linha, {
    atualizado_em: agora(), volumes_conferidos_em: agora(), volumes_conferidos_por: usuarioId,
  }, card);
  return { mecanilogId };
}

/** Etapa 3 do Estoque: indicar pra Logística que está conferido. */
export async function confirmarRecebidoMecanilog(
  mecanilogId: string, usuarioId: string,
): Promise<{ mecanilogId: string }> {
  const cards = await lerAba(ABAS.MECANILOG, { semCache: true });
  const card = cards.find((c) => c.mecanilog_id === mecanilogId);
  if (!card) throw new Error('Card não encontrado.');
  if (card.status !== STATUS_MECANILOG.AGUARDANDO_ESTOQUE) {
    throw new Error('Só é possível confirmar recebido um pedido aguardando estoque.');
  }
  if (!card.volumes_conferidos_em) {
    throw new Error('Confira os volumes antes de indicar pra Logística.');
  }
  // Interior Log só libera "Recebido" pro pedido INTEIRO depois que CADA
  // chegada (motorista) já foi conferida individualmente — senão um
  // motorista que ainda não chegou passa batido junto com quem já chegou.
  const chegadas = await lerChegadasCruas(mecanilogId);
  if (!chegadas.length || chegadas.some((c) => !c.conferido_em)) {
    throw new Error('Confirme o recebimento de cada motorista antes de marcar como recebido.');
  }
  // A notificação pros usuários de Logística (sino) é feita no FRONTEND, lendo
  // cards em PRONTO_EMBALAGEM (ver Notificacoes.tsx) — nada extra aqui.
  await atualizarLinha(ABAS.MECANILOG, card.__linha, {
    status: STATUS_MECANILOG.PRONTO_EMBALAGEM, atualizado_em: agora(),
    recebido_em: agora(), recebido_por: usuarioId,
  }, card);
  return { mecanilogId };
}

export async function imprimirEtiquetaMecanilog(
  mecanilogId: string, args: { codigoLoggi: string; qtdVolumesTexto: string }, usuarioId: string,
): Promise<{ mecanilogId: string }> {
  const cards = await lerAba(ABAS.MECANILOG, { semCache: true });
  const card = cards.find((c) => c.mecanilog_id === mecanilogId);
  if (!card) throw new Error('Card não encontrado.');
  if (card.status !== STATUS_MECANILOG.PRONTO_EMBALAGEM) {
    throw new Error('Só é possível imprimir etiqueta de um pedido pronto para embalagem.');
  }

  const linhas = gerarLinhasEtiquetaMecanilog({
    pedido: card.pedido, codigoLoggi: args.codigoLoggi, qtdVolumesTexto: args.qtdVolumesTexto,
  });
  // Reaproveita o pipeline "Avulsa" da Etiquetagem já existente — zero
  // mudança nele (ver suposição 5 do plano).
  await enviarCsvParaPastaEtiquetas(NOME_CSV_ETIQUETAS.AVULSA, gerarCsvEtiquetas(linhas));

  // Não muda status: permite reimprimir sem perder a posição no fluxo.
  await atualizarLinha(ABAS.MECANILOG, card.__linha, {
    etiqueta_loggi_codigo: args.codigoLoggi, qtd_volumes_texto: args.qtdVolumesTexto,
    atualizado_em: agora(), etiqueta_impressa_em: agora(), etiqueta_impressa_por: usuarioId,
  }, card);
  return { mecanilogId };
}

/**
 * Estoque libera o pedido pro acionamento — só depois da etiqueta Loggi já
 * impressa pelo menos 1 vez (reimprimir não muda status, ver
 * imprimirEtiquetaMecanilog). Até aqui "Acionado" é só uma etapa que ainda
 * não começou pra Logística; liberar é o que a deixa disponível — ela só
 * COMPLETA depois que a própria Logística confirmar que acionou (ver
 * marcarProntoEnvioMecanilog).
 */
export async function liberarAcionamentoMecanilog(
  mecanilogId: string, usuarioId: string,
): Promise<{ mecanilogId: string }> {
  const cards = await lerAba(ABAS.MECANILOG, { semCache: true });
  const card = cards.find((c) => c.mecanilog_id === mecanilogId);
  if (!card) throw new Error('Card não encontrado.');
  if (card.status !== STATUS_MECANILOG.PRONTO_EMBALAGEM) {
    throw new Error('Só é possível liberar pro acionamento um pedido conferido.');
  }
  if (!card.etiqueta_impressa_em) {
    throw new Error('Imprima a etiqueta antes de liberar pro acionamento.');
  }
  await atualizarLinha(ABAS.MECANILOG, card.__linha, {
    status: STATUS_MECANILOG.LIBERADO_ACIONAMENTO, atualizado_em: agora(),
    liberado_acionamento_em: agora(), liberado_acionamento_por: usuarioId,
  }, card);
  return { mecanilogId };
}

/** Logística confirma que acionou — completa a etapa "Acionado" (ver liberarAcionamentoMecanilog acima). */
export async function marcarProntoEnvioMecanilog(
  mecanilogId: string, usuarioId: string,
): Promise<{ mecanilogId: string }> {
  const cards = await lerAba(ABAS.MECANILOG, { semCache: true });
  const card = cards.find((c) => c.mecanilog_id === mecanilogId);
  if (!card) throw new Error('Card não encontrado.');
  if (card.status !== STATUS_MECANILOG.LIBERADO_ACIONAMENTO) {
    throw new Error('Só é possível confirmar o acionamento de um pedido liberado pelo estoque.');
  }
  await atualizarLinha(ABAS.MECANILOG, card.__linha, {
    status: STATUS_MECANILOG.PRONTO_ENVIO, atualizado_em: agora(),
    pronto_envio_em: agora(), pronto_envio_por: usuarioId,
  }, card);
  return { mecanilogId };
}

/** Etapa 4 do Estoque, fim do fluxo: despachar quando o carro chega. */
export async function despacharMecanilog(
  mecanilogId: string, usuarioId: string,
): Promise<{ mecanilogId: string }> {
  const cards = await lerAba(ABAS.MECANILOG, { semCache: true });
  const card = cards.find((c) => c.mecanilog_id === mecanilogId);
  if (!card) throw new Error('Card não encontrado.');
  if (card.status !== STATUS_MECANILOG.PRONTO_ENVIO) {
    throw new Error('Só é possível despachar um pedido acionado, aguardando despacho.');
  }
  await atualizarLinha(ABAS.MECANILOG, card.__linha, {
    status: STATUS_MECANILOG.DESPACHADO, atualizado_em: agora(),
    despachado_em: agora(), despachado_por: usuarioId,
  }, card);
  return { mecanilogId };
}
