import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  calcularPagamentosPorMes, calcularRelatorioRotas, lembretesAbertosDoClienteEm, loteAtendeFiltro, quarentenaNoFiltro,
  sugerirConciliacaoEstoque,
} from '../server/service';
import { STATUS_LOTE } from '../server/schema';

const loteBase = {
  lote_id: 'LOTE000001', tipo_rota: 'CLIENTE', praca: 'SP', data_rota: '2026-08-15',
  status_lote: STATUS_LOTE.FECHADO,
};

test('loteAtendeFiltro — lote ABERTO nunca entra no dashboard, mesmo dentro do período', () => {
  const lote = { ...loteBase, status_lote: STATUS_LOTE.ABERTO };
  assert.equal(loteAtendeFiltro(lote, {}), false);
});

test('loteAtendeFiltro — lote CANCELADO nunca entra no dashboard', () => {
  const lote = { ...loteBase, status_lote: STATUS_LOTE.CANCELADO };
  assert.equal(loteAtendeFiltro(lote, {}), false);
});

test('loteAtendeFiltro — lote FECHADO sem filtro nenhum atende', () => {
  assert.equal(loteAtendeFiltro(loteBase, {}), true);
});

test('loteAtendeFiltro — filtro de data exclui lote fora do período', () => {
  assert.equal(loteAtendeFiltro(loteBase, { dataInicio: '2026-08-20' }), false);
  assert.equal(loteAtendeFiltro(loteBase, { dataFim: '2026-08-10' }), false);
  assert.equal(loteAtendeFiltro(loteBase, { dataInicio: '2026-08-01', dataFim: '2026-08-31' }), true);
});

test('loteAtendeFiltro — filtro de praça/tipo', () => {
  assert.equal(loteAtendeFiltro(loteBase, { praca: 'MG' }), false);
  assert.equal(loteAtendeFiltro(loteBase, { praca: 'SP' }), true);
  assert.equal(loteAtendeFiltro(loteBase, { tipoRota: 'FORNECEDOR' }), false);
  assert.equal(loteAtendeFiltro(loteBase, { praca: 'TODOS', tipoRota: 'TODOS' }), true);
});

// A extração de quarentena do Dashboard passa por esse mesmo filtro dos
// gráficos: se as duas coisas divergirem, o arquivo baixado mostra um total
// diferente do número que está na tela.
const cardBase = { quarentena_id: 'QUA000001', item_id: 'ITEM001', aberto_em: '2026-08-15T10:00:00Z' };
const itemSP = { praca: 'SP' };

test('quarentenaNoFiltro: sem filtro nenhum, o card entra', () => {
  assert.equal(quarentenaNoFiltro(cardBase, itemSP, {}), true);
});

test('quarentenaNoFiltro: tipoRota FORNECEDOR zera a lista, porque quarentena e sempre fluxo de cliente', () => {
  assert.equal(quarentenaNoFiltro(cardBase, itemSP, { tipoRota: 'FORNECEDOR' }), false);
  assert.equal(quarentenaNoFiltro(cardBase, itemSP, { tipoRota: 'CLIENTE' }), true);
});

test('quarentenaNoFiltro: praca filtra pelo item vinculado', () => {
  assert.equal(quarentenaNoFiltro(cardBase, itemSP, { praca: 'MG' }), false);
  assert.equal(quarentenaNoFiltro(cardBase, itemSP, { praca: 'SP' }), true);
  assert.equal(quarentenaNoFiltro(cardBase, itemSP, { praca: 'TODOS' }), true);
});

test('quarentenaNoFiltro: card avulso sem item (praca desconhecida) so entra em "Todos" — nao pode contar pro ranking da praca errada', () => {
  assert.equal(quarentenaNoFiltro(cardBase, undefined, { praca: 'MG' }), false);
  assert.equal(quarentenaNoFiltro(cardBase, undefined, { praca: 'SP' }), false);
  assert.equal(quarentenaNoFiltro(cardBase, undefined, { praca: 'TODOS' }), true);
  assert.equal(quarentenaNoFiltro(cardBase, undefined, {}), true);
});

test('quarentenaNoFiltro: periodo usa a data de abertura', () => {
  assert.equal(quarentenaNoFiltro(cardBase, itemSP, { dataInicio: '2026-08-20' }), false);
  assert.equal(quarentenaNoFiltro(cardBase, itemSP, { dataFim: '2026-08-10' }), false);
  assert.equal(quarentenaNoFiltro(cardBase, itemSP, { dataInicio: '2026-08-01', dataFim: '2026-08-31' }), true);
  // Card sem data de abertura nao pode sumir do recorte em silencio.
  assert.equal(quarentenaNoFiltro({ ...cardBase, aberto_em: '' }, itemSP, { dataInicio: '2026-08-20' }), true);
});

// calcularPagamentosPorMes: aba "Pagamentos" do Dashboard — mesmo join de
// custoPorProvedor em getDashboard, só que agrupado por mes em vez de um
// total unico, pra dar pra comparar um mes com o outro.
const loteEpjAgosto = { lote_id: 'LOTE000001', tipo_rota: 'CLIENTE', praca: 'SP',
  data_rota: '2026-08-10', provedor: 'EPJ', status_lote: STATUS_LOTE.FECHADO };
const loteEpjSetembro = { lote_id: 'LOTE000002', tipo_rota: 'CLIENTE', praca: 'SP',
  data_rota: '2026-09-05', provedor: 'EPJ', status_lote: STATUS_LOTE.FECHADO };
const loteFornecedorAgosto = { lote_id: 'LOTE000003', tipo_rota: 'FORNECEDOR', praca: 'MG',
  data_rota: '2026-08-20', provedor: 'EPJ', status_lote: STATUS_LOTE.FECHADO };

test('calcularPagamentosPorMes: soma por mes e provedor, meses diferentes nao se misturam', () => {
  const lotes = [loteEpjAgosto, loteEpjSetembro];
  const paradas = [
    { lote_id: 'LOTE000001', valor_corrida_total: '100' },
    { lote_id: 'LOTE000002', valor_corrida_total: '50' },
  ];
  const resultado = calcularPagamentosPorMes(lotes, paradas, [], {});
  assert.deepEqual(resultado, [
    { mes: '2026-08', provedor: 'EPJ', total: 100, paradas: 1 },
    { mes: '2026-09', provedor: 'EPJ', total: 50, paradas: 1 },
  ]);
});

test('calcularPagamentosPorMes: corrida avulsa do Lalamove entra no mesmo mes que as rotas', () => {
  const lotes = [loteEpjAgosto];
  const paradas = [{ lote_id: 'LOTE000001', valor_corrida_total: '100' }];
  const lalamoveAvulso = [
    { confirmada: 'SIM', data_acionamento: '2026-08-12', valor_corrida: '30', praca: 'SP', tipo_rota: 'CLIENTE' },
  ];
  const resultado = calcularPagamentosPorMes(lotes, paradas, lalamoveAvulso, {});
  assert.deepEqual(resultado, [
    { mes: '2026-08', provedor: 'EPJ', total: 100, paradas: 1 },
    { mes: '2026-08', provedor: 'LALAMOVE', total: 30, paradas: 1 },
  ]);
});

test('calcularPagamentosPorMes: tipoRota do filtro e ignorado — pagamento ao provedor conta rota de cliente e de fornecedor juntas', () => {
  const lotes = [loteEpjAgosto, loteFornecedorAgosto];
  const paradas = [
    { lote_id: 'LOTE000001', valor_corrida_total: '100' },
    { lote_id: 'LOTE000003', valor_corrida_total: '40' },
  ];
  const resultado = calcularPagamentosPorMes(lotes, paradas, [], { tipoRota: 'CLIENTE' });
  assert.deepEqual(resultado, [{ mes: '2026-08', provedor: 'EPJ', total: 140, paradas: 2 }]);
});

test('calcularPagamentosPorMes: praca do filtro continua valendo', () => {
  const lotes = [loteEpjAgosto, loteFornecedorAgosto];
  const paradas = [
    { lote_id: 'LOTE000001', valor_corrida_total: '100' },
    { lote_id: 'LOTE000003', valor_corrida_total: '40' },
  ];
  const resultado = calcularPagamentosPorMes(lotes, paradas, [], { praca: 'SP' });
  assert.deepEqual(resultado, [{ mes: '2026-08', provedor: 'EPJ', total: 100, paradas: 1 }]);
});

test('calcularPagamentosPorMes: lote ABERTO nao entra no fechamento', () => {
  const lotes = [{ ...loteEpjAgosto, status_lote: STATUS_LOTE.ABERTO }];
  const paradas = [{ lote_id: 'LOTE000001', valor_corrida_total: '100' }];
  assert.deepEqual(calcularPagamentosPorMes(lotes, paradas, [], {}), []);
});

// calcularRelatorioRotas: relatório de rotas da aba "Pagamentos" — 1 linha
// por lote, com quantidade de paradas e custo (total e médio por parada).
test('calcularRelatorioRotas: paradas e custo total/por ponto de cada rota', () => {
  const lotes = [loteEpjAgosto, loteEpjSetembro];
  const paradas = [
    { lote_id: 'LOTE000001', valor_corrida_total: '100' },
    { lote_id: 'LOTE000001', valor_corrida_total: '50' },
    { lote_id: 'LOTE000002', valor_corrida_total: '90' },
  ];
  const resultado = calcularRelatorioRotas(lotes, paradas, {});
  assert.deepEqual(resultado, [
    { loteId: 'LOTE000002', dataAcionamento: '2026-09-05', praca: 'SP', provedor: 'EPJ', tipoRota: 'CLIENTE',
      paradas: 1, custoPorPonto: 90, custoTotal: 90 },
    { loteId: 'LOTE000001', dataAcionamento: '2026-08-10', praca: 'SP', provedor: 'EPJ', tipoRota: 'CLIENTE',
      paradas: 2, custoPorPonto: 75, custoTotal: 150 },
  ]);
});

test('calcularRelatorioRotas: rota sem parada entra com zero, nao quebra a divisao', () => {
  const resultado = calcularRelatorioRotas([loteEpjAgosto], [], {});
  assert.deepEqual(resultado, [
    { loteId: 'LOTE000001', dataAcionamento: '2026-08-10', praca: 'SP', provedor: 'EPJ', tipoRota: 'CLIENTE',
      paradas: 0, custoPorPonto: 0, custoTotal: 0 },
  ]);
});

test('calcularRelatorioRotas: lote ABERTO nao entra no relatorio', () => {
  const lotes = [{ ...loteEpjAgosto, status_lote: STATUS_LOTE.ABERTO }];
  const paradas = [{ lote_id: 'LOTE000001', valor_corrida_total: '100' }];
  assert.deepEqual(calcularRelatorioRotas(lotes, paradas, {}), []);
});

test('calcularRelatorioRotas: filtro de praca/data continua valendo, mesmo loteAtendeFiltro dos graficos', () => {
  const lotes = [loteEpjAgosto, loteFornecedorAgosto];
  const paradas = [
    { lote_id: 'LOTE000001', valor_corrida_total: '100' },
    { lote_id: 'LOTE000003', valor_corrida_total: '40' },
  ];
  const resultado = calcularRelatorioRotas(lotes, paradas, { praca: 'SP' });
  assert.deepEqual(resultado, [
    { loteId: 'LOTE000001', dataAcionamento: '2026-08-10', praca: 'SP', provedor: 'EPJ', tipoRota: 'CLIENTE',
      paradas: 1, custoPorPonto: 100, custoTotal: 100 },
  ]);
});

const lembreteBase = {
  lembrete_id: 'LEM000001', item_id: 'ID1', cliente_nome: 'Magnus Comercial', endereco: '',
  praca: 'SP', tipo_rota: 'CLIENTE', peca: 'Pastilha de freio', observacao: '', origem: 'AUDITORIA',
  status: 'ABERTO', aberto_em: '2026-08-10T00:00:00.000Z', aberto_por: '', acionado_em: '',
  acionado_por: '', corrida_id: '', criado_em: '',
};

test('lembretesAbertosDoClienteEm: acha pelo mesmo cliente, ignorando acento e caixa', () => {
  const linhas = [lembreteBase];
  const r = lembretesAbertosDoClienteEm(linhas, 'MAGNUS COMERCIAL');
  assert.equal(r.length, 1);
  assert.equal(r[0].lembreteId, 'LEM000001');
  assert.equal(r[0].peca, 'Pastilha de freio');
});

test('lembretesAbertosDoClienteEm: cliente sem nenhum lembrete aberto devolve lista vazia', () => {
  assert.deepEqual(lembretesAbertosDoClienteEm([lembreteBase], 'Outro Cliente'), []);
});

test('lembretesAbertosDoClienteEm: lembrete ACIONADO ou CANCELADO não entra', () => {
  const acionado = { ...lembreteBase, lembrete_id: 'LEM000002', status: 'ACIONADO' };
  const cancelado = { ...lembreteBase, lembrete_id: 'LEM000003', status: 'CANCELADO' };
  assert.deepEqual(lembretesAbertosDoClienteEm([acionado, cancelado], 'Magnus Comercial'), []);
});

test('lembretesAbertosDoClienteEm: nome de cliente vazio não quebra, devolve lista vazia', () => {
  assert.deepEqual(lembretesAbertosDoClienteEm([lembreteBase], ''), []);
});

test('lembretesAbertosDoClienteEm: mais de um lembrete do mesmo cliente vem ordenado do mais antigo pro mais novo', () => {
  const maisNovo = { ...lembreteBase, lembrete_id: 'LEM000004', aberto_em: '2026-08-15T00:00:00.000Z' };
  const r = lembretesAbertosDoClienteEm([maisNovo, lembreteBase], 'Magnus Comercial');
  assert.deepEqual(r.map((l) => l.lembreteId), ['LEM000001', 'LEM000004']);
});

// sugerirConciliacaoEstoque: Auditoria x planilha de estoque (fora do PIT-M).
// Match SÓ pelo Item ID: EXATA quando o ID da peça no ID STOCK (depois do
// último hífen) = item_id, com ou sem o mesmo pedido;
// PROVAVEL quando o item_id aparece em outra posição do ID STOCK,
// recebido de 2 dias antes até 30 dias depois da solicitação. Nome de
// cliente não conta mais.
const itemAguardando = {
  itemId: 'ID12345', cliente: 'Oficina Boa Vista', peca: 'Pastilha de freio', dataSolicitacao: '10/08/2026',
  pedido: '970387149',
};
const linhaEstoque = (idStock: string, dataRecebimento = '15/08/2026', cliente = 'Oficina Boa Vista') => ({
  idStock, descricao: 'PASTILHA FREIO DIANT', codigo: 'PD1', marca: 'COBREQ', cliente, dataRecebimento,
});

test('sugerirConciliacaoEstoque: ID STOCK = pedido-item_id — EXATA, mesmo com cliente e data diferentes', () => {
  const r = sugerirConciliacaoEstoque([itemAguardando], [linhaEstoque('970387149-ID12345', '01/01/2020', 'Outro Nome')]);
  assert.equal(r.length, 1);
  assert.equal(r[0].confianca, 'EXATA');
  assert.equal(r[0].candidatos[0].idStock, '970387149-ID12345');
});

test('sugerirConciliacaoEstoque: EXATA ignora caixa e espaços no ID STOCK', () => {
  const r = sugerirConciliacaoEstoque([itemAguardando], [linhaEstoque(' 970387149 - id12345 ')]);
  assert.equal(r[0]?.confianca, 'EXATA');
});

test('sugerirConciliacaoEstoque: mesmo cliente com outra peça (sem o item_id) NAO entra mais', () => {
  assert.deepEqual(sugerirConciliacaoEstoque([itemAguardando], [linhaEstoque('OUTRO-ID', '12/08/2026')]), []);
});

test('sugerirConciliacaoEstoque: item_id em outro formato dentro da janela — PROVAVEL', () => {
  const r = sugerirConciliacaoEstoque([itemAguardando], [linhaEstoque('X/ID12345/Y', '20/08/2026', 'Nome Diferente')]);
  assert.equal(r.length, 1);
  assert.equal(r[0].confianca, 'PROVAVEL');
  assert.equal(r[0].candidatos[0].semData, false);
});

test('sugerirConciliacaoEstoque: pedido diferente, ID da peça (depois do hífen) igual — EXATA, sem janela de datas', () => {
  const r = sugerirConciliacaoEstoque([itemAguardando], [linhaEstoque('111-ID12345', '01/01/2020')]);
  assert.equal(r[0]?.confianca, 'EXATA');
});

test('sugerirConciliacaoEstoque: várias linhas com o mesmo ID da peça — a que bate o pedido vem primeiro', () => {
  const r = sugerirConciliacaoEstoque([itemAguardando],
    [linhaEstoque('111-ID12345'), linhaEstoque('970387149-ID12345')]);
  assert.equal(r[0]?.confianca, 'EXATA');
  assert.equal(r[0].candidatos[0].idStock, '970387149-ID12345');
  assert.equal(r[0].candidatos.length, 2);
});

test('sugerirConciliacaoEstoque: item_id no meio do ID STOCK (fora do padrão) — PROVAVEL', () => {
  const r = sugerirConciliacaoEstoque([itemAguardando], [linhaEstoque('ID12345-REC')]);
  assert.equal(r[0]?.confianca, 'PROVAVEL');
});

test('sugerirConciliacaoEstoque: item_id só como parte de outro número NAO entra', () => {
  assert.deepEqual(sugerirConciliacaoEstoque([itemAguardando], [linhaEstoque('970387149-ID123456')]), []);
});

test('sugerirConciliacaoEstoque: PROVAVEL só na janela de 2 dias antes até 30 dias depois da solicitação', () => {
  const dentro = ['08/08/2026', '10/08/2026', '09/09/2026'];
  const fora = ['07/08/2026', '10/09/2026', '01/01/2026'];
  for (const d of dentro) assert.equal(sugerirConciliacaoEstoque([itemAguardando], [linhaEstoque('ID12345-REC', d)]).length, 1, d);
  for (const d of fora) assert.equal(sugerirConciliacaoEstoque([itemAguardando], [linhaEstoque('ID12345-REC', d)]).length, 0, d);
});

test('sugerirConciliacaoEstoque: data de recebimento ilegível entra como PROVAVEL marcada semData', () => {
  const r = sugerirConciliacaoEstoque([itemAguardando], [linhaEstoque('ID12345-REC', '15-08-26')]);
  assert.equal(r[0]?.confianca, 'PROVAVEL');
  assert.equal(r[0].candidatos[0].semData, true);
});

test('sugerirConciliacaoEstoque: item_id curto não entra (evita bater por acaso)', () => {
  const item = { ...itemAguardando, itemId: '12', pedido: '' };
  assert.deepEqual(sugerirConciliacaoEstoque([item], [linhaEstoque('500-12')]), []);
});

test('sugerirConciliacaoEstoque: sem pedido, ID STOCK igual ao item_id — EXATA', () => {
  const r = sugerirConciliacaoEstoque([{ ...itemAguardando, pedido: '' }], [linhaEstoque('ID12345')]);
  assert.equal(r[0]?.confianca, 'EXATA');
});
