/**
 * Repara o import de rota feito em 13/09/2026 pelo CSV, que teve dois defeitos:
 *
 * 1. CAMPOS CORROMPIDOS PELO LEITOR DE CSV (antes do raw: true em TabImportar):
 *    - "Data Solicitação" dd/mm com dia <= 12 lida como mês/dia americano e
 *      gravada como número de série do Excel;
 *    - "CEP" com hífen lido como data (05056-001 -> 1152706.99...) e CEP só
 *      com dígitos lido como número, perdendo o zero à esquerda (05267200 ->
 *      5267200).
 *    Nenhum dos dois é recuperado por fórmula: cada linha tem uma cópia intacta
 *    em outro campo de texto que o leitor não tocou. A data está no protocolo
 *    (RET-AAAAMMDD...) e o CEP no fim do endereço ("... - CEP 05056-001"). O
 *    script confere essas cópias contra as colunas que ficaram intactas e
 *    aborta se não baterem 100%.
 *
 * 2. TENTATIVAS FALHAS BARRADAS COMO DUPLICATA. A regra antiga ignorava item já
 *    acionado com protocolo igual. Com deveIgnorarItemRepetido corrigido, rodar
 *    o import de novo leva esses itens pra Auditoria com a sinalização.
 *
 * Ordem importa: a aba de entrada é corrigida ANTES do import, senão a
 * reativação copiaria o valor corrompido pros itens reativados.
 *
 * Uso:
 *   npx tsx scripts/reparar-import-csv-datas-e-duplicatas.ts            # só mostra
 *   npx tsx scripts/reparar-import-csv-datas-e-duplicatas.ts --aplicar  # grava
 */
import { atualizarVarias, lerAba } from '../server/db';
import { deveIgnorarItemRepetido } from '../server/regras';
import { ABAS } from '../server/schema';
import { importarEntradaRota } from '../server/service';

const APLICAR = process.argv.includes('--aplicar');
const USUARIO = 'USR00001';

const ehSerial = (v: unknown) => /^\d+\.\d{6,}$/.test(String(v ?? '').trim()) || /^\d{5}$/.test(String(v ?? '').trim());
const dataDoProtocolo = (p: unknown) => {
  const m = /^RET-(\d{4})(\d{2})(\d{2})/.exec(String(p ?? '').trim());
  return m ? `${m[3]}/${m[2]}/${m[1]}` : null;
};
const cepDoEndereco = (e: unknown) => {
  const m = /CEP\s*([\d-]+)\s*$/.exec(String(e ?? '').trim());
  return m ? m[1] : null;
};

/** Data certa pra gravar, ou null se a atual já está certa / não dá pra afirmar. */
function corrigirData(atual: unknown, protocolo: unknown): string | null {
  if (!ehSerial(atual)) return null;
  return dataDoProtocolo(protocolo);
}

/** CEP certo pra gravar, ou null se o atual já está certo / não dá pra afirmar. */
function corrigirCep(atual: unknown, endereco: unknown): string | null {
  const doEndereco = cepDoEndereco(endereco);
  if (!doEndereco) return null;
  const a = String(atual ?? '').trim();
  if (a === doEndereco) return null;
  if (ehSerial(a)) return doEndereco;
  // Só dígitos com o zero da frente perdido: completa e confere com o endereço.
  if (/^\d{1,7}$/.test(a) && a.padStart(8, '0') === doEndereco.replace('-', '')) return doEndereco;
  return null; // diferente por outro motivo (ex. endereço editado) — não mexe
}

const [entrada, itens] = await Promise.all([
  lerAba(ABAS.ENTRADA_ROTA, { semCache: true }), lerAba(ABAS.ITENS, { semCache: true }),
]);

// ── gabaritos: a cópia intacta tem que bater com as colunas que não corromperam ──
const intactasData = entrada.filter((l) => !ehSerial(l['Data Solicitação']));
const okData = intactasData.filter((l) => dataDoProtocolo(l['Protocolo']) === String(l['Data Solicitação']).trim().slice(0, 10)).length;
const intactasCep = entrada.filter((l) => /^\d{5}-?\d{3}$/.test(String(l['CEP']).trim()));
const okCep = intactasCep.filter((l) => cepDoEndereco(l['Endereço de Coleta']) === String(l['CEP']).trim()).length;
console.log(`GABARITO data (protocolo x coluna intacta): ${okData}/${intactasData.length}`);
console.log(`GABARITO CEP  (endereço x coluna intacta):  ${okCep}/${intactasCep.length}`);
if (okData !== intactasData.length || okCep !== intactasCep.length) {
  throw new Error('As cópias intactas não bateram com o gabarito — não é seguro corrigir por elas.');
}

// ── correções na aba de entrada ──
const patchesEntrada = entrada.map((l) => {
  const patch: Record<string, string> = {};
  const d = corrigirData(l['Data Solicitação'], l['Protocolo']);
  const c = corrigirCep(l['CEP'], l['Endereço de Coleta']);
  if (d) patch['Data Solicitação'] = d;
  if (c) patch['CEP'] = c;
  return { linha: l.__linha, patch };
}).filter((p) => Object.keys(p.patch).length);

// ── correções nos itens já gravados que NÃO vão ser reativados ──
// (os reativados recebem os dados da entrada já corrigida)
const entradaPorId = new Map(entrada.map((l) => [String(l['Item ID']).trim(), l]));
const reativam = new Set<string>();
for (const [id, l] of entradaPorId) {
  const it = itens.find((i) => String(i.item_id).trim() === id);
  if (it && !deveIgnorarItemRepetido(it.status_item, it.protocolo, String(l['Protocolo'] || '').trim())) reativam.add(id);
}
const patchesItens = itens
  .filter((i) => entradaPorId.has(String(i.item_id).trim()) && !reativam.has(String(i.item_id).trim()))
  .map((i) => {
    const patch: Record<string, string> = {};
    const d = corrigirData(i.data_solicitacao, i.protocolo);
    const c = corrigirCep(i.cep, i.endereco_coleta);
    if (d) patch.data_solicitacao = d;
    if (c) patch.cep = c;
    return { linha: i.__linha, item: i, patch };
  }).filter((p) => Object.keys(p.patch).length);

const conta = (ps: { patch: Record<string, string> }[], campo: string) => ps.filter((p) => campo in p.patch).length;
console.log(`\nENTRADA: ${conta(patchesEntrada, 'Data Solicitação')} data(s) e ${conta(patchesEntrada, 'CEP')} CEP(s) corrigidos`);
const porStatus = new Map<string, { data: number; cep: number }>();
for (const p of patchesItens) {
  const k = p.item.status_item;
  const a = porStatus.get(k) || { data: 0, cep: 0 };
  if (p.patch.data_solicitacao) a.data++;
  if (p.patch.cep) a.cep++;
  porStatus.set(k, a);
}
for (const [st, n] of porStatus) console.log(`ITENS ${st}: ${n.data} data(s) e ${n.cep} CEP(s) corrigidos`);
for (const p of patchesItens.filter((x) => x.patch.cep).slice(0, 4)) {
  console.log(`  ex. ${p.item.item_id}: CEP "${p.item.cep}" -> "${p.patch.cep}"`);
}

const statusReativa = new Map<string, number>();
for (const id of reativam) {
  const it = itens.find((i) => String(i.item_id).trim() === id)!;
  statusReativa.set(it.status_item, (statusReativa.get(it.status_item) || 0) + 1);
}
console.log(`\nREIMPORT: ${reativam.size} item(ns) voltam pra Auditoria — ${JSON.stringify([...statusReativa.entries()])}`);

if (!APLICAR) {
  console.log('\n(só simulação — nada foi gravado. Rode com --aplicar pra valer.)');
  process.exit(0);
}

if (patchesEntrada.length) await atualizarVarias(ABAS.ENTRADA_ROTA, patchesEntrada.map(({ linha, patch }) => ({ linha, patch })));
if (patchesItens.length) await atualizarVarias(ABAS.ITENS, patchesItens.map(({ linha, patch }) => ({ linha, patch })));
console.log(`\nCorrigido: ${patchesEntrada.length} linha(s) da entrada, ${patchesItens.length} item(ns).`);

const r = await importarEntradaRota(USUARIO);
console.log(`Reimport: ${r.novos} reativado(s)/novo(s) · ${r.ignorados} ignorado(s) · por praça ${JSON.stringify(r.porPraca)}`);
