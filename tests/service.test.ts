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
// A coluna ID STOCK da planilha de estoque é `{pedido}-{item_id}` quando
// preenchida a partir de um pedido do PIT-M — match exato quando bate.
// Sem isso (convenção antiga, ou pedido vazio), cai no fallback por nome de
// cliente dentro de uma janela de dias em volta da solicitação.
const itemAguardando = {
  itemId: 'ID1', cliente: 'Oficina Boa Vista', peca: 'Pastilha de freio', dataSolicitacao: '10/08/2026',
  pedido: '',
};

test('sugerirConciliacaoEstoque: ID STOCK bate pedido-item_id exato — confianca EXATA, nao passa pelo fallback de nome', () => {
  const item = { ...itemAguardando, pedido: '970387149' };
  const estoque = [{ idStock: '970387149-ID1', descricao: 'PASTILHA FREIO DIANT', codigo: 'PD1', marca: 'COBREQ',
    cliente: 'Nome Bem Diferente', dataRecebimento: '01/01/2020' }];
  const r = sugerirConciliacaoEstoque([item], estoque);
  assert.equal(r.length, 1);
  assert.equal(r[0].confianca, 'EXATA');
  assert.equal(r[0].candidatos.length, 1);
  assert.equal(r[0].candidatos[0].idStock, '970387149-ID1');
});

test('sugerirConciliacaoEstoque: pedido-item_id nao bate — cai no fallback por nome, confianca PROVAVEL', () => {
  const item = { ...itemAguardando, pedido: '970387149' };
  const estoque = [{ idStock: 'OUTRO-ID', descricao: 'PASTILHA FREIO DIANT', codigo: 'PD1', marca: 'COBREQ',
    cliente: 'Oficina Boa Vista', dataRecebimento: '05/08/2026' }];
  const r = sugerirConciliacaoEstoque([item], estoque);
  assert.equal(r.length, 1);
  assert.equal(r[0].confianca, 'PROVAVEL');
});

test('sugerirConciliacaoEstoque: cliente com entrada de estoque na janela de dias entra como candidato', () => {
  const estoque = [{ idStock: 'S1', descricao: 'PASTILHA FREIO DIANT', codigo: 'PD1', marca: 'COBREQ',
    cliente: 'Oficina Boa Vista', dataRecebimento: '05/08/2026' }];
  const r = sugerirConciliacaoEstoque([itemAguardando], estoque);
  assert.equal(r.length, 1);
  assert.equal(r[0].itemId, 'ID1');
  assert.equal(r[0].confianca, 'PROVAVEL');
  assert.equal(r[0].candidatos.length, 1);
  assert.equal(r[0].candidatos[0].idStock, 'S1');
});

test('sugerirConciliacaoEstoque: ignora acento e caixa no nome do cliente', () => {
  const estoque = [{ idStock: 'S1', descricao: 'PASTILHA', codigo: '', marca: '',
    cliente: 'OFICINA BOA VISTA', dataRecebimento: '05/08/2026' }];
  const r = sugerirConciliacaoEstoque([itemAguardando], estoque);
  assert.equal(r.length, 1);
});

test('sugerirConciliacaoEstoque: cliente diferente nao entra', () => {
  const estoque = [{ idStock: 'S1', descricao: 'PASTILHA', codigo: '', marca: '',
    cliente: 'Outra Oficina', dataRecebimento: '05/08/2026' }];
  assert.deepEqual(sugerirConciliacaoEstoque([itemAguardando], estoque), []);
});

test('sugerirConciliacaoEstoque: entrada de estoque fora da janela de ~90 dias nao entra', () => {
  const estoque = [{ idStock: 'S1', descricao: 'PASTILHA', codigo: '', marca: '',
    cliente: 'Oficina Boa Vista', dataRecebimento: '01/01/2026' }];
  assert.deepEqual(sugerirConciliacaoEstoque([itemAguardando], estoque), []);
});

test('sugerirConciliacaoEstoque: sem data de um dos lados entra mesmo assim (melhor sobrar pra revisao humana)', () => {
  const estoque = [{ idStock: 'S1', descricao: 'PASTILHA', codigo: '', marca: '',
    cliente: 'Oficina Boa Vista', dataRecebimento: '' }];
  const r = sugerirConciliacaoEstoque([itemAguardando], estoque);
  assert.equal(r.length, 1);
});
