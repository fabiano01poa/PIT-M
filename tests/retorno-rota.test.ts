import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classificarRetornoRota } from '../server/regras';
import { importarRotaCSV } from '../server/service';
import {
  dataRetornoParaISO, idsDoCampoNota, lerRetornoRota, observacaoRepeteStatus, resumirRetornoRota,
} from '../src/utils/retornoRota';

// ─────────────────────────────────────────── leitura do arquivo da transportadora

/**
 * Linhas como o xlsx da transportadora entrega de verdade: O.S. e entregador só
 * na 1ª linha de cada rota, endereço com as 4 sublinhas e o `<b>` da observação,
 * hora de chegada com "_" em vez de ":", nota numérica quando é um ID só.
 * Copiado da estrutura do arquivo real (planilhaServicosFinalizados.xlsx).
 */
const LINHAS_REAIS: Record<string, unknown>[] = [
  {
    'O.S.': 809, 'Profissional - Veiculo': 'Gilberto\nmotofrete',
    Endereco: 'Ponto 1 : Rua Ezequiel Freire 55 Santana São Paulo SP  -  -  - Rota 1 - Número: 55\n'
      + 'Rota 1\nChegou neste endereço 24/09 07:17:17\n'
      + 'Finalizou endereço : 24/09 07:17:43 <b>Iniciado</b>',
    'Data Chegada': '24-09-2026', 'Hora Chegada': '07_17_17', 'Hora Finalizou': '07:17:43',
    'Numero Nota': '', Telefone: '', Motivo: 'Coletado', 'Ocorrências': 'Sucesso',
  },
  {
    'O.S.': '', 'Profissional - Veiculo': '',
    Endereco: 'Ponto 5 : Travessa Jacobe 39 Vila Nova Mazzei São Paulo SP 0231312 ESTRELA DE OURO -  - Nº Nota: 597624 - 599287  - Tambor Freio - Número: 39\n'
      + 'Tambor Freio\nChegou neste endereço 24/09 10:35:19\n'
      + 'Finalizou endereço : 24/09 10:36:06 <b>Anderson </b>',
    'Data Chegada': '24-09-2026', 'Hora Chegada': '10_35_19', 'Hora Finalizou': '10:36:06',
    'Numero Nota': '597624 - 599287', Telefone: 'ESTRELA DE OURO IMPORTS',
    Motivo: 'Coletado parcial', 'Ocorrências': 'Sucesso',
  },
  {
    'O.S.': 816, 'Profissional - Veiculo': 'Michel Menezes cruz\nmotofrete',
    Endereco: 'Ponto 2 : Rua Vicente Soares 121 Santana São Paulo SP 0240307 Oficina Evaldo -  - Nº Nota: 595185 - 590370  - Bomba De Óleo - Número: 121\n'
      + 'Bomba De Óleo\nChegou neste endereço 24/09 13:34:54\n'
      + 'Finalizou endereço : 24/09 13:45:12 <b>Mecânico internado</b>',
    'Data Chegada': '24-09-2026', 'Hora Chegada': '13_34_54', 'Hora Finalizou': '13:45:12',
    'Numero Nota': '595185 - 590370', Telefone: 'Oficina Mecânica Evaldo',
    Motivo: 'Local fechado', 'Ocorrências': 'Erro',
  },
  {
    'O.S.': '', 'Profissional - Veiculo': '',
    Endereco: 'Ponto 3 : Avenida Corifeu 4707 Vila Lageado São Paulo SP 0533900 INJET-CAR -  - Nº Nota: 597400  - Destrava - Número: 4707\n'
      + 'Destrava\nChegou neste endereço 24/09 14:29:10\n'
      + 'Finalizou endereço : 24/09 14:31:07 <b>Ok</b>  - Jair Documento:38683867',
    'Data Chegada': '24-09-2026', 'Hora Chegada': '14_29_10', 'Hora Finalizou': '14:31:07',
    'Numero Nota': 597400, Telefone: 'INJET-CAR', Motivo: 'Coletado', 'Ocorrências': 'Sucesso',
  },
  // Rodapé do relatório: não é ponto e não pode virar linha no banco.
  { 'O.S.': 'Total geral de O.S. : 8', Endereco: '', 'Data Chegada': '' },
];

test('lerRetornoRota — arrasta O.S. e entregador pra baixo, e ignora a linha de total', () => {
  const pontos = lerRetornoRota(LINHAS_REAIS);
  assert.equal(pontos.length, 4);
  assert.deepEqual(pontos.map((p) => p.os), ['809', '809', '816', '816']);
  assert.deepEqual(pontos.map((p) => p.entregador),
    ['Gilberto', 'Gilberto', 'Michel Menezes cruz', 'Michel Menezes cruz']);
});

test('lerRetornoRota — Item IDs do campo de nota, um ou vários', () => {
  const pontos = lerRetornoRota(LINHAS_REAIS);
  assert.deepEqual(pontos[0].itemIds, []); // ponto de base, sem peça
  assert.deepEqual(pontos[1].itemIds, ['597624', '599287']);
  assert.deepEqual(pontos[3].itemIds, ['597400']); // célula numérica
});

test('lerRetornoRota — observação e quem recebeu são campos diferentes', () => {
  const pontos = lerRetornoRota(LINHAS_REAIS);
  assert.equal(pontos[2].observacao, 'Mecânico internado');
  assert.equal(pontos[2].recebidoPor, '');
  // A linha que tem os dois: <b>Ok</b> é a observação, o resto é quem recebeu.
  assert.equal(pontos[3].observacao, 'Ok');
  assert.equal(pontos[3].recebidoPor, 'Jair documento 38683867');
});

test('lerRetornoRota — data em ISO, hora de chegada sem os underscores', () => {
  const pontos = lerRetornoRota(LINHAS_REAIS);
  assert.equal(pontos[0].dataRota, '2026-09-24');
  assert.equal(pontos[0].horaChegada, '07:17:17');
  assert.equal(pontos[0].horaFinalizado, '07:17:43');
});

test('lerRetornoRota — status e ocorrência ficam crus, sem tradução nossa', () => {
  const pontos = lerRetornoRota(LINHAS_REAIS);
  assert.equal(pontos[1].statusTransportadora, 'Coletado parcial');
  assert.equal(pontos[2].ocorrencia, 'Erro');
});

test('lerRetornoRota — aceita cabeçalho sem acento (Ocorrencias, Numero Nota)', () => {
  const pontos = lerRetornoRota([{
    'O.S.': 99, Endereco: 'Ponto 1 : Rua A 1 Bairro Cidade SP\nPeça\n'
      + 'Chegou neste endereço 24/09 08:00:00\nFinalizou endereço : 24/09 08:01:00 <b>Fechado</b>',
    'Data Chegada': '24-09-2026', 'Numero Nota': '111111',
    Motivo: 'Local fechado', Ocorrencias: 'Erro',
  }]);
  assert.equal(pontos[0].ocorrencia, 'Erro');
  assert.deepEqual(pontos[0].itemIds, ['111111']);
});

test('lerRetornoRota — status vazio é status vazio, não erro de leitura', () => {
  // O caso real: rota inteira em que o entregador preencheu só quem recebeu.
  const pontos = lerRetornoRota([{
    'O.S.': 815, Endereco: 'Ponto 2 : Rua B 2 Bairro Cidade SP\nPeça\n'
      + 'Chegou neste endereço 24/09 09:00:00\nFinalizou endereço : 24/09 09:01:00 <b>Maurício</b>',
    'Data Chegada': '24-09-2026', 'Numero Nota': '222222', Motivo: '', 'Ocorrências': '',
  }]);
  assert.equal(pontos[0].statusTransportadora, '');
  assert.equal(pontos[0].observacao, 'Maurício');
});

test('dataRetornoParaISO — aceita os dois separadores e o que já é ISO', () => {
  assert.equal(dataRetornoParaISO('24-09-2026'), '2026-09-24');
  assert.equal(dataRetornoParaISO('24/09/2026'), '2026-09-24');
  assert.equal(dataRetornoParaISO('4-9-2026'), '2026-09-04');
  assert.equal(dataRetornoParaISO('2026-09-24'), '2026-09-24');
  assert.equal(dataRetornoParaISO(''), '');
  assert.equal(dataRetornoParaISO('sem data'), '');
});

test('idsDoCampoNota — só número entra, texto do ponto de base não', () => {
  assert.deepEqual(idsDoCampoNota('598766 - 592967'), ['598766', '592967']);
  assert.deepEqual(idsDoCampoNota('597752.0'), ['597752']);
  assert.deepEqual(idsDoCampoNota('- retorno'), []);
  assert.deepEqual(idsDoCampoNota(''), []);
});

test('resumirRetornoRota — conta o que o arquivo diz, sem aplicar regra nossa', () => {
  const resumo = resumirRetornoRota(lerRetornoRota(LINHAS_REAIS));
  assert.deepEqual(resumo, { total: 4, comItem: 3, comErro: 1, semStatus: 0 });
});

// ─────────────────────────────────────────── classificação (regra de negócio)

test('classificarRetornoRota — Erro da transportadora é insucesso', () => {
  assert.equal(classificarRetornoRota('Local fechado', 'Erro'), 'INSUCESSO');
  assert.equal(classificarRetornoRota('Cliente ausente', 'Erro'), 'INSUCESSO');
});

test('classificarRetornoRota — status vazio é o entregador que não marcou nada', () => {
  assert.equal(classificarRetornoRota('', 'Sucesso'), 'SEM_STATUS');
  assert.equal(classificarRetornoRota('', ''), 'SEM_STATUS');
  assert.equal(classificarRetornoRota('   ', ''), 'SEM_STATUS');
});

test('classificarRetornoRota — coleta parcial não é contradição: o ID que voltou é o que ficou', () => {
  assert.equal(classificarRetornoRota('Coletado parcial', 'Sucesso'), 'PARCIAL');
});

test('classificarRetornoRota — sucesso com o item de volta na auditoria é contradição', () => {
  // Ou o entregador marcou errado, ou o estoque não registrou a entrada. É o
  // caso que hoje não aparece em lugar nenhum do sistema.
  assert.equal(classificarRetornoRota('Coletado', 'Sucesso'), 'CONTRADICAO');
  assert.equal(classificarRetornoRota('Entregue em mãos', 'Sucesso'), 'CONTRADICAO');
});

test('classificarRetornoRota — ignora acento e caixa da ocorrência', () => {
  assert.equal(classificarRetornoRota('Local fechado', 'ERRO'), 'INSUCESSO');
  assert.equal(classificarRetornoRota('COLETADO PARCIAL', 'sucesso'), 'PARCIAL');
});

// ─────────────────────────────────────────── linha curta que aparece no card

test('observacaoRepeteStatus — corta o eco, mantém o que acrescenta', () => {
  assert.equal(observacaoRepeteStatus('Local fechado', 'Local fechado'), true);
  assert.equal(observacaoRepeteStatus('Fechado', 'Local fechado'), true);
  assert.equal(observacaoRepeteStatus('Mecânico internado', 'Local fechado'), false);
  // Contém o status mas acrescenta o essencial — não pode ser cortada.
  assert.equal(
    observacaoRepeteStatus('Local fechado, vizinho disse que abre às 13h', 'Local fechado'), false);
});







// ─────────────────────────────────── a conciliação é obrigatória no import de rota

const LINHA_CSV_VALIDA = { 'Item ID': '123456', Oficina: 'Oficina X', 'Peça': 'Disco' };

test('importarRotaCSV — recusa rota de cliente sem o relatório da transportadora', async () => {
  // A regra mora no servidor, não no botão: uma chamada direta na rota tem que
  // bater nessa recusa do mesmo jeito. Nenhuma escrita acontece antes dela.
  await assert.rejects(
    () => importarRotaCSV([LINHA_CSV_VALIDA], 'USR00001', { pontos: [], arquivo: '' }),
    /relatório da última rota da transportadora/);
});

test('importarRotaCSV — a extração é conferida antes, pra o erro apontar o arquivo certo', async () => {
  // CSV sem Item ID com conciliação presente: a reclamação tem que ser do CSV.
  await assert.rejects(
    () => importarRotaCSV([{ Oficina: 'Oficina X' }], 'USR00001',
      { pontos: [{ os: '1', ponto: 1, dataRota: '2026-09-24' }], arquivo: 'r.xlsx' }),
    /Item ID/);
});
