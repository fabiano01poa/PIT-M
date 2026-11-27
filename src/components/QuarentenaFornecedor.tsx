import { ArrowDown, ArrowRightLeft, ArrowUp, ArrowUpDown, CheckCircle2, Clock, Maximize2, Minimize2, Trash2, X } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Api } from '../api';
import { useAuth } from '../auth/AuthContext';
import { CardQuarentenaFornecedor, Usuario } from '../types';
import { formatarDataCurta as formatarData } from '../utils/datas';

// Mesmo limiar de "parado" do aviso de card Novo da Quarentena de cliente
// (ver novosParados em TabQuarentena.tsx) — card de fornecedor sem reagir
// nesse prazo também merece destaque visual. Exportado: Notificacoes.tsx
// usa o mesmo critério no sino, sem duplicar o número.
export const DIAS_PARADO_ALERTA_FORNECEDOR = 3;
export function cardParado(c: CardQuarentenaFornecedor): boolean {
  return c.status === 'NOVO' && c.diasAberto >= DIAS_PARADO_ALERTA_FORNECEDOR;
}

// Mesma lógica de normalização de busca de TabQuarentena.tsx (sem acento,
// sem caixa) — pequena demais pra justificar compartilhar entre os dois
// arquivos, mas tem que se comportar igual.
const DIACRITICOS = new RegExp(`[${String.fromCharCode(0x0300)}-${String.fromCharCode(0x036f)}]`, 'g');
function paraBusca(s: string): string {
  return String(s || '').normalize('NFD').replace(DIACRITICOS, '').toLowerCase().trim().replace(/\s+/g, ' ');
}

/** Busca por ID do item, número da nota, nome do cliente ou código do card (QRF000012). */
export function filtrarCardsFornecedor(cards: CardQuarentenaFornecedor[], busca: string): CardQuarentenaFornecedor[] {
  const termos = paraBusca(busca).split(' ').filter(Boolean);
  if (!termos.length) return cards;
  return cards.filter((c) => {
    const campos = paraBusca(`${c.quarentenaFornecedorId} ${c.itemId} ${c.numeroNota} ${c.clienteNome}`);
    return termos.every((t) => campos.includes(t));
  });
}

export type OrdemColunaFornecedor = 'padrao' | 'recentes' | 'antigos';

/**
 * Mesma ideia de ordenarColuna em TabQuarentena.tsx: "recentes"/"antigos"
 * comparam a data de referência de cada coluna (abertoEm no Novo,
 * finalizadoEm no Finalizado) — não tem dataReferencia unificada aqui
 * porque esse fluxo não tem os status intermediários do de cliente.
 */
export function ordenarColunaFornecedor(
  cards: CardQuarentenaFornecedor[], ordem: OrdemColunaFornecedor, status: 'NOVO' | 'FINALIZADO',
): CardQuarentenaFornecedor[] {
  const dataDe = (c: CardQuarentenaFornecedor) => (status === 'FINALIZADO' ? c.finalizadoEm : c.abertoEm);
  if (ordem === 'recentes') return [...cards].sort((a, b) => (dataDe(a) < dataDe(b) ? 1 : -1));
  if (ordem === 'antigos') return [...cards].sort((a, b) => (dataDe(a) > dataDe(b) ? 1 : -1));
  return cards;
}

// Botão de ordenar coluna cicla nessa ordem a cada clique — mesmo ciclo e
// mesmos rótulos de TabQuarentena.tsx.
const CICLO_ORDEM: Record<OrdemColunaFornecedor, OrdemColunaFornecedor> = {
  padrao: 'recentes', recentes: 'antigos', antigos: 'padrao',
};
const ORDEM_ROTULO: Record<OrdemColunaFornecedor, string> = {
  padrao: 'Ordem padrão — clique pra recém-abertos primeiro',
  recentes: 'Recém-abertos primeiro (menos tempo no status) — clique pra mais antigos',
  antigos: 'Mais antigos primeiro (mais tempo no status) — clique pra voltar ao padrão',
};

/**
 * Tela de gestão (só Admin — ver permissão "quarentena_fornecedor" em
 * schema.ts) do fluxo separado de Quarentena de Fornecedor: item que voltou
 * pro estoque porque o fornecedor recusou a devolução. Bem mais simples que
 * a Quarentena de cliente — sem dono por perfil, sem time-out, sem CX. O
 * card já nasce atribuído a um usuário específico (qualquer perfil) e esse
 * usuário resolve direto pela notificação (ver Notificacoes.tsx), sem
 * precisar ter acesso a essa tela.
 *
 * Dados, busca e o botão de abrir card ficam em TabQuarentena.tsx (mesmo
 * lugar de sempre, visual idêntico ao de Clientes) — aqui só renderiza as
 * colunas Novo/Finalizado a partir do que já vem filtrado.
 */
export function PainelQuarentenaFornecedor({ cards, carregando, erro, busca, onLimparBusca, onAtualizado }: {
  cards: CardQuarentenaFornecedor[]; carregando: boolean; erro: string; busca: string;
  onLimparBusca: () => void; onAtualizado: () => void;
}) {
  const [selecionado, setSelecionado] = useState<CardQuarentenaFornecedor | null>(null);
  // Minimizar e ordenar são preferência de tela, independente por coluna —
  // mesmo padrão de colunasMinimizadas/ordemColunas em TabQuarentena.tsx.
  const [colunasMinimizadas, setColunasMinimizadas] = useState<Set<string>>(new Set());
  const alternarMinimizar = (status: string) => {
    setColunasMinimizadas((prev) => {
      const novo = new Set(prev);
      if (novo.has(status)) novo.delete(status); else novo.add(status);
      return novo;
    });
  };
  const [ordemColunas, setOrdemColunas] = useState<Record<string, OrdemColunaFornecedor>>({});
  const ordemDe = (status: string) => ordemColunas[status] || 'padrao';
  const alternarOrdem = (status: string) => {
    setOrdemColunas((prev) => ({ ...prev, [status]: CICLO_ORDEM[ordemDe(status)] }));
  };

  const visiveis = filtrarCardsFornecedor(cards, busca);
  const novos = ordenarColunaFornecedor(visiveis.filter((c) => c.status === 'NOVO'), ordemDe('NOVO'), 'NOVO');
  const finalizados = ordenarColunaFornecedor(
    visiveis.filter((c) => c.status === 'FINALIZADO'), ordemDe('FINALIZADO'), 'FINALIZADO');

  return (
    <div className="flex-1 overflow-auto p-8 custom-scrollbar">
      {erro && <div role="alert" className="mb-4 px-4 py-2.5 rounded-lg bg-danger-tint text-danger text-sm">{erro}</div>}
      {busca && (
        <div className="mb-4 flex items-center gap-2 text-[12.5px] text-text-muted">
          <span>
            <strong className="text-text">{visiveis.length}</strong> de {cards.length} card(s) para "{busca}"
          </span>
          <button onClick={onLimparBusca} className="font-semibold text-primary hover:opacity-70 transition-opacity">limpar</button>
        </div>
      )}

      {carregando ? (
        <p className="text-sm text-text-muted">Carregando...</p>
      ) : busca && !visiveis.length ? (
        <p className="text-sm text-text-muted">
          Nenhum card com "{busca}". A busca olha o código do card (QRF...), o ID do item, a nota e o cliente.
        </p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
          <Coluna titulo="Novo" cards={novos} onAbrir={setSelecionado}
            minimizada={colunasMinimizadas.has('NOVO')} onAlternarMinimizar={() => alternarMinimizar('NOVO')}
            ordem={ordemDe('NOVO')} onAlternarOrdem={() => alternarOrdem('NOVO')} />
          <Coluna titulo="Finalizado" cards={finalizados} onAbrir={setSelecionado}
            minimizada={colunasMinimizadas.has('FINALIZADO')} onAlternarMinimizar={() => alternarMinimizar('FINALIZADO')}
            ordem={ordemDe('FINALIZADO')} onAlternarOrdem={() => alternarOrdem('FINALIZADO')} />
        </div>
      )}

      {selecionado && (
        <ModalDetalheFornecedor card={selecionado} onFechar={() => setSelecionado(null)}
          onAtualizado={() => { setSelecionado(null); onAtualizado(); }} />
      )}
    </div>
  );
}

function Coluna({ titulo, cards, onAbrir, minimizada, onAlternarMinimizar, ordem, onAlternarOrdem }: {
  titulo: 'Novo' | 'Finalizado'; cards: CardQuarentenaFornecedor[]; onAbrir: (c: CardQuarentenaFornecedor) => void;
  minimizada: boolean; onAlternarMinimizar: () => void;
  ordem: OrdemColunaFornecedor; onAlternarOrdem: () => void;
}) {
  const eNovo = titulo === 'Novo';
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2 px-1">
        <span className={`w-2 h-2 rounded-full ${eNovo ? 'bg-danger' : 'bg-success'}`} />
        <span className="text-[12.5px] font-bold uppercase tracking-wide text-text-muted">{titulo}</span>
        <span className="text-xs font-bold text-text-faint">{cards.length}</span>
        <button onClick={onAlternarOrdem} title={ORDEM_ROTULO[ordem]}
          aria-label={`Ordenar coluna: ${ORDEM_ROTULO[ordem]}`}
          className={`ml-auto -m-1.5 w-8 h-8 flex items-center justify-center rounded-lg transition-colors ${
            ordem === 'padrao' ? 'text-text-faint hover:text-text hover:bg-surface-alt'
              : 'text-primary bg-primary-tint hover:opacity-80'
          }`}>
          {ordem === 'recentes' ? <ArrowDown className="w-3.5 h-3.5" />
            : ordem === 'antigos' ? <ArrowUp className="w-3.5 h-3.5" />
              : <ArrowUpDown className="w-3.5 h-3.5" />}
        </button>
        <button onClick={onAlternarMinimizar}
          title={minimizada ? 'Expandir os cards' : 'Minimizar os cards'}
          aria-label={minimizada ? 'Expandir os cards' : 'Minimizar os cards'}
          className="-m-1.5 w-8 h-8 flex items-center justify-center rounded-lg text-text-faint hover:text-text hover:bg-surface-alt transition-colors">
          {minimizada ? <Maximize2 className="w-3.5 h-3.5" /> : <Minimize2 className="w-3.5 h-3.5" />}
        </button>
      </div>
      {cards.length === 0 && <p className="text-[12.5px] text-text-faint px-1">Nenhum card.</p>}
      {cards.map((c) => {
        const parado = cardParado(c);
        return minimizada ? (
        <button key={c.quarentenaFornecedorId} onClick={() => onAbrir(c)}
          className={`text-left px-3 py-2 rounded-[14px] bg-surface border border-border border-l-2 flex items-center gap-2 transition-[border-color,box-shadow] hover:shadow-md ${
            eNovo ? 'border-l-danger hover:border-danger' : 'border-l-success hover:border-success'
          }`}>
          {parado && <Clock className="w-3 h-3 text-warning flex-shrink-0" />}
          <span className="text-[12.5px] font-semibold truncate flex-1">
            {c.clienteNome || c.itemId || 'Sem item'} — {c.observacao}
          </span>
          <span className="text-[11px] font-semibold text-primary flex-shrink-0 whitespace-nowrap">{c.quarentenaFornecedorId}</span>
        </button>
      ) : (
        <button key={c.quarentenaFornecedorId} onClick={() => onAbrir(c)}
          className={`text-left p-[14px] rounded-[14px] bg-surface border border-border border-l-2 transition-[border-color,box-shadow] hover:shadow-md ${
            eNovo ? 'border-l-danger hover:border-danger' : 'border-l-success hover:border-success'
          }`}>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] font-semibold truncate">{c.clienteNome || c.itemId || 'Sem item vinculado'}</span>
            <span className="text-[11px] font-semibold text-primary flex-shrink-0 whitespace-nowrap">{c.quarentenaFornecedorId}</span>
          </div>
          {c.numeroNota && <div className="text-[11.5px] text-text-faint mt-0.5">Nota {c.numeroNota}</div>}
          <div className="text-[12px] text-text-muted mt-1.5 line-clamp-2">{c.observacao}</div>
          <div className={`flex items-center gap-1 text-[11px] mt-1.5 ${parado ? 'text-warning font-semibold' : 'text-text-faint'}`}>
            {parado && <Clock className="w-2.5 h-2.5 flex-shrink-0" />}
            {eNovo
              ? `Atribuído a ${c.atribuidoParaNome} · há ${c.diasAberto} dia${c.diasAberto === 1 ? '' : 's'}`
              : `Resolvido por ${c.finalizadoPorNome} em ${formatarData(c.finalizadoEm)}`}
          </div>
        </button>
      );
      })}
    </div>
  );
}

export function ModalNovoCardFornecedor({ onFechar, onCriado }: { onFechar: () => void; onCriado: () => void }) {
  const [itemId, setItemId] = useState('');
  const [numeroNota, setNumeroNota] = useState('');
  const [observacao, setObservacao] = useState('');
  const [atribuidoPara, setAtribuidoPara] = useState('');
  const [usuarios, setUsuarios] = useState<Usuario[]>([]);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');

  useEffect(() => {
    Api.usuarios().then((r: any) => setUsuarios((r.data || []).filter((u: Usuario) => u.ativo))).catch(() => {});
  }, []);

  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent) => { if (e.key === 'Escape') onFechar(); };
    window.addEventListener('keydown', aoTeclar);
    return () => window.removeEventListener('keydown', aoTeclar);
  }, [onFechar]);

  const criar = async () => {
    if (!observacao.trim()) { setErro('Descreva a observação.'); return; }
    if (!atribuidoPara) { setErro('Escolha pra quem transferir o card.'); return; }
    setEnviando(true);
    try {
      await Api.abrirCardQuarentenaFornecedor({
        itemId: itemId.trim() || undefined, numeroNota: numeroNota.trim() || undefined, observacao, atribuidoPara,
      });
      onCriado();
    } catch (err: any) { setErro(err?.message); }
    finally { setEnviando(false); }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-6">
      <div role="dialog" aria-modal="true" aria-labelledby="qf-novo-titulo"
        className="bg-surface rounded-2xl w-full max-w-md border border-border p-6">
        <h2 id="qf-novo-titulo" className="font-display text-lg font-bold mb-4">Abrir card de fornecedor</h2>

        <div className="grid grid-cols-2 gap-3 mb-4">
          <div>
            <label className="block text-sm font-semibold mb-1.5">ID (opcional)</label>
            <input value={itemId} onChange={(e) => setItemId(e.target.value)} placeholder="Se souber o Item ID"
              className="w-full h-11 px-3 rounded-lg border border-border bg-surface text-sm" />
          </div>
          <div>
            <label className="block text-sm font-semibold mb-1.5">Número da nota (opcional)</label>
            <input value={numeroNota} onChange={(e) => setNumeroNota(e.target.value)} placeholder="Se souber a nota"
              className="w-full h-11 px-3 rounded-lg border border-border bg-surface text-sm" />
          </div>
        </div>

        <label className="block text-sm font-semibold mb-1.5">Observação</label>
        <textarea value={observacao} onChange={(e) => setObservacao(e.target.value)} rows={3}
          placeholder="O que aconteceu com esse item"
          className="w-full px-3 py-2 mb-4 rounded-lg border border-border bg-surface text-sm resize-none" />

        <label className="block text-sm font-semibold mb-1.5">Transferir para</label>
        <select value={atribuidoPara} onChange={(e) => setAtribuidoPara(e.target.value)}
          className="w-full h-11 px-3 mb-1.5 rounded-lg border border-border bg-surface text-sm">
          <option value="">Selecione o responsável...</option>
          {usuarios.map((u) => (
            <option key={u.usuario_id} value={u.usuario_id}>{u.nome} ({u.perfil})</option>
          ))}
        </select>
        <p className="text-[11.5px] text-text-muted mb-4">
          O card some da sua tela e aparece como "Novo" pra essa pessoa, mesmo sem ela ter acesso à Quarentena.
        </p>

        {erro && <div role="alert" className="mb-4 px-3 py-2 rounded-lg bg-danger-tint text-danger text-sm">{erro}</div>}

        <div className="flex justify-end gap-2.5">
          <button onClick={onFechar} className="h-10 px-4 rounded-lg border border-border text-sm font-semibold hover:bg-surface-alt transition-colors">Cancelar</button>
          <button onClick={criar} disabled={enviando}
            className="h-10 px-4 rounded-lg bg-primary text-white text-sm font-bold hover:opacity-90 transition-opacity disabled:opacity-60">
            {enviando ? 'Criando...' : 'Criar e transferir'}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Compartilhado entre a tela de gestão (Admin, acima) e o sino de
 * notificações (Notificacoes.tsx) — quem recebe o card pode não ter acesso
 * a essa tela, então o sino abre este mesmo modal direto, sem navegar.
 */
export function ModalDetalheFornecedor({ card, onFechar, onAtualizado }: {
  card: CardQuarentenaFornecedor; onFechar: () => void; onAtualizado: () => void;
}) {
  const { sessao, permissoes } = useAuth();
  // Quem abre pelo sino de notificações pode não ter a permissão
  // quarentena_fornecedor (ver comentário da tela de gestão acima) — ehAdmin
  // é a mesma checagem que já esconde reatribuir/excluir na tela de gestão.
  const ehAdmin = permissoes.includes('admin');
  const souResponsavel = card.status === 'NOVO' && card.atribuidoPara === sessao?.usuario_id;
  const [observacao, setObservacao] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');
  const [reatribuindo, setReatribuindo] = useState(false);
  const [usuarios, setUsuarios] = useState<Usuario[]>([]);
  const [novoResponsavel, setNovoResponsavel] = useState('');
  const [confirmandoExclusao, setConfirmandoExclusao] = useState(false);

  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent) => { if (e.key === 'Escape') onFechar(); };
    window.addEventListener('keydown', aoTeclar);
    return () => window.removeEventListener('keydown', aoTeclar);
  }, [onFechar]);

  useEffect(() => {
    if (!reatribuindo) return;
    Api.usuarios().then((r: any) => setUsuarios((r.data || []).filter((u: Usuario) => u.ativo))).catch(() => {});
  }, [reatribuindo]);

  const finalizar = async () => {
    if (!observacao.trim()) { setErro('Descreva como foi resolvido.'); return; }
    setEnviando(true);
    try {
      await Api.finalizarCardQuarentenaFornecedor(card.quarentenaFornecedorId, observacao);
      onAtualizado();
    } catch (err: any) { setErro(err?.message); }
    finally { setEnviando(false); }
  };

  const confirmarReatribuicao = async () => {
    if (!novoResponsavel) { setErro('Escolha pra quem transferir.'); return; }
    setErro('');
    setEnviando(true);
    try {
      await Api.reatribuirCardQuarentenaFornecedor(card.quarentenaFornecedorId, novoResponsavel);
      onAtualizado();
    } catch (err: any) { setErro(err?.message); }
    finally { setEnviando(false); }
  };

  const excluir = async () => {
    setEnviando(true);
    try { await Api.excluirCardQuarentenaFornecedor(card.quarentenaFornecedorId); onAtualizado(); }
    catch (err: any) { setErro(err?.message); }
    finally { setEnviando(false); }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-6">
      <div role="dialog" aria-modal="true" aria-labelledby="qf-detalhe-titulo"
        className="bg-surface rounded-2xl w-full max-w-md border border-border p-6">
        <div className="flex items-center gap-2 mb-4">
          <h2 id="qf-detalhe-titulo" className="font-display text-lg font-bold flex-1 truncate">
            {card.clienteNome || card.itemId || 'Card de fornecedor'}
          </h2>
          <button onClick={onFechar} title="Fechar" aria-label="Fechar"
            className="w-9 h-9 flex items-center justify-center rounded-lg text-text-muted hover:text-text hover:bg-surface-alt transition-colors flex-shrink-0">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex items-center gap-2 mb-4 flex-wrap">
          <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-primary-tint text-primary">{card.quarentenaFornecedorId}</span>
          {card.itemId && <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-full bg-surface-alt text-text-muted">{card.itemId}</span>}
          {card.numeroNota && <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-full bg-surface-alt text-text-muted">Nota {card.numeroNota}</span>}
          {cardParado(card) && (
            <span className="flex items-center gap-1 text-[10.5px] font-bold px-2 py-0.5 rounded-full bg-warning-tint text-warning">
              <Clock className="w-2.5 h-2.5" /> Parado há {card.diasAberto} dias
            </span>
          )}
        </div>

        <Campo rotulo="Observação">{card.observacao}</Campo>
        <Campo rotulo="Atribuído a">
          <div className="flex items-center gap-2">
            <span>{card.atribuidoParaNome}</span>
            {ehAdmin && card.status === 'NOVO' && !reatribuindo && (
              <button onClick={() => { setReatribuindo(true); setErro(''); }}
                className="flex items-center gap-1 text-[11.5px] font-semibold text-primary hover:opacity-70 transition-opacity">
                <ArrowRightLeft className="w-3 h-3" /> Reatribuir
              </button>
            )}
          </div>
          {reatribuindo && (
            <div className="mt-2 flex items-center gap-2">
              <select value={novoResponsavel} onChange={(e) => setNovoResponsavel(e.target.value)}
                className="flex-1 h-9 px-2.5 rounded-lg border border-border bg-surface text-[13px]">
                <option value="">Selecione o responsável...</option>
                {usuarios.map((u) => (
                  <option key={u.usuario_id} value={u.usuario_id}>{u.nome} ({u.perfil})</option>
                ))}
              </select>
              <button onClick={() => { setReatribuindo(false); setNovoResponsavel(''); }} disabled={enviando}
                className="h-9 px-3 rounded-lg border border-border text-[13px] font-semibold hover:bg-surface-alt transition-colors flex-shrink-0">
                Cancelar
              </button>
              <button onClick={confirmarReatribuicao} disabled={enviando}
                className="h-9 px-3 rounded-lg bg-primary text-white text-[13px] font-bold hover:opacity-90 transition-opacity disabled:opacity-60 flex-shrink-0">
                {enviando ? 'Salvando...' : 'Confirmar'}
              </button>
            </div>
          )}
        </Campo>
        <Campo rotulo="Aberto por">{card.abertoPorNome} em {formatarData(card.abertoEm)}</Campo>

        {card.status === 'FINALIZADO' ? (
          <>
            <Campo rotulo="Resolvido por">{card.finalizadoPorNome} em {formatarData(card.finalizadoEm)}</Campo>
            <Campo rotulo="Como foi resolvido">{card.resolucaoObservacao}</Campo>
          </>
        ) : souResponsavel ? (
          <div className="mt-3">
            <label className="block text-sm font-semibold mb-1.5">Como foi resolvido</label>
            <textarea value={observacao} onChange={(e) => setObservacao(e.target.value)} rows={3}
              className="w-full px-3 py-2 mb-3 rounded-lg border border-border bg-surface text-sm resize-none" />
            <div className="flex justify-end">
              <button onClick={finalizar} disabled={enviando}
                className="h-10 px-4 rounded-lg bg-success text-white text-sm font-bold hover:opacity-90 transition-opacity disabled:opacity-60 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4" /> {enviando ? 'Finalizando...' : 'Finalizar'}
              </button>
            </div>
          </div>
        ) : (
          <p className="mt-3 px-3 py-2.5 rounded-lg bg-surface-alt text-[12.5px] text-text-muted">
            Esperando {card.atribuidoParaNome} resolver.
          </p>
        )}

        {erro && <div role="alert" className="mt-3 px-3 py-2 rounded-lg bg-danger-tint text-danger text-sm">{erro}</div>}

        {ehAdmin && (
          confirmandoExclusao ? (
            <div className="mt-4 -mx-6 -mb-6 px-5 py-4 rounded-b-2xl bg-danger-tint flex items-center justify-between gap-2.5 flex-wrap">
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
          ) : (
            <div className="mt-4 pt-3 border-t border-border flex justify-start">
              <button onClick={() => setConfirmandoExclusao(true)} title="Excluir de vez — só admin" aria-label="Excluir de vez"
                className="w-10 h-10 rounded-lg text-danger hover:bg-danger-tint transition-colors flex items-center justify-center flex-shrink-0">
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          )
        )}
      </div>
    </div>
  );
}

function Campo({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <div className="py-2 border-b border-border last:border-b-0">
      <div className="text-[10px] font-bold uppercase tracking-wider text-text-faint">{rotulo}</div>
      <div className="text-[13px] mt-0.5">{children}</div>
    </div>
  );
}
