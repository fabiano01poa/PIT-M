/**
 * Regras de negócio que não dependem do Sheets diretamente.
 */
import { lerAba } from './db';
import {
  ABAS, ESTADOS_PECA_GENERICO, MODAL_LALAMOVE, ORIGEM_GENERICO, STATUS_ITEM, TIPO_LOGISTICA_LALAMOVE,
} from './schema';

// Faixa Unicode dos acentos combinantes (U+0300–U+036F), construída por
// código em vez de caractere literal — evita problema de encoding no editor.
const INICIO_DIACRITICO = String.fromCharCode(0x0300);
const FIM_DIACRITICO = String.fromCharCode(0x036f);
const DIACRITICOS = new RegExp(`[${INICIO_DIACRITICO}-${FIM_DIACRITICO}]`, 'g');

export function normalizar(s: string): string {
  return String(s || '').normalize('NFD').replace(DIACRITICOS, '').toUpperCase().trim();
}

/** Minúscula, sem acento, sem espaço sobrando — preserva hífen e barra. */
function paraComparar(s: string): string {
  return String(s || '').normalize('NFD').replace(DIACRITICOS, '')
    .toLowerCase().trim().replace(/\s+/g, ' ');
}

/**
 * Lista fechada, mantida com o time de operação.
 *
 * A peça precisa COMEÇAR com uma dessas palavras pra ser Carro — não basta
 * conter. Essa distinção é a regra inteira, e existe porque o nome da peça
 * costuma dizer o que ela É pela primeira palavra, e o resto só qualifica:
 *
 *   "Disco de Freio"               -> Carro (é um disco)
 *   "Bucha da Bandeja"             -> Moto  (é uma bucha, não uma bandeja)
 *   "Kit de Reparo do Amortecedor" -> Moto  (é um kit de reparo)
 *   "Mangueira Radiador"           -> Moto  (é uma mangueira)
 *
 * Buscar como substring em qualquer posição — como era antes — classificava
 * errado exatamente esses casos: "amortecedor" e "virabrequim" existem tanto
 * em carro quanto em moto, e "band" chegava a casar com "Banda Larga" de
 * sonda lambda. Por isso saíram da lista também 'mola', 'lant', 'virabrequim'
 * e 'porta-mala': são peças de qualquer veículo, não indicador de Carro.
 *
 * O preço dessa regra é o falso negativo quando o nome traz o modelo do carro
 * na frente ("FIT 18/21 P/CHOQUE TRAS" cai em Moto). NÃO tente resolver isso
 * afrouxando o casamento aqui — já foi tentado, e traz os falsos positivos
 * acima de volta. Quem resolve é a tabela de exceções (ver classificarModal).
 *
 * As variantes sem "de" ("disco freio"), abreviadas ("p/choque") e no plural
 * (tratado em comecaComPalavra) não são regra nova: são a mesma palavra da
 * lista escrita do jeito que a extração escreve.
 */
const PALAVRAS_CARRO = [
  'radiador', 'ventoinha', 'eletroventilador', 'ventilador',
  'bandeja', 'band',
  'choque', 'para-choque', 'para choque', 'parachoque', 'p/choque', 'p-choque',
  'lama', 'para-lama', 'para lama', 'paralama', 'p/lama',
  'barro', 'para-barro', 'para barro', 'parabarro', 'p/barro',
  'porta', 'grade', 'grade de radiador', 'grade radiador',
  'pneu', 'roda', 'calota',
  'cubo', 'cubo de roda', 'cubo roda',
  'amort', 'amortecedor',
  'disc', 'disco', 'disco de freio', 'disco freio',
  'embreagem', 'kit de embreagem', 'kit embreagem',
  'semi-eixo', 'semi eixo',
  'caixa de direcao', 'caixa direcao', 'caixa de dir',
  'farol', 'farois', 'lanterna',
].map(paraComparar);

/** Plural: a extração escreve tanto "RADIADOR" quanto "RADIADORES". */
const SUFIXOS_PLURAL = ['', 's', 'es'];

/**
 * Começa com a palavra (aceitando plural) e termina em limite de palavra.
 * O limite é o que impede 'disc' de casar com "Disco" e 'band' com "Banda
 * Larga" — sem ele a lista inteira vira busca por substring de novo.
 */
function comecaComPalavra(texto: string, palavra: string): boolean {
  for (const sufixo of SUFIXOS_PLURAL) {
    const alvo = palavra + sufixo;
    if (!texto.startsWith(alvo)) continue;
    const seguinte = texto.charAt(alvo.length);
    if (seguinte === '' || seguinte === ' ' || seguinte === '-' || seguinte === '/') return true;
  }
  return false;
}

/**
 * Fornecedores com várias filiais cadastradas que, na rota, são UM ponto só.
 *
 * A COBRA tem filiais cadastradas separadas (COBRA ITAQUAQUECETUBA, COBRA OSASCO,
 * COBRA SANTO AMARO...), mas a devolução de todas vai pro mesmo endereço, em
 * Guarulhos. Roteirizar cada filial como parada própria contava ponto a mais
 * (e cobrança a mais) no CSV da transportadora e no registro da rota. A regra
 * é pelo NOME: filial nova da COBRA que for cadastrada já entra no ponto único,
 * sem mexer em código.
 */
const MATRIZES_FORNECEDOR: { prefixo: string; matriz: string }[] = [
  { prefixo: 'cobra', matriz: 'COBRA GUARULHOS' },
];

/** Nome do ponto único do fornecedor, ou null quando ele é um ponto por si só. */
export function matrizDoFornecedor(nome: string): string | null {
  const n = paraComparar(nome);
  const achada = MATRIZES_FORNECEDOR.find((m) => n === m.prefixo || n.startsWith(`${m.prefixo} `));
  return achada ? achada.matriz : null;
}

/** Chave com que uma peça é gravada/consultada na tabela de exceções. */
export function chaveExcecaoModal(peca: string): string {
  return paraComparar(peca);
}

/**
 * Nenhuma lista de palavras acerta 100% — "Mangueira Radiador" (Moto) e
 * "FIT 18/21 P/CHOQUE" (Carro) têm exatamente o mesmo formato pra um
 * casamento de texto, e só o time sabe separar. Por isso a correção manual
 * feita na tela é gravada em `excecoes` e passa na frente da lista: a peça
 * que uma pessoa já decidiu nunca mais é adivinhada.
 */
export function classificarModal(
  peca: string, excecoes?: ReadonlyMap<string, 'CARRO' | 'MOTO'>,
): 'CARRO' | 'MOTO' {
  const p = paraComparar(peca);
  if (!p) return 'MOTO';
  const decidida = excecoes?.get(p);
  if (decidida) return decidida;
  return PALAVRAS_CARRO.some((kw) => comecaComPalavra(p, kw)) ? 'CARRO' : 'MOTO';
}

/**
 * Converte texto de valor monetário pra número, aceitando tanto "216.42"
 * (ponto decimal — como vem de extrações do sistema de devolução, formatado
 * como Dólar) quanto "216,42" (vírgula decimal — formato BR). O Sheets às
 * vezes reformata um valor colado conforme o locale da planilha, trocando o
 * separador sem a gente pedir — por isso nunca usar Number() direto num
 * valor que veio de colagem externa (`entrada_rota`/`entrada_rota_fornecedor`
 * ou `tarifas` digitada à mão): quando o separador vira o "errado", Number()
 * devolve NaN e o valor some silenciosamente das contas do dashboard.
 */
export function paraNumero(raw: unknown): number {
  if (typeof raw === 'number') return raw;
  const s0 = String(raw ?? '').trim().replace(/[^\d.,-]/g, '');
  if (!s0) return 0;

  let s = s0;
  const temVirgula = s.includes(',');
  const temPonto = s.includes('.');

  if (temVirgula && temPonto) {
    // Os dois aparecem: o que vem por último é o separador decimal.
    s = s.lastIndexOf(',') > s.lastIndexOf('.')
      ? s.replace(/\./g, '').replace(',', '.')
      : s.replace(/,/g, '');
  } else if (temVirgula) {
    s = s.replace(',', '.');
  } else if (temPonto) {
    // Só ponto: com mais de um, ou um só com exatamente 3 dígitos depois
    // (agrupamento de milhar, ex. "1.234"), é separador de milhar — remove.
    // Um único ponto com 1, 2 ou 4+ dígitos depois é decimal (ex. "216.4167").
    const grupos = s.split('.');
    const ultimo = grupos[grupos.length - 1];
    if (grupos.length > 2 || ultimo.length === 3) s = s.replace(/\./g, '');
  }

  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Valor em reais no formato BR de planilha: 2 casas, vírgula decimal ("40,51").
 * Planilha pt-BR trata "40.51" como texto/data, então o que vai pra uma
 * planilha (a nossa ou a de estoque externa) sai sempre por aqui.
 * Vazio continua vazio.
 */
export function formatarReaisBR(raw: unknown): string {
  if (raw === '' || raw === null || raw === undefined) return '';
  return paraNumero(raw).toFixed(2).replace('.', ',');
}

/**
 * Converte valor monetário que vem SEMPRE em formato Dólar (extração do
 * sistema de devolução: ponto é decimal, vírgula — se aparecer — é milhar).
 * Diferente de paraNumero(): nunca trata um ponto único como separador de
 * milhar, mesmo com 3+ dígitos depois dele (ex. "159.486" é 159.486, não
 * 159486) — essa ambiguidade só existe pra valor digitado à mão em formato
 * BR (vírgula decimal), que não é o caso da extração.
 */
export function paraNumeroDolar(raw: unknown): number {
  if (typeof raw === 'number') return raw;
  const s0 = String(raw ?? '').trim().replace(/[^\d.,-]/g, '');
  if (!s0) return 0;
  const semMilhar = s0.replace(/,/g, '');
  const n = Number(semMilhar);
  return Number.isFinite(n) ? n : 0;
}

/**
 * "data_solicitacao" vem da extração como texto BR (dd/mm/aaaa) — nunca em
 * ISO. Comparar isso direto com filtro de data (que é sempre ISO aaaa-mm-dd)
 * com `<`/`>` de string dá resultado sem sentido (formatos diferentes), e foi
 * o motivo de "clientes com mais devolução" sumir ao filtrar um mês no
 * Dashboard. Devolve '' pra entrada vazia/irreconhecível, nunca lixo.
 */
export function paraDataISO(raw: unknown): string {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  const br = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (br) return `${br[3]}-${br[2].padStart(2, '0')}-${br[1].padStart(2, '0')}`;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  return '';
}

/** Tarifa vigente pra (modal, provedor, praça) numa data — nunca hardcode valor no código. */
export async function buscarTarifaVigente(
  modal: string, provedor: string, praca: string, dataISO: string,
): Promise<number | null> {
  const tarifas = await lerAba(ABAS.TARIFAS);
  const candidatas = tarifas.filter((t) =>
    t.modal === modal && t.provedor === provedor && t.praca === praca &&
    t.vigencia_inicio <= dataISO && (!t.vigencia_fim || t.vigencia_fim >= dataISO));
  if (!candidatas.length) return null;
  candidatas.sort((a, b) => (a.vigencia_inicio < b.vigencia_inicio ? 1 : -1));
  const valor = paraNumero(candidatas[0].valor);
  return valor > 0 ? valor : null;
}

/**
 * Decide se um Item ID que já existe no banco deve ser ignorado (duplicata)
 * no import de entrada_rota, ou se deve reativar pra AGUARDANDO_AUDITORIA.
 *
 * Regra do negócio, confirmada pelo usuário: item que JÁ FOI ACIONADO e volta
 * a aparecer na extração é sinal de que aquela tentativa não deu certo — a
 * extração só relista o que o sistema de devolução ainda não fechou. Por isso
 * ele tem que cair na Auditoria, onde a sinalização de acionamento anterior
 * aparece e a pessoa investiga e decide (rotear de novo ou mandar pra
 * Quarentena). Ignorar esse caso por "protocolo igual" escondia justamente as
 * tentativas falhas: um import de 267 linhas chegou a barrar 107 assim.
 *
 * Só ignora quando não há o que investigar:
 * 1. Item em QUARENTENA, num card de LEMBRETE Lalamove ou em VALIDACAO_ESTOQUE
 *    — já tem decisão em andamento; reativar abriria uma segunda frente pro
 *    mesmo item. (Validação de estoque é justamente uma investigação aberta:
 *    devolver o item pra auditoria a cada import atropelaria a conferência.)
 * 2. Item AINDA NÃO ACIONADO (aguardando import, aguardando auditoria ou
 *    pendente) com o mesmo protocolo — é a mesma extração importada de novo
 *    antes de o item ir pra rota, sem informação nova. AGUARDANDO_IMPORT entra
 *    nessa lista porque é literalmente o mesmo caso: a linha veio no arquivo e
 *    ainda não virou nada; reimportar não acrescenta.
 *
 * Todo o resto reativa: EM_ROTA, COLETADO, BAIXADO e CANCELADO, com protocolo
 * igual ou diferente. EM_ROTA é justamente o caso principal — item acionado
 * que continua na extração é item que o estoque ainda não recebeu.
 */
export function deveIgnorarItemRepetido(
  statusAtual: string, protocoloAtual: string, protocoloNovo: string,
): boolean {
  if (statusAtual === STATUS_ITEM.QUARENTENA || statusAtual === STATUS_ITEM.LEMBRETE_LALAMOVE
    || statusAtual === STATUS_ITEM.VALIDACAO_ESTOQUE) return true;
  const aindaNaoAcionado = statusAtual === STATUS_ITEM.AGUARDANDO_IMPORT
    || statusAtual === STATUS_ITEM.AGUARDANDO_AUDITORIA
    || statusAtual === STATUS_ITEM.PENDENTE;
  return aindaNaoAcionado && protocoloAtual === protocoloNovo;
}

/**
 * Só protocolo "RET-" (retirada) entra no fluxo de auditoria/rota deste
 * sistema — "DEV-" (devolução) é outro tipo de solicitação, que não deve
 * ser roteirizada aqui. Confirmado pelo usuário depois de achar 7 itens
 * "DEV-" que já tinham vazado pra Quarentena/Lembrete Lalamove antes dessa
 * regra existir (ver importarEntradaRota em service.ts, onde a linha nem
 * chega a virar item quando isso dá falso).
 */
export function protocoloEntraEmRota(protocolo: string): boolean {
  return String(protocolo || '').trim().toUpperCase().startsWith('RET-');
}

/**
 * O que o retorno da transportadora significa pra um item QUE JÁ ESTÁ NA
 * AUDITORIA. Essa precondição é o coração da regra e não é detalhe: quem decide
 * que a tentativa falhou continua sendo a extração do estoque (item que volta
 * nela cai na Auditoria, item que sai dela foi coletado). O relatório da
 * transportadora nunca coloca nem tira ninguém da Auditoria, só explica o
 * porquê de quem já caiu — regra confirmada pelo usuário, e é o que torna a
 * conciliação imune a entregador que preenche o app errado.
 *
 * Por isso as 4 classes:
 * - SEM_STATUS: o entregador finalizou o ponto sem marcar status nenhum. Não é
 *   erro de leitura do arquivo, é o preenchimento que falta; acontece rota
 *   inteira de uma vez (numa rota real, 16 pontos seguidos do mesmo entregador).
 * - PARCIAL: o ponto foi "Coletado parcial". A transportadora não diz QUAL peça
 *   ficou, então o item que voltou na extração é justamente a que ficou. Não é
 *   contradição nenhuma, é o esperado.
 * - INSUCESSO: a transportadora classificou o ponto como Erro. O motivo e a
 *   observação são a explicação que a Auditoria estava buscando no site.
 * - CONTRADICAO: o entregador marcou um status de sucesso, mas o item voltou na
 *   extração. Vale ouro justamente por ser contraditório: ou o entregador
 *   marcou errado, ou o estoque não registrou a entrada. Hoje não existe
 *   nenhum lugar no sistema onde isso apareça.
 */
export type ClasseRetornoRota = 'INSUCESSO' | 'PARCIAL' | 'CONTRADICAO' | 'SEM_STATUS';

export function classificarRetornoRota(
  statusTransportadora: string, ocorrencia: string,
): ClasseRetornoRota {
  const status = paraComparar(statusTransportadora);
  if (!status) return 'SEM_STATUS';
  if (status.includes('parcial')) return 'PARCIAL';
  return paraComparar(ocorrencia) === 'erro' ? 'INSUCESSO' : 'CONTRADICAO';
}

/**
 * Divide um valor total entre N paradas sem perder nem sobrar centavo — o
 * resto do arredondamento (sempre alguns centavos, nunca mais que isso) fica
 * na primeira parada, pra soma bater exatamente com o valor digitado.
 */
export function dividirValorEntreParadas(valorTotal: number, quantidade: number): number[] {
  if (quantidade <= 0) return [];
  const valorBase = Math.floor((valorTotal / quantidade) * 100) / 100;
  const resto = Math.round((valorTotal - valorBase * quantidade) * 100) / 100;
  return Array.from({ length: quantidade }, (_, i) => valorBase + (i === 0 ? resto : 0));
}

/**
 * IDs digitados no campo livre de uma corrida do Lalamove (avulsa ou
 * agrupada) — um por linha ou separados por vírgula/ponto-e-vírgula.
 */
export function dividirIds(texto: string): string[] {
  return String(texto || '')
    .split(/[\n,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function contarIds(texto: string): number {
  return dividirIds(texto).length;
}

/** Valor por ID de uma corrida avulsa — divide sem gerar Infinity/NaN quando não há ID. */
export function calcularValorPorId(valorCorrida: number, quantidadeId: number): number {
  if (!quantidadeId || quantidadeId <= 0) return 0;
  return Math.round((valorCorrida / quantidadeId) * 100) / 100;
}

const MESES_PT: Record<string, string> = {
  janeiro: '01', fevereiro: '02', marco: '03', abril: '04', maio: '05', junho: '06',
  julho: '07', agosto: '08', setembro: '09', outubro: '10', novembro: '11', dezembro: '12',
};

/**
 * Data do histórico manual do Lalamove pra ISO (aaaa-mm-dd).
 *
 * A planilha de origem tem DOIS formatos na mesma coluna, porque parte das
 * linhas foi colada do Slack e parte digitada à mão:
 *   "25/08/2026"
 *   "13 de agosto de 2026 às 10h59 BRT"
 *
 * Ler só o primeiro descartava 13 corridas de agosto/2026 — todas LALAMOVE,
 * todas válidas — sem erro nenhum na tela. Devolve null quando não reconhece,
 * e quem chama é obrigado a tratar: numa importação, linha que não parseia
 * tem que parar o processo, nunca sumir calada.
 */
export function parseDataHistoricoLalamove(raw: unknown): string | null {
  const texto = String(raw || '').trim();
  if (!texto) return null;

  const numerico = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(texto);
  if (numerico) {
    const [, d, m, a] = numerico;
    return `${a}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  const porExtenso = /^(\d{1,2})\s+de\s+([a-zç]+)\s+de\s+(\d{4})/i.exec(normalizar(texto).toLowerCase());
  if (porExtenso) {
    const [, d, mesNome, a] = porExtenso;
    const mes = MESES_PT[mesNome];
    if (mes) return `${a}-${mes}-${d.padStart(2, '0')}`;
  }

  return null;
}

export interface MesCusto { mes: string; custo: number; pontos: number }

export interface TrimestreComparativo {
  chave: string;
  rotulo: string;
  origem: 'HISTORICO' | 'SISTEMA' | 'PROJECAO';
  custoTotal: number;
  pontosTotal: number;
  custoMedioPorPonto: number;
  completo: boolean;
  meses: MesCusto[];
}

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

/**
 * Custo de rota (São Paulo, É Pra Já) dos 3 meses ANTES do PIT-M — dado
 * fixo, não vem do Sheets e não muda. Levantado só pra SP/EPJ: o Lalamove
 * não teve histórico apurado, então nenhuma comparação com esse trimestre
 * pode incluir Lalamove nem outra praça (ver calcularComparativoTrimestral).
 */
export const TRIMESTRE_PRE_SISTEMA: { mesInicio: string; meses: MesCusto[] } = {
  mesInicio: '2026-05',
  meses: [
    { mes: '2026-05', custo: 18810, pontos: 1040 },
    { mes: '2026-06', custo: 23684, pontos: 1189 },
    { mes: '2026-07', custo: 26734, pontos: 1487 },
  ],
};

const ABREV_MES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

function somarMeses(mes: string, n: number): string {
  const [ano, m] = mes.split('-').map(Number);
  const total = (m - 1) + n;
  const anoFinal = ano + Math.floor(total / 12);
  const mesFinal = (((total % 12) + 12) % 12) + 1;
  return `${anoFinal}-${String(mesFinal).padStart(2, '0')}`;
}

function rotuloTrimestre(mesInicio: string): string {
  const [anoInicio, mIni] = mesInicio.split('-').map(Number);
  const partes = [0, 1, 2].map((i) => {
    const total = (mIni - 1) + i;
    return { nome: ABREV_MES[total % 12], ano: anoInicio + Math.floor(total / 12) };
  });
  if (partes[0].ano === partes[2].ano) {
    return `${partes.map((p) => p.nome).join('-')}/${String(partes[0].ano).slice(2)}`;
  }
  return `${partes[0].nome}/${String(partes[0].ano).slice(2)}-${partes[2].nome}/${String(partes[2].ano).slice(2)}`;
}

/**
 * Agrupa o custo mensal (histórico fixo + sistema) em trimestres de 3 meses
 * consecutivos a partir de `TRIMESTRE_PRE_SISTEMA.mesInicio`, pra comparar
 * o custo de ANTES do PIT-M com o DEPOIS. `mesesSistema` já vem filtrado e
 * agregado no mesmo escopo do histórico (SP + É Pra Já — ver
 * getComparativoTrimestral em service.ts); aqui dentro não há mais nenhum
 * filtro de praça/provedor, só bucket por mês.
 *
 * `hoje` (YYYY-MM) é parâmetro, não `new Date()`, pelo mesmo motivo de
 * `loteAtendeFiltro` ser testável sem mockar data. Mês sem dado nenhum
 * entra com zero — nunca quebra, só não conta nada naquele mês.
 *
 * Projeção (economia mantendo a média do último trimestre completo do
 * sistema) só existe quando já houve ao menos 1 trimestre do sistema
 * inteiramente fechado — sem isso, devolve `projecao: null` em vez de
 * estimar algo sobre dado incompleto.
 */
export function calcularComparativoTrimestral(mesesSistema: MesCusto[], hoje: string): ComparativoTrimestral {
  const custoPorMes = new Map<string, MesCusto>();
  for (const m of TRIMESTRE_PRE_SISTEMA.meses) custoPorMes.set(m.mes, m);
  for (const m of mesesSistema) if (!custoPorMes.has(m.mes)) custoPorMes.set(m.mes, m);

  const trimestres: TrimestreComparativo[] = [];
  let chave = TRIMESTRE_PRE_SISTEMA.mesInicio;
  while (chave <= hoje) {
    const mesesDoTrimestre = [0, 1, 2].map((i) => somarMeses(chave, i));
    const meses = mesesDoTrimestre.map((mes) => custoPorMes.get(mes) || { mes, custo: 0, pontos: 0 });
    const custoTotal = meses.reduce((s, m) => s + m.custo, 0);
    const pontosTotal = meses.reduce((s, m) => s + m.pontos, 0);
    const ehHistorico = chave === TRIMESTRE_PRE_SISTEMA.mesInicio;
    trimestres.push({
      chave,
      rotulo: ehHistorico ? `${rotuloTrimestre(chave)} (antes do PIT-M)` : rotuloTrimestre(chave),
      origem: ehHistorico ? 'HISTORICO' : 'SISTEMA',
      custoTotal,
      pontosTotal,
      custoMedioPorPonto: pontosTotal ? custoTotal / pontosTotal : 0,
      completo: mesesDoTrimestre[2] < hoje,
      meses,
    });
    chave = somarMeses(chave, 3);
  }

  const historico = trimestres[0];
  const baseProjecao = [...trimestres].reverse().find((t) => t.origem === 'SISTEMA' && t.completo);
  let projecao: ComparativoTrimestral['projecao'] = null;
  if (baseProjecao) {
    const QTD_TRIMESTRES_FUTUROS = 2;
    const economiaPorTrimestre = historico.custoTotal - baseProjecao.custoTotal;
    const trimestresCompletosSistema = trimestres.filter((t) => t.origem === 'SISTEMA' && t.completo).length;

    const trimestresFuturos: TrimestreComparativo[] = [];
    let chaveFutura = somarMeses(trimestres[trimestres.length - 1].chave, 3);
    for (let i = 0; i < QTD_TRIMESTRES_FUTUROS; i++) {
      trimestresFuturos.push({
        chave: chaveFutura,
        rotulo: rotuloTrimestre(chaveFutura),
        origem: 'PROJECAO',
        custoTotal: baseProjecao.custoTotal,
        pontosTotal: baseProjecao.pontosTotal,
        custoMedioPorPonto: baseProjecao.custoMedioPorPonto,
        completo: false,
        meses: [],
      });
      chaveFutura = somarMeses(chaveFutura, 3);
    }

    projecao = {
      baseChave: baseProjecao.chave,
      custoMedioPorTrimestre: baseProjecao.custoTotal,
      pontosMedioPorTrimestre: baseProjecao.pontosTotal,
      economiaPorTrimestre,
      economiaAcumuladaProjetada: economiaPorTrimestre * (trimestresCompletosSistema + QTD_TRIMESTRES_FUTUROS),
      trimestresFuturos,
    };
  }

  return { trimestres, projecao };
}

/**
 * Mapeia o texto livre de "tipo de logística" do histórico antigo (planilha
 * manual) pro enum novo. Combinações sujas (ex. "ENVIO PARA O
 * CLIENTE,ENVIO PARA O FORNECEDOR") e qualquer valor não reconhecido caem em
 * OUTRO — nunca adivinha uma categoria errada.
 */
export function mapearTipoLogisticaHistorico(bruto: string): string {
  const n = normalizar(bruto);
  if (n === 'RETIRADA NO CLIENTE') return TIPO_LOGISTICA_LALAMOVE.RETIRADA_CLIENTE;
  if (n === 'ENVIO PARA O FORNECEDOR') return TIPO_LOGISTICA_LALAMOVE.ENVIO_FORNECEDOR;
  if (n === 'ENVIO PARA O CLIENTE') return TIPO_LOGISTICA_LALAMOVE.ENVIO_CLIENTE;
  if (n === 'COLETA NO FORNECEDOR' || n === 'FORNECEDOR COLETA') return TIPO_LOGISTICA_LALAMOVE.COLETA_FORNECEDOR;
  return TIPO_LOGISTICA_LALAMOVE.OUTRO;
}

/** tipo_rota inferido do tipo de logística — usado só na importação do histórico (que não tem essa coluna). */
export function inferirTipoRotaDeLogistica(tipoLogistica: string): 'CLIENTE' | 'FORNECEDOR' | '' {
  if (tipoLogistica === TIPO_LOGISTICA_LALAMOVE.RETIRADA_CLIENTE || tipoLogistica === TIPO_LOGISTICA_LALAMOVE.ENVIO_CLIENTE) return 'CLIENTE';
  if (tipoLogistica === TIPO_LOGISTICA_LALAMOVE.ENVIO_FORNECEDOR || tipoLogistica === TIPO_LOGISTICA_LALAMOVE.COLETA_FORNECEDOR) return 'FORNECEDOR';
  return '';
}

/**
 * Mapeia o "modal" livre do histórico antigo pro enum novo. "moto" vira
 * Lalago (decisão confirmada com o usuário — o histórico não distinguia
 * Lalago de LalaPro, categoria que só passou a existir com essa feature).
 */
export function mapearModalHistorico(bruto: string): string {
  const n = normalizar(bruto);
  if (n === 'CARRO') return MODAL_LALAMOVE.CARRO;
  if (n === 'UTILITARIO') return MODAL_LALAMOVE.UTILITARIO;
  if (n === 'CAMINHAO') return MODAL_LALAMOVE.CAMINHAO;
  if (n === 'MOTO') return MODAL_LALAMOVE.LALAGO;
  return MODAL_LALAMOVE.CARRO;
}

/**
 * Valor das peças e valor estornado de um recorte do dashboard, contando cada
 * Item ID UMA VEZ SÓ — na primeira vez em que ele foi acionado.
 *
 * Custo e valor de peça seguem regras diferentes de propósito:
 * - custo é por PONTO: o provedor cobra a corrida dando certo ou não, então
 *   toda tentativa entra no custo (isso é feito pelas paradas, não aqui);
 * - valor da peça é por ID: é a mesma peça em todas as tentativas. Somar de
 *   novo a cada tentativa inflaria o valor recuperado e a margem.
 *
 * A peça fica na PRIMEIRA tentativa pra que o histórico não mude depois: uma
 * rota salva continua mostrando o mesmo valor mesmo que o item volte e seja
 * roteirizado de novo. Antes o valor seguia o lote em que o item estava no
 * momento, e um item que voltava na extração sumia do valor da rota antiga.
 *
 * `noRecorte` decide se aquela primeira tentativa entra no filtro da tela
 * (período, praça, provedor, tipo de rota).
 */
export function valorPecasPorId<A extends Record<string, any>>(
  acionamentos: A[],
  itemPorId: ReadonlyMap<string, Record<string, any>>,
  noRecorte: (primeira: A) => boolean,
): { valorPecas: number; valorEstornado: number; itens: number } {
  const ordem = (x: A) => `${x.data_acionamento || ''}|${x.acionamento_id || ''}`;
  const primeiraPorItem = new Map<string, A>();
  for (const a of acionamentos) {
    const id = String(a.item_id || '').trim();
    if (!id) continue;
    const atual = primeiraPorItem.get(id);
    if (!atual || ordem(a) < ordem(atual)) primeiraPorItem.set(id, a);
  }

  let valorPecas = 0;
  let valorEstornado = 0;
  let itens = 0;
  for (const [id, primeira] of primeiraPorItem) {
    if (!noRecorte(primeira)) continue;
    const item = itemPorId.get(id);
    if (!item) continue;
    valorPecas += paraNumero(item.valor_solicitado);
    valorEstornado += paraNumero(item.valor_estornado);
    itens++;
  }
  return { valorPecas, valorEstornado, itens };
}

// ─────────────────────────────────────────────────────────── estoque genérico

/**
 * Monta 1 linha pronta pra `values.append` na planilha de estoque EXTERNA,
 * na ORDEM do cabeçalho REAL dela (`header`) — nunca na ordem de `mapa`.
 * Cada chave de `mapa` precisa achar seu nome LITERAL (`mapa[chave]`) dentro
 * de `header` por match exato (case-sensitive); se alguma não achar, lança
 * erro listando TODAS as que faltaram de uma vez (não uma por uma), pra
 * quem for corrigir o cabeçalho da planilha externa ver o problema inteiro
 * numa mensagem só. Posição do header sem mapeamento (coluna que a planilha
 * externa tem e a gente não preenche) fica vazia — nunca escreve fora da
 * posição certa.
 */
export function montarLinhaPorCabecalho(
  header: string[], valores: Record<string, any>, mapa: Record<string, string>,
): any[] {
  // Compara sempre com trim dos dois lados (header real E valores de
  // `mapa`): sem isso, um cabeçalho com espaço sobrando (ou um `mapa` com
  // espaço a mais) casa na leitura (que já dava trim) mas falha aqui no
  // append — "nome quase igual" que funciona num lugar e trava no outro.
  const headerTrim = header.map((h) => String(h ?? '').trim());
  const indicePorChave = new Map<string, number>();
  const faltando: string[] = [];
  for (const chave of Object.keys(mapa)) {
    const nomeColuna = mapa[chave];
    const idx = headerTrim.indexOf(String(nomeColuna ?? '').trim());
    if (idx === -1) faltando.push(nomeColuna);
    else indicePorChave.set(chave, idx);
  }
  if (faltando.length) {
    throw new Error(
      `Coluna(s) não encontrada(s) no cabeçalho real da planilha externa: ${faltando.join(', ')}.`,
    );
  }

  const linha: any[] = new Array(header.length).fill('');
  for (const [chave, idx] of indicePorChave) {
    const v = valores[chave];
    linha[idx] = v === undefined || v === null ? '' : v;
  }
  return linha;
}

/**
 * Escapa 1 valor de texto livre antes de gravar com `USER_ENTERED` na
 * planilha de estoque EXTERNA (ver anexarLinhaEstoque em estoqueExterno.ts):
 * prefixa `'` (apóstrofo), o escape NATIVO do próprio Sheets pra forçar
 * "texto literal" — sem precisar de lib nenhuma. Sem isso, "0123" perde o
 * zero da esquerda, "1-2"/"03/04" vira data, "1E5" vira número e, o mais
 * grave, um valor começando com "=" (ex: alguém digita "=IMPORTXML(...)" num
 * campo de observação) vira FÓRMULA executada numa planilha real da
 * operação — injeção de fórmula.
 *
 * NÃO use em campo numérico (que precisa virar `number` de verdade pro
 * Sheets gravar sem ambiguidade) nem em data já formatada por
 * `formatarDataExterna` (que precisa continuar sendo interpretada como data)
 * nem em `id_stock` (gerado por nós, nunca indexado por usuário).
 */
export function escaparTextoSheets(v: string): string {
  const s = String(v ?? '');
  if (!s || s.startsWith("'")) return s;
  return `'${s}`;
}

/**
 * ISO (aaaa-mm-dd) -> dd/mm/aaaa, formato que a planilha de estoque EXTERNA
 * usa pras datas (ver CABECALHO_ESTOQUE_EXTERNO / LinhaEstoque.dataRecebimento
 * em estoqueExterno.ts). Espelha `paraDataISO` (caminho inverso): entrada
 * vazia ou irreconhecível devolve '' — nunca lixo numa coluna de data de
 * planilha de terceiro.
 */
export function formatarDataExterna(iso: string): string {
  const s = String(iso ?? '').trim();
  if (!s) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (!m) return '';
  const [, ano, mes, dia] = m;
  return `${dia}/${mes}/${ano}`;
}

/** Contexto de quem/quando/de onde um lançamento de estoque genérico nasceu — ver normalizarGenerico. */
export type ContextoGenerico = {
  origem: (typeof ORIGEM_GENERICO)[keyof typeof ORIGEM_GENERICO];
  nomeUsuario: string;
  hoje: string;
  abertoEmCard?: string;
};

/** Campos de negócio de `estoque_generico`, já com os defaults do negócio aplicados — ver normalizarGenerico. */
export type GenericoNormalizado = {
  descricao: string; codigo: string; marca: string;
  quant_original: number; nova_qtd: number; quant_estoque: number;
  cliente: string; fornecedor: string; novo_fornecedor_filial: string;
  preco_unit_compra: number; preco_total_compra: number;
  data_compra: string; data_incidencia: string;
  responsavel_abertura: string; recebedor: string; data_recebimento: string;
  observacoes: string; embalagem: string; condicao_peca: string;
};

/**
 * Aplica os defaults de negócio de um lançamento de estoque genérico (setor
 * "Genéricos" da Quarentena — ver schema.ts), puro e testável sem Sheets:
 *
 * - `quant_estoque` cai pra `nova_qtd` quando não vem preenchido — são a
 *   mesma contagem na maioria dos casos, só muda quando alguém corrige à mão.
 * - `preco_total_compra` cai pra `nova_qtd * preco_unit_compra` (arredondado
 *   a 2 casas, mesma convenção monetária do resto do projeto) quando não vem
 *   preenchido.
 * - `responsavel_abertura`/`recebedor` SEMPRE vêm de `ctx.nomeUsuario` —
 *   nunca confia em valor vindo de fora pra esses 2 campos.
 * - `data_recebimento` SEMPRE vem de `ctx.hoje`, em qualquer origem.
 * - `data_incidencia` depende da origem: QUARENTENA usa `ctx.abertoEmCard`
 *   (obrigatório nesse caso — é a data em que o card nasceu, não a de hoje);
 *   LOGISTICA usa `ctx.hoje`; AVULSO exige `entrada.data_incidencia` (sem
 *   card nenhum pra tirar a data de lá).
 * - `embalagem`/`condicao_peca`, quando informados, têm que estar em
 *   ESTADOS_PECA_GENERICO.
 */
export function normalizarGenerico(
  entrada: Record<string, any>, ctx: ContextoGenerico,
): GenericoNormalizado {
  const novaQtd = paraNumero(entrada.nova_qtd);
  const quantEstoqueInformado = entrada.quant_estoque !== undefined && entrada.quant_estoque !== null
    && String(entrada.quant_estoque).trim() !== '';
  const quantEstoque = quantEstoqueInformado ? paraNumero(entrada.quant_estoque) : novaQtd;

  const precoUnitCompra = paraNumero(entrada.preco_unit_compra);
  const precoTotalInformado = entrada.preco_total_compra !== undefined && entrada.preco_total_compra !== null
    && String(entrada.preco_total_compra).trim() !== '';
  const precoTotalCompra = precoTotalInformado
    ? paraNumero(entrada.preco_total_compra)
    : Math.round(novaQtd * precoUnitCompra * 100) / 100;

  let dataIncidencia: string;
  if (ctx.origem === ORIGEM_GENERICO.QUARENTENA) {
    if (!ctx.abertoEmCard) {
      throw new Error('Card de quarentena sem data de abertura — não é possível registrar a data de incidência.');
    }
    dataIncidencia = ctx.abertoEmCard;
  } else if (ctx.origem === ORIGEM_GENERICO.LOGISTICA) {
    dataIncidencia = ctx.hoje;
  } else {
    const informada = String(entrada.data_incidencia || '').trim();
    if (!informada) throw new Error('Informe a data da incidência.');
    dataIncidencia = informada;
  }

  const estadosValidos = new Set<string>(ESTADOS_PECA_GENERICO);
  const embalagem = String(entrada.embalagem || '').trim();
  if (embalagem && !estadosValidos.has(embalagem)) {
    throw new Error(`Embalagem inválida: "${embalagem}". Use um de: ${ESTADOS_PECA_GENERICO.join(', ')}.`);
  }
  const condicaoPeca = String(entrada.condicao_peca || '').trim();
  if (condicaoPeca && !estadosValidos.has(condicaoPeca)) {
    throw new Error(`Condição da peça inválida: "${condicaoPeca}". Use um de: ${ESTADOS_PECA_GENERICO.join(', ')}.`);
  }

  return {
    descricao: String(entrada.descricao || '').trim(),
    codigo: String(entrada.codigo || '').trim(),
    marca: String(entrada.marca || '').trim(),
    quant_original: paraNumero(entrada.quant_original),
    nova_qtd: novaQtd,
    quant_estoque: quantEstoque,
    cliente: String(entrada.cliente || '').trim(),
    fornecedor: String(entrada.fornecedor || '').trim(),
    novo_fornecedor_filial: String(entrada.novo_fornecedor_filial || '').trim(),
    preco_unit_compra: precoUnitCompra,
    preco_total_compra: precoTotalCompra,
    data_compra: String(entrada.data_compra || '').trim(),
    data_incidencia: dataIncidencia,
    responsavel_abertura: ctx.nomeUsuario,
    recebedor: ctx.nomeUsuario,
    data_recebimento: ctx.hoje,
    observacoes: String(entrada.observacoes || '').trim(),
    embalagem,
    condicao_peca: condicaoPeca,
  };
}
