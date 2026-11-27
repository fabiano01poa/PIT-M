/**
 * Conciliação: cria as linhas de `itens` que faltam pro histórico migrado.
 *
 * O histórico do banco antigo (HISTORICO_AGRUPADO_SP / HISTORICO_MG) só tem
 * parada e acionamento — não carrega valor de peça. Por isso o dashboard
 * mostrava custo mas R$ 0,00 de valor de peças, margem negativa cheia e
 * "pontos que não compensaram" contando praticamente toda parada.
 *
 * Este script cruza os Item IDs que aparecem em `acionamentos` com a extração
 * de solicitações (CSV) e cria a linha em `itens` de cada um, já como
 * COLETADO e apontando pro lote onde ele foi acionado.
 *
 * Item que já tem linha em `itens` é pulado — nunca sobrescreve.
 *
 * Só entra item que tem valor no CSV E cuja solicitação é de 01/08 em diante.
 * Item sem valor fica de fora de propósito: criar linha vazia não ajudaria o
 * dashboard (que é o motivo da conciliação) e só encheria a aba de registro
 * incompleto. O acionamento desses continua no banco e a auditoria continua
 * enxergando o histórico deles, que vem de `acionamentos`, não de `itens`.
 *
 * Rodar com:
 *   npx tsx scripts/conciliar-valores-historico.ts          (simulação)
 *   npx tsx scripts/conciliar-valores-historico.ts --gravar (grava de verdade)
 */
import * as fs from 'fs';
import { anexar, indexarPor, lerAba } from '../server/db';
import { classificarModal, paraNumeroDolar } from '../server/regras';
import { ABAS, STATUS_ITEM } from '../server/schema';

const CSV = 'F:/Programação e Automações/DEV SISTEMAS/M-pós-reversa/Nova Versão Reestruturada/solicitacoes-agosto-atual-.csv';
const GRAVAR = process.argv.includes('--gravar');

type LinhaCsv = Record<string, string>;

/** O CSV vem com BOM e separado por ponto e vírgula. */
function lerCsv(caminho: string): LinhaCsv[] {
  const bruto = fs.readFileSync(caminho, 'utf-8').replace(/^\uFEFF/, '');
  const linhas = bruto.split(/\r?\n/).filter((l) => l.trim());
  const cabecalho = linhas[0].split(';').map((c) => c.trim());
  return linhas.slice(1).map((linha) => {
    const celulas = linha.split(';');
    const obj: LinhaCsv = {};
    cabecalho.forEach((col, i) => { obj[col] = (celulas[i] || '').trim(); });
    return obj;
  });
}

/** "01/08/2026" -> "2026-08-01". Já ISO, devolve como veio. */
function paraDataISO(bruto: string): string {
  const s = (bruto || '').trim();
  const br = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (br) return `${br[3]}-${br[2].padStart(2, '0')}-${br[1].padStart(2, '0')}`;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  return s;
}

function normalizarNome(s: string): string {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim();
}

async function main() {
  console.log(GRAVAR ? '=== GRAVANDO ===\n' : '=== SIMULAÇÃO (use --gravar pra valer) ===\n');

  const csv = lerCsv(CSV);
  const porItemId = new Map<string, LinhaCsv>();
  for (const l of csv) {
    const id = l['Item ID'];
    // Mesma extração pode trazer o ID 2x; fica com a última ocorrência.
    if (id) porItemId.set(id, l);
  }
  console.log(`CSV: ${csv.length} linha(s), ${porItemId.size} Item ID(s) distintos`);

  const [itens, acionamentos, paradas, clientes] = await Promise.all([
    lerAba(ABAS.ITENS, { semCache: true }),
    lerAba(ABAS.ACIONAMENTOS, { semCache: true }),
    lerAba(ABAS.PARADAS, { semCache: true }),
    lerAba(ABAS.CLIENTES, { semCache: true }),
  ]);

  const jaExiste = new Set(itens.map((i) => i.item_id));
  const paradasPorId = indexarPor(paradas, 'parada_id');
  const clientePorNome = new Map<string, string>();
  for (const c of clientes) clientePorNome.set(normalizarNome(c.nome), c.cliente_id);

  // Um item pode ter vários acionamentos (tentativas). O último é o que
  // define o lote/parada atual dele, e a contagem vira qtd_tentativas.
  const acionamentosPorItem = new Map<string, typeof acionamentos>();
  for (const a of acionamentos) {
    if (!a.item_id) continue;
    if (!acionamentosPorItem.has(a.item_id)) acionamentosPorItem.set(a.item_id, [] as any);
    (acionamentosPorItem.get(a.item_id) as any).push(a);
  }

  const novos: Record<string, any>[] = [];
  let pulados = 0;
  let semCsv = 0;
  let semValorNoCsv = 0;
  let foraDoPeriodo = 0;
  const agora = new Date().toISOString();
  const INICIO = '2026-08-01';

  for (const [itemId, lista] of acionamentosPorItem) {
    if (jaExiste.has(itemId)) { pulados++; continue; }

    const doCsv = porItemId.get(itemId);
    if (!doCsv) { semCsv++; continue; }
    if (!doCsv['Valor Solicitado']?.trim()) { semValorNoCsv++; continue; }

    const dataSolicitacao = paraDataISO(doCsv['Data Solicitação'] || '');
    if (!dataSolicitacao || dataSolicitacao < INICIO) { foraDoPeriodo++; continue; }

    const ordenados = [...lista].sort((a, b) =>
      (a.data_acionamento || '').localeCompare(b.data_acionamento || ''));
    const ultimo = ordenados[ordenados.length - 1];
    const parada = paradasPorId.get(ultimo.parada_id);

    // Nome do cliente: prefere o da extração (é o cadastro oficial), cai pro
    // que ficou gravado na parada do histórico.
    const nomeCliente = doCsv['Oficina'] || parada?.nome_cliente || '';
    const clienteId = clientePorNome.get(normalizarNome(nomeCliente)) || '';

    const uf = (doCsv['UF'] || parada?.uf || '').toUpperCase();
    const peca = doCsv['Peça'] || parada?.descricao_itens || '';

    novos.push({
      item_id: itemId,
      origem: 'CLIENTE',
      protocolo: doCsv['Protocolo'] || '',
      pedido: doCsv['Pedido'] || '',
      cliente_id: clienteId,
      pedido_id: doCsv['Pedido'] || '',
      oficina: nomeCliente,
      nivel: doCsv['Nível'] || '',
      peca,
      marca: doCsv['Marca'] || '',
      codigo_fabrica: doCsv['Código de Fábrica'] || '',
      motivo: doCsv['Motivo'] || '',
      descricao_motivo: doCsv['Descrição do Motivo'] || '',
      status_solicitacao: doCsv['Status'] || '',
      metodo_estorno: doCsv['Método de Estorno'] || '',
      // A extração vem em formato Dólar — mesma regra do import normal.
      valor_solicitado: paraNumeroDolar(doCsv['Valor Solicitado']).toFixed(2),
      valor_estornado: doCsv['Valor Estornado']
        ? paraNumeroDolar(doCsv['Valor Estornado']).toFixed(2) : '',
      data_solicitacao: dataSolicitacao,
      endereco_coleta: doCsv['Endereço de Coleta'] || parada?.endereco || '',
      bairro: doCsv['Bairro'] || parada?.bairro || '',
      cidade: doCsv['Cidade'] || parada?.cidade || '',
      uf,
      cep: doCsv['CEP'] || parada?.cep || '',
      praca: uf === 'MG' ? 'MG' : 'SP',
      // Modal: usa o que já foi decidido no acionamento (é o que rodou de
      // verdade na rota), não reclassifica pelo nome da peça.
      modal: ultimo.modal || classificarModal(peca),
      status_item: STATUS_ITEM.COLETADO,
      lote_id_atual: ultimo.lote_id || '',
      qtd_tentativas: lista.length,
      criado_em: agora,
      atualizado_em: agora,
      atualizado_por: 'conciliacao',
    });
  }

  console.log(`\nacionamentos: ${acionamentos.length} | Item IDs distintos: ${acionamentosPorItem.size}`);
  console.log(`  já tinham linha em itens (pulados)  : ${pulados}`);
  console.log(`  fora: não estão no CSV             : ${semCsv}`);
  console.log(`  fora: no CSV mas sem valor         : ${semValorNoCsv}`);
  console.log(`  fora: solicitação antes de ${INICIO}: ${foraDoPeriodo}`);
  console.log(`  A CRIAR                            : ${novos.length}`);

  const somaValor = novos.reduce((s, n) => s + Number(n.valor_solicitado || 0), 0);
  const somaEstorno = novos.reduce((s, n) => s + Number(n.valor_estornado || 0), 0);
  console.log(`\n  valor de peças que entra no dashboard: R$ ${somaValor.toFixed(2)}`);
  console.log(`  valor estornado                      : R$ ${somaEstorno.toFixed(2)}`);

  console.log('\nAmostra:');
  for (const n of novos.slice(0, 3)) {
    console.log(`  ${n.item_id} | ${String(n.oficina).slice(0, 26).padEnd(26)} | ${n.modal} | ` +
      `R$ ${n.valor_solicitado || '(sem)'} | lote ${n.lote_id_atual}`);
  }

  if (!GRAVAR) {
    console.log('\nNada foi gravado. Rode com --gravar pra aplicar.');
    return;
  }

  // Grava em blocos: 973 linhas de uma vez estoura o limite de uma escrita só.
  const BLOCO = 200;
  for (let i = 0; i < novos.length; i += BLOCO) {
    const parte = novos.slice(i, i + BLOCO);
    await anexar(ABAS.ITENS, parte);
    console.log(`  gravadas ${Math.min(i + BLOCO, novos.length)}/${novos.length}`);
  }
  console.log('\nPronto.');
}

main().catch((err) => {
  console.error('Falhou:', err?.message || err);
  process.exit(1);
});
