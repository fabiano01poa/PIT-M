/**
 * Recupera a rota EPJ/SP do dia 16/11 que tinha sido roteirizada e baixada
 * (ver "Rota_EPJ_SP_Pagina4_2026-11-15.csv") mas nunca foi salva — e, antes
 * disso, acabou cancelada por engano: em 17/11 às 08:23 (horário de
 * Brasília), alguém descartou TODOS os pendentes de SP na tela Rota do dia
 * (botão "Descartar"), o que incluiu, junto com outros itens sem relação,
 * os 184 itens dessa rota específica (confirmado por item_id idêntico ao
 * da coluna NUMERO NOTA do CSV exportado, que é literalmente
 * itemIds.join(' - ') — ver agruparRotaDoDia em server/service.ts).
 *
 * Este script:
 *   1. Localiza, pelos item_id abaixo, só os que estão CANCELADO E foram
 *      tocados naquele exato lote de descarte (mesmo atualizado_por/
 *      atualizado_em) — não mexe em item que esteja em QUARENTENA,
 *      COLETADO, VALIDACAO_ESTOQUE ou cancelado em outro momento/por outro
 *      motivo (ex.: 629680, cancelado no dia anterior por outro usuário).
 *   2. Reverte esses itens pra PENDENTE (desfaz só o status_item, exatamente
 *      o campo que o descarte mexeu).
 *   3. Confirma que praça SP ficou com EXATAMENTE esses pendentes (sem
 *      contaminação de item novo/alheio) antes de prosseguir.
 *   4. Chama salvarRota (mesma função que o botão "Salvar rota" da tela usa)
 *      com praça SP, provedor EPJ, tipoRota CLIENTE, data de operação
 *      2026-11-16 e data de roteirização 2026-11-15 — criando o lote,
 *      paradas e acionamentos reais, e passando os itens de PENDENTE pra
 *      EM_ROTA.
 *
 * NÃO é idempotente no passo 4 (salvarRota sempre cria lote novo) — por
 * isso só roda com --aplicar depois de confirmar com o usuário, e o passo 3
 * aborta sozinho se a praça SP tiver qualquer pendente a mais/a menos do
 * que o esperado quando for rodado de verdade.
 *
 * Uso:
 *   npx tsx scripts/reativar-e-salvar-rota-16-11.ts            # só diagnóstico
 *   npx tsx scripts/reativar-e-salvar-rota-16-11.ts --aplicar  # reverte e salva
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config();
import { atualizarVarias, lerAba } from '../server/db';
import { salvarRota } from '../server/service';
import { ABAS, STATUS_ITEM } from '../server/schema';

const APLICAR = process.argv.includes('--aplicar');

const DATA_ROTA = '2026-11-16';
const DATA_ROTEIRIZACAO = '2026-11-15';
const PRACA = 'SP';
const PROVEDOR = 'EPJ';
const TIPO_ROTA = 'CLIENTE';
const USUARIO = 'SCRIPT';

// item_id extraídos da coluna "NUMERO NOTA" de Rota_EPJ_SP_Pagina4_2026-11-15.csv
const IDS_PAGINA4 = `626341 628361 628358 628357 630141 627707 627712 628759 628305 628303 629447 624208 631521 631817 626403 627553 620978 619023 627978 629148 630498 629142 629146 630534 629865 631627 631604 625772 631257 631698 631481 629712 627656 625365 629778 629717 629390 631663 629922 623139 615284 591333 624382 618430 619387 623705 623708 625282 618678 623649 605817 624454 605308 626105 627124 629814 622668 626345 627252 627254 627877 629790 603629 628365 624217 629936 629938 629258 629259 626978 630154 628389 628385 628387 628388 627414 627555 628990 630981 628119 629537 628948 628524 628159 605791 628052 628053 628054 629064 627609 627606 627614 629545 629546 622674 627356 622722 629082 629080 629083 626234 626227 626224 626225 626239 626229 628143 627160 630304 629957 629955 630140 629048 631361 627071 627072 630347 627960 626587 630519 623117 623116 623120 630651 619279 628184 624765 629773 628756 627543 630696 630695 630944 631071 626068 631086 627335 631106 631204 631085 624115 630404 630406 629680 630351 628953 630642 631291 630939 630936 630946 630950 630728 629172 630988 607883 630972 630204 628665 630313 630317 630828 631628 628140 630966 630859 630325 624724 624309 622927 630053 630051 630055 630339 631197 631426 631433 631848 631875 631791 631321 631509 631192 627486 622999 629138 627920 624137 628798 628776 628772 628774 628773 629123 629653 629868 623396 629883 625303 630216 631259 631696`
  .split(/\s+/).filter(Boolean);
const SET_PAGINA4 = new Set(IDS_PAGINA4);

const TIMESTAMPS_DESCARTE = ['2026-11-17T11:23:24.189Z', '2026-11-17T11:23:24.190Z'];

const itens = await lerAba(ABAS.ITENS, { semCache: true });

const paraReverter: typeof itens = [];
const foraDoEscopo: { id: string; motivo: string }[] = [];

for (const id of IDS_PAGINA4) {
  const item = itens.find((i) => i.item_id === id);
  if (!item) { foraDoEscopo.push({ id, motivo: 'item_id não encontrado na aba itens' }); continue; }
  const doDescarteDeHoje = item.status_item === STATUS_ITEM.CANCELADO
    && item.atualizado_por === 'USR00001'
    && TIMESTAMPS_DESCARTE.includes(String(item.atualizado_em));
  if (doDescarteDeHoje) { paraReverter.push(item); continue; }
  foraDoEscopo.push({ id, motivo: `status atual = ${item.status_item} (atualizado_por=${item.atualizado_por}, atualizado_em=${item.atualizado_em})` });
}

console.log(`Página 4 tem ${IDS_PAGINA4.length} item_id. Dentro do escopo do descarte de hoje: ${paraReverter.length}.`);
if (foraDoEscopo.length) {
  console.log(`Fora do escopo (não serão tocados), ${foraDoEscopo.length}:`);
  for (const f of foraDoEscopo) console.log(`   ${f.id}: ${f.motivo}`);
}

if (!paraReverter.length) {
  console.log('\nNada pra reverter. Abortando.');
  process.exit(0);
}

if (!APLICAR) {
  console.log('\n(dry-run — nada foi alterado. Rode com --aplicar pra reverter e salvar a rota.)');
  process.exit(0);
}

await atualizarVarias(ABAS.ITENS, paraReverter.map((item) => ({
  linha: item.__linha,
  patch: { status_item: STATUS_ITEM.PENDENTE, atualizado_em: new Date().toISOString(), atualizado_por: USUARIO },
})));
console.log(`\n${paraReverter.length} item(ns) revertido(s) pra PENDENTE.`);

// Confere que SP ficou com EXATAMENTE esse conjunto antes de salvar — aborta
// se sobrou/entrou pendente de fora dessa rota (concorrência com import/UI).
const itensDepois = await lerAba(ABAS.ITENS, { semCache: true });
const pendentesSP = itensDepois.filter((i) =>
  i.status_item === STATUS_ITEM.PENDENTE && i.praca === PRACA && i.origem !== 'FORNECEDOR');
const idsPendentesSP = new Set(pendentesSP.map((i) => i.item_id));
const esperados = new Set(paraReverter.map((i) => i.item_id));
const sobrando = [...idsPendentesSP].filter((id) => !esperados.has(id));
const faltando = [...esperados].filter((id) => !idsPendentesSP.has(id));

if (sobrando.length || faltando.length) {
  console.error('\nABORTADO antes de salvar: a fila de pendentes de SP não bate com o esperado.');
  if (sobrando.length) console.error(`   Pendente(s) a MAIS (não são dessa rota): ${sobrando.join(', ')}`);
  if (faltando.length) console.error(`   Esperado(s) que sumiram: ${faltando.join(', ')}`);
  console.error('Os itens já foram revertidos pra PENDENTE, mas "Salvar rota" NÃO foi chamado — rode de novo ou salve manualmente pela tela.');
  process.exit(1);
}

console.log(`Confirmado: ${pendentesSP.length} pendente(s) em SP, exatamente os dessa rota.`);

const resultado = await salvarRota(
  { praca: PRACA, tipoRota: TIPO_ROTA, provedor: PROVEDOR, dataRota: DATA_ROTA, dataRoteirizacao: DATA_ROTEIRIZACAO },
  USUARIO,
);
console.log('\nRota salva:', resultado);
