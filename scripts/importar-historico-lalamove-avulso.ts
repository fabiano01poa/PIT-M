/**
 * Importa o histórico de corridas avulsas do Lalamove da planilha manual
 * antiga ("Registros Manuais - Logística.xlsx", aba "stock slack") pra
 * aba `lalamove_avulso`. Só traz linhas de agosto/2026 em diante, provedor
 * LALAMOVE.
 *
 * A planilha de origem não tem praça — fica em branco nessas linhas
 * (tipo_rota é inferido do tipo de logística). "moto" no modal antigo vira
 * "Lalago" (decisão confirmada: o histórico não distinguia Lalago de LalaPro).
 *
 * Idempotente: usa `logistic_order_id` (codigo_logistica) como chave —
 * pula qualquer linha cujo código já exista na aba, então rodar 2x não duplica.
 *
 * Uso:
 *   npx tsx scripts/importar-historico-lalamove-avulso.ts            # só diz o que faria
 *   npx tsx scripts/importar-historico-lalamove-avulso.ts --aplicar  # grava
 *   npx tsx scripts/importar-historico-lalamove-avulso.ts "D:/outro/arquivo.xlsx"
 *
 * O caminho do arquivo pode vir como argumento. O padrão aponta pra pasta do
 * projeto — antes era um caminho absoluto da máquina de quem escreveu o
 * script, que não existia em mais lugar nenhum.
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config();
import { readFileSync } from 'node:fs';
import * as XLSX from 'xlsx';
import { anexar, lerAba, proximoId } from '../server/db';
import { ABAS } from '../server/schema';
import {
  calcularValorPorId, mapearModalHistorico, mapearTipoLogisticaHistorico,
  inferirTipoRotaDeLogistica, normalizar, paraNumero, parseDataHistoricoLalamove,
} from '../server/regras';

const APLICAR = process.argv.includes('--aplicar');
const ARQUIVO_PADRAO =
  'F:/Programação e Automações/DEV SISTEMAS/M-pós-reversa/Nova Versão Reestruturada/' +
  'Registros Manuais - Logística.xlsx';
const ARQUIVO = process.argv.slice(2).find((a) => !a.startsWith('--')) || ARQUIVO_PADRAO;
const ABA_ORIGEM = 'stock slack';
const DATA_INICIO = '2026-08-01';

console.log(`Lendo "${ARQUIVO}" (aba "${ABA_ORIGEM}")...`);
const wb = XLSX.read(readFileSync(ARQUIVO), { type: 'buffer' });
const ws = wb.Sheets[ABA_ORIGEM];
if (!ws) throw new Error(`Aba "${ABA_ORIGEM}" não encontrada nesse arquivo.`);

const linhas = XLSX.utils.sheet_to_json<string[]>(ws, { header: 1, raw: false, defval: '' });
const cabecalho = linhas[0];
const idx = (nome: string) => {
  const i = cabecalho.indexOf(nome);
  if (i < 0) throw new Error(`Coluna "${nome}" não encontrada no cabeçalho da planilha de origem.`);
  return i;
};
const iData = idx('Data'), iSol = idx('solicitante'), iTipo = idx('tipo_de_logistica'), iDest = idx('destinatario'),
  iProv = idx('logistics_provider_name'), iModal = idx('modal_logistico'), iStockId = idx('stock_id'),
  iOrderId = idx('logistic_order_id'), iPrice = idx('logistics_price'), iQtd = idx('quantidade_id_stock'),
  iPorOi = idx('Valor Por OI');

const comData = linhas.slice(1)
  .filter((l) => l[iData])
  .map((l) => ({ linha: l, dataISO: parseDataHistoricoLalamove(l[iData]) }));

// Data que o parser não reconhece PARA a importação em vez de ser descartada.
// A coluna "Data" da planilha de origem mistura "25/08/2026" com "13 de agosto
// de 2026 às 10h59 BRT" (parte foi colada do Slack), e a versão anterior deste
// script só lia a primeira forma — sumia com 13 corridas de agosto sem dizer
// nada. Importação que perde linha caladinha é pior que importação que falha.
const semData = comData.filter((r) => !r.dataISO);
if (semData.length) {
  console.error(`
${semData.length} linha(s) com data em formato não reconhecido:`);
  for (const r of semData.slice(0, 20)) console.error(`  "${r.linha[iData]}"`);
  throw new Error(
    'Ajuste parseDataHistoricoLalamove() em server/regras.ts pra entender esse formato ' +
    'antes de importar — senão essas linhas entram como se não existissem.',
  );
}

const candidatas = comData.filter((r): r is { linha: string[]; dataISO: string } =>
  r.dataISO! >= DATA_INICIO && normalizar(r.linha[iProv]) === 'LALAMOVE');

console.log(`${comData.length} linha(s) com data lida | ${candidatas.length} de ago/2026 em diante, provedor LALAMOVE.`);

const existentes = await lerAba(ABAS.LALAMOVE_AVULSO);
const codigosExistentes = new Set(existentes.map((e) => e.codigo_logistica).filter(Boolean));

const aInserir = candidatas.filter((r) => !codigosExistentes.has(r.linha[iOrderId]));
const puladas = candidatas.length - aInserir.length;
if (puladas) console.log(`${puladas} linha(s) já importada(s) antes — vão ser puladas.`);

if (!aInserir.length) {
  console.log('Nada novo pra importar.');
  process.exit(0);
}

const registros = aInserir.map((r) => {
  const l = r.linha;
  const tipoLogistica = mapearTipoLogisticaHistorico(l[iTipo]);
  const valorCorrida = paraNumero(l[iPrice]);
  const quantidadeId = Number(l[iQtd]) || 0;
  return {
    dataAcionamento: r.dataISO,
    solicitante: l[iSol] || '',
    tipoLogistica,
    descricaoOutro: tipoLogistica === 'Outro' ? l[iTipo] : '',
    destinatario: l[iDest] || '',
    modal: mapearModalHistorico(l[iModal]),
    ids: l[iStockId] || '',
    quantidadeId,
    codigoLogistica: l[iOrderId] || '',
    valorCorrida,
    // Confia no "Valor Por OI" já calculado na planilha de origem em vez de
    // recalcular — a mesma regra dá o mesmo resultado, mas fica batendo 1:1
    // com o que o time já conferiu na planilha manual.
    valorPorId: paraNumero(l[iPorOi]) || calcularValorPorId(valorCorrida, quantidadeId),
    praca: '',
    tipoRota: inferirTipoRotaDeLogistica(tipoLogistica),
  };
});

console.log(`Vai inserir ${registros.length} linha(s) em "lalamove_avulso":`);
for (const r of registros) {
  console.log(`  ${r.dataAcionamento} · ${r.destinatario} · ${r.tipoLogistica} · ${r.modal} · R$ ${r.valorCorrida.toFixed(2)} · ${r.quantidadeId} ID(s)`);
}

if (!APLICAR) {
  console.log('(dry-run — nada foi gravado. Rode com --aplicar pra valer.)');
  process.exit(0);
}

const ids = await proximoId(ABAS.LALAMOVE_AVULSO, registros.length);
const agora = new Date().toISOString();
await anexar(ABAS.LALAMOVE_AVULSO, registros.map((r, i) => ({
  corrida_id: ids[i], data_acionamento: r.dataAcionamento, solicitante: r.solicitante,
  tipo_logistica: r.tipoLogistica, descricao_outro: r.descricaoOutro, destinatario: r.destinatario,
  modal: r.modal, ids: r.ids, quantidade_id: r.quantidadeId, codigo_logistica: r.codigoLogistica,
  valor_corrida: r.valorCorrida.toFixed(2), valor_por_id: r.valorPorId.toFixed(2),
  praca: r.praca, tipo_rota: r.tipoRota, origem: 'HISTORICO_IMPORTADO', criado_em: agora,
})));

console.log(`Pronto. ${registros.length} corrida(s) importada(s), ${puladas} pulada(s) por já existir.`);
