/**
 * Migração pontual: grava a conciliação do relatório da transportadora para o
 * lote que JÁ está na auditoria.
 *
 * Por que existe: a conciliação passou a entrar junto da extração no passo 1,
 * mas o lote que está na auditoria hoje foi importado antes disso e chegou sem
 * os motivos. Isso é um buraco histórico de uma vez só, não uma funcionalidade
 * — por isso mora aqui, num script, e não virou um segundo botão no produto.
 *
 * Faz exatamente o que `importarRetornoRota` faz, porque chama essa mesma
 * função: nenhuma lógica é duplicada aqui. Não muda status de item nenhum, não
 * mexe em rota e não abre quarentena. Só acrescenta linhas em `retorno_rota` e
 * preenche 4 colunas em `acionamentos` que hoje estão em branco.
 *
 * Idempotente: a própria função ignora ponto já gravado (chave provedor + O.S.
 * + ponto + data), então rodar de novo não duplica nada.
 *
 * Uso:
 *   npx tsx scripts/conciliar-lote-atual.ts "<caminho do xlsx>"            # só diz o que faria
 *   npx tsx scripts/conciliar-lote-atual.ts "<caminho do xlsx>" --aplicar  # grava
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config();
import { readFileSync } from 'node:fs';
import * as XLSX from 'xlsx';
import { agruparPor, lerAba } from '../server/db';
import { classificarRetornoRota } from '../server/regras';
import { ABAS, STATUS_ITEM } from '../server/schema';
import { importarRetornoRota } from '../server/service';
import { lerRetornoRota } from '../src/utils/retornoRota';

const APLICAR = process.argv.includes('--aplicar');
const caminho = process.argv.slice(2).find((a) => !a.startsWith('--'));
if (!caminho) {
  console.error('Informe o caminho do xlsx de serviços finalizados da transportadora.');
  process.exit(1);
}

// Mesmo caminho de código do navegador: bytes -> Uint8Array -> read type array.
const wb = XLSX.read(new Uint8Array(readFileSync(caminho)), { type: 'array', raw: true });
const pontos = lerRetornoRota(XLSX.utils.sheet_to_json<Record<string, unknown>>(
  wb.Sheets[wb.SheetNames[0]], { defval: '' }));
if (!pontos.length) {
  console.error('Nenhum ponto de rota no arquivo. Confira se é o relatório de serviços finalizados.');
  process.exit(1);
}

console.log(`Arquivo: ${caminho}`);
console.log(`Aba lida: ${wb.SheetNames[0]} · ${pontos.length} ponto(s)`);

const [acionamentos, itens] = await Promise.all([
  lerAba(ABAS.ACIONAMENTOS, { semCache: true }),
  lerAba(ABAS.ITENS, { semCache: true }),
]);
const porItem = agruparPor(acionamentos, 'item_id');

// Prévia: repete a regra de casamento só pra CONTAR e MOSTRAR, sem gravar.
const alvos = new Map<string, { status: string; ocor: string; obs: string }>();
let semAcionamento = 0;
for (const p of pontos) {
  for (const id of p.itemIds) {
    const alvo = (porItem.get(id) || [])
      .filter((a) => a.data_acionamento && a.data_acionamento <= p.dataRota)
      .sort((a, b) => (a.data_acionamento < b.data_acionamento ? 1 : -1))[0];
    if (!alvo) { semAcionamento++; continue; }
    alvos.set(alvo.acionamento_id, {
      status: p.statusTransportadora, ocor: p.ocorrencia, obs: p.observacao,
    });
  }
}

const naAuditoria = itens.filter((i) => i.status_item === STATUS_ITEM.AGUARDANDO_AUDITORIA);
const preenchidos: { id: string; linha: string }[] = [];
for (const i of naAuditoria) {
  const ultimo = (porItem.get(i.item_id) || [])
    .sort((a, b) => (a.data_acionamento < b.data_acionamento ? 1 : -1))[0];
  const p = ultimo && alvos.get(ultimo.acionamento_id);
  if (!p) continue;
  const classe = classificarRetornoRota(p.status, p.ocor);
  preenchidos.push({
    id: i.item_id,
    linha: `${classe.padEnd(12)} | ${(p.status || '(sem status)').padEnd(22)} | ${p.obs}`,
  });
}

console.log(`\nTentativas que receberiam motivo: ${alvos.size}`);
console.log(`IDs sem acionamento correspondente: ${semAcionamento}`);
console.log(`Itens da auditoria que passariam a mostrar motivo: ${preenchidos.length} de ${naAuditoria.length}`);
console.log('\nComo cada um ficaria:');
for (const p of preenchidos) console.log(`  ${p.id}  ${p.linha}`);

if (!APLICAR) {
  console.log('\n(dry-run — nada foi gravado. Rode com --aplicar pra valer.)');
  process.exit(0);
}

const r = await importarRetornoRota(pontos, caminho.split(/[\\/]/).pop() || '', 'SCRIPT');
console.log('\nGravado:', JSON.stringify(r));
console.log('Pronto. Recarregue a auditoria pra ver os motivos.');
