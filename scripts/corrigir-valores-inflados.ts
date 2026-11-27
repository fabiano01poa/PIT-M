/**
 * Corrige valor_solicitado gravado errado pelos primeiros imports, antes de
 * paraNumeroDolar existir. Dois defeitos, os dois comparados com as extrações
 * originais em CSV:
 *
 * 1. INFLADO: "146.3245" (formato Dólar da extração) lido com o ponto como
 *    separador de milhar virou 1463245 — chegou a haver item de R$ 51
 *    quatrilhões, mas também casos pequenos e perigosos, como "19.722" que
 *    virou R$ 19.722,00. É inflado quando o valor do banco é o da fonte
 *    multiplicado por uma potência de 10 (tolerância pro arredondamento em 2
 *    casas: 42.6075 gravado como 426.07).
 * 2. ZERADO: banco com 0,00 e a fonte com valor.
 *
 * O mesmo item pode aparecer com valores diferentes em arquivos diferentes (a
 * extração é atualizada). Por isso nada é escolhido às cegas:
 * - inflado: usa o valor da fonte cujos dígitos batem com o número corrompido,
 *   ou seja, o valor que de fato foi importado, só que lido errado;
 * - zerado: só corrige se todas as fontes concordarem num único valor.
 * Qualquer outra diferença é listada e não é tocada.
 *
 * Esses itens ficavam fora do dashboard em boa parte por acaso (sem lote). Com
 * o valor das peças passando a sair dos acionamentos, eles entram na conta —
 * por isso a correção vem antes.
 *
 * Uso:
 *   npx tsx scripts/corrigir-valores-inflados.ts            # só mostra
 *   npx tsx scripts/corrigir-valores-inflados.ts --aplicar  # grava
 */
import { readFileSync } from 'node:fs';
import * as XLSX from 'xlsx';
import { atualizarVarias, lerAba } from '../server/db';
import { paraNumero, paraNumeroDolar } from '../server/regras';
import { ABAS } from '../server/schema';

const APLICAR = process.argv.includes('--aplicar');
const PASTA = 'F:/Programação e Automações/DEV SISTEMAS/M-pós-reversa/Nova Versão Reestruturada/';
const FONTES = ['devolucoes-2026-08-28.csv', 'solicitacoes-agosto-atual-.csv'];

const fontePorItem = new Map<string, { arquivo: string; valor: number }[]>();
for (const arquivo of FONTES) {
  const texto = readFileSync(PASTA + arquivo, 'utf-8').replace(/^\uFEFF/, '');
  const FS = texto.split(/\r?\n/, 1)[0].includes(';') ? ';' : ',';
  const wb = XLSX.read(texto, { type: 'string', FS, raw: true });
  for (const l of XLSX.utils.sheet_to_json<Record<string, string>>(wb.Sheets[wb.SheetNames[0]], { defval: '' })) {
    const id = String(l['Item ID'] || '').trim();
    const bruto = String(l['Valor Solicitado'] || '').trim();
    if (!id || !bruto) continue;
    fontePorItem.set(id, [...(fontePorItem.get(id) || []), { arquivo, valor: paraNumeroDolar(bruto) }]);
  }
}

/** O valor do banco é o original multiplicado por 10, 100, 1000...? */
function infladoDe(banco: number, original: number): boolean {
  if (!(original > 0) || !(banco > original * 5)) return false;
  const expoente = Math.log10(banco / original);
  return Math.round(expoente) >= 1 && Math.abs(expoente - Math.round(expoente)) < 0.001;
}

const itens = await lerAba(ABAS.ITENS, { semCache: true });
const correcoes: { item: (typeof itens)[number]; valor: string; motivo: string }[] = [];
const intocados: string[] = [];
let conferidos = 0;

for (const item of itens) {
  const fontes = fontePorItem.get(String(item.item_id).trim());
  if (!fontes) continue;
  conferidos++;
  const banco = paraNumero(item.valor_solicitado);
  if (fontes.some((f) => Math.abs(f.valor - banco) < 0.01)) continue; // já bate com alguma fonte

  const candidatosInflado = [...new Set(fontes.filter((f) => infladoDe(banco, f.valor)).map((f) => f.valor.toFixed(2)))];
  if (candidatosInflado.length === 1) {
    correcoes.push({ item, valor: candidatosInflado[0], motivo: 'inflado' });
    continue;
  }
  const distintos = [...new Set(fontes.map((f) => f.valor.toFixed(2)))];
  if (banco === 0 && distintos.length === 1 && Number(distintos[0]) > 0) {
    correcoes.push({ item, valor: distintos[0], motivo: 'zerado' });
    continue;
  }
  intocados.push(`${item.item_id} (${item.status_item}): banco=${item.valor_solicitado} fontes=${distintos.join('/')}`);
}

const porMotivo = (m: string) => correcoes.filter((c) => c.motivo === m);
console.log(`itens conferidos contra as extrações: ${conferidos}`);
for (const m of ['inflado', 'zerado']) {
  const lista = porMotivo(m);
  console.log(`\n${lista.length} ${m}(s):`);
  for (const c of lista.slice(0, 5)) console.log(`  ${c.item.item_id} (${c.item.status_item}): "${c.item.valor_solicitado}" -> ${c.valor}`);
  if (lista.length > 5) console.log(`  ... e mais ${lista.length - 5}`);
}
console.log(`\n${intocados.length} com diferença que NÃO é corrigida (fontes discordam ou não é erro de leitura):`);
intocados.forEach((t) => console.log(`  ${t}`));

if (!APLICAR) {
  console.log('\n(só simulação — nada foi gravado. Rode com --aplicar pra valer.)');
  process.exit(0);
}
if (correcoes.length) {
  await atualizarVarias(ABAS.ITENS, correcoes.map((c) => ({
    linha: c.item.__linha,
    patch: { valor_solicitado: c.valor, atualizado_em: new Date().toISOString() },
  })));
}
console.log(`\nPronto. ${correcoes.length} valor(es) corrigido(s).`);
