import { Check, CheckCircle2, ExternalLink, Eye, PackageCheck, PackagePlus, PenLine, Plus, Printer, Search, Send, Trash2, Upload, X } from 'lucide-react';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Api } from '../api';
import { useAuth } from '../auth/AuthContext';
import { CardMecanilog, ChegadaMecanilog, StatusMecanilog, TipoMecanilog } from '../types';
import { Header } from './Header';
import { ModalGenerico } from './ModalGenerico';

/**
 * Aba "Mecanilog" (menu lateral, grupo Operação): crossdocking fora da
 * esteira normal de rota.
 *
 * Comum Log é um registro simples (motorista, pedido, ID, peça, link da
 * corrida) que nasce já em REGISTRADO e nunca transiciona — é só histórico,
 * sem botão de ação.
 *
 * Expansão Log (chave interna INTERIOR_LOG, nunca muda — ver TIPO_MECANILOG
 * em server/schema.ts) já nasce com a 1ª chegada embutida (motorista,
 * IDs/volumes, peça, link da corrida, observação, anexos — Logística lança
 * tudo de uma vez, sem precisar reabrir o card) e vai direto pra
 * AGUARDANDO_ESTOQUE. Dali em diante:
 *  1. Estoque confere chegada por chegada (arrastar, ver ChegadaConferir)
 *     conforme cada motorista entrega — Logística pode lançar motorista
 *     extra nesse status (ver FormNovaChegada). Depois de TODA chegada
 *     conferida, Estoque confere os volumes e só então indica pra Logística
 *     que está conferido — card vira "Conferido" (PRONTO_EMBALAGEM).
 *  2. Logística imprime a etiqueta Loggi (reaproveitando o Drive/CSV da
 *     Etiquetagem) e reúne as NFs de cada chegada; quando pronta, indica
 *     que foi acionado — card vira "Acionado" (PRONTO_ENVIO).
 *  3. Estoque despacha quando o carro chega — fim do fluxo (DESPACHADO).
 * Um card aberto ANTES dessa etapa 1 existir pode ainda estar em
 * EM_RECEBIMENTO (ver STATUS_MECANILOG em server/schema.ts) — suporte só
 * pra ele terminar pelo caminho antigo, registro novo nunca nasce mais ali.
 *
 * Modelado em PainelLembretes.tsx (busca + grade de cards + loading/erro),
 * TabEtiquetagem.tsx (toggle visual na hora de criar) e o `ModalDetalhe` de
 * TabQuarentena.tsx (painel deslizante: translate-x-full + requestAnimationFrame).
 */

const TIPO_ROTULO: Record<TipoMecanilog, string> = { COMUM_LOG: 'Comum Log', INTERIOR_LOG: 'Expansão Log' };

const ESTILO_STATUS: Record<StatusMecanilog, { ponto: string; borda: string; rotulo: string }> = {
  REGISTRADO: { ponto: 'bg-text-faint', borda: 'border-l-border', rotulo: 'Registrado' },
  EM_RECEBIMENTO: { ponto: 'bg-warning', borda: 'border-l-warning hover:border-warning', rotulo: 'Em recebimento' },
  AGUARDANDO_ESTOQUE: { ponto: 'bg-primary', borda: 'border-l-primary hover:border-primary', rotulo: 'Aguardando Recebimento' },
  PRONTO_EMBALAGEM: { ponto: 'bg-warning', borda: 'border-l-warning hover:border-warning', rotulo: 'Conferido' },
  LIBERADO_ACIONAMENTO: { ponto: 'bg-primary', borda: 'border-l-primary hover:border-primary', rotulo: 'Liberado pra acionar' },
  PRONTO_ENVIO: { ponto: 'bg-primary', borda: 'border-l-primary hover:border-primary', rotulo: 'Acionado' },
  DESPACHADO: { ponto: 'bg-success', borda: 'border-l-success hover:border-success', rotulo: 'Despachado' },
};

/**
 * Colunas do Kanban, agrupando as etapas do fluxo (a etapa exata de cada card
 * continua no status e no stepper dele). EM_RECEBIMENTO (legado) cai em
 * Recebimento; Comum Log (REGISTRADO, sem etapas) fica em Concluídos. `quem` = time que age naquela etapa (só informativo).
 */
const COLUNAS_MECANILOG: { id: string; titulo: string; status: StatusMecanilog[]; ponto: string; quem: string }[] = [
  { id: 'RECEBIMENTO', titulo: 'Recebimento', status: ['EM_RECEBIMENTO', 'AGUARDANDO_ESTOQUE'], ponto: 'bg-primary', quem: 'Estoque confere' },
  { id: 'ANDAMENTO', titulo: 'Etiqueta e acionamento', status: ['PRONTO_EMBALAGEM', 'LIBERADO_ACIONAMENTO', 'PRONTO_ENVIO'], ponto: 'bg-warning', quem: 'Etiqueta · acionar · despachar' },
  { id: 'CONCLUIDOS', titulo: 'Concluídos', status: ['DESPACHADO', 'REGISTRADO'], ponto: 'bg-success', quem: 'Despachados e Comum Log' },
];

/**
 * Etapas do fluxo Expansão Log (INTERIOR_LOG) pro UI Stepper — Comum Log não
 * usa isso, nasce em REGISTRADO e nunca transiciona (ver STATUS_MECANILOG em
 * server/schema.ts). EM_RECEBIMENTO (legado, card aberto antes da 1ª chegada
 * nascer junto da criação) cai na mesma etapa de "Recebendo" — card novo
 * nunca passa por ali, então na prática a etapa 0 já nasce concluída.
 */
const ETAPAS_EXPANSAO_LOG = ['Lançado', 'Aguardando Recebimento', 'Conferido', 'Acionado', 'Despachado'] as const;

// A etapa "Acionado" (índice 3) tem 2 momentos: fica ATUAL assim que o
// Estoque libera (LIBERADO_ACIONAMENTO) e só vira COMPLETA quando a
// Logística confirma que acionou (PRONTO_ENVIO) — por isso são índices
// diferentes, mesmo rótulo. DESPACHADO devolve 1 a mais que o último índice
// de propósito, pra EtapaStepper marcar TODAS as etapas como concluídas
// (fim de fluxo) em vez de deixar "Despachado" parado como "atual".
function etapaDoStatusMecanilog(status: StatusMecanilog): number {
  switch (status) {
    case 'EM_RECEBIMENTO': return 0;
    case 'AGUARDANDO_ESTOQUE': return 1;
    case 'PRONTO_EMBALAGEM': return 2;
    case 'LIBERADO_ACIONAMENTO': return 3;
    case 'PRONTO_ENVIO': return 4;
    case 'DESPACHADO': return 5;
    default: return 0;
  }
}

/**
 * De quem é a vez de agir pra etapa atual avançar — usado só pra decidir se
 * a bolinha "atual" pisca pra ESSE usuário (ver `pulsar` em EtapaStepper/
 * EtapaStepperCompacto): Estoque não deveria ver "Aguardando Recebimento"
 * piscando (não é ação dele), só Logística vê. PRONTO_EMBALAGEM muda de
 * responsável NO MEIO da etapa: antes da etiqueta impressa é a Logística
 * (imprimir), depois é o Estoque (liberar pra acionamento, ver
 * liberarAcionamentoMecanilog em server/service.ts) — por isso olha
 * `etiquetaImpressaEm` em vez de só o status.
 */
function responsavelAtualMecanilog(card: CardMecanilog): 'LOGISTICA' | 'ESTOQUE' | null {
  switch (card.status) {
    case 'EM_RECEBIMENTO': return 'LOGISTICA';
    case 'AGUARDANDO_ESTOQUE': return 'ESTOQUE';
    case 'PRONTO_EMBALAGEM': return card.etiquetaImpressaEm ? 'ESTOQUE' : 'LOGISTICA';
    case 'LIBERADO_ACIONAMENTO': return 'LOGISTICA';
    case 'PRONTO_ENVIO': return 'ESTOQUE';
    default: return null;
  }
}

/**
 * Mini stepper de pontos pro card da grade (ver renderCartao) — 1 pontinho
 * por etapa ligado por um traço fino, sem rótulo (o status já aparece em
 * texto na mesma linha, ao lado). Concluída vira verde, a atual fica azul
 * com anel, as futuras ficam neutras — mesma régua do EtapaStepper completo,
 * só sem número/texto. `pulsar` (ver responsavelAtualMecanilog) decide se a
 * bolinha atual pisca pra ESSE usuário — Estoque não vê "piscando" uma
 * etapa que é vez da Logística agir, e vice-versa.
 */
function EtapaStepperCompacto({ etapaAtual, pulsar }: { etapaAtual: number; pulsar: boolean }) {
  return (
    <div className="flex items-center flex-shrink-0" aria-hidden="true">
      {ETAPAS_EXPANSAO_LOG.map((_, i) => (
        <Fragment key={i}>
          <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${
            i < etapaAtual ? 'bg-success' : i === etapaAtual ? `bg-primary ring-2 ring-primary-tint${pulsar ? ' animate-pulse' : ''}` : 'bg-border'}`}
            title={i === etapaAtual ? (pulsar ? 'Aguardando sua ação' : 'Aguardando ação de outro time') : undefined} />
          {i < ETAPAS_EXPANSAO_LOG.length - 1 && (
            <span className={`w-3 h-0.5 flex-shrink-0 ${i < etapaAtual ? 'bg-success' : 'bg-border'}`} />
          )}
        </Fragment>
      ))}
    </div>
  );
}

/**
 * Stepper completo pro painel de detalhe (ver ModalDetalheMecanilog) —
 * círculo numerado + rótulo por etapa, trilho de progresso ligando os
 * círculos. Etapa concluída vira check verde, a atual fica destacada em
 * primary; pisca (`animate-pulse`) só se `pulsar` for true — ver
 * responsavelAtualMecanilog: a etapa atual sempre depende de alguém agir,
 * mas só pisca pra quem é a vez de agir (Estoque não vê "Aguardando
 * Recebimento" piscando, por exemplo). As futuras ficam neutras. O detalhe
 * de CADA etapa (quem fez, 1 de 2 motoristas confirmados etc.) já aparece
 * no bloco de ação logo abaixo — isso aqui é só a visão geral de progresso.
 */
function EtapaStepper({ etapaAtual, pulsar }: { etapaAtual: number; pulsar: boolean }) {
  const pct = Math.min(100, (etapaAtual / (ETAPAS_EXPANSAO_LOG.length - 1)) * 100);
  return (
    <div className="relative flex items-start justify-between mb-4" role="group" aria-label="Progresso do pedido">
      <div className="absolute left-3 right-3 top-3 h-0.5 bg-border overflow-hidden rounded-full">
        <div className="h-full bg-success transition-[width] duration-300" style={{ width: `${pct}%` }} />
      </div>
      {ETAPAS_EXPANSAO_LOG.map((rotulo, i) => {
        const completa = i < etapaAtual;
        const atual = i === etapaAtual;
        return (
          <div key={rotulo} className="relative z-10 flex flex-col items-center gap-1" style={{ width: `${100 / ETAPAS_EXPANSAO_LOG.length}%` }}>
            <div className={`w-6 h-6 rounded-full flex items-center justify-center flex-shrink-0 border-2 text-[10px] font-bold ${
              completa ? 'bg-success border-success text-white'
                : atual ? `bg-primary border-primary text-white${pulsar ? ' animate-pulse' : ''}`
                  : 'bg-surface border-border text-text-faint'}`}
              title={atual ? (pulsar ? 'Aguardando sua ação' : 'Aguardando ação de outro time') : undefined}>
              {completa ? <Check className="w-3.5 h-3.5" /> : i + 1}
            </div>
            <span className={`text-[10px] font-semibold text-center leading-tight ${
              atual ? 'text-primary' : completa ? 'text-success' : 'text-text-faint'}`}>
              {rotulo}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function diasDesde(iso: string): number {
  if (!iso) return 0;
  return Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000));
}

// `criado_em`/`atualizado_em`/etc. são gravados por agora() em UTC (ver
// server/service.ts) — precisa converter pro fuso local antes de formatar,
// mesmo cuidado do diaMes() em PainelLembretes.tsx. formatarDataCurta de
// utils/datas.ts é pra campo de DATA pura ("2026-08-23"), não serve aqui.
function formatarTimestamp(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('pt-BR');
}

// Mesma receita de TabQuarentena.tsx/QuarentenaFornecedor.tsx (cópia local de
// propósito — normalizador pequeno demais pra compartilhar entre arquivos):
// busca sem acento e sem caixa, porque pedido/motorista vêm digitados pela
// operação.
const DIACRITICOS = new RegExp(`[${String.fromCharCode(0x0300)}-${String.fromCharCode(0x036f)}]`, 'g');
function paraBusca(s: string): string {
  return String(s || '').normalize('NFD').replace(DIACRITICOS, '').toLowerCase().trim().replace(/\s+/g, ' ');
}

/**
 * Busca por ID do card, pedido, motorista, ID informado ou peça. Cada palavra
 * digitada precisa aparecer em ALGUM dos campos — mesmo espírito de
 * filtrarCards em TabQuarentena.tsx.
 */
function filtrarMecanilog(cards: CardMecanilog[], busca: string): CardMecanilog[] {
  const termos = paraBusca(busca).split(' ').filter(Boolean);
  if (!termos.length) return cards;
  return cards.filter((c) => {
    const campos = paraBusca(`${c.mecanilogId} ${c.pedido} ${c.idInformado || ''} ${c.nomeMotorista || ''} ${c.peca || ''}`);
    return termos.every((t) => campos.includes(t));
  });
}

/**
 * Admin só vê, por padrão, o que ele mesmo abriu ou o que já está visível
 * pro Estoque (`indicadoEstoqueEm` preenchido, nunca é limpo depois) — pra
 * Expansão Log isso já é verdade desde a criação (ver
 * criarMecanilogInteriorLog em server/service.ts), pra um card antigo ainda
 * em EM_RECEBIMENTO só depois de "Indicar Estoque" (ver
 * indicarEstoqueMecanilog). Um Comum Log nunca transiciona (ver
 * STATUS_MECANILOG em server/schema.ts), então, aberto por outra pessoa,
 * fica fora da lista do Admin pra sempre — é só histórico, sem ação
 * pendente pra ele, e continua achável pela busca (ver visiveis em
 * PainelMecanilog). Mesmo padrão de cardEhMeu em
 * utils/quarentenaVistos.ts: só o Admin tem essa régua — Estoque e
 * Logística continuam vendo tudo, sem mudança de comportamento.
 */
function visivelPorPadrao(card: CardMecanilog, meuUsuarioId?: string): boolean {
  if (card.criadoPor === meuUsuarioId) return true;
  return !!card.indicadoEstoqueEm;
}

/** % de arrasto (0 a 1) necessário pra ChegadaConferir considerar confirmado. */
const LIMIAR_SWIPE = 0.6;

interface LinhaVolume { linhaId: number; id: string; qtd: string; peca: string }
let proximoVolumeLinhaId = 1;
const novaLinhaVolume = (): LinhaVolume => ({ linhaId: proximoVolumeLinhaId++, id: '', qtd: '1', peca: '' });

/**
 * A peça é digitada por ID, mas a chegada guarda um texto só (`peca`): junta as
 * peças das linhas com " / " (sem repetir). No caminho de volta (editar a
 * chegada), se o texto tem tantas partes quanto linhas, cada parte volta pra
 * sua linha; senão o texto inteiro vai na 1ª linha, sem perder nada.
 */
const juntarPecas = (linhas: LinhaVolume[]) =>
  [...new Set(linhas.map((l) => l.peca.trim()).filter(Boolean))].join(' / ');
const distribuirPecas = (texto: string, qtdLinhas: number): string[] => {
  const partes = (texto || '').split(' / ').map((p) => p.trim()).filter(Boolean);
  if (partes.length === qtdLinhas) return partes;
  return Array.from({ length: qtdLinhas }, (_, i) => (i === 0 ? (texto || '').trim() : ''));
};

/** Lista "ID · Qtd · Peça" — 1 bloco por ID, com a peça logo abaixo dele. */
function ListaIdsVolumes({ linhas, onChange, onAdd, onRemove }: {
  linhas: LinhaVolume[]; onChange: (linhaId: number, campo: 'id' | 'qtd' | 'peca', valor: string) => void;
  onAdd: () => void; onRemove: (linhaId: number) => void;
}) {
  return (
    <>
      <div className="flex flex-col gap-2 mb-1.5">
        {linhas.map((l) => (
          <div key={l.linhaId} className="p-2 rounded-lg border border-border bg-surface-alt/40 flex flex-col gap-1.5">
            <div className="flex items-center gap-1.5">
              <input value={l.id} onChange={(e) => onChange(l.linhaId, 'id', e.target.value)}
                placeholder="ID" aria-label="ID" className="flex-1 min-w-0 h-9 px-2 rounded-lg border border-border bg-surface text-[13px]" />
              <input type="number" min={1} value={l.qtd} onChange={(e) => onChange(l.linhaId, 'qtd', e.target.value)}
                placeholder="Qtd" aria-label="Quantidade de volumes" className="w-20 h-9 px-2 rounded-lg border border-border bg-surface text-[13px]" />
              <button type="button" onClick={() => onRemove(l.linhaId)} disabled={linhas.length === 1}
                title="Remover linha" aria-label="Remover linha"
                className="w-9 h-9 flex items-center justify-center rounded-lg text-text-faint hover:text-danger hover:bg-danger-tint transition-colors disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-text-faint flex-shrink-0">
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
            <input value={l.peca} onChange={(e) => onChange(l.linhaId, 'peca', e.target.value)}
              placeholder="Peça desse ID (opcional)" aria-label="Peça desse ID"
              className="w-full h-9 px-2 rounded-lg border border-border bg-surface text-[13px]" />
          </div>
        ))}
      </div>
      <button type="button" onClick={onAdd}
        className="flex items-center gap-1.5 text-[12px] font-semibold text-primary hover:opacity-70 mb-3">
        <Plus className="w-3.5 h-3.5" /> Adicionar ID
      </button>
    </>
  );
}

function arquivoParaBase64(arquivo: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const leitor = new FileReader();
    leitor.onload = () => {
      const resultado = String(leitor.result || '');
      // data URL vem como "data:<mime>;base64,<dados>" — o backend só quer a
      // parte depois da vírgula.
      const virgula = resultado.indexOf(',');
      resolve(virgula >= 0 ? resultado.slice(virgula + 1) : resultado);
    };
    leitor.onerror = () => reject(leitor.error || new Error('Não foi possível ler o arquivo.'));
    leitor.readAsDataURL(arquivo);
  });
}

/** Rótulo em cima, valor embaixo — mesma anatomia do Campo de TabQuarentena.tsx/QuarentenaFornecedor.tsx (cópia local de propósito, é pequeno demais pra compartilhar entre arquivos). */
function Campo({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <div className="py-2.5 border-b border-border last:border-b-0">
      <div className="text-[10px] font-bold uppercase tracking-wider text-text-faint">{rotulo}</div>
      <div className="text-[13px] mt-0.5">{children}</div>
    </div>
  );
}

/**
 * `<input type="file">` puro renderiza como texto cinza simples ("Nenhum
 * arquivo escolhido"), sem cara de botão — mesmo problema que o import de
 * CSV/fornecedor em TabImportar.tsx já resolveu: o input real fica escondido
 * e um `<label>` estilizado (borda tracejada, ícone de upload) é quem recebe
 * o clique de verdade, via `htmlFor`.
 */
function BotaoAnexo({ id, rotulo, arquivo, onEscolher, onLimpar }: {
  id: string; rotulo: string; arquivo: File | null; onEscolher: (arquivo: File) => void; onLimpar: () => void;
}) {
  return (
    <div>
      <label htmlFor={id} className="block text-[12px] font-semibold mb-1">{rotulo}</label>
      <input type="file" id={id} className="hidden"
        onChange={(e) => { const a = e.target.files?.[0]; if (a) onEscolher(a); }} />
      {arquivo ? (
        <div className="flex items-center gap-1.5 h-9 px-2.5 rounded-lg border border-border bg-surface-alt">
          <span className="flex-1 truncate text-[12px] text-text-muted" title={arquivo.name}>{arquivo.name}</span>
          <button type="button" onClick={onLimpar} aria-label={`Remover ${rotulo.toLowerCase()}`}
            className="flex-shrink-0 text-text-faint hover:text-danger">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ) : (
        <label htmlFor={id}
          className="h-9 px-3 rounded-lg border border-dashed border-border text-[12px] font-semibold text-text-muted flex items-center gap-1.5 cursor-pointer hover:border-primary hover:text-primary hover:bg-primary-tint/30 transition-colors">
          <Upload className="w-3.5 h-3.5" /> Escolher arquivo
        </label>
      )}
    </div>
  );
}

export function PainelMecanilog() {
  const { sessao } = useAuth();
  const [cards, setCards] = useState<CardMecanilog[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  // Alerta informativo (não erro) — ex: lançamento genérico criado, mas o
  // envio pra planilha externa falhou (o registro local existe; só falta
  // "Reenviar" na tela Genéricos).
  const [alerta, setAlerta] = useState('');
  const [selecionado, setSelecionado] = useState<CardMecanilog | null>(null);
  const [abrindoNovo, setAbrindoNovo] = useState(false);
  const [abrindoGenerico, setAbrindoGenerico] = useState(false);
  const [busca, setBusca] = useState('');

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro('');
    try {
      const r: any = await Api.mecanilog();
      setCards(r.data || []);
    } catch (err: any) {
      setErro(err?.message || 'Não foi possível carregar os registros.');
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => { carregar(); }, [carregar]);

  // Mais recente primeiro — sem conceito de coluna por status aqui (os
  // status de Comum Log e Interior Log não têm correspondência 1-a-1, ver
  // STATUS_MECANILOG em server/schema.ts), então uma lista só já basta.
  const ordenados = useMemo(() => [...cards].sort((a, b) => (a.criadoEm < b.criadoEm ? 1 : -1)), [cards]);

  // Busca sempre olha TODOS os registros (nunca passa pela régua de
  // visivelPorPadrao) — senão um registro que o Admin ainda não devia ver
  // ficaria impossível de achar mesmo pesquisando, igual à busca de
  // TabQuarentena.tsx.
  const encontrados = useMemo(() => filtrarMecanilog(ordenados, busca), [ordenados, busca]);
  const buscando = !!busca.trim();
  const visiveis = useMemo(() => (
    buscando || sessao?.perfil !== 'ADMIN'
      ? encontrados
      : encontrados.filter((c) => visivelPorPadrao(c, sessao?.usuario_id))
  ), [encontrados, buscando, sessao]);

  // Kanban: card vai pra coluna do seu status. No celular mostra uma coluna
  // por vez (chips no topo), igual à Quarentena.
  const dadosColunas = useMemo(() => COLUNAS_MECANILOG.map((col) => ({
    col, doColuna: visiveis.filter((c) => col.status.includes(c.status)),
  })), [visiveis]);
  const [colunaMobile, setColunaMobile] = useState<string>('RECEBIMENTO');

  const renderCartao = (card: CardMecanilog) => {
    const suaVez = card.tipo === 'INTERIOR_LOG' && !!responsavelAtualMecanilog(card) && sessao?.perfil === responsavelAtualMecanilog(card);
    const estilo = ESTILO_STATUS[card.status] || ESTILO_STATUS.REGISTRADO;
    const dias = diasDesde(card.criadoEm);
    // Só é possível chegar aqui com isso true através da busca (fora dela,
    // visiveis já filtrou — ver memo acima), mesmo espírito do selDono em
    // TabQuarentena.tsx: avisa que esse card normalmente não apareceria.
    const achadoSoPelaBusca = sessao?.perfil === 'ADMIN' && !visivelPorPadrao(card, sessao?.usuario_id);
    return (
      <button key={card.mecanilogId} onClick={() => setSelecionado(card)}
        className={`text-left flex-1 p-[18px] rounded-[14px] bg-surface border border-border border-l-2 flex flex-col gap-2.5 transition-[border-color,box-shadow] hover:shadow-md ${estilo.borda}`}>
        <div className="flex items-center justify-between gap-2">
          <span className={`text-[10.5px] font-bold px-2 py-0.5 rounded-full ${
            card.tipo === 'COMUM_LOG' ? 'bg-surface-alt text-text-muted' : 'bg-primary-tint text-primary'}`}>
            {TIPO_ROTULO[card.tipo]}
          </span>
          {suaVez && <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-full bg-primary text-white">SUA VEZ</span>}
          <span className="text-[11px] font-semibold text-primary whitespace-nowrap ml-auto">{card.mecanilogId}</span>
        </div>
        <div className="text-[14px] font-semibold leading-snug break-words" title={[card.pedido, card.peca].filter(Boolean).join(' - ')}>
          {[card.pedido || 'Sem pedido', card.peca].filter(Boolean).join(' - ')}
        </div>
        <div className="flex items-center justify-between gap-1.5">
          <span className="flex items-center gap-1.5 min-w-0">
            <span className={`w-2 h-2 rounded-full flex-shrink-0 ${estilo.ponto}`} />
            <span className="text-[11.5px] font-semibold text-text-muted truncate">{estilo.rotulo}</span>
          </span>
          {card.tipo === 'INTERIOR_LOG' && (
            <EtapaStepperCompacto etapaAtual={etapaDoStatusMecanilog(card.status)}
              pulsar={sessao?.perfil === 'ADMIN' || sessao?.perfil === responsavelAtualMecanilog(card)} />
          )}
        </div>
        {achadoSoPelaBusca && (
          <span className="flex items-center gap-1 text-[10.5px] font-bold text-primary bg-primary-tint px-1.5 py-0.5 rounded-full self-start"
            title="Ainda não indicado pro estoque — só aparece aqui porque você pesquisou">
            <Search className="w-2.5 h-2.5" /> Achado pela busca
          </span>
        )}
        {!!card.indicadoEstoqueEm && (
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-success">
            <CheckCircle2 className="w-3 h-3 flex-shrink-0" />
            Indicado pro estoque em {formatarTimestamp(card.indicadoEstoqueEm)}
          </div>
        )}
        <div className="text-[11px] text-text-faint mt-auto">
          Criado por {card.criadoPorNome || card.criadoPor} · há {dias} dia{dias === 1 ? '' : 's'}
        </div>
      </button>
    );
  };

  return (
    <div className="flex-1 flex flex-col h-screen overflow-hidden">
      <Header titulo="Mecanilog" subtitulo="Crossdocking: Comum Log (registro simples) e Expansão Log (chegadas parciais até seguir pro Estoque)" />
      <div className="flex-1 overflow-auto p-8 custom-scrollbar">
        <div className="flex items-center justify-between gap-2.5 mb-5">
          <div className="relative w-full max-w-[360px]">
            <Search className="w-[15px] h-[15px] absolute left-3 top-1/2 -translate-y-1/2 text-text-faint pointer-events-none" />
            <input value={busca} onChange={(e) => setBusca(e.target.value)}
              placeholder="Buscar ID, pedido, motorista ou peça..."
              aria-label="Buscar por ID, pedido, motorista ou peça"
              className="w-full h-10 pl-9 pr-9 rounded-[10px] border border-border bg-surface text-[13px]" />
            {busca && (
              <button onClick={() => setBusca('')} title="Limpar busca" aria-label="Limpar busca"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-text-faint hover:text-danger">
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <div className="flex items-center gap-2.5 flex-shrink-0">
            <button onClick={() => setAbrindoGenerico(true)}
              title="Item recebido que não volta pro cliente — vira lançamento no estoque genérico"
              className="flex items-center gap-2 h-10 px-4 rounded-[10px] border border-border text-[13.5px] font-semibold hover:bg-surface-alt transition-colors">
              <PackagePlus className="w-[15px] h-[15px]" /> Lançar item genérico
            </button>
            <button onClick={() => setAbrindoNovo(true)}
              className="flex items-center gap-2 h-10 px-4 rounded-[10px] bg-primary text-white text-[13.5px] font-bold hover:opacity-90 transition-opacity">
              <Plus className="w-[15px] h-[15px]" /> Novo registro
            </button>
          </div>
        </div>

        {/* Só quando Admin está buscando — Estoque/Logística não têm registro
            escondido por padrão, então não precisam desse contador (ver
            visivelPorPadrao). */}
        {buscando && sessao?.perfil === 'ADMIN' && (
          <div className="mb-4 flex items-center gap-2 text-[12.5px] text-text-muted">
            <strong className="text-text">{visiveis.length}</strong> de {cards.length} registro(s) para "{busca}"
            <button onClick={() => setBusca('')} className="font-semibold text-primary hover:opacity-70 transition-opacity">limpar</button>
          </div>
        )}

        {aviso && <div className="mb-4 px-4 py-2.5 rounded-lg bg-success-tint text-success text-sm font-medium">{aviso}</div>}
        {alerta && <div className="mb-4 px-4 py-2.5 rounded-lg bg-warning-tint text-warning text-sm font-medium">{alerta}</div>}
        {erro && <div role="alert" className="mb-4 px-4 py-2.5 rounded-lg bg-danger-tint text-danger text-sm">{erro}</div>}

        {carregando ? (
          <p className="text-sm text-text-muted">Carregando...</p>
        ) : !ordenados.length ? (
          <p className="text-sm text-text-muted">Nenhum registro ainda. Clique em "Novo registro" pra começar.</p>
        ) : !visiveis.length ? (
          <p className="text-sm text-text-muted">
            {buscando
              ? `Nenhum registro encontrado para "${busca}".`
              : 'Nenhum registro seu nem indicado pro estoque ainda. Use a busca pra achar um registro que a Logística já abriu.'}
          </p>
        ) : (
          <>
            {/* Celular: chips com a contagem de cada etapa, uma coluna por vez. */}
            <div role="tablist" aria-label="Etapas do Mecanilog"
              className="md:hidden flex gap-2 overflow-x-auto pb-3 -mx-1 px-1 custom-scrollbar">
              {dadosColunas.map(({ col, doColuna }) => {
                const ativa = colunaMobile === col.id;
                return (
                  <button key={col.id} role="tab" aria-selected={ativa} onClick={() => setColunaMobile(col.id)}
                    className={`h-10 px-3.5 rounded-full border text-[13.5px] whitespace-nowrap flex-shrink-0 ${
                      ativa ? 'border-primary bg-primary-tint text-primary font-bold' : 'border-border bg-surface text-text-muted font-semibold'}`}>
                    {col.titulo} · {doColuna.length}
                  </button>
                );
              })}
            </div>
            {/* Celular: só a coluna escolhida nos chips. */}
            <div className="md:hidden flex flex-col gap-3">
              {dadosColunas.filter(({ col }) => col.id === colunaMobile).map(({ doColuna }) => (
                doColuna.length === 0
                  ? <div key="vazio" className="rounded-[14px] border border-dashed border-border px-4 py-6 text-center text-[12.5px] text-text-faint">Nenhum card nesta etapa</div>
                  : doColuna.map(renderCartao)
              ))}
            </div>

            {/* Computador: cada card na linha/coluna explícita (mesmo truque da
                Quarentena) — as linhas alinham entre as colunas e cada card
                mantém a largura de antes (3 colunas iguais). */}
            <div className="hidden md:grid gap-x-4 gap-y-4 overflow-x-auto pb-3 custom-scrollbar"
              style={{ gridTemplateColumns: `repeat(${dadosColunas.length}, minmax(0, 1fr))` }}>
              {dadosColunas.map(({ col, doColuna }, i) => (
                <div key={`h-${col.id}`} style={{ gridColumn: i + 1, gridRow: 1 }} className="flex items-center gap-2 px-1">
                  <span className={`w-2 h-2 rounded-full ${col.ponto}`} />
                  <span className="text-[12.5px] font-bold uppercase tracking-wide text-text-muted">{col.titulo}</span>
                  <span className="text-xs font-bold text-text-faint">{doColuna.length}</span>
                  <span className="ml-auto text-[11px] text-text-faint">{col.quem}</span>
                </div>
              ))}
              {dadosColunas.map(({ col, doColuna }, i) => (
                doColuna.length === 0
                  ? <div key={`v-${col.id}`} style={{ gridColumn: i + 1, gridRow: 2 }}
                      className="rounded-[14px] border border-dashed border-border px-4 py-6 text-center text-[12.5px] text-text-faint self-start">Nenhum card nesta etapa</div>
                  : doColuna.map((card, r) => (
                      <div key={card.mecanilogId} style={{ gridColumn: i + 1, gridRow: r + 2 }} className="flex flex-col">
                        {renderCartao(card)}
                      </div>
                    ))
              ))}
            </div>
          </>
        )}

        {abrindoNovo && (
          <ModalNovoMecanilog onFechar={() => setAbrindoNovo(false)}
            onSalvo={(id) => { setAbrindoNovo(false); setAviso(`${id} criado.`); carregar(); }} />
        )}

        {selecionado && (
          <ModalDetalheMecanilog card={selecionado} onFechar={() => setSelecionado(null)} onAtualizado={carregar} />
        )}

        {abrindoGenerico && (
          <ModalGenerico origem="LOGISTICA" salvar={Api.criarGenericoLogistica}
            onFechar={() => setAbrindoGenerico(false)}
            onCriado={(resultado) => {
              setAbrindoGenerico(false);
              setAlerta('');
              if (resultado.envio.ok) {
                setAviso(`Lançamento ${resultado.genericoId} criado e enviado pra planilha de estoque externa (ID STOCK ${resultado.envio.idStock}).`);
              } else {
                setAviso('');
                setAlerta(resultado.aviso
                  || `Lançamento ${resultado.genericoId} criado, mas o envio pra planilha de estoque externa falhou: ${resultado.envio.erro} — use "Reenviar" na tela Genéricos.`);
              }
            }} />
        )}
      </div>
    </div>
  );
}

/**
 * "+ Novo registro" (`card` ausente) e "Editar" (`card` presente) no mesmo
 * componente — mesmo padrão de ModalFornecedor em TabCadastros.tsx. Edição
 * nunca muda o `tipo` (fixo desde a criação): o toggle Comum Log/Interior Log
 * só aparece criando; editando, o tipo vira um selo fixo. Interior Log só
 * edita `pedido` — motorista/ID/peça de cada chegada parcial vivem em
 * `mecanilog_chegadas`, não aqui (ver atualizarMecanilog em server/service.ts).
 */
/**
 * Criação direta: tanto Comum Log quanto Expansão Log pedem motorista,
 * IDs/volumes, peça, link da corrida e observação já aqui — Logística lança
 * a corrida inteira de uma vez (Etapa 1), sem precisar reabrir o card depois
 * (ver criarMecanilogInteriorLog em server/service.ts, que já cria o card
 * direto em AGUARDANDO_ESTOQUE com essa info como a 1ª chegada). Editar um
 * card Expansão Log já criado continua só trocando o pedido — motorista/IDs
 * dessa 1ª chegada vivem em `mecanilog_chegadas`, sem edição por aqui.
 */
function ModalNovoMecanilog({ card, onFechar, onSalvo }: {
  card?: CardMecanilog; onFechar: () => void; onSalvo: (mecanilogId: string) => void;
}) {
  const [tipo, setTipo] = useState<TipoMecanilog>(card?.tipo || 'COMUM_LOG');
  const [nomeMotorista, setNomeMotorista] = useState(card?.nomeMotorista || '');
  const [pedido, setPedido] = useState(card?.pedido || '');
  const [idInformado, setIdInformado] = useState(card?.idInformado || '');
  const [linhas, setLinhas] = useState<LinhaVolume[]>(() => [novaLinhaVolume()]);
  const [peca, setPeca] = useState(card?.peca || '');
  const [linkCorrida, setLinkCorrida] = useState(card?.linkCorrida || '');
  const [observacao, setObservacao] = useState(card?.observacao || '');
  const [nfArquivo, setNfArquivo] = useState<File | null>(null);
  const [csvArquivo, setCsvArquivo] = useState<File | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');

  const atualizarLinhaVolume = (linhaId: number, campo: 'id' | 'qtd' | 'peca', valor: string) =>
    setLinhas((atual) => atual.map((l) => (l.linhaId === linhaId ? { ...l, [campo]: valor } : l)));
  const adicionarLinhaVolume = () => setLinhas((atual) => [...atual, novaLinhaVolume()]);
  const removerLinhaVolume = (linhaId: number) =>
    setLinhas((atual) => (atual.length > 1 ? atual.filter((l) => l.linhaId !== linhaId) : atual));

  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent) => { if (e.key === 'Escape') onFechar(); };
    window.addEventListener('keydown', aoTeclar);
    return () => window.removeEventListener('keydown', aoTeclar);
  }, [onFechar]);

  const salvar = async () => {
    if (!pedido.trim()) { setErro('Informe o pedido.'); return; }
    if (!card && !nomeMotorista.trim()) { setErro('Informe o nome do motorista.'); return; }
    setEnviando(true);
    setErro('');
    try {
      if (card) {
        await Api.atualizarMecanilog(card.mecanilogId, {
          pedido: pedido.trim(), nomeMotorista: nomeMotorista.trim(),
          idInformado: idInformado.trim() || undefined, peca: peca.trim() || undefined,
          linkCorrida: linkCorrida.trim() || undefined, observacao: observacao.trim() || undefined,
        });
        onSalvo(card.mecanilogId);
        return;
      }
      if (tipo === 'COMUM_LOG') {
        const r: any = await Api.criarMecanilogComumLog({
          nomeMotorista: nomeMotorista.trim(), pedido: pedido.trim(),
          idInformado: idInformado.trim() || undefined, peca: peca.trim() || undefined,
          linkCorrida: linkCorrida.trim() || undefined, observacao: observacao.trim() || undefined,
        });
        onSalvo(r.mecanilogId);
        return;
      }
      const idsVolumes = linhas.filter((l) => l.id.trim())
        .map((l) => ({ id: l.id.trim(), qtd: Math.max(1, Number(l.qtd) || 1) }));
      const args: Parameters<typeof Api.criarMecanilogInteriorLog>[0] = {
        pedido: pedido.trim(), nomeMotorista: nomeMotorista.trim(), idsVolumes,
        linkCorrida: linkCorrida.trim() || undefined, peca: juntarPecas(linhas) || undefined,
        observacao: observacao.trim() || undefined,
      };
      if (nfArquivo) { args.nfAnexoBase64 = await arquivoParaBase64(nfArquivo); args.nfAnexoNome = nfArquivo.name; }
      if (csvArquivo) { args.csvAnexoBase64 = await arquivoParaBase64(csvArquivo); args.csvAnexoNome = csvArquivo.name; }
      const r: any = await Api.criarMecanilogInteriorLog(args);
      onSalvo(r.mecanilogId);
    } catch (err: any) {
      setErro(err?.message || `Não foi possível ${card ? 'salvar' : 'criar'} o registro.`);
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-6">
      <div role="dialog" aria-modal="true" aria-labelledby="mecanilog-novo-titulo"
        className="bg-surface rounded-2xl w-full max-w-md max-h-[90vh] overflow-auto custom-scrollbar border border-border p-6">
        <h2 id="mecanilog-novo-titulo" className="font-display text-lg font-bold mb-1">
          {card ? 'Editar registro Mecanilog' : 'Novo registro Mecanilog'}
        </h2>
        <p className="text-[12.5px] text-text-muted mb-4">
          Comum Log é um registro simples, sem etapas. Expansão Log já segue direto pro Estoque conferir —
          motorista extra pode ser lançado depois, dentro do card.
        </p>

        {card ? (
          <span className={`inline-block mb-4 px-3 py-1 rounded-[10px] text-[13px] font-semibold ${
            tipo === 'COMUM_LOG' ? 'bg-surface-alt text-text-muted' : 'bg-warning-tint text-warning'}`}>
            {TIPO_ROTULO[tipo]}
          </span>
        ) : (
          <div className="inline-flex gap-1.5 mb-4">
            <button type="button" onClick={() => setTipo('COMUM_LOG')}
              className={`px-4 py-1.5 rounded-[10px] border text-[13px] font-semibold transition-colors ${
                tipo === 'COMUM_LOG' ? 'border-primary bg-primary-tint text-primary' : 'border-border bg-surface text-text-muted hover:text-text'}`}>
              Comum Log
            </button>
            <button type="button" onClick={() => setTipo('INTERIOR_LOG')}
              className={`px-4 py-1.5 rounded-[10px] border text-[13px] font-semibold transition-colors ${
                tipo === 'INTERIOR_LOG' ? 'border-warning bg-warning-tint text-warning' : 'border-border bg-surface text-text-muted hover:text-text'}`}>
              Expansão Log
            </button>
          </div>
        )}

        <label className="block text-sm font-semibold mb-1.5">Pedido</label>
        <input value={pedido} onChange={(e) => setPedido(e.target.value)} placeholder="Número do pedido"
          className="w-full h-11 px-3 mb-4 rounded-lg border border-border bg-surface text-sm" />

        {card && tipo === 'INTERIOR_LOG' ? (
          <p className="text-[12px] text-text-muted mb-4">
            Motorista, IDs e volumes, anexos e link da corrida ficam em cada chegada registrada no card — não dá pra editar por aqui.
          </p>
        ) : (
          <>
            <label className="block text-sm font-semibold mb-1.5">Nome do motorista</label>
            <input value={nomeMotorista} onChange={(e) => setNomeMotorista(e.target.value)}
              className="w-full h-11 px-3 mb-4 rounded-lg border border-border bg-surface text-sm" />

            {tipo === 'COMUM_LOG' ? (
              <div className="grid grid-cols-2 gap-3 mb-4">
                <div>
                  <label className="block text-sm font-semibold mb-1.5">ID (opcional)</label>
                  <input value={idInformado} onChange={(e) => setIdInformado(e.target.value)}
                    className="w-full h-11 px-3 rounded-lg border border-border bg-surface text-sm" />
                </div>
                <div>
                  <label className="block text-sm font-semibold mb-1.5">Peça (opcional)</label>
                  <input value={peca} onChange={(e) => setPeca(e.target.value)}
                    className="w-full h-11 px-3 rounded-lg border border-border bg-surface text-sm" />
                </div>
              </div>
            ) : (
              <>
                <label className="block text-sm font-semibold mb-1.5">IDs, volumes e peça de cada um (opcional)</label>
                <ListaIdsVolumes linhas={linhas} onChange={atualizarLinhaVolume}
                  onAdd={adicionarLinhaVolume} onRemove={removerLinhaVolume} />
                <div className="mb-1" />
              </>
            )}

            <label className="block text-sm font-semibold mb-1.5">Link da corrida (opcional)</label>
            <input value={linkCorrida} onChange={(e) => setLinkCorrida(e.target.value)}
              className="w-full h-11 px-3 mb-4 rounded-lg border border-border bg-surface text-sm" />

            <label className="block text-sm font-semibold mb-1.5">Observação (opcional)</label>
            <textarea value={observacao} onChange={(e) => setObservacao(e.target.value)} rows={2}
              className="w-full px-3 py-2 mb-4 rounded-lg border border-border bg-surface text-sm resize-none" />

            {tipo === 'INTERIOR_LOG' && (
              <div className="grid grid-cols-2 gap-2 mb-4">
                <BotaoAnexo id="mecanilog-novo-nf" rotulo="Nota fiscal (opcional)" arquivo={nfArquivo}
                  onEscolher={setNfArquivo} onLimpar={() => setNfArquivo(null)} />
                <BotaoAnexo id="mecanilog-novo-csv" rotulo="CSV (opcional)" arquivo={csvArquivo}
                  onEscolher={setCsvArquivo} onLimpar={() => setCsvArquivo(null)} />
              </div>
            )}
          </>
        )}

        {erro && <div role="alert" className="mb-4 px-3 py-2 rounded-lg bg-danger-tint text-danger text-sm">{erro}</div>}

        <div className="flex justify-end gap-2.5">
          <button onClick={onFechar} className="h-10 px-4 rounded-lg border border-border text-sm font-semibold hover:bg-surface-alt transition-colors">Cancelar</button>
          <button onClick={salvar} disabled={enviando}
            className="h-10 px-4 rounded-lg bg-primary text-white text-sm font-bold hover:opacity-90 transition-opacity disabled:opacity-60">
            {enviando ? (card ? 'Salvando...' : 'Criando...') : (card ? 'Salvar' : 'Criar registro')}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Confirmação de exclusão — mesmo padrão de ModalExcluirUsuario em TabCadastros.tsx. */
function ModalExcluirMecanilog({ card, qtdChegadas, onFechar, onExcluido }: {
  card: CardMecanilog; qtdChegadas: number; onFechar: () => void; onExcluido: () => void;
}) {
  const [excluindo, setExcluindo] = useState(false);
  const [erro, setErro] = useState('');

  const excluir = async () => {
    setExcluindo(true);
    setErro('');
    try { await Api.excluirMecanilog(card.mecanilogId); onExcluido(); }
    catch (err: any) { setErro(err?.message || 'Não foi possível excluir o registro.'); }
    finally { setExcluindo(false); }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-6">
      <div role="dialog" aria-modal="true" aria-labelledby="mecanilog-excluir-titulo"
        className="bg-surface rounded-2xl w-full max-w-md border border-border p-6">
        <h2 id="mecanilog-excluir-titulo" className="font-display text-lg font-bold mb-1 flex items-center gap-2">
          <Trash2 className="w-[18px] h-[18px] text-danger" /> Excluir registro
        </h2>
        <p className="text-[13px] text-text-muted mb-4">{card.mecanilogId} · {card.pedido || 'Sem pedido'}</p>
        <p className="text-sm text-text-muted mb-4">
          Essa ação remove o registro permanentemente — não tem como desfazer.
          {qtdChegadas > 0 && ` ${qtdChegadas} chegada(s) registrada(s) também serão excluídas.`}
        </p>

        {erro && <div role="alert" className="mb-4 px-3 py-2 rounded-lg bg-danger-tint text-danger text-sm">{erro}</div>}

        <div className="flex justify-end gap-2.5">
          <button onClick={onFechar} disabled={excluindo}
            className="h-10 px-4 rounded-lg border border-border text-sm font-semibold disabled:opacity-60">
            Cancelar
          </button>
          <button onClick={excluir} disabled={excluindo}
            className="h-10 px-4 rounded-lg bg-danger text-white text-sm font-bold disabled:opacity-60">
            {excluindo ? 'Excluindo...' : 'Excluir registro'}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Uma chegada parcial já registrada — só leitura, usada tanto em EM_RECEBIMENTO quanto nos status seguintes. */
function ChegadaItem({ chegada }: { chegada: ChegadaMecanilog }) {
  return (
    <div className="p-3 rounded-xl bg-surface-alt border border-border">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[13px] font-semibold truncate">{chegada.nomeMotorista || 'Sem motorista'}</span>
        <span className="text-[11px] text-text-faint flex-shrink-0">{formatarTimestamp(chegada.criadoEm)}</span>
      </div>
      {chegada.idsVolumes.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mt-2">
          {chegada.idsVolumes.map((v) => (
            <span key={v.id} className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-surface border border-border">
              {v.id}{v.peca ? ` · ${v.peca}` : ''} · {v.qtd} vol.
            </span>
          ))}
        </div>
      )}
      {chegada.pecaInformada && (
        <p className="text-[11.5px] text-text-muted mt-2"><span className="font-semibold text-text">Peça:</span> {chegada.pecaInformada}</p>
      )}
      {chegada.observacao && (
        <p className="text-[11.5px] text-text-muted mt-1.5 whitespace-pre-wrap">{chegada.observacao}</p>
      )}
      {(chegada.linkCorrida || chegada.nfAnexoUrl || chegada.csvAnexoUrl) && (
        <div className="flex items-center gap-3 mt-2 text-[11.5px]">
          {chegada.linkCorrida && (
            <a href={chegada.linkCorrida} target="_blank" rel="noreferrer" className="text-primary font-semibold hover:opacity-70">Corrida</a>
          )}
          {chegada.nfAnexoUrl && (
            <a href={chegada.nfAnexoUrl} target="_blank" rel="noreferrer" className="text-primary font-semibold hover:opacity-70">
              NF{chegada.nfAnexoNome ? ` · ${chegada.nfAnexoNome}` : ''}
            </a>
          )}
          {chegada.csvAnexoUrl && (
            <a href={chegada.csvAnexoUrl} target="_blank" rel="noreferrer" className="text-primary font-semibold hover:opacity-70">
              CSV{chegada.csvAnexoNome ? ` · ${chegada.csvAnexoNome}` : ''}
            </a>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * "Visualizar" (revelado pelo swipe pra esquerda em ChegadaConferir, ou pelo
 * botão de olho) — mesmo conteúdo read-only de ChegadaItem (o que a
 * Logística registrou: motorista, IDs/volumes, link da corrida, anexos),
 * só que num modal dedicado pra não precisar abrir o card inteiro.
 */
function ModalVisualizarChegada({ chegada, pedido, onFechar }: { chegada: ChegadaMecanilog; pedido?: string; onFechar: () => void }) {
  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent) => { if (e.key === 'Escape') onFechar(); };
    window.addEventListener('keydown', aoTeclar);
    return () => window.removeEventListener('keydown', aoTeclar);
  }, [onFechar]);

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-6">
      <div role="dialog" aria-modal="true" aria-labelledby="chegada-visualizar-titulo"
        className="bg-surface rounded-2xl w-full max-w-sm border border-border p-6">
        <div className="flex items-center justify-between gap-2 mb-1">
          <h2 id="chegada-visualizar-titulo" className="font-display text-lg font-bold">Chegada registrada</h2>
          <button onClick={onFechar} title="Fechar" aria-label="Fechar"
            className="w-8 h-8 flex items-center justify-center rounded-lg text-text-muted hover:text-text hover:bg-surface-alt transition-colors flex-shrink-0">
            <X className="w-4 h-4" />
          </button>
        </div>
        <p className="text-[12.5px] font-semibold text-primary mb-1">Pedido {pedido || 'sem número'}</p>
        <p className="text-[12px] text-text-muted mb-4">O que a Logística registrou pra essa chegada — só leitura.</p>
        <ChegadaItem chegada={chegada} />
      </div>
    </div>
  );
}

/**
 * Edita motorista/IDs-volumes/peça/link da corrida/observação de uma chegada
 * ainda não conferida pelo Estoque (ex.: motorista cancelou, outro vai no
 * lugar) — ver atualizarChegadaMecanilog em server/service.ts, que trava
 * depois de `conferidoEm` gravado. Anexos (NF/CSV) não são editáveis por
 * aqui, só na criação.
 */
function ModalEditarChegada({ chegada, pedido, onFechar, onSalva }: {
  chegada: ChegadaMecanilog; pedido?: string; onFechar: () => void; onSalva: () => void;
}) {
  const [nomeMotorista, setNomeMotorista] = useState(chegada.nomeMotorista || '');
  const [linhas, setLinhas] = useState<LinhaVolume[]>(() => {
    if (!chegada.idsVolumes.length) return [{ ...novaLinhaVolume(), peca: chegada.pecaInformada || '' }];
    const pecas = distribuirPecas(chegada.pecaInformada || '', chegada.idsVolumes.length);
    return chegada.idsVolumes.map((v, i) => ({ linhaId: proximoVolumeLinhaId++, id: v.id, qtd: String(v.qtd), peca: pecas[i] || '' }));
  });
  const [linkCorrida, setLinkCorrida] = useState(chegada.linkCorrida || '');
  const [observacao, setObservacao] = useState(chegada.observacao || '');
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');

  const atualizarLinhaVolume = (linhaId: number, campo: 'id' | 'qtd' | 'peca', valor: string) =>
    setLinhas((atual) => atual.map((l) => (l.linhaId === linhaId ? { ...l, [campo]: valor } : l)));
  const adicionarLinhaVolume = () => setLinhas((atual) => [...atual, novaLinhaVolume()]);
  const removerLinhaVolume = (linhaId: number) =>
    setLinhas((atual) => (atual.length > 1 ? atual.filter((l) => l.linhaId !== linhaId) : atual));

  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent) => { if (e.key === 'Escape') onFechar(); };
    window.addEventListener('keydown', aoTeclar);
    return () => window.removeEventListener('keydown', aoTeclar);
  }, [onFechar]);

  const salvar = async () => {
    if (!nomeMotorista.trim()) { setErro('Informe o nome do motorista.'); return; }
    const idsVolumes = linhas.filter((l) => l.id.trim())
      .map((l) => ({ id: l.id.trim(), qtd: Math.max(1, Number(l.qtd) || 1) }));
    setEnviando(true);
    setErro('');
    try {
      await Api.atualizarChegadaMecanilog(chegada.mecanilogId, chegada.chegadaId, {
        nomeMotorista: nomeMotorista.trim(), idsVolumes,
        linkCorrida: linkCorrida.trim() || undefined, peca: juntarPecas(linhas) || undefined,
        observacao: observacao.trim() || undefined,
      });
      onSalva();
    } catch (err: any) {
      setErro(err?.message || 'Não foi possível salvar a chegada.');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-6">
      <div role="dialog" aria-modal="true" aria-labelledby="chegada-editar-titulo"
        className="bg-surface rounded-2xl w-full max-w-sm max-h-[90vh] overflow-auto custom-scrollbar border border-border p-6">
        <div className="flex items-center justify-between gap-2 mb-1">
          <h2 id="chegada-editar-titulo" className="font-display text-lg font-bold">Editar chegada</h2>
          <button onClick={onFechar} title="Fechar" aria-label="Fechar"
            className="w-8 h-8 flex items-center justify-center rounded-lg text-text-muted hover:text-text hover:bg-surface-alt transition-colors flex-shrink-0">
            <X className="w-4 h-4" />
          </button>
        </div>
        <p className="text-[12.5px] font-semibold text-primary mb-4">Pedido {pedido || 'sem número'}</p>

        <label className="block text-[12px] font-semibold mb-1">Nome do motorista</label>
        <input value={nomeMotorista} onChange={(e) => setNomeMotorista(e.target.value)}
          className="w-full h-10 px-3 mb-3 rounded-lg border border-border bg-surface text-[13px]" />

        <label className="block text-[12px] font-semibold mb-1">IDs, volumes e peça de cada um (opcional)</label>
        <ListaIdsVolumes linhas={linhas} onChange={atualizarLinhaVolume}
          onAdd={adicionarLinhaVolume} onRemove={removerLinhaVolume} />

        <label className="block text-[12px] font-semibold mb-1">Link da corrida (opcional)</label>
        <input value={linkCorrida} onChange={(e) => setLinkCorrida(e.target.value)}
          className="w-full h-10 px-3 mb-3 rounded-lg border border-border bg-surface text-[13px]" />

        <label className="block text-[12px] font-semibold mb-1">Observação (opcional)</label>
        <textarea value={observacao} onChange={(e) => setObservacao(e.target.value)} rows={2}
          className="w-full px-3 py-2 mb-4 rounded-lg border border-border bg-surface text-[13px] resize-none" />

        {erro && <div role="alert" className="mb-4 px-3 py-2 rounded-lg bg-danger-tint text-danger text-[12.5px]">{erro}</div>}

        <div className="flex justify-end gap-2.5">
          <button onClick={onFechar} className="h-10 px-4 rounded-lg border border-border text-sm font-semibold hover:bg-surface-alt transition-colors">Cancelar</button>
          <button onClick={salvar} disabled={enviando}
            className="h-10 px-4 rounded-lg bg-primary text-white text-sm font-bold hover:opacity-90 transition-opacity disabled:opacity-60">
            {enviando ? 'Salvando...' : 'Salvar'}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Confirmação por chegada — estilo "swipe action" de app de entrega: arrasta
 * pra DIREITA revela um painel verde "Confirmar" (mesmo espírito do
 * Gmail/iOS); arrasta pra ESQUERDA revela um painel azul "Visualizar" (o que
 * a Logística registrou nessa chegada — motorista, IDs/volumes, link da
 * corrida, anexos, ver ModalVisualizarChegada). Só aparece com o card em
 * AGUARDANDO_ESTOQUE (ver ModalDetalheMecanilog). Um Interior Log pode ter
 * vários motoristas chegando em momentos diferentes; o botão "Recebido"
 * fecha o pedido INTEIRO de uma vez, então confirmar cada chegada
 * individualmente evita que um motorista que ainda não chegou passe batido
 * junto com quem já chegou (ver confirmarRecebidoMecanilog em
 * server/service.ts, que valida isso de novo no backend — o travamento do
 * botão aqui é só UX, não é a garantia real).
 *
 * Já confirmada (`conferidoEm` gravado) vira um card plano travado, sem
 * camada de arrasto — nem o `role="button"` continua (deixa de ser
 * interativo), só o botão de "Visualizar" permanece. Enter/Espaço com o
 * card focado confirma sem precisar arrastar; o botão de olho (sempre
 * visível, não só revelado pelo arrasto) dá o mesmo acesso a "Visualizar"
 * por clique/teclado — arrasto sozinho não é operável por teclado.
 */
const LARGURA_REVELAR_PX = 108;

function ChegadaConferir({ chegada, pedido, onConfirmada, podeEditar }: {
  chegada: ChegadaMecanilog; pedido?: string; onConfirmada: () => void; podeEditar: boolean;
}) {
  const [progresso, setProgresso] = useState(0);
  const [confirmando, setConfirmando] = useState(false);
  const [erro, setErro] = useState('');
  const [visualizando, setVisualizando] = useState(false);
  const [editando, setEditando] = useState(false);
  const arrastandoRef = useRef(false);
  const inicioXRef = useRef(0);

  const confirmar = useCallback(async () => {
    setConfirmando(true);
    setErro('');
    try {
      await Api.conferirChegadaMecanilog(chegada.mecanilogId, chegada.chegadaId);
      onConfirmada();
    } catch (err: any) {
      setErro(err?.message || 'Não foi possível confirmar.');
      setProgresso(0);
    } finally {
      setConfirmando(false);
    }
  }, [chegada.mecanilogId, chegada.chegadaId, onConfirmada]);

  return (
    <div>
      {chegada.conferidoEm ? (
        <div className="p-3 rounded-xl border bg-success-tint border-success flex items-center gap-2.5">
          <CheckCircle2 className="w-4 h-4 text-success flex-shrink-0" />
          <div className="min-w-0 flex-1">
            <span className="text-[13px] font-semibold truncate">{chegada.nomeMotorista || 'Sem motorista'}</span>
            {chegada.idsVolumes.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mt-1.5">
                {chegada.idsVolumes.map((v) => (
                  <span key={v.id} className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-surface border border-border">
                    {v.id}{v.peca ? ` · ${v.peca}` : ''} · {v.qtd} vol.
                  </span>
                ))}
              </div>
            )}
          </div>
          <div className="flex items-center gap-1 flex-shrink-0">
            {chegada.linkCorrida && (
              <a href={chegada.linkCorrida} target="_blank" rel="noreferrer" title="Abrir link da corrida" aria-label="Abrir link da corrida"
                className="w-8 h-8 flex items-center justify-center rounded-lg text-success hover:bg-success/15 transition-colors">
                <ExternalLink className="w-4 h-4" />
              </a>
            )}
            <button type="button" title="Visualizar chegada" aria-label="Visualizar o que a Logística registrou nessa chegada"
              onClick={() => setVisualizando(true)}
              className="w-8 h-8 flex items-center justify-center rounded-lg text-success hover:bg-success/15 transition-colors">
              <Eye className="w-4 h-4" />
            </button>
          </div>
          <span className="text-[11px] font-bold text-success flex-shrink-0">Confirmado</span>
        </div>
      ) : (
        <>
          {/* Borda + raio ficam só aqui, no container que NUNCA se move — o
              card de dentro desliza via transform sem borda/raio próprios,
              porque um elemento transformado com borda arredondada dentro de
              outro clip arredondado gera rebarba (dessincronia de
              anti-aliasing entre as 2 camadas, mais visível parado em
              progresso 0). */}
          <div className="relative rounded-xl border border-border overflow-hidden">
            {/* Painel revelado por trás — sempre no mesmo lugar, o card por
                cima é que desliza (translateX) e descobre ele aos poucos.
                Só 1 dos 2 lados por vez: o sinal de `progresso` já diz pra
                qual direção a pessoa está arrastando. */}
            {progresso > 0 && (
              <div className="absolute inset-0 bg-success flex items-center gap-2 px-4 text-white">
                <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
                <span className="text-[13px] font-bold">{confirmando ? 'Confirmando...' : 'Confirmar'}</span>
              </div>
            )}
            {progresso < 0 && (
              <div className="absolute inset-0 bg-primary flex items-center justify-end gap-2 px-4 text-white">
                <span className="text-[13px] font-bold">Visualizar</span>
                <Eye className="w-4 h-4 flex-shrink-0" />
              </div>
            )}

            <div
              role="button" tabIndex={0}
              aria-label={`Confirmar recebimento de ${chegada.nomeMotorista || 'motorista sem nome'}`}
              style={{
                transform: `translateX(${progresso * LARGURA_REVELAR_PX}px)`,
                transition: arrastandoRef.current ? 'none' : 'transform 200ms ease-out',
                touchAction: 'pan-y',
              }}
              onKeyDown={(e) => {
                if (confirmando) return;
                if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setProgresso(1); confirmar(); }
              }}
              onPointerDown={(e) => {
                if (confirmando) return;
                arrastandoRef.current = true;
                inicioXRef.current = e.clientX;
                e.currentTarget.setPointerCapture(e.pointerId);
              }}
              onPointerMove={(e) => {
                if (!arrastandoRef.current) return;
                const delta = e.clientX - inicioXRef.current;
                setProgresso(Math.max(-1, Math.min(1, delta / LARGURA_REVELAR_PX)));
              }}
              onPointerUp={() => {
                if (!arrastandoRef.current) return;
                arrastandoRef.current = false;
                if (progresso >= LIMIAR_SWIPE) { setProgresso(1); confirmar(); }
                else if (progresso <= -LIMIAR_SWIPE) { setProgresso(0); setVisualizando(true); }
                else setProgresso(0);
              }}
              onPointerCancel={() => { arrastandoRef.current = false; setProgresso(0); }}
              className="relative p-3 bg-surface-alt select-none outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary cursor-grab active:cursor-grabbing flex items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="text-[13px] font-semibold truncate">{chegada.nomeMotorista || 'Sem motorista'}</span>
                {chegada.idsVolumes.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {chegada.idsVolumes.map((v) => (
                      <span key={v.id} className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-surface border border-border">
                        {v.id}{v.peca ? ` · ${v.peca}` : ''} · {v.qtd} vol.
                      </span>
                    ))}
                  </div>
                )}
              </div>
              <div className="flex items-center gap-1 flex-shrink-0">
                {chegada.linkCorrida && (
                  <a href={chegada.linkCorrida} target="_blank" rel="noreferrer" title="Abrir link da corrida" aria-label="Abrir link da corrida"
                    onPointerDown={(e) => e.stopPropagation()}
                    className="w-8 h-8 flex items-center justify-center rounded-lg text-text-faint hover:text-primary hover:bg-primary-tint transition-colors">
                    <ExternalLink className="w-4 h-4" />
                  </a>
                )}
                {podeEditar && (
                  <button type="button" title="Editar motorista desta chegada" aria-label="Editar motorista, IDs, peça ou link da corrida desta chegada"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => setEditando(true)}
                    className="w-8 h-8 flex items-center justify-center rounded-lg text-text-faint hover:text-primary hover:bg-primary-tint transition-colors">
                    <PenLine className="w-4 h-4" />
                  </button>
                )}
                <button type="button" title="Visualizar chegada" aria-label="Visualizar o que a Logística registrou nessa chegada"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => setVisualizando(true)}
                  className="w-8 h-8 flex items-center justify-center rounded-lg text-text-faint hover:text-primary hover:bg-primary-tint transition-colors">
                  <Eye className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
          {erro && <p className="px-1 pt-1.5 text-[11px] text-danger">{erro}</p>}
        </>
      )}
      {visualizando && <ModalVisualizarChegada chegada={chegada} pedido={pedido} onFechar={() => setVisualizando(false)} />}
      {editando && (
        <ModalEditarChegada chegada={chegada} pedido={pedido} onFechar={() => setEditando(false)}
          onSalva={() => { setEditando(false); onConfirmada(); }} />
      )}
    </div>
  );
}

/** Formulário de motorista extra — disponível com o card em EM_RECEBIMENTO (legado) ou AGUARDANDO_ESTOQUE (ver ModalDetalheMecanilog). */
function FormNovaChegada({ mecanilogId, onRegistrada }: { mecanilogId: string; onRegistrada: () => void }) {
  const [nomeMotorista, setNomeMotorista] = useState('');
  const [linhas, setLinhas] = useState<LinhaVolume[]>(() => [novaLinhaVolume()]);
  const [linkCorrida, setLinkCorrida] = useState('');
  const [observacao, setObservacao] = useState('');
  const [nfArquivo, setNfArquivo] = useState<File | null>(null);
  const [csvArquivo, setCsvArquivo] = useState<File | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');

  const atualizarLinha = (linhaId: number, campo: 'id' | 'qtd' | 'peca', valor: string) =>
    setLinhas((atual) => atual.map((l) => (l.linhaId === linhaId ? { ...l, [campo]: valor } : l)));
  const adicionarLinha = () => setLinhas((atual) => [...atual, novaLinhaVolume()]);
  const removerLinha = (linhaId: number) =>
    setLinhas((atual) => (atual.length > 1 ? atual.filter((l) => l.linhaId !== linhaId) : atual));

  // ID é opcional — o motorista pode chegar sem o manifesto exato ainda
  // conferido, e a Peça/Observação em texto livre cobrem esse caso (ver
  // COLUNAS.mecanilog_chegadas em server/schema.ts).
  const registrar = async () => {
    if (!nomeMotorista.trim()) { setErro('Informe o nome do motorista.'); return; }
    const idsVolumes = linhas
      .filter((l) => l.id.trim())
      .map((l) => ({ id: l.id.trim(), qtd: Math.max(1, Number(l.qtd) || 1) }));

    setEnviando(true);
    setErro('');
    try {
      const args: Parameters<typeof Api.registrarChegadaMecanilog>[1] = {
        nomeMotorista: nomeMotorista.trim(), idsVolumes, linkCorrida: linkCorrida.trim() || undefined,
        peca: juntarPecas(linhas) || undefined, observacao: observacao.trim() || undefined,
      };
      if (nfArquivo) { args.nfAnexoBase64 = await arquivoParaBase64(nfArquivo); args.nfAnexoNome = nfArquivo.name; }
      if (csvArquivo) { args.csvAnexoBase64 = await arquivoParaBase64(csvArquivo); args.csvAnexoNome = csvArquivo.name; }
      await Api.registrarChegadaMecanilog(mecanilogId, args);
      setNomeMotorista(''); setLinhas([novaLinhaVolume()]); setLinkCorrida('');
      setObservacao(''); setNfArquivo(null); setCsvArquivo(null);
      onRegistrada();
    } catch (err: any) {
      setErro(err?.message || 'Não foi possível registrar a chegada.');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="p-3.5 rounded-xl border border-dashed border-border">
      <h4 className="text-[12.5px] font-bold mb-2.5">Registrar nova chegada</h4>

      <label className="block text-[12px] font-semibold mb-1">Nome do motorista</label>
      <input value={nomeMotorista} onChange={(e) => setNomeMotorista(e.target.value)}
        className="w-full h-10 px-3 mb-3 rounded-lg border border-border bg-surface text-[13px]" />

      <label className="block text-[12px] font-semibold mb-1">IDs, volumes e peça de cada um (opcional)</label>
      <ListaIdsVolumes linhas={linhas} onChange={atualizarLinha}
        onAdd={adicionarLinha} onRemove={removerLinha} />

      <label className="block text-[12px] font-semibold mb-1">Link da corrida (opcional)</label>
      <input value={linkCorrida} onChange={(e) => setLinkCorrida(e.target.value)}
        className="w-full h-10 px-3 mb-3 rounded-lg border border-border bg-surface text-[13px]" />

      <label className="block text-[12px] font-semibold mb-1">Observação (opcional)</label>
      <textarea value={observacao} onChange={(e) => setObservacao(e.target.value)} rows={2}
        className="w-full px-3 py-2 mb-3 rounded-lg border border-border bg-surface text-[13px] resize-none" />

      <div className="grid grid-cols-2 gap-2 mb-3">
        <BotaoAnexo id="mecanilog-chegada-nf" rotulo="Nota fiscal (opcional)" arquivo={nfArquivo}
          onEscolher={setNfArquivo} onLimpar={() => setNfArquivo(null)} />
        <BotaoAnexo id="mecanilog-chegada-csv" rotulo="CSV (opcional)" arquivo={csvArquivo}
          onEscolher={setCsvArquivo} onLimpar={() => setCsvArquivo(null)} />
      </div>

      {erro && <div role="alert" className="mb-3 px-3 py-2 rounded-lg bg-danger-tint text-danger text-[12.5px]">{erro}</div>}

      <button onClick={registrar} disabled={enviando}
        className="h-10 px-4 rounded-lg bg-primary text-white text-[13px] font-bold hover:opacity-90 transition-opacity disabled:opacity-60">
        {enviando ? 'Registrando...' : 'Registrar chegada'}
      </button>
    </div>
  );
}

/**
 * Painel deslizante de detalhe — mesma receita do ModalDetalhe em
 * TabQuarentena.tsx (translate-x-full + requestAnimationFrame pra entrada
 * animada). Usado tanto pela grade de PainelMecanilog quanto direto pelo
 * sino de notificações (Notificacoes.tsx), que abre esse mesmo componente
 * sem precisar da lista por trás.
 *
 * `onAtualizado` nunca fecha o painel sozinho (diferente do ModalDetalhe de
 * Quarentena): várias ações aqui (Indicar Estoque, Recebido, Imprimir
 * etiqueta) têm que manter o card aberto pra mostrar o status novo ou
 * permitir reimpressão — fechar é sempre gesto explícito (X ou Esc).
 */
export function ModalDetalheMecanilog({ card, onFechar, onAtualizado }: {
  card: CardMecanilog; onFechar: () => void; onAtualizado: () => void;
}) {
  const { sessao } = useAuth();
  const [cardAtual, setCardAtual] = useState(card);
  const [chegadas, setChegadas] = useState<ChegadaMecanilog[]>([]);
  const [carregandoChegadas, setCarregandoChegadas] = useState(card.tipo === 'INTERIOR_LOG');
  const [erro, setErro] = useState('');
  const [indicando, setIndicando] = useState(false);
  const [conferindoVolumes, setConferindoVolumes] = useState(false);
  const [recebendo, setRecebendo] = useState(false);
  const [codigoLoggi, setCodigoLoggi] = useState(card.etiquetaLoggiCodigo || '');
  const [qtdVolumesTexto, setQtdVolumesTexto] = useState(card.qtdVolumesTexto || '');
  const [imprimindo, setImprimindo] = useState(false);
  const [impressaoOk, setImpressaoOk] = useState(false);
  const [liberando, setLiberando] = useState(false);
  const [marcandoPronto, setMarcandoPronto] = useState(false);
  const [despachando, setDespachando] = useState(false);
  const [editando, setEditando] = useState(false);
  const [confirmandoExclusao, setConfirmandoExclusao] = useState(false);

  const [aberto, setAberto] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setAberto(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  const fechar = useCallback(() => { setAberto(false); setTimeout(onFechar, 300); }, [onFechar]);
  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent) => { if (e.key === 'Escape') fechar(); };
    window.addEventListener('keydown', aoTeclar);
    return () => window.removeEventListener('keydown', aoTeclar);
  }, [fechar]);

  const carregarChegadas = useCallback(async () => {
    if (cardAtual.tipo !== 'INTERIOR_LOG') return;
    setCarregandoChegadas(true);
    try {
      const r: any = await Api.chegadasMecanilog(cardAtual.mecanilogId);
      setChegadas(r.data || []);
    } catch (err: any) {
      setErro(err?.message || 'Não foi possível carregar as chegadas.');
    } finally {
      setCarregandoChegadas(false);
    }
  }, [cardAtual.tipo, cardAtual.mecanilogId]);

  useEffect(() => { carregarChegadas(); }, [carregarChegadas]);

  // Não existe "GET /mecanilog/:id" — reaproveita a listagem e filtra, que já
  // é o jeito mais simples de pegar os campos novos (ex.: etiquetaImpressaEm
  // depois de imprimir) sem inventar outra rota só pra isso.
  const recarregarCard = useCallback(async () => {
    try {
      const r: any = await Api.mecanilog();
      const atualizado = (r.data || []).find((c: CardMecanilog) => c.mecanilogId === cardAtual.mecanilogId);
      if (atualizado) setCardAtual(atualizado);
    } catch { /* ação já reportou erro/sucesso dela mesma — isso só atualiza a tela */ }
    onAtualizado();
  }, [cardAtual.mecanilogId, onAtualizado]);

  // Soma de volumes por ID em TODAS as chegadas — um ID pode chegar parcial
  // em mais de uma (ver comentário de `ids_volumes` em server/schema.ts).
  const volumesPorId = useMemo(() => {
    const mapa = new Map<string, { qtd: number; peca?: string }>();
    for (const cheg of chegadas) for (const v of cheg.idsVolumes) {
      const atual = mapa.get(v.id) || { qtd: 0, peca: v.peca };
      atual.qtd += v.qtd;
      if (!atual.peca && v.peca) atual.peca = v.peca;
      mapa.set(v.id, atual);
    }
    return Array.from(mapa, ([id, info]) => ({ id, ...info }));
  }, [chegadas]);

  const indicarEstoque = async () => {
    setIndicando(true);
    setErro('');
    try { await Api.indicarEstoqueMecanilog(cardAtual.mecanilogId); await recarregarCard(); }
    catch (err: any) { setErro(err?.message || 'Não foi possível indicar pro estoque.'); }
    finally { setIndicando(false); }
  };

  const conferirVolumes = async () => {
    setConferindoVolumes(true);
    setErro('');
    try { await Api.conferirVolumesMecanilog(cardAtual.mecanilogId); await recarregarCard(); }
    catch (err: any) { setErro(err?.message || 'Não foi possível conferir os volumes.'); }
    finally { setConferindoVolumes(false); }
  };

  const confirmarRecebido = async () => {
    setRecebendo(true);
    setErro('');
    try { await Api.confirmarRecebidoMecanilog(cardAtual.mecanilogId); await recarregarCard(); }
    catch (err: any) { setErro(err?.message || 'Não foi possível indicar pra Logística.'); }
    finally { setRecebendo(false); }
  };

  const imprimirEtiqueta = async () => {
    if (!codigoLoggi.trim() || !qtdVolumesTexto.trim()) { setErro('Informe o código Loggi e o texto de volumes.'); return; }
    setImprimindo(true);
    setErro('');
    setImpressaoOk(false);
    try {
      await Api.imprimirEtiquetaMecanilog(cardAtual.mecanilogId, { codigoLoggi: codigoLoggi.trim(), qtdVolumesTexto: qtdVolumesTexto.trim() });
      setImpressaoOk(true);
      await recarregarCard();
    } catch (err: any) {
      setErro(err?.message || 'Não foi possível imprimir a etiqueta.');
    } finally {
      setImprimindo(false);
    }
  };

  const liberarAcionamento = async () => {
    setLiberando(true);
    setErro('');
    try { await Api.liberarAcionamentoMecanilog(cardAtual.mecanilogId); await recarregarCard(); }
    catch (err: any) { setErro(err?.message || 'Não foi possível liberar pro acionamento.'); }
    finally { setLiberando(false); }
  };

  const marcarProntoEnvio = async () => {
    setMarcandoPronto(true);
    setErro('');
    try { await Api.marcarProntoEnvioMecanilog(cardAtual.mecanilogId); await recarregarCard(); }
    catch (err: any) { setErro(err?.message || 'Não foi possível confirmar o acionamento.'); }
    finally { setMarcandoPronto(false); }
  };

  const despachar = async () => {
    setDespachando(true);
    setErro('');
    try { await Api.despacharMecanilog(cardAtual.mecanilogId); await recarregarCard(); }
    catch (err: any) { setErro(err?.message || 'Não foi possível despachar.'); }
    finally { setDespachando(false); }
  };

  const estilo = ESTILO_STATUS[cardAtual.status] || ESTILO_STATUS.REGISTRADO;
  // Mesma régua de atualizarMecanilog/excluirMecanilog em server/service.ts:
  // só quem criou (ou um admin) edita/exclui. Comum Log bloqueia em
  // `indicadoEstoqueEm` (nunca é preenchido, fica sempre editável); Expansão
  // Log já nasce com `indicadoEstoqueEm` preenchido (ver
  // criarMecanilogInteriorLog), então bloqueia em `recebidoEm` (Estoque já
  // indicou pra Logística que está conferido).
  const bloqueadoPraEdicao = cardAtual.tipo === 'INTERIOR_LOG' ? !!cardAtual.recebidoEm : !!cardAtual.indicadoEstoqueEm;
  // Só Logística (ou admin) altera/exclui lançamentos do Mecanilog — mesma
  // régua em server/service.ts (atualizarMecanilog/excluirMecanilog/
  // atualizarChegadaMecanilog).
  const souLogisticaOuAdmin = sessao?.perfil === 'LOGISTICA' || sessao?.perfil === 'ADMIN';
  const podeGerenciar = !!sessao && souLogisticaOuAdmin
    && (cardAtual.criadoPor === sessao.usuario_id || sessao.perfil === 'ADMIN') && !bloqueadoPraEdicao;
  const todasChegadasConferidas = chegadas.length > 0 && chegadas.every((c) => !!c.conferidoEm);

  return (
    <>
      <div onClick={fechar} aria-hidden="true"
        className={`fixed inset-0 bg-black/40 z-40 transition-opacity duration-300 ${aberto ? 'opacity-100' : 'opacity-0'}`} />

      <div role="dialog" aria-modal="true" aria-labelledby="mecanilog-detalhe-titulo"
        className={`fixed top-0 right-0 bottom-0 z-50 w-full max-w-[560px] bg-surface border-l border-border shadow-2xl flex flex-col transition-transform duration-300 ease-out ${
          aberto ? 'translate-x-0' : 'translate-x-full'
        }`}>

        <div className="px-5 py-3 border-b border-border flex items-center gap-2 flex-shrink-0">
          <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-primary-tint text-primary flex-shrink-0">{cardAtual.mecanilogId}</span>
          <span className={`text-[10.5px] font-bold px-2 py-0.5 rounded-full flex-shrink-0 ${
            cardAtual.tipo === 'COMUM_LOG' ? 'bg-surface-alt text-text-muted' : 'bg-primary-tint text-primary'}`}>
            {TIPO_ROTULO[cardAtual.tipo]}
          </span>
          {podeGerenciar && (
            <div className="ml-auto flex items-center gap-1">
              <button onClick={() => setEditando(true)} title="Editar registro" aria-label="Editar registro"
                className="w-9 h-9 flex items-center justify-center rounded-lg text-text-muted hover:text-primary hover:bg-primary-tint transition-colors flex-shrink-0">
                <PenLine className="w-4 h-4" />
              </button>
              <button onClick={() => setConfirmandoExclusao(true)} title="Excluir registro" aria-label="Excluir registro"
                className="w-9 h-9 flex items-center justify-center rounded-lg text-text-muted hover:text-danger hover:bg-danger-tint transition-colors flex-shrink-0">
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          )}
          <button onClick={fechar} title="Fechar" aria-label="Fechar"
            className={`${podeGerenciar ? '' : 'ml-auto'} -mr-1.5 w-9 h-9 flex items-center justify-center rounded-lg text-text-muted hover:text-text hover:bg-surface-alt transition-colors flex-shrink-0`}>
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-5 pt-3.5 flex-shrink-0">
          <h2 id="mecanilog-detalhe-titulo" className="font-display text-lg font-bold truncate">{cardAtual.pedido || 'Sem pedido'}</h2>
          <div className="flex items-center gap-1.5 mt-1.5">
            <span className={`w-2 h-2 rounded-full ${estilo.ponto}`} />
            <span className="text-[12.5px] font-semibold text-text-muted">{estilo.rotulo}</span>
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-auto custom-scrollbar px-5 py-4">
          {erro && <div role="alert" className="mb-4 px-3 py-2 rounded-lg bg-danger-tint text-danger text-sm">{erro}</div>}

          {cardAtual.tipo === 'INTERIOR_LOG' && (
            <EtapaStepper etapaAtual={etapaDoStatusMecanilog(cardAtual.status)}
              pulsar={sessao?.perfil === 'ADMIN' || sessao?.perfil === responsavelAtualMecanilog(cardAtual)} />
          )}

          <Campo rotulo="Criado por">{cardAtual.criadoPorNome || cardAtual.criadoPor} em {formatarTimestamp(cardAtual.criadoEm)}</Campo>

          {cardAtual.tipo === 'COMUM_LOG' ? (
            <>
              <Campo rotulo="Motorista">{cardAtual.nomeMotorista || 'Não informado'}</Campo>
              <Campo rotulo="ID informado">{cardAtual.idInformado || 'Não informado'}</Campo>
              <Campo rotulo="Peça">{cardAtual.peca || 'Não informado'}</Campo>
              <Campo rotulo="Link da corrida">
                {cardAtual.linkCorrida
                  ? <a href={cardAtual.linkCorrida} target="_blank" rel="noreferrer" className="text-primary font-semibold hover:opacity-70 break-all">{cardAtual.linkCorrida}</a>
                  : 'Não informado'}
              </Campo>
              <Campo rotulo="Observação">
                <span className="whitespace-pre-wrap">{cardAtual.observacao || 'Não informado'}</span>
              </Campo>
            </>
          ) : (
            <>
              <div className="py-2.5 border-b border-border">
                <div className="text-[10px] font-bold uppercase tracking-wider text-text-faint mb-2">Chegadas registradas</div>
                {volumesPorId.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mb-3">
                    {volumesPorId.map((v) => (
                      <span key={v.id} className="text-[11.5px] font-bold px-2.5 py-1 rounded-full bg-primary-tint text-primary">
                        {v.id}{v.peca ? ` · ${v.peca}` : ''}: {v.qtd} vol.
                      </span>
                    ))}
                  </div>
                )}
                {carregandoChegadas ? (
                  <p className="text-[12.5px] text-text-muted">Carregando chegadas...</p>
                ) : !chegadas.length ? (
                  <p className="text-[12.5px] text-text-muted">Nenhuma chegada registrada ainda.</p>
                ) : (
                  <div className="flex flex-col gap-2">
                    {chegadas.map((cheg) => (
                      cardAtual.status === 'AGUARDANDO_ESTOQUE'
                        ? <ChegadaConferir key={cheg.chegadaId} chegada={cheg} pedido={cardAtual.pedido} onConfirmada={carregarChegadas}
                            podeEditar={souLogisticaOuAdmin && (cheg.registradoPor === sessao?.usuario_id || sessao?.perfil === 'ADMIN')} />
                        : <ChegadaItem key={cheg.chegadaId} chegada={cheg} />
                    ))}
                  </div>
                )}
              </div>

              {/* Legado: card aberto antes da 1ª chegada nascer junto da criação
                  (ver ModalNovoMecanilog) — registro novo nunca passa por aqui. */}
              {cardAtual.status === 'EM_RECEBIMENTO' && (
                <div className="mt-4">
                  <FormNovaChegada mecanilogId={cardAtual.mecanilogId}
                    onRegistrada={() => { carregarChegadas(); onAtualizado(); }} />
                  <button onClick={indicarEstoque} disabled={indicando || !chegadas.length}
                    title={!chegadas.length ? 'Registre ao menos uma chegada antes de indicar pro estoque' : undefined}
                    className="mt-4 flex items-center gap-2 h-11 px-4 rounded-[10px] bg-primary text-white text-[13.5px] font-bold hover:opacity-90 transition-opacity disabled:opacity-50">
                    <PackageCheck className="w-[16px] h-[16px]" /> {indicando ? 'Enviando...' : 'Indicar Estoque'}
                  </button>
                  {!chegadas.length && (
                    <p className="text-[11.5px] text-text-faint mt-1.5">
                      Precisa de pelo menos uma chegada registrada pra liberar esse botão.
                    </p>
                  )}
                </div>
              )}

              {cardAtual.status === 'AGUARDANDO_ESTOQUE' && (
                <div className="mt-4">
                  <p className="text-[12.5px] text-text-muted mb-3">
                    Arraste o card de cada motorista (acima) pra confirmar o recebimento conforme for entregando.
                    Motorista cancelou? Dá pra editar o nome/link antes de confirmar essa chegada.
                  </p>

                  <div className="p-3.5 rounded-xl border border-dashed border-border">
                    <h4 className="text-[12.5px] font-bold mb-2.5">Conferir volumes e indicar Logística</h4>
                    <button onClick={conferirVolumes} disabled={conferindoVolumes || !!cardAtual.volumesConferidosEm || !todasChegadasConferidas}
                      title={!todasChegadasConferidas ? 'Confirme o recebimento de cada motorista antes de liberar esse botão' : undefined}
                      className="flex items-center gap-2 h-11 px-4 rounded-[10px] bg-primary text-white text-[13.5px] font-bold hover:opacity-90 transition-opacity disabled:opacity-50">
                      <CheckCircle2 className="w-[16px] h-[16px]" />
                      {conferindoVolumes ? 'Conferindo...' : cardAtual.volumesConferidosEm ? 'Volumes conferidos' : 'Conferir volumes'}
                    </button>
                    {!todasChegadasConferidas && (
                      <p className="text-[11.5px] text-text-faint mt-1.5">
                        {chegadas.filter((c) => c.conferidoEm).length} de {chegadas.length} motorista(s) confirmado(s).
                      </p>
                    )}
                    {cardAtual.volumesConferidosEm && (
                      <p className="flex items-center gap-1.5 text-[11.5px] font-semibold text-success mt-2">
                        <CheckCircle2 className="w-3.5 h-3.5 flex-shrink-0" />
                        Volumes conferidos em {formatarTimestamp(cardAtual.volumesConferidosEm)}
                      </p>
                    )}

                    <button onClick={confirmarRecebido} disabled={recebendo || !cardAtual.volumesConferidosEm}
                      title={!cardAtual.volumesConferidosEm ? 'Confira os volumes antes de liberar esse botão' : undefined}
                      className="mt-3 flex items-center gap-2 h-11 px-4 rounded-[10px] bg-success text-white text-[13.5px] font-bold hover:opacity-90 transition-opacity disabled:opacity-50">
                      <Send className="w-[16px] h-[16px]" /> {recebendo ? 'Enviando...' : 'Indicar pra Logística que está conferido'}
                    </button>
                  </div>
                </div>
              )}

              {cardAtual.status === 'PRONTO_EMBALAGEM' && (
                <div className="mt-4">
                  <p className="flex items-center gap-1.5 text-[12.5px] font-semibold text-success mb-3">
                    <CheckCircle2 className="w-3.5 h-3.5 flex-shrink-0" />
                    Conferido pelo estoque em {formatarTimestamp(cardAtual.recebidoEm)}
                  </p>

                  {chegadas.some((c) => c.nfAnexoUrl) && (
                    <div className="mb-4">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-text-faint mb-1.5">NFs das chegadas</div>
                      <div className="flex flex-wrap gap-3">
                        {chegadas.filter((c) => c.nfAnexoUrl).map((c) => (
                          <a key={c.chegadaId} href={c.nfAnexoUrl} target="_blank" rel="noreferrer"
                            className="text-[12.5px] font-semibold text-primary hover:opacity-70">
                            NF · {c.nomeMotorista || c.chegadaId}
                          </a>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="p-3.5 rounded-xl border border-dashed border-border">
                    <h4 className="text-[12.5px] font-bold mb-2.5">Imprimir etiqueta Loggi</h4>
                    <label className="block text-[12px] font-semibold mb-1">Código Loggi</label>
                    <input value={codigoLoggi} onChange={(e) => setCodigoLoggi(e.target.value)}
                      className="w-full h-10 px-3 mb-3 rounded-lg border border-border bg-surface text-[13px]" />
                    <label className="block text-[12px] font-semibold mb-1">Texto de volumes</label>
                    <input value={qtdVolumesTexto} onChange={(e) => setQtdVolumesTexto(e.target.value)}
                      placeholder="Ex.: 1/1, ou &quot;1/2 2/2&quot; se forem 2 volumes"
                      className="w-full h-10 px-3 mb-1.5 rounded-lg border border-border bg-surface text-[13px]" />
                    <p className="text-[11px] text-text-faint mb-3">
                      "1/1" se for só 1 volume, ou "1/2 2/2" separado por espaço se forem 2 (um token por volume).
                    </p>
                    {impressaoOk && (
                      <p className="flex items-center gap-1.5 text-[12px] font-semibold text-success mb-3">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Etiqueta enviada pra impressão — pode reimprimir se precisar.
                      </p>
                    )}
                    <button onClick={imprimirEtiqueta} disabled={imprimindo}
                      className="flex items-center gap-2 h-11 px-4 rounded-[10px] bg-primary text-white text-[13.5px] font-bold hover:opacity-90 transition-opacity disabled:opacity-60">
                      <Printer className="w-[16px] h-[16px]" /> {imprimindo ? 'Enviando...' : cardAtual.etiquetaImpressaEm ? 'Reimprimir etiqueta' : 'Imprimir etiqueta'}
                    </button>

                    <div className="mt-4 pt-4 border-t border-border">
                      <p className="text-[11.5px] text-text-faint mb-2">
                        Depois que o pedido estiver separado/embalado com a etiqueta, libera pro acionamento — a Logística aciona a rota normal a partir daí.
                      </p>
                      <button onClick={liberarAcionamento} disabled={liberando || !cardAtual.etiquetaImpressaEm}
                        title={!cardAtual.etiquetaImpressaEm ? 'Imprima a etiqueta antes de liberar pro acionamento' : undefined}
                        className="flex items-center gap-2 h-11 px-4 rounded-[10px] bg-success text-white text-[13.5px] font-bold hover:opacity-90 transition-opacity disabled:opacity-50">
                        <Send className="w-[16px] h-[16px]" /> {liberando ? 'Liberando...' : 'Liberar pra acionamento'}
                      </button>
                      {!cardAtual.etiquetaImpressaEm && (
                        <p className="text-[11.5px] text-text-faint mt-1.5">Imprima a etiqueta pelo menos uma vez antes de liberar esse botão.</p>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {cardAtual.status === 'LIBERADO_ACIONAMENTO' && (
                <div className="mt-4">
                  <p className="flex items-center gap-1.5 text-[12.5px] font-semibold text-success mb-3">
                    <CheckCircle2 className="w-3.5 h-3.5 flex-shrink-0" />
                    Liberado pelo estoque em {formatarTimestamp(cardAtual.liberadoAcionamentoEm)}
                    {cardAtual.liberadoAcionamentoPorNome ? ` por ${cardAtual.liberadoAcionamentoPorNome}` : ''}
                  </p>
                  <div className="p-3.5 rounded-xl border border-dashed border-border">
                    <h4 className="text-[12.5px] font-bold mb-2.5">Confirmar acionamento</h4>
                    <p className="text-[12px] text-text-muted mb-3">
                      Depois de acionar o pedido no fluxo normal de rota, confirma aqui pra avisar o Estoque que já pode separar pro despacho.
                    </p>
                    <button onClick={marcarProntoEnvio} disabled={marcandoPronto}
                      className="flex items-center gap-2 h-11 px-4 rounded-[10px] bg-success text-white text-[13.5px] font-bold hover:opacity-90 transition-opacity disabled:opacity-60">
                      <Send className="w-[16px] h-[16px]" /> {marcandoPronto ? 'Enviando...' : 'Confirmar que acionei'}
                    </button>
                  </div>
                </div>
              )}

              {cardAtual.status === 'PRONTO_ENVIO' && (
                <div className="mt-4">
                  <Campo rotulo="Código Loggi">{cardAtual.etiquetaLoggiCodigo || 'Não informado'}</Campo>
                  <Campo rotulo="Volumes">{cardAtual.qtdVolumesTexto || 'Não informado'}</Campo>
                  <Campo rotulo="Etiqueta impressa em">{formatarTimestamp(cardAtual.etiquetaImpressaEm) || '—'}</Campo>
                  <Campo rotulo="Acionado em">{formatarTimestamp(cardAtual.prontoEnvioEm) || '—'}</Campo>
                  <button onClick={despachar} disabled={despachando}
                    className="mt-3 flex items-center gap-2 h-11 px-4 rounded-[10px] bg-success text-white text-[13.5px] font-bold hover:opacity-90 transition-opacity disabled:opacity-60">
                    <PackageCheck className="w-[16px] h-[16px]" /> {despachando ? 'Despachando...' : 'Despachar'}
                  </button>
                </div>
              )}

              {cardAtual.status === 'DESPACHADO' && (
                <div className="mt-4">
                  <Campo rotulo="Código Loggi">{cardAtual.etiquetaLoggiCodigo || 'Não informado'}</Campo>
                  <Campo rotulo="Volumes">{cardAtual.qtdVolumesTexto || 'Não informado'}</Campo>
                  <Campo rotulo="Acionado em">{formatarTimestamp(cardAtual.prontoEnvioEm) || '—'}</Campo>
                  <Campo rotulo="Despachado em">{formatarTimestamp(cardAtual.despachadoEm) || '—'}</Campo>
                  <Campo rotulo="Despachado por">{cardAtual.despachadoPorNome || '—'}</Campo>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {editando && (
        <ModalNovoMecanilog card={cardAtual} onFechar={() => setEditando(false)}
          onSalvo={() => { setEditando(false); recarregarCard(); }} />
      )}

      {confirmandoExclusao && (
        <ModalExcluirMecanilog card={cardAtual} qtdChegadas={chegadas.length}
          onFechar={() => setConfirmandoExclusao(false)}
          onExcluido={() => { setConfirmandoExclusao(false); onAtualizado(); fechar(); }} />
      )}
    </>
  );
}
