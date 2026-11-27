import { jsPDF } from 'jspdf';
import * as XLSX from 'xlsx';
import { GrupoParada, PontoRelatorioRota, QuarentenaExtraida, TrimestreComparativo } from '../types';
import { formatarData } from './datas';

const HEADERS_EPJ = [
  'RUA/AV*', 'NUMERO*', 'COMPLEMENTO', 'O QUE FAZER*', 'BAIRRO*', 'CIDADE*', 'ESTADO*', 'CEP',
  'NOME', 'MODAL', 'EMAIL', 'NUMERO NOTA',
];

/** "Rua Tal, 123 - Bairro..." -> { rua: "Rua Tal", numero: "123" }. Sem número, devolve o endereço inteiro em rua. */
function separarRuaNumero(endereco: string): { rua: string; numero: string } {
  const m = String(endereco || '').match(/^([^,]+),\s*(\d+[A-Za-z]?)/);
  if (m) return { rua: m[1].trim(), numero: m[2].trim() };
  return { rua: endereco || '', numero: '' };
}

function formatarParaEPJ(grupos: GrupoParada[]): string[][] {
  const linhas = grupos.map((g) => {
    const { rua, numero } = separarRuaNumero(g.endereco);
    return [
      rua, numero, g.clienteNome, g.descricaoItens, g.bairro, g.cidade, g.uf, g.cep,
      g.clienteNome, g.modal, g.email, g.numeroNota,
    ];
  });
  return [HEADERS_EPJ, ...linhas];
}

export function exportarEPJXLSX(grupos: GrupoParada[], filename = 'Rota_EPJ.xlsx') {
  const dados = formatarParaEPJ(grupos);
  const ws = XLSX.utils.aoa_to_sheet(dados);
  ws['!cols'] = [
    { wch: 28 }, { wch: 10 }, { wch: 25 }, { wch: 45 }, { wch: 18 }, { wch: 18 },
    { wch: 8 }, { wch: 12 }, { wch: 22 }, { wch: 16 }, { wch: 25 }, { wch: 20 },
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Rota do dia');
  XLSX.writeFile(wb, filename);
}

export function exportarEPJCSV(grupos: GrupoParada[], filename = 'Rota_EPJ.csv') {
  const dados = formatarParaEPJ(grupos);
  const csv = dados.map((linha) => linha.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
  baixarArquivo(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' }), filename);
}

/** Formato Lalamove: 5 colunas fixas, dados a partir da linha 3. */
export function exportarLalamoveCSV(grupos: { endereco: string; clienteNome: string; modal?: string }[], filename = 'Rota_Lalamove.csv') {
  const aspas = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const headerLine = ['1. Endereço', '2. Nome', '3. Telefone', '4. Bloco/piso', '5. Modal'].map(aspas).join(';');
  const linhas = grupos.map((g) => [g.endereco, g.clienteNome, '', '', g.modal || ''].map(aspas).join(';'));
  const csv = [headerLine, '', ...linhas].join('\n');
  baixarArquivo(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' }), filename);
}

/** Ponto fixo de entrega final — não é cliente cadastrado, é sempre acrescentado por último na seleção da Lalamove (ver ModalSelecaoLalamove). */
export const PONTO_MECANIZOU: Record<'SP' | 'MG', { nome: string; endereco: string }> = {
  SP: { nome: 'Mecanizou', endereco: 'Rua Ezequiel Freire, 55 - Santana' },
  MG: { nome: 'Mecanizou', endereco: 'Rua José Ribeiro da Silva, 305, Jardim Laguna, Contagem, MG, Brasil' },
};

/** Limite de caracteres do campo de descrição/observação da Lalamove. */
export const LIMITE_DESCRICAO_LALAMOVE = 500;

/** "A", "A e B", "A, B e C" — junção natural em português, usada nos pedidos por ponto. */
function juntarNatural(itens: string[]): string {
  if (!itens.length) return '';
  if (itens.length === 1) return itens[0];
  return `${itens.slice(0, -1).join(', ')} e ${itens[itens.length - 1]}`;
}

/** Só o que gerarDescricaoLalamove usa de fato — deixa a função utilizável também pra um ponto único montado à mão (rota avulsa), sem precisar de um GrupoParada completo. */
export type PontoDescricaoLalamove = { clienteNome: string; itemIds: string[]; pecas: string[] };

/**
 * Monta o texto pra colar na descrição do site da Lalamove: título com os
 * IDs (não o número do pedido) agrupados POR PONTO (não numa lista corrida —
 * os IDs de cada ponto ficam juntos por vírgula, e os grupos de cada ponto
 * são conectados entre si com "e"), seguido de 1 bloco por ponto na ordem
 * escolhida. O ponto de entrega final (Mecanizou) é sempre o último bloco,
 * sem peça.
 */
export function gerarDescricaoLalamove(pontos: PontoDescricaoLalamove[], praca: 'SP' | 'MG'): string {
  if (!pontos.length) return '';
  const mecanizou = PONTO_MECANIZOU[praca];

  const gruposDeIds = pontos.map((p) => p.itemIds.join(', ')).filter(Boolean);
  const titulo = `Coletas de Devolução - Mecanizou - Itens ${juntarNatural(gruposDeIds)}`;

  const blocos = pontos.map((p, i) => {
    const linhaPeca = p.pecas.length > 1 ? `Peças: ${p.pecas.join(' | ')}` : `Peça: ${p.pecas[0] || ''}`;
    return `P${i + 1}: ${p.clienteNome}\n${linhaPeca}`;
  });
  blocos.push(`P${pontos.length + 1}: ${mecanizou.nome}\nEntregar na ${mecanizou.nome}`);

  return [titulo, '', blocos.join('\n\n')].join('\n');
}

/**
 * Mensagem fixa pra colar na Lalamove quando o tipo é "Envio Para o
 * Fornecedor" — devolução de peça pro fornecedor, sem Item ID envolvido (ver
 * `envioFornecedor` em ModalRotaAvulsaLalamove), então não tem como montar a
 * descrição por ID/peça de gerarDescricaoLalamove. Texto e formatação
 * (negrito com *asterisco*, como no WhatsApp) vêm de decisão do negócio —
 * não é pra editar aqui.
 */
export function gerarDescricaoEnvioFornecedor(destinatario: string): string {
  const nome = destinatario.trim() || 'Fornecedor';
  return `ENVIO DE DEVOLUÇÕES DA MECANIZOU\n\nCOLETA: Mecanizou (Apertar a campainha)\n\nENTREGAR EM: *${nome}*`;
}

/**
 * Extração de quarentena: 1 linha por caso, na ordem em que a operação lê
 * (identificação do caso, cliente, o que aconteceu, e só depois as datas).
 * Os dados já vêm filtrados e resolvidos pelo backend, aqui só vira arquivo.
 */
const HEADERS_QUARENTENA = [
  'ID Quarentena', 'Item ID', 'Cliente', 'Endereço', 'Praça', 'Peça', 'Tipo de abertura',
  'Motivo', 'Primeira observação', 'Status', 'Aberto em', 'Aberto por', 'Aceito em',
  'Aceito por', 'Finalizado em', 'Resolução', 'Identificado em',
];

function formatarQuarentenas(linhas: QuarentenaExtraida[]): string[][] {
  const dados = linhas.map((q) => [
    q.quarentenaId, q.itemId, q.cliente, q.endereco, q.praca, q.peca, q.tipoAbertura,
    q.motivo, q.primeiraObservacao, q.status, q.abertoEm, q.abertoPor, q.aceitoEm,
    q.aceitoPor, q.finalizadoEm, q.resolucao, q.identificadoEm,
  ]);
  return [HEADERS_QUARENTENA, ...dados];
}

export function exportarQuarentenasXLSX(linhas: QuarentenaExtraida[], filename = 'Quarentenas.xlsx') {
  const ws = XLSX.utils.aoa_to_sheet(formatarQuarentenas(linhas));
  ws['!cols'] = [
    { wch: 14 }, { wch: 14 }, { wch: 28 }, { wch: 40 }, { wch: 8 }, { wch: 28 }, { wch: 16 },
    { wch: 26 }, { wch: 45 }, { wch: 14 }, { wch: 20 }, { wch: 20 }, { wch: 20 },
    { wch: 20 }, { wch: 20 }, { wch: 16 }, { wch: 14 },
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Quarentenas');
  XLSX.writeFile(wb, filename);
}

export function exportarQuarentenasCSV(linhas: QuarentenaExtraida[], filename = 'Quarentenas.csv') {
  const csv = formatarQuarentenas(linhas)
    .map((linha) => linha.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','))
    .join('\n');
  baixarArquivo(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' }), filename);
}

const rotuloProvedorRelatorio = (p: string) => (p === 'EPJ' ? 'É Pra Já' : p === 'LALAMOVE' ? 'Lalamove' : p);
const rotuloModalRelatorio = (m: string) => (m === 'CARRO' ? 'Carro' : m === 'MOTO' ? 'Moto' : m);
const arredondar2 = (v: number) => Math.round((Number(v) || 0) * 100) / 100;

/**
 * Aba "Resumo" do relatório de rotas (ver exportarRelatorioRotasXLSX): total
 * de pontos, valor total por modal, e pontos/valor por data da rota — pra
 * bater o total do período filtrado com a fatura do transportador sem
 * precisar somar linha por linha.
 */
function formatarResumoRelatorioRotas(pontos: PontoRelatorioRota[]): (string | number)[][] {
  const totalPontos = pontos.length;
  const totalGeral = pontos.reduce((s, p) => s + p.valor, 0);

  const porModal = new Map<string, number>();
  for (const p of pontos) porModal.set(p.modal, (porModal.get(p.modal) || 0) + p.valor);

  const porData = new Map<string, { data: string; provedor: string; praca: string; pontos: number; valor: number }>();
  for (const p of pontos) {
    const chave = `${p.data}|${p.provedor}|${p.praca}`;
    const atual = porData.get(chave) || { data: p.data, provedor: p.provedor, praca: p.praca, pontos: 0, valor: 0 };
    atual.pontos += 1;
    atual.valor += p.valor;
    porData.set(chave, atual);
  }
  const linhasPorData = [...porData.values()].sort((a, b) =>
    a.data.localeCompare(b.data) || a.provedor.localeCompare(b.provedor) || a.praca.localeCompare(b.praca));

  return [
    ['Resumo do relatório de rotas'],
    [],
    ['Quantidade total de pontos', totalPontos],
    ['Valor total para pagamento da rota', arredondar2(totalGeral)],
    [],
    ['Valor total por modal'],
    ['Modal', 'Valor'],
    ...[...porModal.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([modal, valor]) => [rotuloModalRelatorio(modal), arredondar2(valor)]),
    [],
    ['Pontos e valor por data da rota'],
    ['Data', 'Provedor', 'Praça', 'Pontos', 'Valor total'],
    ...linhasPorData.map((r) => [formatarData(r.data), rotuloProvedorRelatorio(r.provedor), r.praca, r.pontos, arredondar2(r.valor)]),
  ];
}

/**
 * Aba "Histórico detalhado": 1 linha por ponto, no mesmo formato do template
 * que o transportador usa pro import (ver HEADERS_EPJ/separarRuaNumero
 * acima), só que com Data/Provedor acrescentados — assim dá pra conferir
 * contra a fatura dele sem precisar reconstruir o endereço na mão.
 */
const HEADERS_HISTORICO_DETALHADO = [
  'DATA', 'PROVEDOR', 'RUA/AV', 'NUMERO', 'BAIRRO', 'CIDADE', 'ESTADO', 'CEP',
  'NOME', 'O QUE FAZER', 'MODAL', 'EMAIL', 'NUMERO NOTA', 'VALOR',
];

function formatarHistoricoDetalhadoRotas(pontos: PontoRelatorioRota[]): (string | number)[][] {
  const linhas = pontos.map((p) => {
    const { rua, numero } = separarRuaNumero(p.endereco);
    return [
      formatarData(p.data), rotuloProvedorRelatorio(p.provedor), rua, numero, p.bairro, p.cidade, p.uf, p.cep,
      p.clienteNome, p.descricaoItens, rotuloModalRelatorio(p.modal), p.email, p.numeroNota, arredondar2(p.valor),
    ];
  });
  return [HEADERS_HISTORICO_DETALHADO, ...linhas];
}

/**
 * Relatório de rotas do Dashboard > Pagamentos — agora em XLSX com 2 abas
 * (dados já vêm prontos do backend, ver extrairHistoricoDetalhadoRotas no
 * service): "Resumo" pra bater o total do período com a fatura do
 * transportador, e "Histórico detalhado" com 1 linha por ponto no formato
 * do template dele, pra conferir item a item quando o resumo não bater.
 */
export function exportarRelatorioRotasXLSX(pontos: PontoRelatorioRota[], filename = 'Relatorio_Rotas.xlsx') {
  const wsResumo = XLSX.utils.aoa_to_sheet(formatarResumoRelatorioRotas(pontos));
  wsResumo['!cols'] = [{ wch: 30 }, { wch: 16 }, { wch: 10 }, { wch: 10 }, { wch: 14 }];

  const wsDetalhado = XLSX.utils.aoa_to_sheet(formatarHistoricoDetalhadoRotas(pontos));
  wsDetalhado['!cols'] = [
    { wch: 12 }, { wch: 11 }, { wch: 28 }, { wch: 9 }, { wch: 18 }, { wch: 18 }, { wch: 8 }, { wch: 12 },
    { wch: 25 }, { wch: 40 }, { wch: 9 }, { wch: 25 }, { wch: 16 }, { wch: 12 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, wsResumo, 'Resumo');
  XLSX.utils.book_append_sheet(wb, wsDetalhado, 'Histórico detalhado');
  XLSX.writeFile(wb, filename);
}

const moedaPdf = (v: number) =>
  'R$ ' + (Number(v) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function situacaoTrimestrePdf(t: TrimestreComparativo): string {
  if (t.origem === 'PROJECAO') return 'Projeção';
  if (t.origem === 'HISTORICO') return 'Antes do PIT-M';
  return t.completo ? 'Fechado' : 'Em andamento';
}

/** Mistura uma cor RGB com branco — usado pra "esmaecer" barras fora do par comparado, sem depender de opacidade real do PDF. */
function clarear(cor: readonly [number, number, number], fator: number): [number, number, number] {
  return cor.map((c) => Math.round(c + (255 - c) * fator)) as [number, number, number];
}

/**
 * PDF de apresentação em formato de slide (16:9, como um deck de
 * PowerPoint/Canva) do comparativo trimestral de custo (Dashboard >
 * Pagamentos > Trimestral) — pensado pra virar o relatório trimestral que
 * gestores e analistas da operação usam pra revisar o impacto do sistema,
 * sem precisar montar a análise na mão a cada trimestre. A linguagem é
 * sempre de relatório/estudo de dados (3ª pessoa, nunca "você"), porque
 * quem reduziu o custo foi a operação, não quem baixou o PDF. Layout
 * sempre claro, independente do tema da tela. Os números batem exatamente
 * com o que a tela mostra naquele instante (histórico + trimestres do
 * sistema, mais os projetados se o toggle de tendência estiver ligado, e o
 * par comparado se "Comparar trimestres" estiver ativo).
 */
export function exportarComparativoTrimestralPDF(opts: {
  trimestres: TrimestreComparativo[];
  comparando: boolean;
  trimestreA?: TrimestreComparativo;
  trimestreB?: TrimestreComparativo;
  delta?: { custo: number; custoPct: number | null; pontos: number; custoPorPonto: number } | null;
  projecao?: { economiaPorTrimestre: number; economiaAcumuladaProjetada: number } | null;
  mostrarProjecao: boolean;
  filename?: string;
}) {
  const { trimestres, comparando, trimestreA, trimestreB, delta, projecao, mostrarProjecao } = opts;
  if (!trimestres.length) return;

  // Mesma proporção 16:9 de um slide de PowerPoint widescreen (13.333 x 7.5 pol).
  const LARGURA = 338.67;
  const ALTURA = 190.5;
  const margem = 20;
  const doc = new jsPDF({ unit: 'mm', orientation: 'landscape', format: [LARGURA, ALTURA] });

  const AZUL: [number, number, number] = [42, 92, 250];
  const AZUL_NOITE: [number, number, number] = [16, 22, 58];
  const AZUL_CLARO_TXT: [number, number, number] = [175, 195, 255];
  const VERDE: [number, number, number] = [26, 154, 107];
  const AMBAR: [number, number, number] = [201, 138, 18];
  const CINZA_ESCURO: [number, number, number] = [40, 44, 56];
  const CINZA: [number, number, number] = [110, 116, 130];
  const CINZA_CLARO: [number, number, number] = [235, 237, 242];
  const BRANCO: [number, number, number] = [255, 255, 255];

  const historico = trimestres.find((t) => t.origem === 'HISTORICO');
  const ultimoCompleto = [...trimestres].reverse().find((t) => t.origem === 'SISTEMA' && t.completo);
  const larguraUtil = LARGURA - margem * 2;

  let slide = 0;
  const novaSlide = () => {
    if (slide > 0) doc.addPage([LARGURA, ALTURA], 'landscape');
    slide += 1;
  };
  const rodape = () => {
    doc.setDrawColor(...CINZA_CLARO);
    doc.line(margem, ALTURA - 14, LARGURA - margem, ALTURA - 14);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...CINZA);
    doc.text('PIT-M · Análise de custos de rota · Comparativo trimestral', margem, ALTURA - 9);
    doc.text(String(slide), LARGURA - margem, ALTURA - 9, { align: 'right' });
  };
  /** Faixa de destaque + olho + título do slide. Devolve o Y onde o conteúdo pode começar. */
  const cabecalho = (eyebrow: string, titulo: string): number => {
    doc.setFillColor(...AZUL);
    doc.rect(0, 0, 5, ALTURA, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(...AZUL);
    doc.text(eyebrow.toUpperCase(), margem, 22);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(23);
    doc.setTextColor(...CINZA_ESCURO);
    doc.text(titulo, margem, 34);
    doc.setDrawColor(...CINZA_CLARO);
    doc.line(margem, 40, LARGURA - margem, 40);
    return 52;
  };

  // ───────────────────────────── Slide 1 — Capa
  novaSlide();
  doc.setFillColor(...AZUL_NOITE);
  doc.rect(0, 0, LARGURA, ALTURA, 'F');
  doc.setFillColor(...AZUL);
  doc.rect(0, ALTURA - 8, LARGURA, 8, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(...AZUL_CLARO_TXT);
  doc.text('PIT-M · CENTRO DE CUSTOS', margem, 55);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(32);
  doc.setTextColor(...BRANCO);
  doc.text('Análise de custos de rota', margem, 78);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(15);
  doc.setTextColor(...AZUL_CLARO_TXT);
  doc.text('Comparativo trimestral — antes x depois do PIT-M', margem, 92);
  doc.setFontSize(10.5);
  doc.setTextColor(...BRANCO);
  doc.text('Escopo: São Paulo · É Pra Já', margem, 104);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(...AZUL_CLARO_TXT);
  doc.text(`Relatório gerado automaticamente em ${new Date().toLocaleString('pt-BR')}`, margem, ALTURA - 20);

  // ───────────────────────────── Slide 2 — Resumo da análise
  if (historico && ultimoCompleto) {
    novaSlide();
    const y = cabecalho('Resumo da análise', 'Redução de custos de transporte');

    const custo = historico.custoTotal - ultimoCompleto.custoTotal;
    const custoPct = historico.custoTotal ? (custo / historico.custoTotal) * 100 : null;
    const mensalAntes = historico.custoTotal / 3;
    const mensalDepois = ultimoCompleto.custoTotal / 3;
    const positivo = custo >= 0;
    const pctTxt = custoPct !== null
      ? `${Math.abs(custoPct).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`
      : '—';
    const corDestaque = positivo ? VERDE : AMBAR;

    // Número grande (hero) à esquerda
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(46);
    doc.setTextColor(...corDestaque);
    doc.text((positivo ? '-' : '+') + pctTxt, margem, y + 28);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(...CINZA);
    const subLinhas = doc.splitTextToSize(
      `de custo de transporte no ${ultimoCompleto.rotulo}, frente ao trimestre histórico (${historico.rotulo})`, 98,
    );
    doc.text(subLinhas, margem, y + 37);

    // Texto de análise à direita, estilo relatório/estudo de dados
    const xTexto = margem + 112;
    const larguraTexto = LARGURA - margem - xTexto;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(...CINZA);
    doc.text('ANÁLISE', xTexto, y);
    const linha1 = `Redução de custos de transporte de ${pctTxt} no ${ultimoCompleto.rotulo} desde a implantação do sistema — ${positivo ? 'economia' : 'aumento'} de ${moedaPdf(Math.abs(custo))} no período.`;
    const linha2 = `O custo médio mensal ${positivo ? 'caiu' : 'subiu'} de ${moedaPdf(mensalAntes)} para ${moedaPdf(mensalDepois)}, uma ${positivo ? 'redução' : 'alta'} média de aproximadamente ${moedaPdf(Math.abs(mensalAntes - mensalDepois))} por mês.`;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(11);
    doc.setTextColor(...CINZA_ESCURO);
    const linhas1 = doc.splitTextToSize(linha1, larguraTexto);
    doc.text(linhas1, xTexto, y + 9);
    const yTexto2 = y + 9 + linhas1.length * 5.6 + 6;
    doc.setFontSize(10);
    doc.setTextColor(...CINZA);
    const linhas2 = doc.splitTextToSize(linha2, larguraTexto);
    doc.text(linhas2, xTexto, yTexto2);

    // KPIs na base do slide
    const yCards = ALTURA - 48;
    const kpis: { titulo: string; valor: string; cor: [number, number, number] }[] = [
      { titulo: `Custo médio/ponto · ${historico.rotulo}`, valor: moedaPdf(historico.custoMedioPorPonto), cor: CINZA_ESCURO },
      {
        titulo: `Custo médio/ponto · ${ultimoCompleto.rotulo}`, valor: moedaPdf(ultimoCompleto.custoMedioPorPonto),
        cor: ultimoCompleto.custoMedioPorPonto <= historico.custoMedioPorPonto ? VERDE : AMBAR,
      },
      { titulo: `Custo médio mensal · ${historico.rotulo}`, valor: moedaPdf(mensalAntes), cor: CINZA_ESCURO },
      { titulo: `Custo médio mensal · ${ultimoCompleto.rotulo}`, valor: moedaPdf(mensalDepois), cor: positivo ? VERDE : AMBAR },
    ];
    const larguraCardKpi = (larguraUtil - 6 * (kpis.length - 1)) / kpis.length;
    kpis.forEach((k, i) => {
      const x = margem + i * (larguraCardKpi + 6);
      doc.setFillColor(...CINZA_CLARO);
      doc.roundedRect(x, yCards, larguraCardKpi, 26, 2, 2, 'F');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(...CINZA);
      doc.text(k.titulo, x + 4, yCards + 8, { maxWidth: larguraCardKpi - 8 });
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(13);
      doc.setTextColor(...k.cor);
      doc.text(k.valor, x + 4, yCards + 19);
    });

    rodape();
  }

  // ───────────────────────────── Slide 3 — Evolução (gráfico)
  novaSlide();
  {
    const y = cabecalho('Evolução', 'Custo total por trimestre');
    const alturaGrafico = ALTURA - y - 40;
    const maiorCusto = Math.max(1, ...trimestres.map((t) => t.custoTotal));
    const espaco = larguraUtil / trimestres.length;
    const larguraBarra = Math.min(46, espaco - 14);

    doc.setDrawColor(...CINZA_CLARO);
    doc.line(margem, y + alturaGrafico, LARGURA - margem, y + alturaGrafico);

    trimestres.forEach((t, i) => {
      const alturaBarra = Math.max((t.custoTotal / maiorCusto) * (alturaGrafico - 14), 0.5);
      const centroSlot = margem + i * espaco + espaco / 2;
      const x = centroSlot - larguraBarra / 2;
      const yBarra = y + alturaGrafico - alturaBarra;
      const destacado = !comparando || t.chave === trimestreA?.chave || t.chave === trimestreB?.chave;

      if (t.origem === 'PROJECAO') {
        doc.setDrawColor(...AZUL);
        doc.setLineDashPattern([1.5, 1.2], 0);
        doc.roundedRect(x, yBarra, larguraBarra, alturaBarra, 2, 2, 'S');
        doc.setLineDashPattern([], 0);
      } else {
        doc.setFillColor(...(destacado ? AZUL : clarear(AZUL, 0.7)));
        doc.roundedRect(x, yBarra, larguraBarra, alturaBarra, 2, 2, 'F');
      }

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.setTextColor(...CINZA_ESCURO);
      doc.text((t.origem === 'PROJECAO' ? '≈ ' : '') + moedaPdf(t.custoTotal), centroSlot, yBarra - 4, { align: 'center' });
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(...CINZA);
      doc.text(t.rotulo, centroSlot, y + alturaGrafico + 8, { align: 'center', maxWidth: espaco });
    });

    const yLegenda = y + alturaGrafico + 16;
    doc.setFontSize(8);
    doc.setFillColor(...AZUL);
    doc.rect(margem, yLegenda - 2.5, 3, 3, 'F');
    doc.setTextColor(...CINZA);
    doc.text('Trimestre fechado', margem + 5, yLegenda);
    doc.setDrawColor(...AZUL);
    doc.setLineDashPattern([1.5, 1.2], 0);
    doc.rect(margem + 48, yLegenda - 2.5, 3, 3, 'S');
    doc.setLineDashPattern([], 0);
    doc.text('Projeção (estimativa)', margem + 53, yLegenda);

    rodape();
  }

  // ───────────────────────────── Slide 4 — Comparação direta (se ativa na tela)
  if (comparando && trimestreA && trimestreB && delta) {
    novaSlide();
    const positivo = delta.custo <= 0;
    const y = cabecalho('Comparação direta', `${trimestreA.rotulo}  →  ${trimestreB.rotulo}`);

    const cards: { titulo: string; valor: string; sub?: string; cor: [number, number, number] }[] = [
      {
        titulo: 'Custo total', valor: `${positivo ? '-' : '+'}${moedaPdf(Math.abs(delta.custo))}`,
        sub: delta.custoPct !== null ? `${Math.abs(Math.round(delta.custoPct))}%` : undefined, cor: positivo ? VERDE : AMBAR,
      },
      { titulo: 'Pontos', valor: `${delta.pontos >= 0 ? '+' : ''}${delta.pontos}`, cor: CINZA_ESCURO },
      {
        titulo: 'Custo médio/ponto', valor: moedaPdf(Math.abs(delta.custoPorPonto)),
        sub: positivo ? 'mais barato' : 'mais caro', cor: positivo ? VERDE : AMBAR,
      },
    ];
    const larguraCard = (larguraUtil - 10 * (cards.length - 1)) / cards.length;
    cards.forEach((c, i) => {
      const x = margem + i * (larguraCard + 10);
      doc.setFillColor(...CINZA_CLARO);
      doc.roundedRect(x, y, larguraCard, 40, 3, 3, 'F');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.5);
      doc.setTextColor(...CINZA);
      doc.text(c.titulo.toUpperCase(), x + 6, y + 11);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(20);
      doc.setTextColor(...c.cor);
      doc.text(c.valor, x + 6, y + 26);
      if (c.sub) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9);
        doc.setTextColor(...c.cor);
        doc.text(c.sub, x + 6, y + 34);
      }
    });

    rodape();
  }

  // ───────────────────────────── Slide 5 — Projeção (se ativa na tela)
  if (mostrarProjecao && projecao) {
    novaSlide();
    const positiva = projecao.economiaPorTrimestre >= 0;
    const economiaAnualizada = Math.abs(projecao.economiaPorTrimestre) * 4;
    const corDestaque = positiva ? VERDE : AMBAR;
    const y = cabecalho('Tendência', 'Projeção para os próximos trimestres');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(...CINZA);
    doc.text('ANÁLISE', margem, y);

    const texto1 = `Mantendo o ritmo observado desde a implantação do sistema, a projeção indica ${positiva ? 'uma economia' : 'um aumento'} de ${moedaPdf(Math.abs(projecao.economiaPorTrimestre))} por trimestre frente ao período anterior ao PIT-M, com acumulado projetado de ${moedaPdf(Math.abs(projecao.economiaAcumuladaProjetada))}.`;
    const texto2 = `Se esse patamar se mantiver por 12 meses, ${positiva ? 'a economia anualizada projetada é' : 'o aumento anualizado projetado é'} de aproximadamente ${moedaPdf(economiaAnualizada)}.`;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(11.5);
    doc.setTextColor(...CINZA_ESCURO);
    const linhas1 = doc.splitTextToSize(texto1, larguraUtil * 0.6);
    doc.text(linhas1, margem, y + 9);
    const yTexto2 = y + 9 + linhas1.length * 6 + 8;
    doc.setFontSize(10);
    doc.setTextColor(...CINZA);
    const linhas2 = doc.splitTextToSize(texto2, larguraUtil * 0.6);
    doc.text(linhas2, margem, yTexto2);

    // Hero da economia anualizada, à direita
    const xHero = margem + larguraUtil * 0.68;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(...CINZA);
    doc.text('ECONOMIA ANUALIZADA PROJETADA', xHero, y + 4, { maxWidth: larguraUtil * 0.3 });
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(28);
    doc.setTextColor(...corDestaque);
    doc.text(moedaPdf(economiaAnualizada), xHero, y + 24);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(...CINZA);
    doc.text('mantendo o patamar observado por 12 meses', xHero, y + 32, { maxWidth: larguraUtil * 0.3 });

    rodape();
  }

  // ───────────────────────────── Slide 6 — Detalhamento (tabela)
  novaSlide();
  {
    let y = cabecalho('Dados', 'Detalhamento por trimestre');
    const colunas = [
      { titulo: 'Trimestre', largura: larguraUtil * 0.24 },
      { titulo: 'Situação', largura: larguraUtil * 0.16 },
      { titulo: 'Custo total', largura: larguraUtil * 0.2 },
      { titulo: 'Pontos', largura: larguraUtil * 0.14 },
      { titulo: 'Custo médio/ponto', largura: larguraUtil * 0.26 },
    ];
    doc.setFillColor(...CINZA_CLARO);
    doc.rect(margem, y, larguraUtil, 10, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(...CINZA);
    let xCabecalho = margem;
    colunas.forEach((c) => { doc.text(c.titulo.toUpperCase(), xCabecalho + 4, y + 6.5); xCabecalho += c.largura; });
    y += 10;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10.5);
    [...trimestres].reverse().forEach((t, i) => {
      if (y > ALTURA - 28) {
        rodape();
        novaSlide();
        y = cabecalho('Dados', 'Detalhamento por trimestre (continuação)');
      }
      if (i % 2 === 0) { doc.setFillColor(248, 249, 251); doc.rect(margem, y, larguraUtil, 10, 'F'); }
      doc.setTextColor(...CINZA_ESCURO);
      let xCol = margem;
      const valores = [t.rotulo, situacaoTrimestrePdf(t), moedaPdf(t.custoTotal), String(t.pontosTotal), moedaPdf(t.custoMedioPorPonto)];
      valores.forEach((v, idx) => { doc.text(v, xCol + 4, y + 6.5, { maxWidth: colunas[idx].largura - 6 }); xCol += colunas[idx].largura; });
      y += 10;
    });

    rodape();
  }

  doc.save(opts.filename || 'Analise_Custos_Rota_PIT-M.pdf');
}

function baixarArquivo(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
