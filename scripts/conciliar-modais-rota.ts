/**
 * Concilia o modal (Carro/Moto) dos itens ainda roteirizáveis com duas fontes:
 *
 * 1. A planilha corrigida à mão pelo usuário (EPJ ROTA 10-09.xlsx). Uma parada
 *    marcada MOTO por uma pessoa é informação forte: parada só é CARRO quando
 *    ALGUM item dela é carro, então MOTO na parada significa que TODOS os
 *    itens são moto. O contrário não vale (parada CARRO não diz qual item é
 *    o carro), por isso o script só aplica correções no sentido -> MOTO.
 *
 * 2. A regra nova de classificarModal(), pros itens que a planilha não cobre.
 *
 * Toda correção manual também vira linha em `modal_excecoes`, pra que a mesma
 * peça já entre certa na próxima importação sem ninguém corrigir de novo.
 *
 * Mexe SÓ em item ainda acionável (PENDENTE / AGUARDANDO_AUDITORIA). Item
 * COLETADO já tem parada e acionamento gravados com o modal que foi de fato
 * pago — reescrever isso falsificaria o histórico do dashboard.
 *
 * Uso:
 *   npx tsx scripts/conciliar-modais-rota.ts            # só mostra o que faria
 *   npx tsx scripts/conciliar-modais-rota.ts --aplicar  # grava
 */
import { readFileSync } from 'node:fs';
import * as XLSX from 'xlsx';
import { atualizarVarias, lerAba } from '../server/db';
import { chaveExcecaoModal, classificarModal } from '../server/regras';
import { ABAS, STATUS_ITEM } from '../server/schema';
import { registrarExcecaoModal } from '../server/service';

const APLICAR = process.argv.includes('--aplicar');
const USUARIO = 'USR00001';
const PLANILHA_CORRIGIDA =
  'F:/Programação e Automações/DEV SISTEMAS/M-pós-reversa/Nova Versão Reestruturada/' +
  'Conciliar modais/EPJ ROTA 10-09.xlsx';

/** Item ids que cada parada corrigida agrupa -> modal decidido pela pessoa. */
function lerCorrecoes(): Map<string, 'CARRO' | 'MOTO'> {
  const wb = XLSX.read(readFileSync(PLANILHA_CORRIGIDA), { type: 'buffer' });
  const linhas = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '' }) as any[];
  const porItem = new Map<string, 'CARRO' | 'MOTO'>();
  for (const l of linhas) {
    // O export do EPJ carrega o modal na coluna "MODAL" (antes chamada "CÓD
    // SEGURANÇA") e os item ids em "NUMERO NOTA" (item_ids da parada, separado por " - ").
    const modal = String(l['MODAL'] || l['CÓD SEGURANÇA'] || '').trim().toUpperCase();
    if (modal !== 'CARRO' && modal !== 'MOTO') continue;
    for (const id of String(l['NUMERO NOTA'] || '').split('-')) {
      const itemId = id.trim();
      if (itemId) porItem.set(itemId, modal);
    }
  }
  return porItem;
}

const correcoes = lerCorrecoes();
console.log(`planilha corrigida: ${correcoes.size} itens mapeados`);

// Se a aba ainda não existe, o script segue e só avisa no fim — assim dá pra
// conciliar os itens antes de rodar scripts/criar-aba-modal-excecoes.gs.
let temAbaExcecoes = true;
try {
  await lerAba(ABAS.MODAL_EXCECOES, { semCache: true });
} catch {
  temAbaExcecoes = false;
}

const excecoesAtuais = new Map<string, 'CARRO' | 'MOTO'>();
const itens = await lerAba(ABAS.ITENS, { semCache: true });
const acionaveis = itens.filter((i) =>
  i.status_item === STATUS_ITEM.PENDENTE || i.status_item === STATUS_ITEM.AGUARDANDO_AUDITORIA);
console.log(`itens acionáveis (PENDENTE + AGUARDANDO_AUDITORIA): ${acionaveis.length}`);

const mudancas: { item: any; de: string; para: 'CARRO' | 'MOTO'; fonte: string }[] = [];
const excecoesNovas = new Map<string, { modal: 'CARRO' | 'MOTO'; exemplo: string }>();

for (const item of acionaveis) {
  const atual = String(item.modal || '').toUpperCase();
  const manual = correcoes.get(String(item.item_id).trim());

  // Só o sentido -> MOTO vem da planilha: parada CARRO não identifica QUAL
  // item é o carro, então tratar CARRO como decisão manual marcaria itens
  // moto como carro só por dividirem a parada com um.
  if (manual === 'MOTO' && atual !== 'MOTO') {
    mudancas.push({ item, de: atual, para: 'MOTO', fonte: 'planilha' });
    // Exceção só pra peça em que a regra DISCORDA da pessoa. Gravar também as
    // que a regra já acerta encheria a tabela de linha inútil, e ninguém mais
    // conseguiria olhar pra ela e entender o que é override de verdade.
    if (item.peca && classificarModal(item.peca) !== 'MOTO') {
      excecoesNovas.set(chaveExcecaoModal(item.peca), { modal: 'MOTO', exemplo: item.peca });
    }
    continue;
  }
  if (manual) continue; // a pessoa já olhou essa parada — regra não opina por cima

  const pelaRegra = classificarModal(item.peca, excecoesAtuais);
  if (pelaRegra !== atual) mudancas.push({ item, de: atual, para: pelaRegra, fonte: 'regra' });
}

const porFonte = (f: string) => mudancas.filter((m) => m.fonte === f);
console.log(`\n${mudancas.length} item(ns) mudam de modal:`);
console.log(`  ${porFonte('planilha').length} pela sua planilha corrigida`);
console.log(`  ${porFonte('regra').length} pela regra nova de classificação`);
console.log(`  ${excecoesNovas.size} peça(s) viram exceção gravada em modal_excecoes`);

for (const m of mudancas) {
  console.log(`  [${m.fonte.padEnd(8)}] ${m.item.item_id} ${m.de || '(vazio)'} -> ${m.para}  ${m.item.peca}`);
}

if (!APLICAR) {
  console.log('\n(dry-run — nada foi gravado. Rode com --aplicar pra valer.)');
  process.exit(0);
}

if (mudancas.length) {
  await atualizarVarias(ABAS.ITENS, mudancas.map((m) => ({
    linha: m.item.__linha,
    patch: { modal: m.para, atualizado_em: new Date().toISOString(), atualizado_por: USUARIO },
  })));
  console.log(`\n${mudancas.length} item(ns) atualizados.`);
}

if (!temAbaExcecoes) {
  console.log(
    `
AVISO: a aba "modal_excecoes" ainda não existe — as ${excecoesNovas.size} exceção(ões) ` +
    'NÃO foram gravadas. Rode scripts/criar-aba-modal-excecoes.gs na planilha e ' +
    'depois rode este script de novo (ele é idempotente).',
  );
  process.exit(0);
}

for (const [, { modal, exemplo }] of excecoesNovas) {
  await registrarExcecaoModal(exemplo, modal, USUARIO);
}
console.log(`${excecoesNovas.size} exceção(ões) gravadas em modal_excecoes.`);
