import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  chaveExcecaoModal, classificarModal, deveIgnorarItemRepetido, valorPecasPorId, dividirValorEntreParadas, paraDataISO,
  paraNumero, paraNumeroDolar, protocoloEntraEmRota,
} from '../server/regras';
import { STATUS_ITEM } from '../server/schema';

test('paraNumero — formato Dólar (ponto decimal)', () => {
  assert.equal(paraNumero('216.42'), 216.42);
  assert.equal(paraNumero('216.4167'), 216.4167);
});

test('paraNumero — formato BR (vírgula decimal)', () => {
  assert.equal(paraNumero('216,42'), 216.42);
});

test('paraNumero — os dois juntos: o último símbolo é o decimal', () => {
  assert.equal(paraNumero('1.594,86'), 1594.86); // BR: ponto milhar, vírgula decimal
  assert.equal(paraNumero('1,594.86'), 1594.86); // US: vírgula milhar, ponto decimal
});

test('paraNumero — só ponto, heurística de milhar (3 dígitos ou 2+ grupos)', () => {
  assert.equal(paraNumero('1.234'), 1234); // 3 dígitos depois do ponto = milhar
  assert.equal(paraNumero('1.234.567'), 1234567); // 2+ grupos = sempre milhar
});

test('paraNumeroDolar — nunca trata ponto único como milhar, mesmo com 3 dígitos', () => {
  // O caso real que corrompeu o dashboard: "159.486" é 159,486 (decimal), não 159486.
  assert.equal(paraNumeroDolar('159.486'), 159.486);
  assert.equal(paraNumeroDolar('216.42'), 216.42);
});

test('paraNumeroDolar — vírgula é sempre separador de milhar (remove)', () => {
  assert.equal(paraNumeroDolar('1,594.86'), 1594.86);
});

test('paraDataISO — converte dd/mm/aaaa (formato real de data_solicitacao) pra ISO', () => {
  assert.equal(paraDataISO('13/09/2026'), '2026-09-13');
  assert.equal(paraDataISO('1/2/2026'), '2026-02-01'); // dia/mês sem zero à esquerda
});

test('paraDataISO — data já em ISO passa direto', () => {
  assert.equal(paraDataISO('2026-09-13'), '2026-09-13');
  assert.equal(paraDataISO('2026-09-13T00:00:00.000Z'), '2026-09-13');
});

test('paraDataISO — vazio ou irreconhecível vira string vazia, nunca lixo', () => {
  assert.equal(paraDataISO(''), '');
  assert.equal(paraDataISO(undefined), '');
  assert.equal(paraDataISO('não é uma data'), '');
});

test('paraDataISO — é o motivo de "clientes com mais devolução" sumir ao filtrar um mês: sem converter, dd/mm/aaaa nunca compara certo com filtro ISO', () => {
  const dataBR = '13/09/2026';
  const filtroInicioISO = '2026-09-01';
  // Comparação de string direta (o bug): "13/09/2026" < "2026-09-01" é true,
  // porque '1' < '2' no primeiro caractere — excluiria um item de setembro
  // de um filtro que começa em setembro.
  assert.equal(dataBR < filtroInicioISO, true);
  // Convertido, a comparação bate com a realidade: 13/09 está dentro do filtro.
  assert.equal(paraDataISO(dataBR) < filtroInicioISO, false);
});

test('classificarModal — a palavra-chave tem que abrir o nome da peça', () => {
  assert.equal(classificarModal('Radiador'), 'CARRO');
  assert.equal(classificarModal('Disco de Freio'), 'CARRO');
  assert.equal(classificarModal('Bandeja Suspensão Dianteira'), 'CARRO');
  assert.equal(classificarModal('Para-choque Traseiro'), 'CARRO');
});

test('classificarModal — cubo de roda é sempre carro; retentor do cubo segue Moto', () => {
  assert.equal(classificarModal('Cubo de Roda'), 'CARRO');
  assert.equal(classificarModal('CUBO RODA TRASEIRO C/ROL 4 FUROS'), 'CARRO');
  assert.equal(classificarModal('Retentor Do Cubo De Roda Dianteiro'), 'MOTO');
});

test('classificarModal — palavra-chave no meio NÃO faz carro (é o ponto da regra)', () => {
  // O nome diz o que a peça É pela primeira palavra; o resto só qualifica.
  assert.equal(classificarModal('Bucha da Bandeja'), 'MOTO');
  assert.equal(classificarModal('Mangueira Radiador'), 'MOTO');
  assert.equal(classificarModal('Kit De Reparo Do Amortecedor'), 'MOTO');
  assert.equal(classificarModal('Cilindro Roda'), 'MOTO');
  assert.equal(classificarModal('kit de amortecedor'), 'MOTO');
});

test('classificarModal — limite de palavra impede casar no meio de outra', () => {
  // 'band' não pode casar com "Banda Larga", nem 'disc' com "Disco".
  assert.equal(classificarModal('Sonda Lambda Banda Larga MTE-THOM'), 'MOTO');
  assert.equal(classificarModal('Banda Larga'), 'MOTO');
});

test('classificarModal — plural e abreviação são a mesma palavra da lista', () => {
  assert.equal(classificarModal('RADIADORES'), 'CARRO');
  assert.equal(classificarModal('PORTAS DIANTEIRAS'), 'CARRO');
  assert.equal(classificarModal('P/CHOQUE DIANT CORSA'), 'CARRO');
  assert.equal(classificarModal('DISCO FREIO DIANT'), 'CARRO');
  assert.equal(classificarModal('KIT EMBREAGEM'), 'CARRO');
});

test('classificarModal — sem palavra-chave de carro cai em moto', () => {
  assert.equal(classificarModal('Vela de Ignição'), 'MOTO');
  assert.equal(classificarModal(''), 'MOTO');
});

test('classificarModal — exceção manual passa na frente da lista', () => {
  // O falso negativo conhecido: modelo do carro na frente do nome da peça.
  // A regra não resolve isso sozinha — quem resolve é a correção da pessoa.
  const peca = 'FIT 18/21 P/CHOQUE TRAS';
  assert.equal(classificarModal(peca), 'MOTO');
  const excecoes = new Map([[chaveExcecaoModal(peca), 'CARRO' as const]]);
  assert.equal(classificarModal(peca, excecoes), 'CARRO');
});

test('chaveExcecaoModal — mesma peça escrita de jeitos diferentes vira a mesma chave', () => {
  assert.equal(chaveExcecaoModal('  Disco  de   FREIO '), chaveExcecaoModal('disco de freio'));
  assert.equal(chaveExcecaoModal('Caixa de Direção'), chaveExcecaoModal('CAIXA DE DIRECAO'));
});

test('classificarModal — exceção só vale pra peça exata, não vaza pras outras', () => {
  const excecoes = new Map([[chaveExcecaoModal('GMV VENTOINHA'), 'CARRO' as const]]);
  assert.equal(classificarModal('Mangueira Radiador', excecoes), 'MOTO');
});

test('deveIgnorarItemRepetido — quarentena aberta sempre ignora, mesmo protocolo diferente', () => {
  assert.equal(deveIgnorarItemRepetido(STATUS_ITEM.QUARENTENA, 'RET-A', 'RET-B'), true);
  assert.equal(deveIgnorarItemRepetido(STATUS_ITEM.QUARENTENA, 'RET-A', 'RET-A'), true);
});

test('deveIgnorarItemRepetido — item esperando num Lembrete Lalamove não reabre na auditoria', () => {
  assert.equal(deveIgnorarItemRepetido(STATUS_ITEM.LEMBRETE_LALAMOVE, 'RET-A', 'RET-A'), true);
  assert.equal(deveIgnorarItemRepetido(STATUS_ITEM.LEMBRETE_LALAMOVE, 'RET-A', 'RET-B'), true);
});

test('deveIgnorarItemRepetido — item em validação de estoque não volta pra auditoria no import seguinte', () => {
  // A conferência física leva dias e o item continua na extração o tempo todo
  // (a origem só baixa quando o estoque registra). Sem isso, todo import novo
  // atropelava a validação em andamento devolvendo o item pra auditoria.
  assert.equal(deveIgnorarItemRepetido(STATUS_ITEM.VALIDACAO_ESTOQUE, 'RET-A', 'RET-A'), true);
  assert.equal(deveIgnorarItemRepetido(STATUS_ITEM.VALIDACAO_ESTOQUE, 'RET-A', 'RET-B'), true);
});

test('deveIgnorarItemRepetido — item ainda no fluxo com protocolo igual é a mesma extração de novo', () => {
  assert.equal(deveIgnorarItemRepetido(STATUS_ITEM.AGUARDANDO_AUDITORIA, 'RET-A', 'RET-A'), true);
  assert.equal(deveIgnorarItemRepetido(STATUS_ITEM.PENDENTE, 'RET-A', 'RET-A'), true);
});

test('deveIgnorarItemRepetido — item já acionado que volta na extração é tentativa que falhou', () => {
  // O caso que motivou a regra: mesmo protocolo, item já roteirizado. Tem que
  // cair na Auditoria com a sinalização, nunca ser barrado como duplicata.
  assert.equal(deveIgnorarItemRepetido(STATUS_ITEM.EM_ROTA, 'RET-A', 'RET-A'), false);
  assert.equal(deveIgnorarItemRepetido(STATUS_ITEM.COLETADO, 'RET-A', 'RET-A'), false);
  assert.equal(deveIgnorarItemRepetido(STATUS_ITEM.BAIXADO, 'RET-A', 'RET-A'), false);
});

test('deveIgnorarItemRepetido — protocolo diferente sempre cai em auditoria', () => {
  assert.equal(deveIgnorarItemRepetido(STATUS_ITEM.COLETADO, 'RET-A', 'RET-B'), false);
  assert.equal(deveIgnorarItemRepetido(STATUS_ITEM.BAIXADO, 'RET-A', 'RET-B'), false);
  assert.equal(deveIgnorarItemRepetido(STATUS_ITEM.PENDENTE, 'RET-A', 'RET-B'), false);
});

test('deveIgnorarItemRepetido — CANCELADO sempre reativa, mesmo protocolo igual', () => {
  assert.equal(deveIgnorarItemRepetido(STATUS_ITEM.CANCELADO, 'RET-A', 'RET-A'), false);
});

test('dividirValorEntreParadas — soma bate exatamente com o total, sem perder centavo', () => {
  const valores = dividirValorEntreParadas(45, 3);
  assert.equal(valores.reduce((s, v) => s + v, 0).toFixed(2), '45.00');
});

test('dividirValorEntreParadas — resto de arredondamento fica todo na primeira parada', () => {
  const valores = dividirValorEntreParadas(10, 3); // 3.333... cada
  const soma = Math.round(valores.reduce((s, v) => s + v, 0) * 100) / 100;
  assert.equal(soma, 10);
  assert.ok(valores[0] >= valores[1] && valores[0] >= valores[2]);
});

const ITENS_VALOR = new Map([
  ['A', { valor_solicitado: '100.00', valor_estornado: '10.00' }],
  ['B', { valor_solicitado: '50.00', valor_estornado: '' }],
]);
const tudo = () => true;

test('valorPecasPorId — item acionado 2 vezes conta a peça uma vez só', () => {
  const acion = [
    { item_id: 'A', data_acionamento: '2026-09-10', acionamento_id: 'ACI000001' },
    { item_id: 'A', data_acionamento: '2026-09-15', acionamento_id: 'ACI000009' },
    { item_id: 'B', data_acionamento: '2026-09-10', acionamento_id: 'ACI000002' },
  ];
  assert.deepEqual(valorPecasPorId(acion, ITENS_VALOR, tudo), { valorPecas: 150, valorEstornado: 10, itens: 2 });
});

test('valorPecasPorId — a peça fica na PRIMEIRA tentativa, não na última', () => {
  const acion = [
    { item_id: 'A', data_acionamento: '2026-09-15', acionamento_id: 'ACI000009' },
    { item_id: 'A', data_acionamento: '2026-09-10', acionamento_id: 'ACI000001' },
  ];
  // A 2ª tentativa só traz custo; a peça fica na rota da 1ª.
  assert.equal(valorPecasPorId(acion, ITENS_VALOR, (a) => a.data_acionamento === '2026-09-15').valorPecas, 0);
  assert.equal(valorPecasPorId(acion, ITENS_VALOR, (a) => a.data_acionamento === '2026-09-10').valorPecas, 100);
});

test('valorPecasPorId — empate de data desempata pelo id do acionamento', () => {
  const acion = [
    { item_id: 'A', data_acionamento: '2026-09-10', acionamento_id: 'ACI000005' },
    { item_id: 'A', data_acionamento: '2026-09-10', acionamento_id: 'ACI000003' },
  ];
  assert.equal(valorPecasPorId(acion, ITENS_VALOR, (a) => a.acionamento_id === 'ACI000003').valorPecas, 100);
});

test('valorPecasPorId — item sem cadastro ou fora do recorte não soma', () => {
  const acion = [
    { item_id: 'Z', data_acionamento: '2026-09-10', acionamento_id: 'ACI000001' },
    { item_id: 'B', data_acionamento: '2026-09-10', acionamento_id: 'ACI000002' },
  ];
  assert.deepEqual(valorPecasPorId(acion, ITENS_VALOR, () => false), { valorPecas: 0, valorEstornado: 0, itens: 0 });
  assert.equal(valorPecasPorId(acion, ITENS_VALOR, tudo).itens, 1);
});

// ─────────────────────────────────── import de uma praça de cada vez

test('deveIgnorarItemRepetido — AGUARDANDO_IMPORT com mesmo protocolo é ignorado', () => {
  // A linha veio no arquivo e ainda não virou nada: reimportar não acrescenta.
  assert.equal(
    deveIgnorarItemRepetido(STATUS_ITEM.AGUARDANDO_IMPORT, 'PROT-1', 'PROT-1'), true);
});

test('deveIgnorarItemRepetido — AGUARDANDO_IMPORT com protocolo NOVO reativa', () => {
  // Protocolo diferente é informação nova sobre o mesmo ID: tem que ser revisto,
  // igual acontece com quem está aguardando auditoria.
  assert.equal(
    deveIgnorarItemRepetido(STATUS_ITEM.AGUARDANDO_IMPORT, 'PROT-1', 'PROT-2'), false);
});

test('protocoloEntraEmRota — "RET-" entra, com qualquer sufixo', () => {
  assert.equal(protocoloEntraEmRota('RET-20260811085045007-V2QG'), true);
  assert.equal(protocoloEntraEmRota('RET-1'), true);
});

test('protocoloEntraEmRota — "DEV-" não entra', () => {
  assert.equal(protocoloEntraEmRota('DEV-2026-000324'), false);
});

test('protocoloEntraEmRota — ignora caixa e espaço nas pontas', () => {
  assert.equal(protocoloEntraEmRota('ret-123'), true);
  assert.equal(protocoloEntraEmRota('  RET-123  '), true);
});

test('protocoloEntraEmRota — vazio ou qualquer outro prefixo não entra', () => {
  assert.equal(protocoloEntraEmRota(''), false);
  assert.equal(protocoloEntraEmRota('OUTRO-123'), false);
});

test('STATUS_ITEM — AGUARDANDO_IMPORT existe e é diferente de AGUARDANDO_AUDITORIA', () => {
  // Se um dia alguém colapsar os dois, a auditoria volta a receber as duas
  // praças de uma vez, que é exatamente o que esse status existe pra evitar.
  assert.equal(STATUS_ITEM.AGUARDANDO_IMPORT, 'AGUARDANDO_IMPORT');
  assert.notEqual(STATUS_ITEM.AGUARDANDO_IMPORT, STATUS_ITEM.AGUARDANDO_AUDITORIA);
});
