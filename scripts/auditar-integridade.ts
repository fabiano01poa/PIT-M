/**
 * Varredura de integridade do banco (só leitura, não altera nada).
 *
 * O Google Sheets não impõe nenhuma regra: não existe campo obrigatório,
 * chave estrangeira nem tipo de coluna. Se alguém apagar uma linha ou deixar
 * uma célula vazia, nada reclama na hora — o problema só aparece depois, numa
 * tela que some ou numa conta que dá errado. Esse script procura por isso.
 *
 * Rodar quando quiser: npx tsx scripts/auditar-integridade.ts
 */
import { lerAba } from '../server/db';
import { ABAS, STATUS_ITEM, STATUS_LOTE } from '../server/schema';

type Achado = { gravidade: 'ALTO' | 'MEDIO' | 'BAIXO'; aba: string; problema: string; exemplos: string[] };

const achados: Achado[] = [];

function registrar(gravidade: Achado['gravidade'], aba: string, problema: string, exemplos: string[]) {
  if (exemplos.length) achados.push({ gravidade, aba, problema, exemplos });
}

/** Campo vazio que o código depende: some da tela ou entra errado numa conta. */
function vaziosEm(linhas: any[], campo: string, rotuloId: string): string[] {
  return linhas.filter((l) => !String(l[campo] ?? '').trim())
    .map((l) => `${l[rotuloId] || '(sem id)'}`);
}

/** Referência apontando pra linha que não existe (o "lote fantasma"). */
function orfaosEm(linhas: any[], campo: string, validos: Set<string>, rotuloId: string): string[] {
  return linhas
    .filter((l) => {
      const v = String(l[campo] ?? '').trim();
      return v && !validos.has(v);
    })
    .map((l) => `${l[rotuloId]} -> ${campo}="${l[campo]}"`);
}

async function main() {
  console.log('Lendo o banco...\n');
  const [itens, lotes, paradas, acionamentos, clientes, tarifas, quarentena] = await Promise.all([
    lerAba(ABAS.ITENS, { semCache: true }),
    lerAba(ABAS.LOTES, { semCache: true }),
    lerAba(ABAS.PARADAS, { semCache: true }),
    lerAba(ABAS.ACIONAMENTOS, { semCache: true }),
    lerAba(ABAS.CLIENTES, { semCache: true }),
    lerAba(ABAS.TARIFAS, { semCache: true }),
    lerAba(ABAS.QUARENTENA, { semCache: true }),
  ]);

  const idsLotes = new Set(lotes.map((l) => l.lote_id));
  const idsClientes = new Set(clientes.map((c) => c.cliente_id));
  const idsItens = new Set(itens.map((i) => i.item_id));
  const idsParadas = new Set(paradas.map((p) => p.parada_id));

  // ── ALTO: quebra tela ou conta ────────────────────────────────────────
  registrar('ALTO', 'itens', 'praca vazia — o item não aparece em NENHUMA praça da auditoria/rota',
    vaziosEm(itens, 'praca', 'item_id'));
  registrar('ALTO', 'itens', 'status_item vazio — o item fica invisível em todas as telas',
    vaziosEm(itens, 'status_item', 'item_id'));
  registrar('ALTO', 'itens', 'lote_id_atual aponta pra lote que não existe (o "lote fantasma")',
    orfaosEm(itens, 'lote_id_atual', idsLotes, 'item_id'));
  registrar('ALTO', 'paradas', 'lote_id aponta pra lote que não existe — some do dashboard',
    orfaosEm(paradas, 'lote_id', idsLotes, 'parada_id'));
  registrar('ALTO', 'acionamentos', 'lote_id aponta pra lote que não existe',
    orfaosEm(acionamentos, 'lote_id', idsLotes, 'acionamento_id'));
  registrar('ALTO', 'lotes', 'status_lote vazio — não entra no dashboard nem conta como fechado',
    vaziosEm(lotes, 'status_lote', 'lote_id'));
  registrar('ALTO', 'lotes', 'data_rota vazia — o dashboard filtra por data, então o lote some do período',
    vaziosEm(lotes, 'data_rota', 'lote_id'));

  // ── MEDIO: dado inconsistente, mas a tela ainda funciona ──────────────
  registrar('MEDIO', 'itens', 'cliente_id aponta pra cliente que não existe',
    orfaosEm(itens, 'cliente_id', idsClientes, 'item_id'));
  // Acionamento vindo de migração/lançamento manual referencia Item ID que
  // nunca virou linha em `itens` — isso é esperado por design (o histórico
  // antigo não carrega valor de peça, então só vira parada/acionamento). Só
  // vale alertar quando o acionamento nasceu do fluxo normal.
  registrar('MEDIO', 'acionamentos', 'item_id não existe mais em `itens` (fora do histórico migrado)',
    orfaosEm(acionamentos.filter((a) => !a.origem_historico), 'item_id', idsItens, 'acionamento_id'));
  registrar('MEDIO', 'acionamentos', 'parada_id aponta pra parada que não existe',
    orfaosEm(acionamentos, 'parada_id', idsParadas, 'acionamento_id'));
  registrar('MEDIO', 'quarentena', 'item_id preenchido mas não existe em `itens`',
    orfaosEm(quarentena.filter((q) => q.item_id), 'item_id', idsItens, 'quarentena_id'));

  const lotesFechadosSemParada = lotes
    .filter((l) => l.status_lote === STATUS_LOTE.FECHADO)
    .filter((l) => !paradas.some((p) => p.lote_id === l.lote_id))
    .map((l) => l.lote_id);
  registrar('MEDIO', 'lotes', 'lote FECHADO sem nenhuma parada — conta como rota mas está vazio',
    lotesFechadosSemParada);

  const naoNumerico = paradas
    .filter((p) => {
      const v = String(p.valor_corrida_total ?? '').trim();
      return v && !Number.isFinite(Number(v.replace(',', '.')));
    })
    .map((p) => `${p.parada_id} = "${p.valor_corrida_total}"`);
  registrar('MEDIO', 'paradas', 'valor_corrida_total não é número — vira 0 na soma do dashboard', naoNumerico);

  // ── BAIXO: vale saber, mas não quebra nada ────────────────────────────
  registrar('BAIXO', 'itens', 'valor_solicitado vazio — o item entra no custo mas não na margem',
    vaziosEm(itens.filter((i) => i.status_item !== STATUS_ITEM.CANCELADO), 'valor_solicitado', 'item_id'));
  registrar('BAIXO', 'clientes', 'endereço vazio — a rota sai sem endereço pra esse cliente',
    vaziosEm(clientes, 'endereco', 'cliente_id'));
  registrar('BAIXO', 'paradas', 'valor_corrida_total vazio — parada sem custo no dashboard',
    vaziosEm(paradas, 'valor_corrida_total', 'parada_id'));

  // Tarifa faltando por combinação usada de verdade
  const combosUsados = new Set(lotes.map((l) => `${l.praca}|${l.provedor}`));
  const semTarifa: string[] = [];
  for (const combo of combosUsados) {
    const [praca, provedor] = combo.split('|');
    for (const modal of ['CARRO', 'MOTO']) {
      const tem = tarifas.some((t) => t.praca === praca && t.provedor === provedor && t.modal === modal);
      if (!tem) semTarifa.push(`${modal} / ${provedor} / ${praca}`);
    }
  }
  registrar('MEDIO', 'tarifas', 'combinação usada em rota sem tarifa cadastrada — a rota sai sem valor estimado', semTarifa);

  // ── relatório ─────────────────────────────────────────────────────────
  console.log(`itens=${itens.length} lotes=${lotes.length} paradas=${paradas.length} ` +
    `acionamentos=${acionamentos.length} clientes=${clientes.length}\n`);

  if (!achados.length) {
    console.log('Nenhum problema encontrado. Banco íntegro.');
    return;
  }

  for (const nivel of ['ALTO', 'MEDIO', 'BAIXO'] as const) {
    const doNivel = achados.filter((a) => a.gravidade === nivel);
    if (!doNivel.length) continue;
    console.log(`\n${'='.repeat(60)}\n${nivel}\n${'='.repeat(60)}`);
    for (const a of doNivel) {
      console.log(`\n[${a.aba}] ${a.problema}`);
      console.log(`  ${a.exemplos.length} ocorrência(s). Primeiras:`);
      for (const ex of a.exemplos.slice(0, 5)) console.log(`    - ${ex}`);
      if (a.exemplos.length > 5) console.log(`    ... e mais ${a.exemplos.length - 5}`);
    }
  }
}

main().catch((err) => {
  console.error('Falhou:', err?.message || err);
  process.exit(1);
});
