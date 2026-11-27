import { Bell, CheckCheck, MessageSquareText, PackageCheck, ShieldAlert, Truck } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Api } from '../api';
import { useAuth } from '../auth/AuthContext';
import { CardMecanilog, CardQuarentena, CardQuarentenaFornecedor } from '../types';
import { cardEhMeu, carregarVistos, marcarVisto, temAtualizacaoNova, type MapaVistos } from '../utils/quarentenaVistos';
import { useNavegacao } from './NavegacaoContext';
import { ModalDetalheMecanilog } from './PainelMecanilog';
import { cardParado, ModalDetalheFornecedor } from './QuarentenaFornecedor';

const INTERVALO_MS = 180_000;
const CHAVE_LIDAS = 'pitm_notificacoes_lidas';
const TEMPO_SUMIR_LIDA_MS = 30 * 60_000;

/** id da quarentena -> timestamp (ms) de quando foi marcada como lida. */
type MapaLidas = Record<string, number>;

// Fica só no navegador de quem está usando (não é dado do banco) — cada
// pessoa marca como lida no seu próprio computador, sem afetar ninguém mais.
function carregarLidas(): MapaLidas {
  try {
    const bruto = JSON.parse(localStorage.getItem(CHAVE_LIDAS) || '{}');
    // Formato antigo (array de ids, sem horário) — vira "lida agora" pra não
    // sumir nem reaparecer tudo de uma vez só na primeira carga depois do deploy.
    if (Array.isArray(bruto)) {
      const agora = Date.now();
      return Object.fromEntries(bruto.map((id: string) => [id, agora]));
    }
    return bruto && typeof bruto === 'object' ? bruto : {};
  } catch { return {}; }
}
function salvarLidas(lidas: MapaLidas) {
  try { localStorage.setItem(CHAVE_LIDAS, JSON.stringify(lidas)); }
  catch { /* localStorage indisponível não pode quebrar a tela */ }
}

/**
 * Não lida sempre antes de lida (mantém a ordem de severidade de
 * selecionarNotificacoes dentro de cada grupo); lida some da lista 30min
 * depois de marcada — mas o registro em `lidas` nunca é apagado, senão o
 * card voltaria a aparecer como "não lida" de novo assim que sumisse.
 */
export function filtrarEOrdenarPorLeitura(
  notificacoes: CardQuarentena[], lidas: MapaLidas, agoraMs: number,
): CardQuarentena[] {
  const naoLidas: CardQuarentena[] = [];
  const lidasRecentes: CardQuarentena[] = [];
  for (const c of notificacoes) {
    const lidaEm = lidas[c.quarentenaId];
    if (!lidaEm) { naoLidas.push(c); continue; }
    if (agoraMs - lidaEm < TEMPO_SUMIR_LIDA_MS) lidasRecentes.push(c);
  }
  return [...naoLidas, ...lidasRecentes];
}

/**
 * Escolhe e ordena o que vira notificação. Separado do componente porque é a
 * parte que decide o número do badge — se errar aqui, o sino mente sobre a
 * urgência e ninguém percebe olhando a tela.
 *
 * Entram 3 grupos:
 *  - "atualizados": card Em tratativa que o OUTRO perfil (CX↔ADMIN) mexeu e
 *    quem está vendo ainda não abriu depois disso (mesmo temAtualizacaoNova
 *    do pontinho no card) — vêm primeiro, mais recente primeiro, porque são
 *    "acabou de acontecer", não "está demorando".
 *  - "novos": NOVO, ninguém aceitou.
 *  - "parados": parado há 2+ dias.
 * Um card nunca entra em "parados" se já entrou em "atualizados" — senão
 * apareceria duplicado. Card finalizado nunca entra. COMUNICADO só entra
 * pra Admin — é a única coluna que pode agir nele (cancelar a devolução no
 * pedido), avisar o CX sobre um card parado em Comunicado seria ruído.
 */
export function selecionarNotificacoes(
  cards: CardQuarentena[], meuPerfil: string, vistos: MapaVistos, ehAdmin = false,
): CardQuarentena[] {
  // O backend devolve TODO card de quarentena, inclusive o que não é meu
  // (dono_perfil de um EM_TRATATIVA enviado pro outro perfil) — só assim a
  // busca da Quarentena consegue achar ele depois de enviado (ver
  // TabQuarentena.tsx). Aqui, porém, card que nunca foi meu nunca pode virar
  // notificação, senão ADMIN é avisado de um card só do CX que nem chegou a
  // ser enviado, e vice-versa.
  const naoFinalizados = cards.filter((c) =>
    c.status !== 'FINALIZADO' && (c.status !== 'COMUNICADO' || ehAdmin) && cardEhMeu(c, meuPerfil));

  const atualizados = naoFinalizados.filter((c) =>
    c.status === 'EM_TRATATIVA' && c.atualizadoPorPerfil && c.atualizadoPorPerfil !== meuPerfil
    && temAtualizacaoNova(c, vistos));
  const idsAtualizados = new Set(atualizados.map((c) => c.quarentenaId));

  const novos = naoFinalizados.filter((c) => c.status === 'NOVO');
  const parados = naoFinalizados.filter((c) =>
    c.status !== 'NOVO' && c.diasNoStatusAtual >= 2 && !idsAtualizados.has(c.quarentenaId));

  const peso = (c: CardQuarentena) =>
    (c.severidade === 'PRIORIDADE' ? 2 : c.severidade === 'ATENCAO' ? 1 : 0);

  const urgentes = [...novos, ...parados].sort((a, b) => {
    const dif = peso(b) - peso(a);
    return dif !== 0 ? dif : b.diasNoStatusAtual - a.diasNoStatusAtual;
  });
  const recentes = [...atualizados].sort((a, b) => (a.atualizadoEm < b.atualizadoEm ? 1 : -1));

  return [...recentes, ...urgentes];
}

/**
 * Sino de notificações da Quarentena.
 *
 * Notifica o que precisa de AÇÃO, não tudo que está aberto — a contagem de
 * abertos já fica no menu lateral, e repetir o mesmo número aqui não diria
 * nada novo. Entram:
 *  - card Em tratativa que o OUTRO perfil (CX↔ADMIN) acabou de atualizar;
 *  - card NOVO: ninguém aceitou ainda, alguém precisa pegar;
 *  - card parado há 2+ dias (a severidade que a Quarentena já calcula).
 *
 * Visível pra qualquer perfil. Clicar leva pra Quarentena, mas só pra quem
 * tem acesso a ela — sem permissão o item fica informativo, sem link morto.
 */
export function Notificacoes() {
  const { sessao, permissoes } = useAuth();
  const irPara = useNavegacao();
  const [cards, setCards] = useState<CardQuarentena[]>([]);
  // Casos de fornecedor atribuídos a mim (ver QuarentenaFornecedor.tsx) —
  // qualquer perfil pode receber um, mesmo sem acesso à Quarentena em si, e
  // o sino é a única tela universal que todo mundo já vê. Sem conceito de
  // "lida" aqui: o item só some quando é finalizado (ver fluxo "mais simples"
  // do card de fornecedor), não quando a pessoa só dá uma olhada.
  const [cardsFornecedor, setCardsFornecedor] = useState<CardQuarentenaFornecedor[]>([]);
  const [verFornecedor, setVerFornecedor] = useState<CardQuarentenaFornecedor | null>(null);
  // Cards Mecanilog prontos pra embalagem (PRONTO_EMBALAGEM) — diferente do
  // fornecedor acima, só entra aqui quem de fato usa Mecanilog (tem a
  // permissão), não é universal. Mesmo espírito "sem conceito de lida": some
  // só quando o status muda, não quando a pessoa só dá uma olhada.
  const [cardsMecanilog, setCardsMecanilog] = useState<CardMecanilog[]>([]);
  const [verMecanilog, setVerMecanilog] = useState<CardMecanilog | null>(null);
  const [aberto, setAberto] = useState(false);
  const [lidas, setLidas] = useState<MapaLidas>(() => carregarLidas());
  const [vistos, setVistos] = useState<MapaVistos>(() => carregarVistos());
  const containerRef = useRef<HTMLDivElement>(null);

  const podeAbrirQuarentena = permissoes.includes('quarentena') && !!irPara;
  const temMecanilog = permissoes.includes('mecanilog');

  const carregarFornecedor = () => {
    Api.minhasQuarentenaFornecedor()
      .then((r: any) => setCardsFornecedor((r.data || []) as CardQuarentenaFornecedor[]))
      .catch(() => { /* silencioso: sino não pode derrubar o cabeçalho */ });
  };

  const carregarMecanilog = () => {
    if (!temMecanilog) return;
    Api.mecanilog()
      .then((r: any) => setCardsMecanilog((r.data || []) as CardMecanilog[]))
      .catch(() => { /* silencioso: sino não pode derrubar o cabeçalho */ });
  };

  useEffect(() => {
    let ativo = true;
    const carregar = () => {
      Api.quarentena()
        .then((r: any) => { if (ativo) setCards((r.data || []) as CardQuarentena[]); })
        .catch(() => { /* silencioso: sino não pode derrubar o cabeçalho */ });
      carregarFornecedor();
      carregarMecanilog();
    };
    let ultimaCarga = Date.now();
    const carregarSeVisivel = () => {
      // Aba escondida não precisa de sino atualizado — cada carga custa banda
      // do banco (egress do Supabase é cobrado por byte).
      if (document.hidden) return;
      ultimaCarga = Date.now();
      carregar();
    };
    carregar();
    const timer = setInterval(carregarSeVisivel, INTERVALO_MS);
    // Ao voltar pra aba, atualiza na hora — mas só se já passou um tempo.
    const aoVoltar = () => {
      if (!document.hidden && Date.now() - ultimaCarga >= INTERVALO_MS / 3) carregarSeVisivel();
    };
    document.addEventListener('visibilitychange', aoVoltar);
    return () => { ativo = false; clearInterval(timer); document.removeEventListener('visibilitychange', aoVoltar); };
  }, [temMecanilog]);

  const novosFornecedor = cardsFornecedor.filter((c) => c.status === 'NOVO');
  const prontosMecanilog = temMecanilog ? cardsMecanilog.filter((c) => c.status === 'PRONTO_EMBALAGEM') : [];

  // Fecha ao clicar fora — sem isso o painel fica preso na tela.
  useEffect(() => {
    if (!aberto) return;
    const aoClicar = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setAberto(false);
    };
    document.addEventListener('mousedown', aoClicar);
    return () => document.removeEventListener('mousedown', aoClicar);
  }, [aberto]);

  const selecionados = selecionarNotificacoes(cards, sessao?.perfil || '', vistos, permissoes.includes('admin'));
  const ordenados = filtrarEOrdenarPorLeitura(selecionados, lidas, Date.now());
  const naoLidas = selecionados.filter((c) => !lidas[c.quarentenaId]);
  const total = naoLidas.length + novosFornecedor.length + prontosMecanilog.length;

  // Marca lida (painel do sino) E visto (mesmo mapa que o pontinho do card em
  // TabQuarentena.tsx usa) juntos — pra uma notificação de "atualização do
  // outro perfil" não continuar tocando o sino depois que a pessoa já
  // dispensou ela por aqui, e vice-versa.
  const marcarComoLida = (card: CardQuarentena) => {
    setLidas((prev) => {
      if (prev[card.quarentenaId]) return prev;
      const novo = { ...prev, [card.quarentenaId]: Date.now() };
      salvarLidas(novo);
      return novo;
    });
    setVistos((atual) => marcarVisto(atual, card));
  };

  const marcarTodasComoLidas = () => {
    setLidas((prev) => {
      const agora = Date.now();
      const novo = { ...prev };
      for (const c of selecionados) if (!novo[c.quarentenaId]) novo[c.quarentenaId] = agora;
      salvarLidas(novo);
      return novo;
    });
    setVistos((atual) => selecionados.reduce((acc, c) => marcarVisto(acc, c), atual));
  };

  const abrirNotificacao = (card: CardQuarentena) => {
    marcarComoLida(card);
    if (!podeAbrirQuarentena) return;
    irPara!('quarentena');
    setAberto(false);
  };

  const abrirQuarentena = () => {
    if (!podeAbrirQuarentena) return;
    irPara!('quarentena');
    setAberto(false);
  };

  return (
    <div className="relative" ref={containerRef}>
      <button
        onClick={() => setAberto((v) => !v)}
        title={total ? `${total} card(s) de quarentena precisando de atenção` : 'Nada pendente na quarentena'}
        className="w-[38px] h-[38px] rounded-[10px] bg-surface-alt border border-border flex items-center justify-center text-text-muted hover:text-text relative"
      >
        <Bell className="w-[17px] h-[17px]" />
        {total > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-danger text-white text-[10.5px] font-bold flex items-center justify-center">
            {total > 9 ? '9+' : total}
          </span>
        )}
      </button>

      {aberto && (
        <div className="absolute right-0 top-[46px] w-[340px] max-h-[420px] rounded-xl border border-border bg-surface shadow-lg z-50 flex flex-col overflow-hidden">
          <div className="px-4 py-3 border-b border-border flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-warning flex-shrink-0" />
            <span className="text-[13px] font-bold">Quarentena</span>
            {total > 0 ? (
              <span className="text-[12px] text-text-muted ml-auto">{total} precisando de atenção</span>
            ) : ordenados.length > 0 ? (
              <span className="text-[11.5px] text-text-faint ml-auto">tudo lido</span>
            ) : null}
            {total > 0 && (
              <button onClick={marcarTodasComoLidas} title="Marcar todas como lidas"
                className="flex items-center gap-1 text-[11.5px] font-semibold text-primary">
                <CheckCheck className="w-3.5 h-3.5" /> ler todas
              </button>
            )}
          </div>

          <div className="flex-1 overflow-y-auto custom-scrollbar">
            {ordenados.length === 0 && novosFornecedor.length === 0 && prontosMecanilog.length === 0 && (
              <p className="px-4 py-6 text-[13px] text-text-muted text-center">
                Nada esperando ação na quarentena.
              </p>
            )}

            {ordenados.map((c) => {
              const eNovo = c.status === 'NOVO';
              const eTimeout = c.status === 'TIME_OUT';
              const eComunicado = c.status === 'COMUNICADO';
              const eAtualizacao = c.status === 'EM_TRATATIVA' && !!c.atualizadoPorPerfil
                && c.atualizadoPorPerfil !== sessao?.perfil;
              const lida = !!lidas[c.quarentenaId];
              const cor = c.severidade === 'PRIORIDADE' ? 'text-danger'
                : c.severidade === 'ATENCAO' ? 'text-warning' : 'text-text-muted';
              return (
                <button
                  key={c.quarentenaId}
                  onClick={() => abrirNotificacao(c)}
                  disabled={!podeAbrirQuarentena}
                  className={`w-full text-left px-4 py-3 border-b border-border hover:bg-surface-alt disabled:hover:bg-transparent disabled:cursor-default flex items-start gap-2 ${
                    lida ? 'opacity-55' : ''
                  }`}
                >
                  {!lida && <span className="w-1.5 h-1.5 rounded-full bg-primary mt-1.5 flex-shrink-0" />}
                  <div className={lida ? 'ml-3.5' : ''}>
                    <div className="flex items-center gap-2 mb-0.5">
                      <span className={`text-[10.5px] font-bold px-1.5 py-0.5 rounded-full flex items-center gap-1 ${
                        eAtualizacao ? 'bg-primary-tint text-primary'
                          : eNovo ? 'bg-primary-tint text-primary'
                          : eComunicado ? 'bg-lalamove-tint text-lalamove' : 'bg-warning-tint text-warning'
                      }`}>
                        {eAtualizacao && <MessageSquareText className="w-2.5 h-2.5" />}
                        {eAtualizacao ? 'NOVA OBSERVAÇÃO' : eNovo ? 'NOVO' : eTimeout ? 'TIME-OUT'
                          : eComunicado ? 'COMUNICADO' : 'EM TRATATIVA'}
                      </span>
                      <span className={`text-[11.5px] font-semibold ${eAtualizacao ? 'text-primary' : cor}`}>
                        {eAtualizacao ? `pelo ${c.atualizadoPorPerfil === 'ADMIN' ? 'Admin' : 'CX'}`
                          : c.diasNoStatusAtual === 0 ? 'hoje'
                          : `há ${c.diasNoStatusAtual} dia${c.diasNoStatusAtual > 1 ? 's' : ''}`}
                      </span>
                    </div>
                    <div className="text-[13px] font-semibold truncate">
                      {c.clienteNome || c.itemId || 'Card avulso'}
                    </div>
                    <div className="text-[12px] text-text-muted truncate">{c.motivoPrincipal}</div>
                  </div>
                </button>
              );
            })}

            {novosFornecedor.length > 0 && (
              <>
                <div className="px-4 pt-3 pb-1.5 flex items-center gap-1.5 bg-surface-alt/50">
                  <Truck className="w-3.5 h-3.5 text-text-muted flex-shrink-0" />
                  <span className="text-[11.5px] font-bold uppercase tracking-wide text-text-muted">Fornecedores</span>
                </div>
                {novosFornecedor.map((c) => (
                  <button key={c.quarentenaFornecedorId}
                    onClick={() => { setVerFornecedor(c); setAberto(false); }}
                    className="w-full text-left px-4 py-3 border-b border-border hover:bg-surface-alt flex items-start gap-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-danger mt-1.5 flex-shrink-0" />
                    <div>
                      <div className="flex items-center gap-2 mb-0.5">
                        <span className="text-[10.5px] font-bold px-1.5 py-0.5 rounded-full bg-danger-tint text-danger">NOVO</span>
                        <span className={`text-[11.5px] font-semibold ${cardParado(c) ? 'text-warning' : 'text-text-muted'}`}>
                          {c.diasAberto === 0 ? 'hoje' : `há ${c.diasAberto} dia${c.diasAberto > 1 ? 's' : ''}`}
                        </span>
                      </div>
                      <div className="text-[13px] font-semibold truncate">{c.clienteNome || c.itemId || 'Card de fornecedor'}</div>
                      <div className="text-[12px] text-text-muted truncate">{c.observacao}</div>
                    </div>
                  </button>
                ))}
              </>
            )}

            {prontosMecanilog.length > 0 && (
              <>
                <div className="px-4 pt-3 pb-1.5 flex items-center gap-1.5 bg-surface-alt/50">
                  <PackageCheck className="w-3.5 h-3.5 text-text-muted flex-shrink-0" />
                  <span className="text-[11.5px] font-bold uppercase tracking-wide text-text-muted">Mecanilog</span>
                </div>
                {prontosMecanilog.map((c) => (
                  <button key={c.mecanilogId}
                    onClick={() => { setVerMecanilog(c); setAberto(false); }}
                    className="w-full text-left px-4 py-3 border-b border-border hover:bg-surface-alt flex items-start gap-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-warning mt-1.5 flex-shrink-0" />
                    <div>
                      <div className="flex items-center gap-2 mb-0.5">
                        <span className="text-[10.5px] font-bold px-1.5 py-0.5 rounded-full bg-warning-tint text-warning">PRONTO PRA EMBALAGEM</span>
                      </div>
                      <div className="text-[13px] font-semibold truncate">{c.pedido || c.mecanilogId}</div>
                      <div className="text-[12px] text-text-muted truncate">Recebido pelo Estoque — pode imprimir a etiqueta.</div>
                    </div>
                  </button>
                ))}
              </>
            )}
          </div>

          {podeAbrirQuarentena && naoLidas.length > 0 && (
            <button onClick={abrirQuarentena}
              className="px-4 py-2.5 text-[12.5px] font-bold text-primary border-t border-border hover:bg-surface-alt">
              Abrir a Quarentena
            </button>
          )}
        </div>
      )}

      {verFornecedor && (
        <ModalDetalheFornecedor card={verFornecedor} onFechar={() => setVerFornecedor(null)}
          onAtualizado={() => { setVerFornecedor(null); carregarFornecedor(); }} />
      )}

      {/* Diferente do Fornecedor acima, onAtualizado aqui NUNCA fecha o painel
          sozinho (ver ModalDetalheMecanilog em PainelMecanilog.tsx) — Imprimir
          etiqueta precisa manter o card aberto pra permitir reimpressão. */}
      {verMecanilog && (
        <ModalDetalheMecanilog card={verMecanilog} onFechar={() => setVerMecanilog(null)}
          onAtualizado={carregarMecanilog} />
      )}
    </div>
  );
}
