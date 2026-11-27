import {
  AlertTriangle, ArrowDown, ArrowRightLeft, ArrowUp, ArrowUpDown, CheckCircle2, ChevronDown, Clock, Copy, Filter, Maximize2,
  Minimize2, PackageCheck, Plus, Printer, RotateCcw, Search, Trash2, Truck, X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type ReactNode } from 'react';
import { Api } from '../api';
import { useAuth } from '../auth/AuthContext';
import { CardQuarentena, CardQuarentenaFornecedor, ClienteBusca, EventoQuarentena, ItemConferencia, LembreteAbertoResumo } from '../types';
import { formatarDataCurta as formatarData } from '../utils/datas';
import { cardEhMeu, carregarVistos, marcarVisto, temAtualizacaoNova, type MapaVistos } from '../utils/quarentenaVistos';
import { DatePicker } from './DatePicker';
import { Header } from './Header';
import { ModalGenerico } from './ModalGenerico';
import { ModalNovoCardFornecedor, PainelQuarentenaFornecedor } from './QuarentenaFornecedor';
import { ModalRotaAvulsaLalamove } from './ModalRotaAvulsaLalamove';

/** Só os campos que o acionamento agrupado de fato lê (ver ModalRotaAvulsaLalamove com `lembrete`). */
interface ParaAcionarGrupo { lembreteId: string; itemId: string; praca: string; tipoRota: string; clienteNome: string; endereco: string }

const COLUNAS_PADRAO = [
  { status: 'NOVO', titulo: 'Novos' },
  { status: 'EM_TRATATIVA', titulo: 'Em tratativa' },
  { status: 'TIME_OUT', titulo: 'Time-out' },
  { status: 'FINALIZADO', titulo: 'Finalizado' },
] as const;

/**
 * Entre Time-out e Finalizado: card cai aqui quando a CX clica "Cliente
 * Comunicado" (ver comunicarClienteQuarentena em service.ts), esperando o
 * Admin cancelar a devolução no pedido antes de fechar de vez
 * (cancelarDevolucaoComunicada). Só pra quem é Admin — ver `colunas` dentro
 * de TabQuarentena, que insere essa coluna na posição certa só nesse caso.
 */
const COLUNA_COMUNICADO = { status: 'COMUNICADO', titulo: 'Comunicado' } as const;

/**
 * Cor de cada etapa, num lugar só: a bolinha do título da coluna e a faixa
 * lateral do card saem daqui. Estavam separados, e bastava alguém mexer num
 * pra o card ficar de uma cor e a coluna dele de outra.
 *
 * Design "Kanban refinado": contorno neutro (border-border) em repouso, faixa
 * de 2px na esquerda na cor cheia — sem o contorno de 4 lados na cor do
 * status o tempo todo (isso ficava pesado com muito card na coluna). No
 * hover, os 4 lados assumem a cor cheia do status, como sinal de foco.
 */
const ESTILO_STATUS: Record<string, { ponto: string; borda: string }> = {
  NOVO: { ponto: 'bg-danger', borda: 'border-l-danger hover:border-danger' },
  EM_TRATATIVA: { ponto: 'bg-warning', borda: 'border-l-warning hover:border-warning' },
  TIME_OUT: { ponto: 'bg-primary', borda: 'border-l-primary hover:border-primary' },
  // Reaproveita o token "lalamove" (laranja) só pela cor — essa coluna não
  // tem nada a ver com Lalamove, mas a Quarentena não usa esse tom em
  // nenhum outro lugar e não valia criar um token novo só pra isso.
  COMUNICADO: { ponto: 'bg-lalamove', borda: 'border-l-lalamove hover:border-lalamove' },
  FINALIZADO: { ponto: 'bg-success', borda: 'border-l-success hover:border-success' },
};

// Ponto + texto na cor cheia, sem pílula de fundo — mesmo espírito do
// ESTILO_STATUS acima, aplicado à severidade do card (tempo parado no status).
const SEVERIDADE_COR: Record<string, { texto: string; ponto: string }> = {
  OK: { texto: 'text-success', ponto: 'bg-success' },
  ATENCAO: { texto: 'text-warning', ponto: 'bg-warning' },
  PRIORIDADE: { texto: 'text-danger', ponto: 'bg-danger' },
};
const SEVERIDADE_TEXTO: Record<string, string> = {
  OK: 'OK', ATENCAO: 'Atenção', PRIORIDADE: 'Prioridade',
};

const OUTRO_MOTIVO = 'Outro (especifique)';

// Código curto pra escrever na peça física junto do ticket (ex: "QRT000042 · DNR"),
// pra dar pra reconhecer o tipo de quarentena sem abrir o sistema. Cobre os motivos
// fixos dos dois formulários (ModalEnviarQuarentena e ModalAvulso); motivo digitado
// livre (opção "Outro") cai no fallback "OUT".
const CODIGO_MOTIVO: Record<string, string> = {
  'Mais de 2 tentativas de coleta': 'MTC',
  'Endereço não localizado': 'ENL',
  'Item sem solicitação de devolução': 'SSD',
  'Item sem histórico de compra': 'SHC',
  'Devolvido com Solicitação Negada': 'DSN',
  'Fora da politica -Sem Embalagem ou Danificada': 'FPE',
  'Fora da politica - Marcas de uso/aplicação': 'FPU',
  'Enviado outro Item': 'EOI',
};

/** Só pro card avulso (ModalAvulso) — identificado no recebimento, quando o
 * que chega de volta não é o item que deveria ter sido coletado. */
const MOTIVO_ENVIADO_OUTRO_ITEM = 'Enviado outro Item';

function codigoMotivo(motivo: string): string {
  return CODIGO_MOTIVO[motivo] || 'OUT';
}

// Opções do filtro por motivo (botão no cabeçalho de cada coluna, ver
// botaoFiltro) — só os motivos pré-definidos dos 2 formulários de abertura
// (mesma lista de CODIGO_MOTIVO) mais "Outro", nunca uma lista tirada dos
// cards carregados: motivo digitado livre varia de card pra card (é texto
// solto, não um dos fixos) e viraria uma lista enorme e inconsistente.
export const MOTIVOS_FILTRO = [...Object.keys(CODIGO_MOTIVO), OUTRO_MOTIVO];

/** "Outro" no filtro = qualquer motivo que NÃO é um dos fixos — motivo digitado livre nunca bate literal com "Outro (especifique)" (ver motivoFinal em ModalAvulso/ModalEnviarQuarentena). */
export function cardTemMotivo(card: CardQuarentena, filtro: string): boolean {
  if (!filtro) return true;
  if (filtro === OUTRO_MOTIVO) return !(card.motivoPrincipal in CODIGO_MOTIVO);
  return card.motivoPrincipal === filtro;
}

const MOTIVO_LIMITE_TENTATIVAS = 'Mais de 2 tentativas de coleta';

/**
 * Mensagem fixa de encerramento por falta de retorno (card em Time-out),
 * pra CX copiar e mandar pro cliente antes de clicar "Cliente Comunicado".
 * Texto e cláusulas vêm de decisão do negócio — não é pra editar aqui.
 *
 * "Mais de 2 tentativas de coleta" tem uma variante própria: não é devolução
 * indevida (item nunca chegou a ser recebido, então a cláusula da Política de
 * Devolução sobre item em posse da Mecanizou não se aplica) — é a coleta que
 * não aconteceu depois de repetidas tentativas, então a solicitação é negada
 * por limite de tentativas, sem citar a política.
 */
function gerarMensagemEncerramento(card: CardQuarentena): string {
  const idLinha = card.itemId ? ` - ${card.itemId}` : '';

  if (card.motivoPrincipal === MOTIVO_LIMITE_TENTATIVAS) {
    return `Encerramento da tratativa - Limite de Tentativas de Coleta${idLinha}

Olá! Realizamos mais de duas tentativas de coleta do item para viabilizar a devolução, porém não foi possível concluir a retirada nas datas e condições combinadas.

Após o primeiro contato, foi concedido o prazo de 15 dias para nova manifestação ou reagendamento, porém não recebemos retorno dentro desse período.

Dessa forma, informamos que, devido ao limite de tentativas de coleta, não seguiremos mais com a devolução do item e a solicitação será negada em nosso sistema.

Atenciosamente,
Equipe Mecanizou`;
  }

  return `Encerramento da tratativa - Devolução Indevida${idLinha}

Olá! Identificamos o recebimento de um item sem uma devolução válida registrada junto à Mecanizou e, por esse motivo, realizamos um contato para orientação sobre a situação da peça.

Após o primeiro contato, foi concedido o prazo de 15 dias para manifestação, porém não recebemos retorno dentro desse período.

Dessa forma, informamos que a tratativa está sendo encerrada por ausência de retorno dentro do prazo concedido.

Essa decisão está amparada pela nossa Política de Devolução, cláusula 2.5 nossa Política de Devolução, Devolução Indevida, que estabelece que a Mecanizou se reserva o direito de descartar o produto ou recusar a devolução, sem direito a ressarcimento, nos casos previstos na política, incluindo inconformidades, divergências ou ofensas aos termos da Política de Devolução (cláusula 2.5.5).

Com o encerramento da tratativa, a Mecanizou dará ao item a destinação aplicável, conforme sua condição e os termos da Política de Devolução.

Atenciosamente,
Equipe Mecanizou`;
}

// Faixa dos acentos combinantes (U+0300-U+036F) montada por codigo em vez de
// caractere literal — mesma razao de server/regras.ts: escrito direto no
// arquivo, o range vira um punhado de caractere invisivel que qualquer
// ferramenta que reencode o arquivo corrompe sem ninguem perceber.
const DIACRITICOS = new RegExp(
  `[${String.fromCharCode(0x0300)}-${String.fromCharCode(0x036f)}]`, 'g');

/**
 * Busca por ID do item, nome do cliente, número do pedido ou código do card
 * (QRT000012).
 *
 * Compara sem acento e sem caixa porque o nome do cliente vem digitado pela
 * operação e a mesma oficina aparece como "Mecânica", "MECANICA" e "mecanica"
 * — buscar literal não acharia nenhuma das outras duas.
 *
 * Cada palavra digitada precisa aparecer em ALGUM dos campos (não no mesmo).
 * É o que faz "vialli 576" achar o card do BOSCH SERVICE VIALLI com item
 * 576333 sem a pessoa precisar lembrar o ID inteiro.
 */
export function filtrarCards(cards: CardQuarentena[], busca: string): CardQuarentena[] {
  const termos = paraBusca(busca).split(' ').filter(Boolean);
  if (!termos.length) return cards;
  return cards.filter((c) => {
    const campos = paraBusca(`${c.quarentenaId} ${c.itemId} ${c.clienteNome} ${c.numeroPedido}`);
    return termos.every((t) => campos.includes(t));
  });
}

function paraBusca(s: string): string {
  return String(s || '')
    .normalize('NFD').replace(DIACRITICOS, '')
    .toLowerCase().trim().replace(/\s+/g, ' ');
}

export type OrdemColuna = 'padrao' | 'recentes' | 'antigos';

/**
 * "recentes"/"antigos" comparam dataReferencia — já é a data certa pra cada
 * status (aberto_em/aceito_em/timeout_em/finalizado_em, ver getQuarentenas em
 * service.ts), então a mesma regra serve pra "recém-abertos" (Novo) e pra
 * "mais/menos tempo em tratativa" (Em tratativa), só invertendo o sentido —
 * não precisa de um critério diferente por coluna. "padrao" mantém o
 * comportamento de sempre: Em tratativa por atividade recente (atualizadoEm,
 * pra bater com a notificação de card atualizado), as outras colunas na
 * ordem que vieram da planilha.
 */
export function ordenarColuna(
  cards: CardQuarentena[], ordem: OrdemColuna, status: string,
): CardQuarentena[] {
  if (ordem === 'recentes') return [...cards].sort((a, b) => (a.dataReferencia < b.dataReferencia ? 1 : -1));
  if (ordem === 'antigos') return [...cards].sort((a, b) => (a.dataReferencia > b.dataReferencia ? 1 : -1));
  if (status === 'EM_TRATATIVA') return [...cards].sort((a, b) => (a.atualizadoEm < b.atualizadoEm ? 1 : -1));
  return cards;
}

// Botão de ordenar coluna cicla nessa ordem a cada clique; o rótulo do
// tooltip já avisa qual vai ser o próximo estado.
const CICLO_ORDEM: Record<OrdemColuna, OrdemColuna> = {
  padrao: 'recentes', recentes: 'antigos', antigos: 'padrao',
};
const ORDEM_ROTULO: Record<OrdemColuna, string> = {
  padrao: 'Ordem padrão — clique pra recém-abertos primeiro',
  recentes: 'Recém-abertos primeiro (menos tempo no status) — clique pra mais antigos',
  antigos: 'Mais antigos primeiro (mais tempo no status) — clique pra voltar ao padrão',
};

export function TabQuarentena() {
  const { sessao, permissoes } = useAuth();
  // Fluxo de Fornecedor é uma aba separada, só pra quem tem a permissão
  // dedicada (Admin, ver schema.ts) — CX nem vê o botão de trocar.
  const podeVerFornecedor = permissoes.includes('quarentena_fornecedor');
  const ehAdmin = permissoes.includes('admin');
  // Coluna COMUNICADO só existe pro Admin — pra CX nem aparece a opção de
  // filtrar/ver esses cards, já que a ação de lá (cancelar a devolução no
  // pedido) também é restrita a admin no backend.
  const colunas = useMemo(
    () => ehAdmin ? [...COLUNAS_PADRAO.slice(0, 3), COLUNA_COMUNICADO, COLUNAS_PADRAO[3]] : COLUNAS_PADRAO,
    [ehAdmin],
  );
  const [visao, setVisao] = useState<'CLIENTES' | 'FORNECEDOR'>('CLIENTES');
  const [cards, setCards] = useState<CardQuarentena[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');
  // Aviso informativo (não erro) — ex: envio pro estoque genérico falhou, mas
  // o lançamento local existe e o card já fechou; nada "vermelho de falha
  // total" aqui, por isso não reaproveita o estado `erro` acima.
  const [aviso, setAviso] = useState('');
  const [selecionado, setSelecionado] = useState<CardQuarentena | null>(null);
  const [abrindoAvulso, setAbrindoAvulso] = useState(false);
  const [busca, setBusca] = useState('');
  const [cardsFornecedor, setCardsFornecedor] = useState<CardQuarentenaFornecedor[]>([]);
  const [carregandoFornecedor, setCarregandoFornecedor] = useState(true);
  const [erroFornecedor, setErroFornecedor] = useState('');
  const [abrindoFornecedor, setAbrindoFornecedor] = useState(false);
  const [vistos, setVistos] = useState<MapaVistos>(() => carregarVistos());

  // Abrir o card conta como "visto" — é o que apaga o sinalizador de
  // atualização nova. Um efeito em vez de espalhar isso em cada onClick que
  // chama setSelecionado (card cheio, minimizado, e o atalho de "soltar em
  // Finalizado" que abre o card sozinho pra escolher resolver/reacionar).
  useEffect(() => {
    if (!selecionado) return;
    setVistos((atual) => marcarVisto(atual, selecionado));
  }, [selecionado]);
  // Pop-up tipo notificação do Windows, no canto inferior direito. Some
  // sozinho depois de 5s (fade) ou no X; reaparece ao reabrir a aba (o
  // componente remonta do zero) enquanto ainda houver card "Novo" parado 3+
  // dias — não precisa localStorage pra isso. avisoSaindo só controla a
  // transição visual; avisoFechado tira do DOM depois que ela termina.
  const [avisoFechado, setAvisoFechado] = useState(false);
  const [avisoSaindo, setAvisoSaindo] = useState(false);
  const [avisoPronto, setAvisoPronto] = useState(false);
  const rafRef = useRef(0);

  // A partir de xl (1280px, mesmo ponto de corte do "xl:grid-cols-4" que já
  // existia) as 4 colunas ficam lado a lado — só aí faz sentido travar os
  // cards numa grade rígida (linha N com a mesma altura nas 4 colunas).
  // Abaixo disso continua empilhando cada coluna do jeito simples de sempre:
  // sincronizar linha entre grupos de status que nem ficam lado a lado não
  // ajuda em nada.
  const [gradeAlinhada, setGradeAlinhada] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(min-width: 1280px)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1280px)');
    const atualizar = () => setGradeAlinhada(mq.matches);
    atualizar();
    mq.addEventListener('change', atualizar);
    return () => mq.removeEventListener('change', atualizar);
  }, []);

  // Celular (< 768px): em vez das 4–5 colunas empilhadas, uma coluna por vez,
  // escolhida por abas de status no topo (versão A do canvas mobile).
  const [ehMobile, setEhMobile] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)');
    const atualizar = () => setEhMobile(mq.matches);
    atualizar();
    mq.addEventListener('change', atualizar);
    return () => mq.removeEventListener('change', atualizar);
  }, []);
  const [colunaMobile, setColunaMobile] = useState<string>('NOVO');

  // Arrastar card entre colunas. Só existe UM movimento que o sistema consegue
  // executar sozinho: NOVO -> EM_TRATATIVA, que é exatamente "aceitar o
  // chamado" e não pede nenhuma informação extra. Finalizar precisa saber se
  // foi RESOLVIDO ou REACIONAR e um texto, então soltar em "Finalizado" abre o
  // card em vez de adivinhar. Voltar card pra trás não existe no backend — o
  // histórico de quem aceitou e quando não deve ser reescrito por um arrasto.
  const [arrastando, setArrastando] = useState<CardQuarentena | null>(null);
  const [colunaAlvo, setColunaAlvo] = useState<string | null>(null);
  const [movendo, setMovendo] = useState(false);
  // Card que acabou de confirmar o movimento (arrastar e soltar) — dispara a
  // animação "card-movido" (ver index.css) uma vez só; onAnimationEnd no
  // card limpa isso sozinho, sem precisar de outro timer aqui.
  const [cardRecemMovido, setCardRecemMovido] = useState<string | null>(null);

  // Cada coluna pode ser minimizada (só nome + motivo + código) — útil numa
  // coluna com muito card, sem precisar rolar tanto pra ver o resto da tela.
  const [colunasMinimizadas, setColunasMinimizadas] = useState<Set<string>>(new Set());
  const alternarMinimizar = (status: string) => {
    setColunasMinimizadas((prev) => {
      const novo = new Set(prev);
      if (novo.has(status)) novo.delete(status); else novo.add(status);
      return novo;
    });
  };

  // Ordenação por coluna, independente pra cada uma — ver ordenarColuna acima.
  const [ordemColunas, setOrdemColunas] = useState<Record<string, OrdemColuna>>({});
  const ordemDe = (status: string) => ordemColunas[status] || 'padrao';
  const alternarOrdem = (status: string) => {
    setOrdemColunas((prev) => ({ ...prev, [status]: CICLO_ORDEM[ordemDe(status)] }));
  };
  const botaoOrdenar = (status: string) => {
    const ordem = ordemDe(status);
    return (
      <button onClick={() => alternarOrdem(status)} title={ORDEM_ROTULO[ordem]}
        aria-label={`Ordenar coluna: ${ORDEM_ROTULO[ordem]}`}
        className={`ml-auto -m-1.5 w-8 h-8 flex items-center justify-center rounded-lg transition-colors ${
          ordem === 'padrao' ? 'text-text-faint hover:text-text hover:bg-surface-alt'
            : 'text-primary bg-primary-tint hover:opacity-80'
        }`}>
        {ordem === 'recentes' ? <ArrowDown className="w-3.5 h-3.5" />
          : ordem === 'antigos' ? <ArrowUp className="w-3.5 h-3.5" />
            : <ArrowUpDown className="w-3.5 h-3.5" />}
      </button>
    );
  };

  // Filtro por motivo, também independente por coluna (mesmo espírito do
  // ordenar acima) — um botão no cabeçalho que abre a lista fixa de motivos
  // pré-definidos (MOTIVOS_FILTRO) só pra aquela coluna.
  const [filtroMotivoColunas, setFiltroMotivoColunas] = useState<Record<string, string>>({});
  const [colunaFiltroAberta, setColunaFiltroAberta] = useState<string | null>(null);
  const escolherFiltroMotivo = (status: string, motivo: string) => {
    setFiltroMotivoColunas((prev) => ({ ...prev, [status]: motivo }));
    setColunaFiltroAberta(null);
  };
  const botaoFiltro = (status: string) => {
    const filtro = filtroMotivoColunas[status] || '';
    const aberto = colunaFiltroAberta === status;
    return (
      <div className="relative">
        <button onClick={() => setColunaFiltroAberta(aberto ? null : status)}
          title={filtro ? `Filtrando por: ${filtro} — clique pra mudar` : 'Filtrar por motivo'}
          aria-label={filtro ? `Filtrando por motivo: ${filtro}` : 'Filtrar por motivo'}
          aria-expanded={aberto}
          className={`-m-1.5 w-8 h-8 flex items-center justify-center rounded-lg transition-colors ${
            filtro ? 'text-primary bg-primary-tint hover:opacity-80' : 'text-text-faint hover:text-text hover:bg-surface-alt'
          }`}>
          <Filter className="w-3.5 h-3.5" />
        </button>
        {aberto && (
          <>
            {/* Camada transparente só pra capturar o clique fora e fechar — sem
                escurecer a tela, diferente do fundo dos modais. */}
            <div className="fixed inset-0 z-40" onClick={() => setColunaFiltroAberta(null)} />
            <div className="absolute z-50 right-0 mt-1 w-60 rounded-lg border border-border bg-surface shadow-lg py-1 max-h-72 overflow-y-auto">
              <button onClick={() => escolherFiltroMotivo(status, '')}
                className={`w-full text-left px-3 py-2 text-[12.5px] hover:bg-surface-alt transition-colors ${!filtro ? 'font-bold text-primary' : ''}`}>
                Todos os motivos
              </button>
              {MOTIVOS_FILTRO.map((m) => (
                <button key={m} onClick={() => escolherFiltroMotivo(status, m)}
                  className={`w-full text-left px-3 py-2 text-[12.5px] hover:bg-surface-alt transition-colors ${filtro === m ? 'font-bold text-primary' : ''}`}>
                  {m}
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    );
  };

  const destinoValido = (card: CardQuarentena | null, destino: string) =>
    Boolean(card) && card!.status === 'NOVO' && destino === 'EM_TRATATIVA';

  const soltarNaColuna = (destino: string) => {
    const card = arrastando;
    setArrastando(null);
    setColunaAlvo(null);
    if (!card || card.status === destino) return;

    // setTimeout(0): adia qualquer mutação que tire o card arrastado do
    // lugar (trocar de coluna, abrir o drawer) pro próximo tick. Fazer isso
    // ainda dentro do handler de "drop" removia/reposicionava o elemento de
    // origem no DOM antes do navegador despachar o "dragend" nativo nele —
    // sem esse evento o gesto de arrasto nunca fecha de verdade: o cursor
    // fica preso no ícone de mão e a tela "trava" até um F5. Adiar pro
    // próximo tick dá tempo do navegador fechar o ciclo drop→dragend antes
    // da gente mexer no DOM.
    setTimeout(() => {
      if (card.status === 'EM_TRATATIVA' && destino === 'FINALIZADO') {
        setSelecionado(card); // a pessoa escolhe resolver ou reacionar lá dentro
        return;
      }
      if (!destinoValido(card, destino)) {
        setErro(`Não dá pra mover ${card.quarentenaId} de ${card.status} para ${destino} arrastando.`);
        return;
      }

      // Move na tela na hora e confirma com o servidor depois: aceitar um
      // card é rápido, mas o Sheets leva ~1s e sem isso o card "volta" pro
      // lugar antes de ir pro destino, que parece que o arrasto não pegou.
      const antes = cards;
      setCards((atuais) => atuais.map((c) =>
        c.quarentenaId === card.quarentenaId ? { ...c, status: 'EM_TRATATIVA' as const } : c));
      setCardRecemMovido(card.quarentenaId);
      setMovendo(true);
      setErro('');
      (async () => {
        try {
          await Api.aceitarCardQuarentena(card.quarentenaId);
          await carregar();
        } catch (err: any) {
          setCards(antes);
          setErro(err?.message || 'Não foi possível aceitar o chamado.');
        } finally {
          setMovendo(false);
        }
      })();
    }, 0);
  };

  // Header/card/placeholder de uma coluna respondem ao arrasto igual — sem
  // isso repetido em cada elemento, um drop bem em cima de um card (em vez de
  // no vão entre cards) não teria pra onde borbulhar o evento, já que no
  // layout em grade rígida (abaixo) cada card é um item irmão do resto da
  // coluna, não mais filho de um wrapper único como no empilhamento simples.
  const dragProps = (status: string) => ({
    onDragOver: (e: DragEvent<HTMLDivElement>) => {
      // Sem o preventDefault o navegador recusa o drop e o cursor fica com o
      // ícone de "proibido" mesmo em coluna válida.
      if (!destinoValido(arrastando, status) && status !== 'FINALIZADO') return;
      e.preventDefault();
      setColunaAlvo(status);
    },
    onDragLeave: () => setColunaAlvo((atual) => (atual === status ? null : atual)),
    onDrop: (e: DragEvent<HTMLDivElement>) => { e.preventDefault(); soltarNaColuna(status); },
  });

  const renderCartao = (card: CardQuarentena, minimizada: boolean, style?: CSSProperties) => {
    const meu = cardEhMeu(card, sessao?.perfil || '');
    // Só em tratativa, só quando quem registrou foi o OUTRO perfil, e só se o
    // card ainda é meu — CX vê sinal quando o ADMIN mexeu num card que é
    // dela, ADMIN vê quando foi o CX. Um card que não é meu (achado só pela
    // busca — ver dadosColunas) não pisca "atualização nova": quem tem que
    // agir nele é o outro perfil, não eu.
    const temNova = meu && card.status === 'EM_TRATATIVA' && !!card.atualizadoPorPerfil
      && card.atualizadoPorPerfil !== sessao?.perfil && temAtualizacaoNova(card, vistos);
    const pontoNovo = temNova && (
      <span className="w-2 h-2 rounded-full bg-primary flex-shrink-0 animate-pulse"
        title={`Atualização nova do ${card.atualizadoPorPerfil === 'ADMIN' ? 'Admin' : 'CX'} — você ainda não viu`}
        aria-label="Atualização nova" />
    );
    // Só aparece quando o card não é meu — na prática, só depois de achado
    // pela busca (fora da busca, um card que não é meu nem chega a renderizar
    // — ver dadosColunas), pra deixar claro de quem é a vez de agir nele.
    const selDono = !meu && card.donoPerfil && (
      <span className="flex items-center gap-1 text-[10.5px] font-bold text-primary bg-primary-tint px-1.5 py-0.5 rounded-full flex-shrink-0"
        title={`Esse card foi enviado pro ${card.donoPerfil === 'ADMIN' ? 'Admin' : 'CX'} — só ele(a) pode agir agora`}>
        <ArrowRightLeft className="w-2.5 h-2.5" /> Com {card.donoPerfil === 'ADMIN' ? 'Admin' : 'CX'}
      </span>
    );
    // Card aberto pelo Admin já direto pro CX (ver ModalAvulso/criarCardQuarentena)
    // — cor diferente de propósito (danger, nenhum status usa isso em
    // EM_TRATATIVA) pra não se confundir com a cor normal da coluna.
    const selPrioridade = card.prioridade && (
      <span className="flex items-center gap-1 text-[10.5px] font-bold text-danger bg-danger-tint px-1.5 py-0.5 rounded-full flex-shrink-0"
        title="Card prioritário — aberto pelo Admin direto pro CX">
        <AlertTriangle className="w-2.5 h-2.5" /> Prioridade
      </span>
    );
    const bordaCard = card.prioridade ? 'border-l-danger hover:border-danger' : (ESTILO_STATUS[card.status]?.borda || '');
    return (
    <div key={card.quarentenaId} style={style} role="button" tabIndex={0}
      draggable={card.status !== 'FINALIZADO' && card.status !== 'TIME_OUT' && !movendo}
      onDragStart={() => setArrastando(card)}
      onDragEnd={() => { setArrastando(null); setColunaAlvo(null); }}
      onClick={() => setSelecionado(card)}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelecionado(card); } }}
      onAnimationEnd={() => setCardRecemMovido((atual) => (atual === card.quarentenaId ? null : atual))}
      {...dragProps(card.status)}
      className={`rounded-[14px] outline-none focus-visible:ring-2 focus-visible:ring-primary text-left transition-opacity duration-150 ${
        card.status !== 'FINALIZADO' && card.status !== 'TIME_OUT' ? 'cursor-grab active:cursor-grabbing' : ''
      } ${arrastando?.quarentenaId === card.quarentenaId ? 'opacity-40' : ''} ${
        cardRecemMovido === card.quarentenaId ? 'card-movido' : ''
      }`}>
      {minimizada ? (
        <div className={`h-full px-3 py-2 rounded-[14px] bg-surface border border-border border-l-2 flex items-center gap-2 transition-[border-color,box-shadow] hover:shadow-md ${bordaCard}`}>
          {pontoNovo}
          <span className="text-[12.5px] font-semibold truncate flex-1">
            {card.clienteNome || 'Sem cliente'} — {card.motivoPrincipal}
          </span>
          {selPrioridade}
          {selDono}
          <span className="text-[11px] font-semibold text-primary flex-shrink-0 whitespace-nowrap">
            {card.quarentenaId} · {codigoMotivo(card.motivoPrincipal)}
          </span>
        </div>
      ) : (
      <div className={`h-full p-[18px] rounded-[14px] bg-surface border border-border border-l-2 flex flex-col gap-3 transition-[border-color,box-shadow] hover:shadow-md ${bordaCard}`}>
        <div className="flex items-start justify-between gap-2.5">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              {pontoNovo}
              <span className="text-[14px] font-semibold truncate">{card.clienteNome || 'Sem cliente'}</span>
            </div>
            <div className="text-[11.5px] text-text-faint mt-0.5 truncate">{card.endereco}</div>
          </div>
          <div className="text-right flex-shrink-0">
            <div className="text-[11px] font-semibold text-primary whitespace-nowrap">
              {card.quarentenaId} · {codigoMotivo(card.motivoPrincipal)}
            </div>
            <div className="text-[11px] text-text-faint mt-0.5">{card.itemId || 'sem ID'}</div>
          </div>
        </div>
        {card.identificadoEm && (
          <div className="flex items-center gap-[5px] text-[11px] font-semibold text-warning">
            <Clock className="w-2.5 h-2.5 flex-shrink-0" />
            Parado desde {formatarData(card.identificadoEm)} · há {card.diasDesdeIdentificacao} dia{card.diasDesdeIdentificacao === 1 ? '' : 's'}
          </div>
        )}
        <div className="pt-2.5 border-t border-border">
          <div className="text-[12.5px] font-semibold">{card.motivoPrincipal}</div>
          <div className="text-[11.5px] text-text-muted mt-[3px] leading-[1.4] line-clamp-2">{card.primeiraObservacao}</div>
        </div>
        {/* mt-auto: a grade rígida pode esticar a linha do card (o vizinho de
            coluna nessa mesma linha é maior) — em vez de deixar a sobra virar
            espaço solto embaixo sem explicação, é o rodapé que desce até o
            fim da altura disponível, então a folga sempre fica no mesmo
            lugar (acima dele), nunca espalhada entre as seções. */}
        <div className="flex items-center justify-between mt-auto">
          {card.status !== 'FINALIZADO' ? (
            <span className={`flex items-center gap-1.5 text-[11px] font-semibold ${SEVERIDADE_COR[card.severidade || 'OK'].texto}`}>
              <span className={`w-[5px] h-[5px] rounded-full flex-shrink-0 ${SEVERIDADE_COR[card.severidade || 'OK'].ponto}`} />
              {card.status === 'EM_TRATATIVA' ? `Em tratativa desde ${formatarData(card.aceitoEm)}`
                : card.status === 'TIME_OUT' ? `Em time-out desde ${formatarData(card.timeoutEm)}`
                : card.status === 'COMUNICADO' ? `Comunicado em ${formatarData(card.comunicadoFinalEm)}`
                : `Aberto em ${formatarData(card.abertoEm)}`}
              {' · '}{card.diasNoStatusAtual} dia{card.diasNoStatusAtual === 1 ? '' : 's'} · {SEVERIDADE_TEXTO[card.severidade || 'OK']}
            </span>
          ) : (
            <span className="text-[11px] text-text-faint font-medium">
              Fechado em {formatarData(card.dataReferencia)}
            </span>
          )}
          {selPrioridade}
          {selDono}
          {card.resolucaoTipo === 'REACIONAR' && (
            <span className="flex items-center gap-1 text-[11px] font-semibold text-primary"><RotateCcw className="w-2.5 h-2.5" /> Reacionar</span>
          )}
          {card.resolucaoTipo === 'RESOLVIDO' && (
            <span className="flex items-center gap-1 text-[11px] font-semibold text-success"><CheckCircle2 className="w-2.5 h-2.5" /> Resolvido</span>
          )}
          {card.resolucaoTipo === 'ESTOQUE_GENERICO' && (
            <span className="flex items-center gap-1 text-[11px] font-semibold text-success"><PackageCheck className="w-2.5 h-2.5" /> Estoque genérico</span>
          )}
        </div>
      </div>
      )}
    </div>
    );
  };

  /**
   * Área de soltar que aparece durante o arrasto. Existe em 3 lugares (grade
   * alinhada, coluna minimizada e layout estreito) e o texto muda por status,
   * então mora aqui em vez de ser copiada em cada um.
   */
  const areaDeSolta = (status: string, style?: CSSProperties) => (
    arrastando && arrastando.status !== status
      && (destinoValido(arrastando, status) || status === 'FINALIZADO') ? (
      <div key={`solte-${status}`} style={style} {...dragProps(status)}
        className="area-de-solta px-3 py-6 rounded-2xl border-2 border-dashed border-primary/40 text-center text-[11.5px] font-semibold text-primary">
        {status === 'EM_TRATATIVA' ? 'Soltar aqui aceita o chamado' : 'Soltar aqui abre o card pra finalizar'}
      </div>
    ) : null
  );

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      const r: any = await Api.quarentena();
      setCards(r.data);
    } catch (err: any) {
      setErro(err?.message || 'Não foi possível carregar a quarentena.');
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => { carregar(); }, [carregar]);

  const carregarFornecedor = useCallback(async () => {
    setCarregandoFornecedor(true);
    try {
      const r: any = await Api.quarentenaFornecedor();
      setCardsFornecedor(r.data);
    } catch (err: any) {
      setErroFornecedor(err?.message || 'Não foi possível carregar.');
    } finally {
      setCarregandoFornecedor(false);
    }
  }, []);

  // Só busca se a pessoa tem a permissão (Admin) — CX nunca chega a chamar
  // essa rota, que nem teria acesso.
  useEffect(() => { if (podeVerFornecedor) carregarFornecedor(); }, [podeVerFornecedor, carregarFornecedor]);

  const visiveis = useMemo(() => filtrarCards(cards, busca), [cards, busca]);

  // Finalizado acumula pra sempre — sem filtro, a coluna vira uma parede de
  // card de meses atrás. Só mostra o que fechou hoje; o resto reaparece
  // quando a pessoa busca ou filtra essa coluna por motivo (ver botaoFiltro).
  const dadosColunas = useMemo(() => colunas.map((col) => {
    const todosDaColuna = visiveis.filter((c) => c.status === col.status);
    // Card Em tratativa que não é meu (enviado pro outro perfil) fica fora
    // da coluna — a não ser que a pessoa esteja buscando por ele: aí ele
    // reaparece (com o selo de "Com o Admin/CX" no card, ver renderCartao),
    // porque sumir de vez também na busca deixava o card impossível de achar
    // depois de enviado. Filtro de motivo é navegação por categoria, não
    // busca por um card específico — não bypassa essa regra.
    const meusDaColuna = busca ? todosDaColuna : todosDaColuna.filter((c) => cardEhMeu(c, sessao?.perfil || ''));
    const filtroMotivoColuna = filtroMotivoColunas[col.status] || '';
    const comMotivo = filtroMotivoColuna ? meusDaColuna.filter((c) => cardTemMotivo(c, filtroMotivoColuna)) : meusDaColuna;
    const doFiltro = col.status === 'FINALIZADO' && !busca && !filtroMotivoColuna
      ? comMotivo.filter((c) => (c.finalizadoEm || '').slice(0, 10) === hoje())
      : comMotivo;
    const doColuna = ordenarColuna(doFiltro, ordemColunas[col.status] || 'padrao', col.status);
    return { col, doColuna, minimizada: colunasMinimizadas.has(col.status) };
  }), [colunas, visiveis, busca, filtroMotivoColunas, colunasMinimizadas, ordemColunas, sessao?.perfil]);

  /**
   * Quantas linhas de card a grade tem de verdade. Precisa ser explícito em
   * grid-template-rows: sem linha explícita nenhuma, o "-1" (fim da grade
   * explícita) resolve pra linha 1, e aí tanto o fundo da coluna quanto a
   * pilha da coluna minimizada vão parar em cima do cabeçalho. Coluna
   * minimizada não conta: ela não ocupa uma linha por card.
   */
  const linhasDeCards = Math.max(1, ...dadosColunas.map(
    ({ doColuna, minimizada }) => (minimizada ? 0 : doColuna.length)));

  // Card "Novo" parado 3+ dias sem ser aceito precisa de atenção — o sino de
  // notificações do cabeçalho já avisa de qualquer card parado, esse pop-up é
  // mais específico (só o prazo dos 3 dias) e só aparece nesta tela.
  const novosParados = useMemo(
    () => cards.filter((c) => c.status === 'NOVO' && c.diasNoStatusAtual >= 3), [cards]);

  const fecharAviso = useCallback(() => setAvisoSaindo(true), []);

  // Monta escondido (opacity-0/deslocado) e só troca pra visível 2 frames
  // depois — trocar na mesma leva que o elemento entra no DOM não anima
  // (o navegador nunca chega a pintar o estado "escondido" antes do "visível"
  // acontecer, então a transição CSS não tem de onde partir).
  useEffect(() => {
    if (avisoFechado || novosParados.length === 0) return;
    const r1 = requestAnimationFrame(() => {
      const r2 = requestAnimationFrame(() => setAvisoPronto(true));
      rafRef.current = r2;
    });
    rafRef.current = r1;
    return () => cancelAnimationFrame(rafRef.current);
  }, [avisoFechado, novosParados.length]);

  useEffect(() => {
    if (avisoFechado || avisoSaindo || novosParados.length === 0) return;
    const timer = setTimeout(fecharAviso, 7000);
    return () => clearTimeout(timer);
  }, [avisoFechado, avisoSaindo, novosParados.length, fecharAviso]);

  useEffect(() => {
    if (!avisoSaindo) return;
    // 300ms bate com a duration-300 do CSS do pop-up — só tira do DOM depois
    // do fade acabar, senão o "some" corta seco no meio da transição.
    const timer = setTimeout(() => setAvisoFechado(true), 300);
    return () => clearTimeout(timer);
  }, [avisoSaindo]);

  return (
    <div className="flex-1 flex flex-col h-screen overflow-hidden">
      <Header
        titulo={visao === 'FORNECEDOR' ? 'Quarentena · Fornecedores' : 'Quarentena'}
        subtitulo={visao === 'FORNECEDOR'
          ? 'Itens que voltaram pro estoque por recusa do fornecedor — fluxo simples, por responsável'
          : 'Casos abertos na auditoria da rota e no recebimento'}
        acoes={
          <>
            <div className="relative flex-1 sm:flex-none min-w-[160px]">
              <Search className="w-[15px] h-[15px] absolute left-3 top-1/2 -translate-y-1/2 text-text-faint pointer-events-none" />
              {/* autoComplete="off": sem isso o Chrome trata o campo como
                  formulário salvo, sugere valor antigo e pinta o fundo com o
                  amarelo do autofill. É busca de tela, não tem nada pra
                  guardar entre sessões. */}
              <input
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder={visao === 'FORNECEDOR' ? 'Buscar ID, nota, cliente ou QRF...' : 'Buscar ID, cliente, pedido ou QRT...'}
                aria-label={visao === 'FORNECEDOR'
                  ? 'Buscar por ID, número da nota, cliente ou código do card'
                  : 'Buscar por ID, cliente, número do pedido ou código do card'}
                autoComplete="off"
                spellCheck={false}
                className="h-10 w-full sm:w-[260px] pl-9 pr-9 rounded-[10px] bg-surface-alt border border-border text-[13px] placeholder:text-text-faint focus:outline-none focus:border-primary"
              />
              {busca && (
                <button onClick={() => setBusca('')} title="Limpar busca" aria-label="Limpar busca"
                  className="absolute right-1 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-full text-text-faint hover:text-text hover:bg-surface transition-colors">
                  <X className="w-[15px] h-[15px]" />
                </button>
              )}
            </div>
            <button onClick={() => (visao === 'FORNECEDOR' ? setAbrindoFornecedor(true) : setAbrindoAvulso(true))}
              className="flex items-center gap-2 h-10 px-4 rounded-[10px] bg-primary text-white text-[13.5px] font-bold hover:opacity-90 transition-opacity">
              <Plus className="w-[15px] h-[15px]" /> {visao === 'FORNECEDOR' ? 'Abrir card de fornecedor' : 'Abrir card avulso'}
            </button>
          </>
        }
      />

      {/* Troca de aba interna fica longe da barra de busca/ação de propósito
          — é navegação (qual tela), não uma ação da tela atual, então mora
          numa faixa própria, não ao lado do que já é específico de cada
          visão. Só existe pra quem tem a permissão (Admin). */}
      {podeVerFornecedor && (
        <div className="px-8 pt-4 flex-shrink-0">
          <div className="inline-flex gap-1.5">
            <button onClick={() => { setVisao('CLIENTES'); setBusca(''); setFiltroMotivoColunas({}); }}
              className={`px-4 py-1.5 rounded-[10px] border text-[13px] font-semibold transition-colors ${
                visao === 'CLIENTES' ? 'border-primary bg-primary-tint text-primary' : 'border-border bg-surface text-text-muted hover:text-text'}`}>
              Clientes
            </button>
            <button onClick={() => { setVisao('FORNECEDOR'); setBusca(''); setFiltroMotivoColunas({}); }}
              className={`flex items-center gap-1.5 px-4 py-1.5 rounded-[10px] border text-[13px] font-semibold transition-colors ${
                visao === 'FORNECEDOR' ? 'border-warning bg-warning-tint text-warning' : 'border-border bg-surface text-text-muted hover:text-text'}`}>
              <Truck className="w-[13px] h-[13px]" /> Fornecedores
            </button>
          </div>
        </div>
      )}

      {visao === 'FORNECEDOR' && (
        <PainelQuarentenaFornecedor cards={cardsFornecedor} carregando={carregandoFornecedor} erro={erroFornecedor}
          busca={busca} onLimparBusca={() => setBusca('')} onAtualizado={carregarFornecedor} />
      )}

      {/* pr extra quando o drawer está aberto: o quadro encolhe em vez de ficar
          escondido atrás dele. Só de xl pra cima — abaixo disso o drawer ocupa
          a tela toda e o padding não teria pra onde ir. */}
      {visao === 'CLIENTES' && (
      <div className={`flex-1 overflow-auto p-8 custom-scrollbar transition-[padding] duration-300 ease-out ${
        selecionado ? 'xl:pr-[712px]' : ''
      }`}>
        {aviso && <div className="mb-4 px-4 py-2.5 rounded-lg bg-warning-tint text-warning text-sm font-medium">{aviso}</div>}
        {erro && <div role="alert" className="mb-4 px-4 py-2.5 rounded-lg bg-danger-tint text-danger text-sm">{erro}</div>}
        {busca && (
          <div className="mb-4 flex items-center gap-2 text-[12.5px] text-text-muted">
            <span>
              <strong className="text-text">{visiveis.length}</strong> de {cards.length} card(s) para "{busca}"
            </span>
            <button onClick={() => setBusca('')} className="font-semibold text-primary hover:opacity-70 transition-opacity">limpar</button>
          </div>
        )}
        {carregando ? (
          <p className="text-sm text-text-muted">Carregando...</p>
        ) : busca && !visiveis.length ? (
          <p className="text-sm text-text-muted">
            Nenhum card com "{busca}". A busca olha o código do card (QRT...), o ID do item e o nome do cliente.
          </p>
        ) : gradeAlinhada ? (
          // Grade rígida de verdade: as 4 colunas de status compartilham as
          // mesmas linhas do CSS Grid (grid-template-columns tradicional, sem
          // masonry/column-count). Cabeçalho de cada coluna na linha 1, card
          // de índice N de qualquer coluna na linha N+2 — a altura de cada
          // linha nasce do maior card que existir nela, então card menor de
          // uma coluna acompanha a altura do maior da mesma linha em vez de
          // deixar a linha de baixo subir.
          // min-w com o drawer aberto: sem isso as colunas se espremem em ~166px
          // e o card fica ilegível. Com ele a coluna segura ~230px e o quadro
          // rola na horizontal — escala com o número de colunas (5 só pro
          // Admin, com a coluna Comunicado a mais).
          <div className={`grid gap-4 ${selecionado ? (ehAdmin ? 'xl:min-w-[1225px]' : 'xl:min-w-[980px]') : ''}`} style={{
            gridTemplateColumns: `repeat(${colunas.length}, minmax(0, 1fr))`,
            gridTemplateRows: `auto repeat(${linhasDeCards}, auto)`,
          }}>
            {dadosColunas.map(({ col }, colIndex) => (
              <div key={`fundo-${col.status}`}
                style={{ gridColumn: colIndex + 1, gridRow: '1 / -1' }}
                {...dragProps(col.status)}
                className={`rounded-2xl p-1 -m-1 transition-all duration-150 ${
                  colunaAlvo === col.status && arrastando && arrastando.status !== col.status
                    ? 'bg-primary-tint/40 outline outline-2 outline-dashed outline-primary/50'
                    : ''
                }`} />
            ))}
            {dadosColunas.map(({ col, doColuna, minimizada }, colIndex) => (
              <div key={`cabecalho-${col.status}`} style={{ gridColumn: colIndex + 1, gridRow: 1 }}
                {...dragProps(col.status)}
                className="flex items-center gap-2 px-1">
                <span className={`w-2 h-2 rounded-full ${ESTILO_STATUS[col.status].ponto}`} />
                <span className="text-[12.5px] font-bold uppercase tracking-wide text-text-muted">{col.titulo}</span>
                <span className="text-xs font-bold text-text-faint">{doColuna.length}</span>
                <div className="ml-auto flex items-center gap-0.5">
                  {botaoOrdenar(col.status)}
                  {botaoFiltro(col.status)}
                </div>
                <button onClick={() => alternarMinimizar(col.status)}
                  title={minimizada ? 'Expandir os cards' : 'Minimizar os cards'}
                  aria-label={minimizada ? 'Expandir os cards' : 'Minimizar os cards'}
                  className="-m-1.5 w-8 h-8 flex items-center justify-center rounded-lg text-text-faint hover:text-text hover:bg-surface-alt transition-colors">
                  {minimizada ? <Maximize2 className="w-3.5 h-3.5" /> : <Minimize2 className="w-3.5 h-3.5" />}
                </button>
              </div>
            ))}
            {/* Coluna minimizada sai da sincronia de linhas: vira uma pilha própria
                que ocupa da linha 2 até o fim da grade. Se cada card minimizado
                continuasse na linha dele, herdaria a altura do maior card
                expandido daquela mesma linha nas outras colunas — era isso que
                fazia "minimizar" trocar o conteúdo sem encolher coisa nenhuma. */}
            {dadosColunas.map(({ col, doColuna, minimizada }, colIndex) => (
              minimizada ? (
                <div key={`pilha-${col.status}`}
                  style={{ gridColumn: colIndex + 1, gridRow: '2 / -1' }}
                  {...dragProps(col.status)}
                  className="flex flex-col gap-2 self-start">
                  {doColuna.map((card) => renderCartao(card, true))}
                  {areaDeSolta(col.status)}
                </div>
              ) : doColuna.map((card, rowIndex) =>
                renderCartao(card, false, { gridColumn: colIndex + 1, gridRow: rowIndex + 2 }))
            ))}
            {/* Coluna sem card nenhum não tem altura pra receber o drop. Essa
                área só aparece durante o arrasto, logo abaixo do último card
                real da coluna — em "Finalizado" o card abre pra pessoa
                escolher entre resolver e reacionar. Coluna minimizada não entra
                aqui: a área dela já vai dentro da própria pilha. */}
            {dadosColunas.map(({ col, doColuna, minimizada }, colIndex) => (
              minimizada ? null
                : areaDeSolta(col.status, { gridColumn: colIndex + 1, gridRow: doColuna.length + 2 })
            ))}
          </div>
        ) : (
          <>
          {ehMobile && (
            <div role="tablist" aria-label="Status dos cards"
              className="flex gap-2 overflow-x-auto pb-3 -mx-1 px-1 custom-scrollbar">
              {dadosColunas.map(({ col, doColuna }) => {
                const ativa = colunaMobile === col.status;
                return (
                  <button key={col.status} role="tab" aria-selected={ativa} onClick={() => setColunaMobile(col.status)}
                    className={`h-10 px-3.5 rounded-full border text-[13.5px] whitespace-nowrap flex-shrink-0 ${
                      ativa ? 'border-primary bg-primary-tint text-primary font-bold' : 'border-border bg-surface text-text-muted font-semibold'}`}>
                    {col.titulo} · {doColuna.length}
                  </button>
                );
              })}
            </div>
          )}
          <div className={`grid grid-cols-1 gap-4 items-start ${ehMobile ? '' : 'md:grid-cols-2'}`}>
            {dadosColunas.filter(({ col }) => !ehMobile || col.status === colunaMobile).map(({ col, doColuna, minimizada }) => (
              <div key={col.status}
                {...dragProps(col.status)}
                className={`flex flex-col gap-3 rounded-2xl p-1 -m-1 transition-all duration-150 ${
                  colunaAlvo === col.status && arrastando && arrastando.status !== col.status
                    ? 'bg-primary-tint/40 outline outline-2 outline-dashed outline-primary/50'
                    : ''
                }`}>
                <div className="flex items-center gap-2 px-1">
                  <span className={`w-2 h-2 rounded-full ${ESTILO_STATUS[col.status].ponto}`} />
                  <span className="text-[12.5px] font-bold uppercase tracking-wide text-text-muted">{col.titulo}</span>
                  <span className="text-xs font-bold text-text-faint">{doColuna.length}</span>
                  <div className="ml-auto flex items-center gap-0.5">
                    {botaoOrdenar(col.status)}
                    {botaoFiltro(col.status)}
                  </div>
                  <button onClick={() => alternarMinimizar(col.status)}
                    title={minimizada ? 'Expandir os cards' : 'Minimizar os cards'}
                    aria-label={minimizada ? 'Expandir os cards' : 'Minimizar os cards'}
                    className="-m-1.5 w-8 h-8 flex items-center justify-center rounded-lg text-text-faint hover:text-text hover:bg-surface-alt transition-colors">
                    {minimizada ? <Maximize2 className="w-3.5 h-3.5" /> : <Minimize2 className="w-3.5 h-3.5" />}
                  </button>
                </div>
                {doColuna.map((card) => renderCartao(card, minimizada))}
                {areaDeSolta(col.status)}
              </div>
            ))}
          </div>
          </>
        )}
      </div>
      )}

      {visao === 'CLIENTES' && !avisoFechado && novosParados.length > 0 && (
        <div role="status" aria-live="polite"
          className={`fixed bottom-6 right-6 z-40 w-[300px] rounded-2xl border border-border bg-surface/70 backdrop-blur-md shadow-lg px-4 py-3.5 flex items-start gap-3 transition-all duration-300 ease-out ${
            avisoPronto && !avisoSaindo ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-2'
          }`}>
          <AlertTriangle className="w-4 h-4 text-warning flex-shrink-0 mt-0.5" />
          <p className="text-[12.5px] leading-snug flex-1">
            <strong>{novosParados.length}</strong> card(s) em "Novos" esperando há 3+ dias sem serem aceitos.
          </p>
          <button onClick={fecharAviso} title="Fechar aviso" aria-label="Fechar aviso"
            className="-m-1 p-1 text-text-faint hover:text-text transition-colors flex-shrink-0">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {selecionado && (
        <ModalDetalhe card={selecionado} onFechar={() => setSelecionado(null)}
          onAtualizado={(avisoNovo) => { setSelecionado(null); carregar(); if (avisoNovo) setAviso(avisoNovo); }} />
      )}
      {abrindoAvulso && (
        <ModalAvulso onFechar={() => setAbrindoAvulso(false)}
          onCriado={(aviso) => { setAbrindoAvulso(false); carregar(); if (aviso) setErro(aviso); }} />
      )}
      {abrindoFornecedor && (
        <ModalNovoCardFornecedor onFechar={() => setAbrindoFornecedor(false)}
          onCriado={() => { setAbrindoFornecedor(false); carregarFornecedor(); }} />
      )}
    </div>
  );
}

/** Rótulo em cima, valor embaixo, com fio separando — a coluna de dados do drawer é feita disso. */
function Campo({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <div className="py-2.5 border-b border-border last:border-b-0">
      <div className="text-[10px] font-bold uppercase tracking-wider text-text-faint">{rotulo}</div>
      <div className="text-[13px] mt-0.5">{children}</div>
    </div>
  );
}

function ModalDetalhe({ card, onFechar, onAtualizado }: {
  card: CardQuarentena; onFechar: () => void;
  /** `aviso` opcional: mensagem informativa (não erro) pra mostrar depois de fechar — ver envio pro estoque genérico. */
  onAtualizado: (aviso?: string) => void;
}) {
  const { sessao, permissoes } = useAuth();
  const ehAdmin = permissoes.includes('admin');
  // "Enviar" transfere o card pro outro perfil (some da minha tela, aparece
  // na dele). Com o perfil ESTOQUE também tendo acesso a Quarentena, "o
  // outro" deixou de ser só ADMIN/CX — reduz pro mesmo "lado" que
  // dono_perfil assume de verdade (ver adicionarEventoQuarentena em
  // service.ts e a mesma função em utils/quarentenaVistos.ts): ESTOQUE
  // manda pra CX igual ADMIN manda.
  const ladoDe = (perfil: string) => (perfil === 'CX' ? 'CX' : 'ADMIN');
  const rotuloOutroPerfil = ladoDe(sessao?.perfil || '') === 'CX' ? 'Admin' : 'CX';
  // Só chega aqui um card que não é meu através da busca (ver dadosColunas
  // em TabQuarentena) — deixa claro de quem é a vez de agir antes da pessoa
  // tentar Registrar/Finalizar um card que não é dela.
  const naoEhMeu = !cardEhMeu(card, sessao?.perfil || '') && card.donoPerfil;
  const [eventos, setEventos] = useState<EventoQuarentena[]>([]);
  const [novoTexto, setNovoTexto] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');
  const [confirmandoExclusao, setConfirmandoExclusao] = useState(false);
  const [dataComunicacao, setDataComunicacao] = useState(hoje());
  const [copiado, setCopiado] = useState(false);
  const [imprimindo, setImprimindo] = useState(false);
  const [etiquetaImpressa, setEtiquetaImpressa] = useState(false);
  // Pergunta se quer agrupar antes de reacionar — ver
  // buscarLembretesAbertosPorCliente em service.ts.
  const [confirmandoAgruparLembrete, setConfirmandoAgruparLembrete] = useState<LembreteAbertoResumo[] | null>(null);
  const [acionandoGrupoLembrete, setAcionandoGrupoLembrete] = useState<ParaAcionarGrupo[] | null>(null);
  // Card em Time-out -> estoque genérico: fecha o card (backend já finaliza
  // com RESOLUCAO_QUARENTENA.ESTOQUE_GENERICO) e some de Time-out.
  const [abrindoGenerico, setAbrindoGenerico] = useState(false);
  // Celular: o histórico (chat) ocupa a tela; os dados do caso ficam recolhidos
  // atrás de "Detalhes do caso". De lg pra cima os dois lados aparecem juntos.
  const [mostrarCaso, setMostrarCaso] = useState(false);
  const fimDoChat = useRef<HTMLDivElement>(null);

  useEffect(() => {
    Api.eventosQuarentena(card.quarentenaId).then((r: any) => setEventos(r.data)).catch(() => {});
  }, [card.quarentenaId]);

  // Mensagem nova (ou histórico recém-carregado) sempre rola o chat pro fim.
  useEffect(() => { fimDoChat.current?.scrollIntoView({ block: 'end' }); }, [eventos]);

  /**
   * Entrada e saída do drawer. Monta fora da tela (translate-x-full) e entra
   * num requestAnimationFrame — sem o frame de intervalo o browser pinta já
   * na posição final e não há transição nenhuma. Na saída, desmonta só depois
   * dos 300ms da transição, mesmo padrão do pop-up de aviso desta tela.
   */
  const [aberto, setAberto] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setAberto(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  const fechar = useCallback(() => {
    setAberto(false);
    setTimeout(onFechar, 300);
  }, [onFechar]);

  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent) => { if (e.key === 'Escape') fechar(); };
    window.addEventListener('keydown', aoTeclar);
    return () => window.removeEventListener('keydown', aoTeclar);
  }, [fechar]);

  const aceitar = async () => {
    setEnviando(true);
    try {
      await Api.aceitarCardQuarentena(card.quarentenaId);
      // A caixa "Nova observação" fica visível desde NOVO (não só a partir de
      // EM_TRATATIVA), mas o único botão disponível nesse status é "Aceitar
      // chamado" — sem isso, o texto digitado ali era descartado em silêncio
      // ao aceitar, e a pessoa precisava digitar tudo de novo depois.
      if (novoTexto.trim()) await Api.adicionarEventoQuarentena(card.quarentenaId, novoTexto);
      onAtualizado();
    } catch (err: any) { setErro(err?.message); }
    finally { setEnviando(false); }
  };

  // Reimprime a etiqueta de um card que já foi criado — mesmo formato de
  // montarEtiqueta no ModalAvulso, só que a data é a de abertura do card
  // (não a de hoje), pra continuar refletindo quando o caso foi aberto
  // mesmo que a reimpressão aconteça dias depois. Qualquer status (botão é
  // só admin, ver footer do drawer) — card mais antigo pode precisar de
  // reimpressão tanto quanto um recém-aberto.
  const imprimirEtiqueta = async () => {
    setImprimindo(true);
    setErro('');
    try {
      await Api.enviarEtiquetas('AVULSA', [{
        id: `${card.quarentenaId} · ${codigoMotivo(card.motivoPrincipal)}`,
        codigo: formatarData(card.abertoEm), marca: card.itemId || '', descricao: card.clienteNome || '', qtd: 1,
      }]);
      setEtiquetaImpressa(true);
      setTimeout(() => setEtiquetaImpressa(false), 2000);
    } catch (err: any) { setErro(err?.message || 'Não foi possível enviar a etiqueta pra impressão.'); }
    finally { setImprimindo(false); }
  };

  const registrarObservacao = async () => {
    if (!novoTexto.trim()) return;
    setEnviando(true);
    try {
      await Api.adicionarEventoQuarentena(card.quarentenaId, novoTexto);
      setNovoTexto('');
      const r: any = await Api.eventosQuarentena(card.quarentenaId);
      setEventos(r.data);
    } catch (err: any) { setErro(err?.message); }
    finally { setEnviando(false); }
  };

  // Diferente de "Registrar": o card muda de dono, some da minha tela e
  // aparece na do outro perfil — por isso fecha e recarrega (onAtualizado)
  // em vez de só atualizar o histórico como registrarObservacao faz.
  const enviarParaOutroPerfil = async () => {
    if (!novoTexto.trim()) { setErro('Descreva o que o outro perfil precisa ver antes de enviar.'); return; }
    setEnviando(true);
    try {
      await Api.adicionarEventoQuarentena(card.quarentenaId, novoTexto, true);
      onAtualizado();
    } catch (err: any) { setErro(err?.message); }
    finally { setEnviando(false); }
  };

  const finalizar = async (tipo: 'RESOLVIDO' | 'REACIONAR') => {
    if (!novoTexto.trim()) { setErro('Descreva o motivo antes de finalizar.'); return; }
    setEnviando(true);
    try { await Api.finalizarCardQuarentena(card.quarentenaId, tipo, novoTexto); onAtualizado(); }
    catch (err: any) { setErro(err?.message); }
    finally { setEnviando(false); }
  };

  // "Reacionar" abre um lembrete novo (ver finalizarCardQuarentena em
  // service.ts) — antes de criar, confere se o cliente já tem outro
  // esperando acionamento e oferece agrupar os dois.
  const iniciarReacionar = async () => {
    if (!novoTexto.trim()) { setErro('Descreva o motivo antes de finalizar.'); return; }
    if (!card.itemId) { await finalizar('REACIONAR'); return; } // sem item, "Reacionar" não gera lembrete — nada a agrupar
    setErro('');
    try {
      const r: any = await Api.lembretesAbertosDoCliente(card.clienteNome);
      if (r.data?.length) { setConfirmandoAgruparLembrete(r.data); return; }
    } catch { /* checagem falhar não trava o reacionamento normal */ }
    await finalizar('REACIONAR');
  };

  const reacionarSeparado = async () => {
    setConfirmandoAgruparLembrete(null);
    await finalizar('REACIONAR');
  };

  // Diferente de finalizar('REACIONAR'): NÃO chama onAtualizado() ainda —
  // o drawer precisa continuar montado até o acionamento agrupado
  // concluir (ou ser cancelado), senão o modal de acionar nunca abriria.
  const reacionarAgrupado = async () => {
    const matches = confirmandoAgruparLembrete;
    if (!matches) return;
    setConfirmandoAgruparLembrete(null);
    setEnviando(true);
    try {
      const r: any = await Api.finalizarCardQuarentena(card.quarentenaId, 'REACIONAR', novoTexto);
      if (!r.lembreteId) { onAtualizado(); return; }
      const comum = {
        clienteNome: card.clienteNome, endereco: card.endereco,
        praca: matches[0].praca, tipoRota: matches[0].tipoRota,
      };
      setAcionandoGrupoLembrete([
        { lembreteId: r.lembreteId, itemId: card.itemId, ...comum },
        ...matches.map((m) => ({ lembreteId: m.lembreteId, itemId: m.itemId, ...comum })),
      ]);
    } catch (err: any) { setErro(err?.message); }
    finally { setEnviando(false); }
  };

  const excluir = async () => {
    setEnviando(true);
    try { await Api.excluirCardQuarentena(card.quarentenaId); onAtualizado(); }
    catch (err: any) { setErro(err?.message); }
    finally { setEnviando(false); }
  };

  const copiarMensagem = async () => {
    try {
      await navigator.clipboard.writeText(gerarMensagemEncerramento(card));
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      setErro('Não foi possível copiar automaticamente — selecione o texto e copie manualmente.');
    }
  };

  const comunicarCliente = async () => {
    setEnviando(true);
    try { await Api.comunicarClienteQuarentena(card.quarentenaId, dataComunicacao); onAtualizado(); }
    catch (err: any) { setErro(err?.message); }
    finally { setEnviando(false); }
  };

  // Admin já entrou no pedido e cancelou a devolução de verdade (fora do
  // sistema) — só então o card sai de Comunicado e fecha de vez.
  const cancelarDevolucao = async () => {
    setEnviando(true);
    try { await Api.cancelarDevolucaoComunicada(card.quarentenaId); onAtualizado(); }
    catch (err: any) { setErro(err?.message); }
    finally { setEnviando(false); }
  };

  const fechado = card.status === 'FINALIZADO';
  const emTimeout = card.status === 'TIME_OUT';
  const emComunicado = card.status === 'COMUNICADO';

  /**
   * Prazo do card no status atual. Só aparece onde a regra existe de verdade:
   * EM_TRATATIVA vira TIME_OUT com 15 dias (precisaTimeout, em
   * server/service.ts) e NOVO parado 3+ dias já dispara o aviso desta tela.
   * TIME_OUT, COMUNICADO e FINALIZADO não têm contagem regressiva nenhuma,
   * então a barra some em vez de inventar um prazo que o backend não conhece.
   */
  const prazo = card.status === 'EM_TRATATIVA' ? { limite: 15, fim: 'o time-out' }
    : card.status === 'NOVO' ? { limite: 3, fim: 'virar caso parado' }
      : null;
  const restante = prazo ? prazo.limite - card.diasNoStatusAtual : 0;
  const desde = card.status === 'EM_TRATATIVA' ? `em tratativa desde ${formatarData(card.aceitoEm)}`
    : card.status === 'TIME_OUT' ? `em time-out desde ${formatarData(card.timeoutEm)}`
      : card.status === 'COMUNICADO' ? `comunicado em ${formatarData(card.comunicadoFinalEm)}, esperando cancelar a devolução`
        : card.status === 'FINALIZADO' ? `fechado em ${formatarData(card.dataReferencia)}`
          : `aberto em ${formatarData(card.abertoEm)}, ainda sem aceite`;
  const sev = SEVERIDADE_COR[card.severidade || 'OK'];

  return (
    <>
      {/* Fundo escurecido: fecha ao clicar, igual ao modal que existia antes. */}
      <div onClick={fechar} aria-hidden="true"
        className={`fixed inset-0 bg-black/40 z-40 transition-opacity duration-300 ${aberto ? 'opacity-100' : 'opacity-0'}`} />

      <div role="dialog" aria-modal="true" aria-labelledby="quarentena-detalhe-titulo"
        className={`fixed top-0 right-0 bottom-0 z-50 w-full max-w-[680px] bg-surface border-l border-border shadow-2xl flex flex-col transition-transform duration-300 ease-out ${
          aberto ? 'translate-x-0' : 'translate-x-full'
        }`}>

        <div className="px-5 py-3 border-b border-border flex items-center gap-2">
          <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-primary-tint text-primary flex-shrink-0">
            {card.quarentenaId} · {codigoMotivo(card.motivoPrincipal)}
          </span>
          <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-full bg-surface-alt text-text-muted flex-shrink-0">
            {card.itemId || 'sem ID'}
          </span>
          {card.prioridade && (
            <span className="flex items-center gap-1 text-[10.5px] font-bold px-2 py-0.5 rounded-full bg-danger-tint text-danger flex-shrink-0">
              <AlertTriangle className="w-3 h-3" /> Prioridade
            </span>
          )}
          <span className="text-[10.5px] text-text-faint truncate">escreva na peça física — ticket · código do motivo</span>
          <button onClick={fechar} title="Fechar" aria-label="Fechar"
            className="ml-auto -mr-1.5 w-9 h-9 flex items-center justify-center rounded-lg text-text-muted hover:text-text hover:bg-surface-alt transition-colors flex-shrink-0">
            <X className="w-5 h-5" />
          </button>
        </div>

        {naoEhMeu && (
          <div className="mx-5 mt-3 px-3.5 py-2.5 rounded-xl bg-primary-tint text-primary text-[12.5px] font-semibold flex items-center gap-2 flex-shrink-0">
            <ArrowRightLeft className="w-3.5 h-3.5 flex-shrink-0" />
            Esse card está com {card.donoPerfil === 'ADMIN' ? 'o Admin' : 'o CX'} agora — achado pela busca, fora da sua fila.
          </div>
        )}

        <div className="px-5 pt-3.5">
          <h2 id="quarentena-detalhe-titulo" className="font-display text-lg font-bold truncate">{card.clienteNome || 'Sem cliente'}</h2>
          <p className="text-[12.5px] text-text-muted mt-0.5 truncate">{card.endereco || 'Sem endereço'}</p>
        </div>

        {!fechado && (
          <div className="mx-5 mt-3 p-3 rounded-xl bg-surface-alt border border-border flex-shrink-0">
            <div className="flex items-end gap-2.5">
              <span className={`text-[34px] font-bold leading-[0.85] tracking-tight ${sev.texto}`}>{card.diasNoStatusAtual}</span>
              <div className="pb-0.5 min-w-0">
                <div className="text-[12.5px] font-bold">dia{card.diasNoStatusAtual === 1 ? '' : 's'} neste status</div>
                <div className="text-[11px] text-text-muted truncate">{desde}</div>
              </div>
              <span className={`ml-auto self-start flex items-center gap-1.5 text-[10.5px] font-bold ${sev.texto}`}>
                <span className={`w-[5px] h-[5px] rounded-full ${sev.ponto}`} />
                {SEVERIDADE_TEXTO[card.severidade || 'OK']}
              </span>
            </div>
            {prazo && (
              <div className="mt-2.5">
                {/* Cresce junto com a entrada do drawer: nasce em 0 e vai pro valor
                    quando `aberto` vira true, com um atraso curto pra barra correr
                    depois do painel já ter deslizado, não junto. */}
                <div className="h-1.5 rounded-full bg-border overflow-hidden flex">
                  <div className={`${sev.ponto} transition-[width] duration-700 ease-out delay-150`}
                    style={{ width: aberto ? `${Math.min(100, Math.round((card.diasNoStatusAtual / prazo.limite) * 100))}%` : '0%' }} />
                </div>
                <div className="flex items-baseline justify-between gap-2 mt-1.5">
                  <span className="text-[9.5px] font-bold uppercase tracking-wider text-text-faint">
                    {formatarData(card.dataReferencia)}
                  </span>
                  <span className="text-[11px] font-bold text-warning text-center">
                    {restante > 0
                      ? `faltam ${restante} dia${restante === 1 ? '' : 's'} para ${prazo.fim}`
                      : `prazo de ${prazo.limite} dias estourado`}
                  </span>
                  <span className="text-[9.5px] font-bold uppercase tracking-wider text-text-faint">
                    {prazo.limite} dias
                  </span>
                </div>
              </div>
            )}
            {card.identificadoEm && (
              <p className="flex items-center gap-1.5 text-[11px] font-semibold text-warning mt-2.5">
                <Clock className="w-3 h-3 flex-shrink-0" />
                Parado desde {formatarData(card.identificadoEm)} · há {card.diasDesdeIdentificacao} dia{card.diasDesdeIdentificacao === 1 ? '' : 's'}
              </p>
            )}
          </div>
        )}

        {/* Corpo em 2 colunas: o caso à esquerda, a tratativa à direita. Abaixo
            de lg vira uma coluna só, porque o drawer passa a ocupar a tela toda. */}
        <button onClick={() => setMostrarCaso((v) => !v)} aria-expanded={mostrarCaso}
          className="lg:hidden mx-5 mt-3 h-10 rounded-lg border border-border bg-surface-alt text-[13px] font-semibold text-text-muted flex-shrink-0 flex items-center justify-center gap-2">
          <ChevronDown className={`w-4 h-4 transition-transform ${mostrarCaso ? 'rotate-180' : ''}`} />
          {mostrarCaso ? 'Esconder detalhes do caso' : 'Detalhes do caso'}
        </button>

        <div className="flex-1 min-h-0 mt-3 flex flex-col lg:grid lg:grid-cols-2">

          <div className={`${mostrarCaso ? 'max-h-[40%]' : 'hidden'} lg:block flex-shrink-0 lg:flex-shrink min-h-0 overflow-auto custom-scrollbar px-5 pb-4 lg:border-r border-border`}>
            <Campo rotulo="Ocorrência">
              <span className="font-semibold">{card.motivoPrincipal}</span>
            </Campo>
            <Campo rotulo="Número do pedido">
              <span className={card.numeroPedido ? 'font-semibold' : 'text-text-faint'}>{card.numeroPedido || 'Não informado'}</span>
            </Campo>
            <div className="grid grid-cols-2 gap-x-4">
              <Campo rotulo="Aberto em">{formatarData(card.abertoEm)}</Campo>
              <Campo rotulo="Aceito em">{card.aceitoEm ? formatarData(card.aceitoEm) : '—'}</Campo>
              {card.identificadoEm && (
                <Campo rotulo="Identificado em">
                  <span className="font-semibold text-warning">{formatarData(card.identificadoEm)}</span>
                </Campo>
              )}
              {card.timeoutEm && <Campo rotulo="Em time-out desde">{formatarData(card.timeoutEm)}</Campo>}
              {card.finalizadoEm && <Campo rotulo="Finalizado em">{formatarData(card.finalizadoEm)}</Campo>}
              {card.resolucaoTipo && <Campo rotulo="Desfecho">{card.resolucaoTipo}</Campo>}
              {card.comunicadoFinalEm && (
                <Campo rotulo="Cliente comunicado em">{formatarData(card.comunicadoFinalEm)}</Campo>
              )}
            </div>
          </div>

          <div className="flex-1 lg:flex-none min-h-0 overflow-auto custom-scrollbar px-5 pb-4 flex flex-col">
            <span className="block text-[10px] font-bold uppercase tracking-wider text-text-faint pt-2.5 pb-2">Histórico</span>
            {/* Chat de tratativa (mesmo desenho do canvas mobile C2): minhas
                mensagens à direita, as do outro lado à esquerda, a abertura do
                card como primeira bolha. "Minha" = o autor gravado no evento
                é o meu nome (o evento guarda o nome, não o perfil). */}
            <div role="log" aria-label="Histórico de tratativa"
              className={`flex flex-col gap-3 mb-3 min-h-0 overflow-y-auto custom-scrollbar ${
                !fechado && !emTimeout && !emComunicado ? 'flex-1' : 'max-h-[34vh] flex-shrink-0'}`}>
              {!card.primeiraObservacao && eventos.length === 0 && (
                <p className="text-[13px] text-text-muted">Sem observações registradas.</p>
              )}
              {[
                ...(card.primeiraObservacao
                  ? [{ evento_id: 'abertura', autor: 'Abertura do card', texto: card.primeiraObservacao, criado_em: card.abertoEm, abertura: true }]
                  : []),
                ...eventos.map((e) => ({ ...e, abertura: false })),
              ].map((e) => {
                const meu = !e.abertura && e.autor === sessao?.nome;
                const iniciais = (e.autor || '?').split(' ').map((p: string) => p[0]).slice(0, 2).join('').toUpperCase();
                return (
                  <div key={e.evento_id} className={`flex gap-2.5 ${meu ? 'flex-row-reverse' : ''}`}>
                    <span aria-hidden="true"
                      className={`w-8 h-8 rounded-full text-[11px] font-bold flex items-center justify-center flex-shrink-0 ${
                        meu ? 'bg-success-tint text-success-ink' : 'bg-primary-tint text-primary'}`}>
                      {e.abertura ? '#' : iniciais}
                    </span>
                    <div className={`max-w-[82%] px-3 py-2 text-[13.5px] leading-snug whitespace-pre-wrap break-words ${
                      meu ? 'bg-primary-tint rounded-[14px_4px_14px_14px]' : 'bg-surface-alt rounded-[4px_14px_14px_14px]'}`}>
                      <div className="text-[11px] text-text-muted mb-0.5">
                        {meu ? 'Você' : e.autor} · {e.criado_em ? new Date(e.criado_em).toLocaleString('pt-BR') : ''}
                      </div>
                      {e.texto}
                    </div>
                  </div>
                );
              })}
              <div ref={fimDoChat} />
            </div>

            {!fechado && (emComunicado ? (
              <div className="flex-1 min-h-0 flex flex-col">
                <p className="text-[12.5px] text-text-muted px-3 py-2.5 rounded-lg bg-surface-alt">
                  Cliente já foi comunicado sobre o encerramento. Esperando alguém com acesso de Admin entrar
                  no pedido e cancelar a devolução pra fechar esse card de vez.
                </p>
              </div>
            ) : emTimeout ? (
              <div className="flex-1 min-h-0 flex flex-col gap-4 overflow-y-auto">
                <div className="flex-shrink-0">
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-sm font-semibold">Mensagem de encerramento</label>
                    <button onClick={copiarMensagem} type="button"
                      className="flex items-center gap-1.5 text-[12px] font-semibold text-primary hover:opacity-70 transition-opacity flex-shrink-0">
                      <Copy className="w-3.5 h-3.5" /> {copiado ? 'Copiado!' : 'Copiar'}
                    </button>
                  </div>
                  <p className="text-[11.5px] text-text-muted mb-1.5">
                    Copie e envie pro cliente pelo canal usado no primeiro contato antes de confirmar abaixo.
                  </p>
                  <textarea readOnly value={gerarMensagemEncerramento(card)}
                    className="w-full min-h-[132px] text-[12px] font-mono px-3 py-2.5 rounded-lg border border-border bg-surface-alt resize-none" />
                  <label className="block text-sm font-semibold mt-3 mb-1.5">Data da comunicação final</label>
                  <DatePicker valor={dataComunicacao} max={hoje()} onChange={setDataComunicacao}
                    className="w-full h-11 px-3 rounded-lg text-sm" />
                </div>

                {/* Cliente respondeu depois do prazo, afinal? Não precisa
                    encerrar por falta de retorno — dá pra reacionar direto
                    daqui, mesmo caminho do Reacionar de Em tratativa. */}
                <div className="flex-shrink-0 pt-3 border-t border-border">
                  <label className="block text-sm font-semibold mb-1.5">Ou reacionar em vez de encerrar</label>
                  <textarea value={novoTexto} onChange={(e) => setNovoTexto(e.target.value)} rows={3}
                    placeholder="Descreva o motivo antes de reacionar"
                    className="w-full px-3 py-2 rounded-lg border border-border bg-surface text-sm resize-none" />
                  {card.itemId && (
                    <p className="text-[11.5px] text-text-muted mt-1.5">
                      "Reacionar" manda o item pra Operação &gt; Lembretes, pra acionar via Lalamove com atenção — não entra direto na rota normal.
                    </p>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex-shrink-0 flex flex-col">
                <label htmlFor="nova-observacao" className="block text-sm font-semibold mb-1.5 flex-shrink-0">Nova observação</label>
                <textarea id="nova-observacao" value={novoTexto} onChange={(e) => setNovoTexto(e.target.value)} rows={3}
                  placeholder="Escreva o andamento…"
                  className="w-full min-h-[84px] px-3 py-2.5 rounded-xl border border-border bg-surface-alt text-[15px] sm:text-sm resize-none" />
                {card.status === 'EM_TRATATIVA' && (
                  <p className="text-[11.5px] text-text-muted mt-1.5">
                    "Registrar" fica só com você. "Enviar para o {rotuloOutroPerfil}" manda o card pra tela dele decidir — some da sua.
                  </p>
                )}
                {card.status === 'EM_TRATATIVA' && card.itemId && (
                  <p className="text-[11.5px] text-text-muted mt-1.5">
                    "Reacionar" manda o item pra Operação &gt; Lembretes, pra acionar via Lalamove com atenção — não entra direto na rota normal.
                  </p>
                )}
              </div>
            ))}
            {erro && <div role="alert" className="mt-3 px-3 py-2 rounded-lg bg-danger-tint text-danger text-sm">{erro}</div>}
          </div>
        </div>

        {confirmandoExclusao ? (
          <div className="px-5 py-4 border-t border-border flex items-center justify-between gap-2.5 flex-wrap bg-danger-tint">
            <span className="text-[12.5px] font-semibold text-danger">Excluir de vez esse card? Não dá pra desfazer.</span>
            <div className="flex items-center gap-2.5 flex-shrink-0">
              <button onClick={() => setConfirmandoExclusao(false)} disabled={enviando}
                className="h-9 px-3.5 rounded-lg border border-border text-sm font-semibold hover:bg-surface-alt transition-colors">
                Cancelar
              </button>
              <button onClick={excluir} disabled={enviando}
                className="h-9 px-3.5 rounded-lg bg-danger text-white text-sm font-bold hover:opacity-90 transition-opacity disabled:opacity-60">
                {enviando ? 'Excluindo...' : 'Sim, excluir'}
              </button>
            </div>
          </div>
          // Comunicado sem ser admin não tem nenhum botão disponível aqui
          // (a única ação, cancelar a devolução, é só de admin) — some o
          // rodapé inteiro em vez de mostrar uma faixa vazia, mesma regra
          // que já existia pra FINALIZADO.
        ) : (ehAdmin || (!fechado && !emComunicado)) && (
          <div className="px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-border flex items-center justify-end gap-2.5 flex-wrap">
            {ehAdmin && (
              <div className="mr-auto flex items-center gap-2">
                <button onClick={() => setConfirmandoExclusao(true)} title="Excluir de vez — só admin" aria-label="Excluir de vez"
                  className="w-10 h-10 rounded-lg text-danger hover:bg-danger-tint transition-colors flex items-center justify-center flex-shrink-0">
                  <Trash2 className="w-4 h-4" />
                </button>
                <button onClick={imprimirEtiqueta} disabled={imprimindo} title="Imprime a etiqueta desse card — qualquer status, só admin"
                  className="flex items-center gap-1.5 h-10 px-4 rounded-lg border border-border text-sm font-semibold hover:bg-surface-alt transition-colors disabled:opacity-60">
                  <Printer className="w-3.5 h-3.5" /> {imprimindo ? 'Imprimindo...' : etiquetaImpressa ? 'Enviado!' : 'Imprimir etiqueta'}
                </button>
              </div>
            )}
            {!fechado && card.status === 'NOVO' && (
              <button onClick={aceitar} disabled={enviando} className="h-10 px-4 rounded-lg bg-primary text-white text-sm font-bold hover:opacity-90 transition-opacity disabled:opacity-60">
                Aceitar chamado
              </button>
            )}
            {!fechado && card.status === 'EM_TRATATIVA' && (
              <>
                <button onClick={registrarObservacao} disabled={enviando} title="Fica só com você — não muda quem é o dono do card"
                  className="h-10 px-4 rounded-lg border border-border text-sm font-semibold hover:bg-surface-alt transition-colors">
                  Registrar
                </button>
                <button onClick={enviarParaOutroPerfil} disabled={enviando} title={`O card sai da sua tela e aparece na do ${rotuloOutroPerfil}`}
                  className="h-10 px-4 rounded-lg border border-primary text-primary text-sm font-semibold hover:bg-primary-tint transition-colors">
                  Enviar para o {rotuloOutroPerfil}
                </button>
                <button onClick={iniciarReacionar} disabled={enviando} className="h-10 px-4 rounded-lg bg-primary text-white text-sm font-bold hover:opacity-90 transition-opacity disabled:opacity-60">
                  Reacionar
                </button>
                <button onClick={() => finalizar('RESOLVIDO')} disabled={enviando} className="h-10 px-4 rounded-lg bg-success text-white text-sm font-bold hover:opacity-90 transition-opacity disabled:opacity-60">
                  Finalizar
                </button>
              </>
            )}
            {!fechado && emTimeout && (
              <>
                <button onClick={iniciarReacionar} disabled={enviando}
                  className="h-10 px-4 rounded-lg border border-primary text-primary text-sm font-semibold hover:bg-primary-tint transition-colors disabled:opacity-60">
                  Reacionar
                </button>
                <button onClick={() => setAbrindoGenerico(true)} disabled={enviando}
                  title="Item não volta pro cliente — vira lançamento no estoque genérico e fecha esse card"
                  className="h-10 px-4 rounded-lg border border-border text-sm font-semibold hover:bg-surface-alt transition-colors disabled:opacity-60">
                  Enviar pro estoque genérico
                </button>
                <button onClick={comunicarCliente} disabled={enviando || !dataComunicacao}
                  className="h-10 px-4 rounded-lg bg-primary text-white text-sm font-bold hover:opacity-90 transition-opacity disabled:opacity-60">
                  {enviando ? 'Registrando...' : 'Cliente Comunicado'}
                </button>
              </>
            )}
            {!fechado && emComunicado && ehAdmin && (
              <button onClick={cancelarDevolucao} disabled={enviando}
                className="h-10 px-4 rounded-lg bg-primary text-white text-sm font-bold hover:opacity-90 transition-opacity disabled:opacity-60">
                {enviando ? 'Registrando...' : 'Devolução cancelada'}
              </button>
            )}
          </div>
        )}
      </div>

      {confirmandoAgruparLembrete && (
        <ConfirmarAgruparLalamove clienteNome={card.clienteNome} matches={confirmandoAgruparLembrete}
          onFechar={() => setConfirmandoAgruparLembrete(null)} onSeparado={reacionarSeparado} onAgrupar={reacionarAgrupado} />
      )}

      {acionandoGrupoLembrete && (
        <ModalRotaAvulsaLalamove
          praca={acionandoGrupoLembrete[0].praca}
          tipoRota={acionandoGrupoLembrete[0].tipoRota}
          lembrete={{
            destinatario: acionandoGrupoLembrete[0].clienteNome,
            ids: acionandoGrupoLembrete.map((l) => l.itemId).filter(Boolean).join(';'),
            idsFixos: true, endereco: acionandoGrupoLembrete[0].endereco,
          }}
          lancar={(args) => Api.acionarLembretesLalamoveAgrupado(acionandoGrupoLembrete.map((l) => l.lembreteId), args)}
          onFechar={() => { setAcionandoGrupoLembrete(null); onAtualizado(); }}
          onLancado={() => { setAcionandoGrupoLembrete(null); onAtualizado(); }}
        />
      )}

      {abrindoGenerico && (
        <ModalGenerico origem="QUARENTENA" prefill={{ cliente: card.clienteNome }}
          salvar={(dados) => Api.criarGenericoDeQuarentena(card.quarentenaId, dados)}
          onFechar={() => setAbrindoGenerico(false)}
          onCriado={(resultado) => {
            setAbrindoGenerico(false);
            onAtualizado(resultado.envio.ok ? undefined : (resultado.aviso
              || `Lançamento ${resultado.genericoId} criado, mas o envio pra planilha de estoque externa falhou: ${resultado.envio.erro} — use "Reenviar" na tela Genéricos.`));
          }} />
      )}
    </>
  );
}

/** Confirmação antes de reacionar, só quando o cliente já tem outro lembrete aberto — ver iniciarReacionar acima. */
function ConfirmarAgruparLalamove({ clienteNome, matches, onFechar, onSeparado, onAgrupar }: {
  clienteNome: string; matches: LembreteAbertoResumo[];
  onFechar: () => void; onSeparado: () => void; onAgrupar: () => void;
}) {
  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-6">
      <div className="bg-surface rounded-2xl w-full max-w-md border border-border p-6">
        <h2 className="font-display text-lg font-bold mb-1 flex items-center gap-2">
          <Truck className="w-[18px] h-[18px] text-lalamove-ink" /> Agrupar com lembrete já aberto?
        </h2>
        <p className="text-sm text-text-muted mb-5">
          <strong className="text-text font-semibold">{clienteNome}</strong> já tem {matches.length} lembrete{matches.length === 1 ? '' : 's'} aberto{matches.length === 1 ? '' : 's'}
          {' '}({matches[0].peca || matches[0].itemId || 'sem peça'}{matches.length > 1 ? ` e mais ${matches.length - 1}` : ''}, há {matches[0].diasNoStatusAtual} dia{matches[0].diasNoStatusAtual === 1 ? '' : 's'}).
          Quer acionar os dois juntos, numa corrida só?
        </p>
        <div className="flex justify-end gap-2.5">
          <button onClick={onFechar} className="h-10 px-4 rounded-lg border border-border text-sm font-semibold">Cancelar</button>
          <button onClick={onSeparado} className="h-10 px-4 rounded-lg border border-border text-sm font-semibold">Não, separado</button>
          <button onClick={onAgrupar} className="h-10 px-4 rounded-lg bg-primary text-white text-sm font-bold">Sim, acionar junto</button>
        </div>
      </div>
    </div>
  );
}

const hoje = () => new Date().toISOString().slice(0, 10);

function ModalAvulso({ onFechar, onCriado }: { onFechar: () => void; onCriado: (aviso?: string) => void }) {
  const { permissoes } = useAuth();
  const ehAdmin = permissoes.includes('admin');
  const [clienteNome, setClienteNome] = useState('');
  const [endereco, setEndereco] = useState('');
  const [sugestoes, setSugestoes] = useState<ClienteBusca[]>([]);
  const [mostrarSugestoes, setMostrarSugestoes] = useState(false);
  const [itemId, setItemId] = useState('');
  const [numeroPedido, setNumeroPedido] = useState('');
  const [identificadoEm, setIdentificadoEm] = useState('');
  const [motivo, setMotivo] = useState('Item sem solicitação de devolução');
  const [motivoLivre, setMotivoLivre] = useState('');
  const [observacao, setObservacao] = useState('');
  // "Enviado outro Item": ID digitado é o que deveria ter voltado (autofill
  // de peça/código pra conferência) — itemEntregueTexto é o que a pessoa
  // digita à mão sobre o que chegou errado, já que esse item não está
  // associado a esse pedido no sistema, não dá pra buscar.
  const [itemEsperado, setItemEsperado] = useState<ItemConferencia | null>(null);
  const [itemEntregueTexto, setItemEntregueTexto] = useState('');
  // Só Admin vê a opção — "enviar" normal (ModalDetalhe) já cobre o CX
  // mandar pro Admin; aqui é o atalho inverso, de abrir já mandando.
  const [prioridadeDireta, setPrioridadeDireta] = useState(false);
  const [criando, setCriando] = useState(false);
  const [erro, setErro] = useState('');
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent) => { if (e.key === 'Escape') onFechar(); };
    window.addEventListener('keydown', aoTeclar);
    return () => window.removeEventListener('keydown', aoTeclar);
  }, [onFechar]);

  const digitarCliente = (valor: string) => {
    setClienteNome(valor);
    setMostrarSugestoes(true);
    if (debounce.current) clearTimeout(debounce.current);
    debounce.current = setTimeout(async () => {
      try {
        const r: any = await Api.clientesBuscar(valor);
        setSugestoes(r.data);
      } catch { /* autocomplete falhar não deve travar o form */ }
    }, 250);
  };

  const escolherCliente = (c: ClienteBusca) => {
    setClienteNome(c.nome);
    setEndereco(c.enderecoCru || c.endereco);
    setMostrarSugestoes(false);
  };

  // Autofill de peça/código do ID digitado — só importa (e só busca) no
  // motivo "Enviado outro Item", onde o ID é o que deveria ter sido
  // coletado e a conferência com o que chegou é o ponto do motivo.
  useEffect(() => {
    if (motivo !== MOTIVO_ENVIADO_OUTRO_ITEM || !itemId.trim()) { setItemEsperado(null); return; }
    const timer = setTimeout(async () => {
      try {
        const r: any = await Api.buscarItemPorId(itemId.trim());
        setItemEsperado(r.data || null);
      } catch { setItemEsperado(null); }
    }, 400);
    return () => clearTimeout(timer);
  }, [itemId, motivo]);

  // Etiqueta física pra identificar o item em quarentena — mesma impressora/CSV
  // da Etiquetagem (ver enviarEtiquetas em service.ts), só com outro conteúdo:
  // código do card + motivo (igual ao selo que já aparece no card, ver
  // codigoMotivo), data de abertura, Item ID e cliente, no lugar das colunas
  // de item novo (ID/Código/Marca/Descrição/Qtd.).
  const montarEtiqueta = (quarentenaId: string, motivoFinal: string) => ({
    id: `${quarentenaId} · ${codigoMotivo(motivoFinal)}`,
    codigo: formatarData(hoje()),
    marca: itemId.trim(),
    descricao: clienteNome.trim(),
    qtd: 1,
  });

  // A etiqueta sempre sai junto — não existe mais "criar sem etiqueta": todo
  // card avulso precisa ser identificado fisicamente, com ou sem prioridade
  // direta pro CX (ver pedido do usuário — antes só acontecia clicando em
  // "Criar e imprimir etiqueta", separado de "Criar card"/"Criar e enviar
  // pro CX").
  const criar = async () => {
    const motivoFinal = motivo === OUTRO_MOTIVO ? motivoLivre.trim() : motivo;
    if (!motivoFinal) { setErro('Descreva o motivo.'); return; }
    if (!observacao.trim()) { setErro('Descreva a primeira observação.'); return; }
    if (motivo === MOTIVO_ENVIADO_OUTRO_ITEM && !itemId.trim()) {
      setErro('Informe o ID que deveria ser coletado.'); return;
    }
    setErro('');
    // Sem coluna própria pra "item entregue errado" — entra como mais uma
    // linha na observação, que já é pesquisável/visível no card normalmente.
    const observacaoFinal = motivo === MOTIVO_ENVIADO_OUTRO_ITEM && itemEntregueTexto.trim()
      ? `${observacao.trim()}\n\nItem entregue errado: ${itemEntregueTexto.trim()}`
      : observacao;
    setCriando(true);
    try {
      const r: any = await Api.abrirCardQuarentena({
        motivo: motivoFinal, observacao: observacaoFinal, clienteNome, endereco,
        itemId: itemId.trim() || undefined, identificadoEm: identificadoEm || undefined,
        numeroPedido: numeroPedido.trim() || undefined,
        enviarDiretoCX: (ehAdmin && prioridadeDireta) || undefined,
      });
      // O card já foi criado nesse ponto — se a impressão falhar (ex: Drive
      // fora do ar), não faz sentido esconder isso como se o card também não
      // tivesse sido criado: fecha o modal normalmente e avisa só da etiqueta.
      try {
        await Api.enviarEtiquetas('AVULSA', [montarEtiqueta(r.quarentenaId, motivoFinal)]);
        onCriado();
      } catch (errEtiqueta: any) {
        onCriado(`Card ${r.quarentenaId} criado, mas a etiqueta não pôde ser enviada pra impressão: ${errEtiqueta?.message || 'erro desconhecido'}.`);
      }
    } catch (err: any) { setErro(err?.message); }
    finally { setCriando(false); }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-6">
      {/* max-h + corpo com rolagem própria: com o motivo "Enviado outro Item"
          os campos extras (ID entregue) empurravam o rodapé de botões pra
          fora da tela, só alcançável dando zoom out. */}
      <div role="dialog" aria-modal="true" aria-labelledby="quarentena-avulso-titulo"
        className="bg-surface rounded-2xl w-full max-w-md max-h-[85vh] flex flex-col border border-border">
        <h2 id="quarentena-avulso-titulo" className="font-display text-lg font-bold px-6 pt-6 pb-4 flex-shrink-0">
          Abrir card avulso
        </h2>

        <div className="flex-1 overflow-y-auto custom-scrollbar px-6">
        {ehAdmin && (
          <label className="flex items-start gap-2.5 mb-4 p-3 rounded-lg border border-border cursor-pointer hover:bg-surface-alt transition-colors">
            <input type="checkbox" checked={prioridadeDireta}
              onChange={(e) => setPrioridadeDireta(e.target.checked)}
              className="mt-0.5 w-4 h-4 accent-danger flex-shrink-0" />
            <span className="text-sm min-w-0">
              <span className="font-semibold flex items-center gap-1.5 text-danger">
                <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0" /> Prioridade — enviar direto pro CX
              </span>
              <span className="block text-[11.5px] text-text-muted mt-0.5">
                O card já nasce em Em tratativa, direto na fila do CX, com selo de prioridade.
              </span>
            </span>
          </label>
        )}

        <label className="block text-sm font-semibold mb-1.5">Cliente</label>
        <div className="relative mb-4">
          <input value={clienteNome} onChange={(e) => digitarCliente(e.target.value)}
            onFocus={() => setMostrarSugestoes(true)} onBlur={() => setTimeout(() => setMostrarSugestoes(false), 150)}
            placeholder="Comece a digitar o nome cadastrado..."
            className="w-full h-11 px-3 rounded-lg border border-border bg-surface text-sm" />
          {mostrarSugestoes && sugestoes.length > 0 && (
            <div className="absolute z-10 mt-1 w-full rounded-lg border border-border bg-surface shadow-lg max-h-48 overflow-y-auto">
              {sugestoes.map((s) => (
                <button key={s.clienteId + s.enderecoCru} type="button" onClick={() => escolherCliente(s)}
                  className="w-full text-left px-3 py-2 text-[13px] hover:bg-surface-alt transition-colors">
                  <div className="font-semibold">{s.nome}</div>
                  <div className="text-[11.5px] text-text-muted truncate">{s.endereco || 'sem endereço cadastrado'}</div>
                </button>
              ))}
            </div>
          )}
        </div>

        <label className="block text-sm font-semibold mb-1.5">Endereço</label>
        <input value={endereco} onChange={(e) => setEndereco(e.target.value)}
          placeholder="Preenche sozinho ao escolher um cliente já cadastrado"
          className="w-full h-11 px-3 mb-4 rounded-lg border border-border bg-surface text-sm" />

        <div className="grid grid-cols-2 gap-3 mb-4">
          <div>
            <label className="block text-sm font-semibold mb-1.5">
              {motivo === MOTIVO_ENVIADO_OUTRO_ITEM ? 'ID que deveria ser coletado' : 'ID (opcional)'}
            </label>
            <input value={itemId} onChange={(e) => setItemId(e.target.value)}
              placeholder="Se souber o Item ID"
              className="w-full h-11 px-3 rounded-lg border border-border bg-surface text-sm" />
            {motivo === MOTIVO_ENVIADO_OUTRO_ITEM && itemId.trim() && (
              <p className="text-[11.5px] text-text-muted mt-1">
                {itemEsperado ? `Peça: ${itemEsperado.peca || '—'} · Código: ${itemEsperado.codigoFabrica || '—'}` : 'Item não encontrado no sistema.'}
              </p>
            )}
          </div>
          <div>
            <label className="block text-sm font-semibold mb-1.5">Número do pedido (opcional)</label>
            <input value={numeroPedido} onChange={(e) => setNumeroPedido(e.target.value)}
              placeholder="Se souber o número do pedido"
              className="w-full h-11 px-3 rounded-lg border border-border bg-surface text-sm" />
          </div>
        </div>
        <div className="mb-4">
          <label className="block text-sm font-semibold mb-1.5">Identificado em (opcional)</label>
          <DatePicker valor={identificadoEm} max={hoje()} onChange={setIdentificadoEm} opcional placeholder="Não informada" />
        </div>
        <p className="text-[11.5px] text-text-muted -mt-3 mb-4">
          Item retroativo? Preencha quando o problema foi identificado pra manter o histórico real de quanto tempo está parado.
        </p>

        <label className="block text-sm font-semibold mb-1.5">Motivo</label>
        <select value={motivo} onChange={(e) => setMotivo(e.target.value)}
          className="w-full h-11 px-3 mb-4 rounded-lg border border-border bg-surface text-sm">
          <option>Item sem solicitação de devolução</option>
          <option>Item sem histórico de compra</option>
          <option>Devolvido com Solicitação Negada</option>
          <option>Fora da politica -Sem Embalagem ou Danificada</option>
          <option>Fora da politica - Marcas de uso/aplicação</option>
          <option>{MOTIVO_ENVIADO_OUTRO_ITEM}</option>
          <option>{OUTRO_MOTIVO}</option>
        </select>
        {motivo === OUTRO_MOTIVO && (
          <input value={motivoLivre} onChange={(e) => setMotivoLivre(e.target.value)} placeholder="Descreva o motivo"
            className="w-full h-11 px-3 mb-4 rounded-lg border border-border bg-surface text-sm" />
        )}
        {motivo === MOTIVO_ENVIADO_OUTRO_ITEM && (
          <div className="mb-4">
            <label className="block text-sm font-semibold mb-1.5">ID que foi entregue (opcional)</label>
            <input value={itemEntregueTexto} onChange={(e) => setItemEntregueTexto(e.target.value)}
              placeholder="Peça e código do item que chegou por engano"
              className="w-full h-11 px-3 rounded-lg border border-border bg-surface text-sm" />
            <p className="text-[11.5px] text-text-muted mt-1">
              Esse item não está no sistema associado a esse pedido — digite peça e código à mão.
            </p>
          </div>
        )}

        <label className="block text-sm font-semibold mb-1.5">Primeira observação</label>
        <textarea value={observacao} onChange={(e) => setObservacao(e.target.value)} rows={3}
          className="w-full px-3 py-2 mb-4 rounded-lg border border-border bg-surface text-sm resize-none" />

        {erro && <div role="alert" className="mb-4 px-3 py-2 rounded-lg bg-danger-tint text-danger text-sm">{erro}</div>}
        </div>

        <div className="flex justify-end gap-2.5 px-6 py-4 border-t border-border flex-shrink-0">
          <button onClick={onFechar} className="h-10 px-4 rounded-lg border border-border text-sm font-semibold hover:bg-surface-alt transition-colors">Cancelar</button>
          <button onClick={criar} disabled={criando}
            title="Cria o card e já manda a etiqueta pra impressão (código do card, motivo, data, ID e cliente)"
            className={`flex items-center gap-1.5 h-10 px-4 rounded-lg text-white text-sm font-bold hover:opacity-90 transition-opacity disabled:opacity-60 ${
              ehAdmin && prioridadeDireta ? 'bg-danger' : 'bg-primary'}`}>
            <Printer className="w-3.5 h-3.5" />
            {criando ? 'Criando...' : ehAdmin && prioridadeDireta ? 'Criar e enviar pro CX' : 'Criar card'}
          </button>
        </div>
      </div>
    </div>
  );
}
