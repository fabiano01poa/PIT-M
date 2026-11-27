import { BellRing, Plus, Send, Users, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Api } from '../api';
import { ClienteBusca, LembreteAbertoResumo, LembreteLalamove } from '../types';
import { ModalRotaAvulsaLalamove } from './ModalRotaAvulsaLalamove';

/** Só os campos que o acionamento agrupado de fato lê (ver uso de acionandoGrupo abaixo) — permite montar o grupo a partir de um lembrete recém-criado sem inventar valor pros outros campos de LembreteLalamove. */
type ParaAcionarGrupo = Pick<LembreteLalamove, 'lembreteId' | 'itemId' | 'praca' | 'tipoRota' | 'clienteNome' | 'endereco'>;

const semAcento = (s: string) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/**
 * Operação > Lembretes: pontos que precisam sair por Lalamove.
 *
 * Nasce de dois jeitos — "Acionar como Lalamove" na auditoria (o item sai da
 * auditoria e fica esperando aqui, fora de qualquer rota) ou "Abrir lembrete
 * avulso". "Acionar" abre o mesmo formulário de rota avulsa do Lalamove; ao
 * lançar, a corrida é gravada e o card vai pra coluna de acionados.
 *
 * Mesma linguagem visual dos cards da Quarentena: contorno e faixa lateral na
 * cor da etapa, selo de há quanto tempo está parado.
 */

const COLUNAS = [
  { status: 'ABERTO', titulo: 'A acionar' },
  { status: 'ACIONADO', titulo: 'Acionados' },
] as const;

const ESTILO_STATUS: Record<string, { ponto: string; borda: string }> = {
  ABERTO: { ponto: 'bg-warning', borda: 'border-warning/45 border-l-warning hover:border-warning' },
  ACIONADO: { ponto: 'bg-success', borda: 'border-success/45 border-l-success hover:border-success' },
};

const SEVERIDADE_ESTILO: Record<string, string> = {
  OK: 'bg-success-tint text-success',
  ATENCAO: 'bg-warning-tint text-warning',
  PRIORIDADE: 'bg-danger-tint text-danger',
};
const SEVERIDADE_TEXTO: Record<string, string> = { OK: 'OK', ATENCAO: 'Atenção', PRIORIDADE: 'Prioridade' };

/** Timestamp gravado por agora() está em UTC — converte pro fuso local antes de virar dia. */
function diaMes(iso: string): string {
  return iso ? new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : '';
}

const hoje = () => new Date().toISOString().slice(0, 10);

export function PainelLembretes({ praca, tipoRota, sinalRecarregar, aoMudar }: {
  praca: 'SP' | 'MG'; tipoRota: 'CLIENTE' | 'FORNECEDOR'; sinalRecarregar: number; aoMudar: () => void;
}) {
  const [lembretes, setLembretes] = useState<LembreteLalamove[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [abrindoAvulso, setAbrindoAvulso] = useState(false);
  const [acionando, setAcionando] = useState<LembreteLalamove | null>(null);
  // Seleção pra acionar vários lembretes juntos (mesmo cliente) numa corrida
  // só — ver acionarLembretesLalamove em service.ts.
  const [selecionados, setSelecionados] = useState<Set<string>>(new Set());
  const [acionandoGrupo, setAcionandoGrupo] = useState<ParaAcionarGrupo[] | null>(null);
  const [confirmandoCancelar, setConfirmandoCancelar] = useState<string | null>(null);
  const [cancelando, setCancelando] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro('');
    try {
      const r: any = await Api.listarLembretesLalamove(praca);
      setLembretes(r.data);
    } catch (err: any) {
      setErro(err?.message || 'Não foi possível carregar os lembretes.');
    } finally {
      setCarregando(false);
    }
  }, [praca]);

  useEffect(() => { carregar(); }, [carregar, sinalRecarregar]);

  const depoisDeMudar = (mensagem: string) => {
    setAviso(mensagem);
    setSelecionados(new Set());
    carregar();
    aoMudar();
  };

  const clienteDoGrupo = lembretes.find((l) => selecionados.has(l.lembreteId))?.clienteNome;

  // Só deixa marcar lembrete do MESMO cliente que já está selecionado —
  // 1 corrida do Lalamove vai pra 1 endereço só (ver acionarLembretesLalamove
  // em service.ts, que recusa o resto). A praça nem precisa ser checada aqui:
  // esse painel já é de uma praça só.
  const podeSelecionar = (l: LembreteLalamove) =>
    !clienteDoGrupo || semAcento(l.clienteNome) === semAcento(clienteDoGrupo);

  const alternarSelecao = (l: LembreteLalamove) => {
    setSelecionados((atual) => {
      const novo = new Set(atual);
      if (novo.has(l.lembreteId)) novo.delete(l.lembreteId);
      else novo.add(l.lembreteId);
      return novo;
    });
  };

  const abrirAcionamentoGrupo = () => {
    const grupo = lembretes.filter((l) => selecionados.has(l.lembreteId));
    if (!grupo.length) return;
    setAviso('');
    setAcionandoGrupo(grupo);
  };

  const cancelar = async (l: LembreteLalamove) => {
    setCancelando(l.lembreteId);
    setErro('');
    try {
      const r: any = await Api.cancelarLembreteLalamove(l.lembreteId);
      setConfirmandoCancelar(null);
      const mensagem = r.itemVoltouPara === 'AGUARDANDO_AUDITORIA'
        ? `Lembrete ${l.lembreteId} cancelado — o item ${l.itemId} voltou pra auditoria.`
        : r.itemVoltouPara === 'PENDENTE'
        ? `Lembrete ${l.lembreteId} cancelado — o item ${l.itemId} voltou pra pendente (Rota do dia).`
        : `Lembrete ${l.lembreteId} cancelado.`;
      depoisDeMudar(mensagem);
    } catch (err: any) {
      setErro(err?.message || 'Não foi possível cancelar o lembrete.');
    } finally {
      setCancelando(null);
    }
  };

  // Acionado acumula pra sempre — mesma regra do Finalizado da Quarentena:
  // some da tela no dia seguinte (o registro continua valendo pro Dashboard,
  // só não polui mais essa tela de trabalho).
  const dadosColunas = useMemo(() => COLUNAS.map((col) => {
    const todosDaColuna = lembretes.filter((l) => l.status === col.status);
    const daColuna = col.status === 'ACIONADO'
      ? todosDaColuna.filter((l) => (l.acionadoEm || '').slice(0, 10) === hoje())
      : todosDaColuna;
    return { col, daColuna, ocultosHoje: todosDaColuna.length - daColuna.length };
  }), [lembretes]);

  // Mesma técnica da grade alinhada da Quarentena (TabQuarentena.tsx):
  // as 2 colunas compartilham as mesmas linhas do CSS Grid, então o card de
  // índice N de "A acionar" e o de índice N de "Acionados" ficam na mesma
  // altura — card menor acompanha o maior da própria linha em vez de cada
  // coluna crescer solta e desalinhar da outra (era isso que fazia um nome
  // de cliente mais longo "andar" o card pra baixo sem a coluna vizinha
  // acompanhar, sobrando espaço em branco estranho).
  const linhasDeCards = Math.max(1, ...dadosColunas.map(({ daColuna }) => daColuna.length));

  const renderCartao = (l: LembreteLalamove, style?: CSSProperties) => (
    <div key={l.lembreteId} style={style}
      className={`h-full p-4 rounded-2xl bg-surface border border-l-[3px] flex flex-col gap-2.5 transition-[color,border-color,box-shadow] hover:shadow-md ${
        selecionados.has(l.lembreteId) ? 'border-primary bg-primary-tint/30' : ESTILO_STATUS[l.status]?.borda || 'border-border'}`}>
      <div className="flex items-start justify-between gap-2">
        {l.status === 'ABERTO' && (
          <input type="checkbox" checked={selecionados.has(l.lembreteId)}
            disabled={!podeSelecionar(l)} onChange={() => alternarSelecao(l)}
            title={podeSelecionar(l) ? 'Selecionar pra acionar junto com outro(s)' : `Só dá pra combinar com lembrete de "${clienteDoGrupo}"`}
            className="mt-1 w-4 h-4 flex-shrink-0 accent-primary disabled:opacity-30" />
        )}
        {/* flex-1 é o que falta pro bloco nome/endereço ocupar o espaço
            inteiro entre o checkbox e os selos: sem ele, justify-between
            deixa cada lado no seu tamanho natural e, pra nome de tamanho
            médio (nem curto nem longo o bastante pra truncar), sobra um
            vão em branco enorme entre o nome e os selos à direita. */}
        <div className="min-w-0 flex-1">
          <div className="text-[13.5px] font-bold truncate">{l.clienteNome || 'Sem cliente'}</div>
          <div className="text-[11.5px] text-text-muted mt-0.5 truncate">{l.endereco || 'Sem endereço'}</div>
        </div>
        <div className="flex flex-col items-end gap-1 flex-shrink-0">
          <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-full bg-primary-tint text-primary">{l.lembreteId}</span>
          <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-full bg-surface-alt text-text-muted">
            {l.itemId || (l.origem === 'AVULSO' ? 'avulso' : 'sem ID')}
          </span>
        </div>
      </div>

      <div className="p-2.5 rounded-lg bg-surface-alt">
        {l.peca && <div className="text-xs font-bold truncate">{l.peca}</div>}
        <div className="text-[11.5px] text-text-muted mt-0.5 line-clamp-2">{l.observacao}</div>
      </div>

      {l.status === 'ABERTO' ? (
        <div className="flex items-center gap-2 mt-auto">
          <span className={`flex-shrink-0 text-[10.5px] font-bold px-2 py-0.5 rounded-full ${SEVERIDADE_ESTILO[l.severidade || 'OK']}`}>
            Aberto em {diaMes(l.abertoEm)} · {l.diasNoStatusAtual} dia{l.diasNoStatusAtual === 1 ? '' : 's'} · {SEVERIDADE_TEXTO[l.severidade || 'OK']}
          </span>
          <div className="ml-auto flex items-center gap-1.5">
            {confirmandoCancelar === l.lembreteId ? (
              <>
                <button onClick={() => setConfirmandoCancelar(null)}
                  className="h-8 px-2.5 rounded-lg border border-border text-[12px] font-semibold">Manter</button>
                <button onClick={() => cancelar(l)} disabled={cancelando === l.lembreteId}
                  className="h-8 px-2.5 rounded-lg bg-danger text-white text-[12px] font-bold disabled:opacity-60">
                  {cancelando === l.lembreteId ? 'Cancelando...'
                    : l.itemId && l.origem === 'AUDITORIA' ? 'Cancelar e devolver à auditoria'
                    : l.itemId && l.origem === 'QUARENTENA' ? 'Cancelar e devolver pra pendente'
                    : 'Confirmar cancelamento'}
                </button>
              </>
            ) : (
              <>
                <button onClick={() => setConfirmandoCancelar(l.lembreteId)} title="Cancelar lembrete"
                  className="h-8 w-8 flex items-center justify-center rounded-lg border border-border text-text-muted hover:text-danger">
                  <X className="w-3.5 h-3.5" />
                </button>
                <button onClick={() => { setAviso(''); setAcionando(l); }}
                  className="flex items-center gap-1.5 h-8 px-3 rounded-lg bg-primary text-white text-[12.5px] font-bold">
                  <Send className="w-3.5 h-3.5" /> Acionar
                </button>
              </>
            )}
          </div>
        </div>
      ) : (
        <span className="self-start mt-auto text-[10.5px] font-bold px-2 py-0.5 rounded-full bg-surface-alt text-text-muted">
          Acionado em {diaMes(l.acionadoEm)}{l.corridaId ? ` · corrida ${l.corridaId}` : ''}
        </span>
      )}
    </div>
  );

  return (
    <div>
      <div className="flex items-center gap-3 mb-5">
        <div>
          <h2 className="font-display text-[17px] font-bold">Lembretes de acionamento Lalamove · {praca}</h2>
          <p className="text-[12.5px] text-text-muted">
            Pontos tirados de uma rota pra sair por Lalamove. "Acionar" lança a corrida avulsa.
          </p>
        </div>
        <button onClick={() => setAbrindoAvulso(true)}
          className="ml-auto flex items-center gap-2 h-10 px-4 rounded-[10px] bg-primary text-white text-[13.5px] font-bold">
          <Plus className="w-[15px] h-[15px]" /> Abrir lembrete avulso
        </button>
      </div>

      {aviso && <div className="mb-4 px-4 py-2.5 rounded-lg bg-success-tint text-success text-sm font-medium">{aviso}</div>}
      {erro && <div className="mb-4 px-4 py-2.5 rounded-lg bg-danger-tint text-danger text-sm">{erro}</div>}

      {selecionados.size > 0 && (
        <div className="flex items-center gap-3 mb-4 px-4 py-2.5 rounded-lg bg-primary-tint text-primary">
          <Users className="w-4 h-4 flex-shrink-0" />
          <span className="text-[12.5px] font-semibold">
            {selecionados.size} lembrete{selecionados.size === 1 ? '' : 's'} selecionado{selecionados.size === 1 ? '' : 's'}
            {clienteDoGrupo ? ` — ${clienteDoGrupo}` : ''}
          </span>
          <button onClick={() => setSelecionados(new Set())} className="text-[12.5px] font-semibold hover:opacity-70">
            limpar
          </button>
          <button onClick={abrirAcionamentoGrupo}
            className="ml-auto flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-primary text-white text-[12.5px] font-bold hover:opacity-90">
            <Send className="w-3.5 h-3.5" /> Acionar junto{selecionados.size === 1 ? '' : 's'} numa corrida só
          </button>
        </div>
      )}

      {carregando ? (
        <p className="text-sm text-text-muted">Carregando...</p>
      ) : (
        // Grade rígida igual à da Quarentena: as 2 colunas compartilham as
        // mesmas linhas do CSS Grid (cabeçalho na linha 1, card de índice N
        // de qualquer coluna na linha N+2), então os cards ficam com a mesma
        // altura dentro de cada linha e alinhados entre si.
        <div className="grid gap-4" style={{
          gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
          gridTemplateRows: `auto repeat(${linhasDeCards}, auto)`,
        }}>
          {dadosColunas.map(({ col, daColuna, ocultosHoje }, colIndex) => (
            <div key={`cabecalho-${col.status}`} style={{ gridColumn: colIndex + 1, gridRow: 1 }}>
              <div className="flex items-center gap-2 px-1">
                <span className={`w-2 h-2 rounded-full ${ESTILO_STATUS[col.status].ponto}`} />
                <span className="text-[12.5px] font-bold uppercase tracking-wide text-text-muted">{col.titulo}</span>
                <span className="ml-auto text-xs font-bold text-text-faint">{daColuna.length}</span>
              </div>
              {ocultosHoje > 0 && (
                <p className="text-[11px] text-text-faint px-1 mt-1.5">
                  +{ocultosHoje} acionado(s) de outros dias — veja em Rota do dia &gt; Corridas lançadas ou no Dashboard
                </p>
              )}
            </div>
          ))}
          {dadosColunas.map(({ col, daColuna }, colIndex) => (
            !daColuna.length ? (
              <div key={`vazio-${col.status}`} style={{ gridColumn: colIndex + 1, gridRow: 2 }}
                className="px-3 py-6 rounded-2xl border border-dashed border-border text-center text-[12.5px] text-text-muted">
                {col.status === 'ABERTO' ? 'Nenhum ponto esperando acionamento nessa praça.' : 'Nenhum lembrete acionado hoje.'}
              </div>
            ) : daColuna.map((l, rowIndex) => renderCartao(l, { gridColumn: colIndex + 1, gridRow: rowIndex + 2 }))
          ))}
        </div>
      )}

      {abrindoAvulso && (
        <ModalLembreteAvulso praca={praca} tipoRota={tipoRota} onFechar={() => setAbrindoAvulso(false)}
          onCriado={(id, grupo) => {
            setAbrindoAvulso(false);
            // "Agrupar" marcado no form: já abre o acionamento combinado em
            // vez de só avisar que abriu — grupo[0] é o lembrete recém-criado
            // (tem clienteNome/endereco reais), o resto são os que já
            // estavam abertos pro mesmo cliente (ver ModalLembreteAvulso).
            if (grupo?.length) { setAviso(''); setAcionandoGrupo(grupo); return; }
            depoisDeMudar(`Lembrete ${id} aberto.`);
          }} />
      )}

      {acionando && (
        <ModalRotaAvulsaLalamove
          praca={acionando.praca}
          tipoRota={acionando.tipoRota || 'CLIENTE'}
          lembrete={{
            destinatario: acionando.clienteNome, ids: acionando.itemId, idsFixos: Boolean(acionando.itemId),
            endereco: acionando.endereco,
          }}
          lancar={(args) => Api.acionarLembreteLalamove(acionando.lembreteId, args)}
          onFechar={() => setAcionando(null)}
          onLancado={(corridaId) => {
            const id = acionando.lembreteId;
            setAcionando(null);
            depoisDeMudar(`Lembrete ${id} acionado — corrida ${corridaId} registrada.`);
          }}
        />
      )}

      {acionandoGrupo && (
        <ModalRotaAvulsaLalamove
          praca={acionandoGrupo[0].praca}
          tipoRota={acionandoGrupo[0].tipoRota || 'CLIENTE'}
          lembrete={{
            destinatario: acionandoGrupo[0].clienteNome,
            ids: acionandoGrupo.map((l) => l.itemId).filter(Boolean).join(';'),
            idsFixos: acionandoGrupo.every((l) => l.itemId),
            endereco: acionandoGrupo[0].endereco,
          }}
          lancar={(args) => Api.acionarLembretesLalamoveAgrupado(acionandoGrupo.map((l) => l.lembreteId), args)}
          onFechar={() => setAcionandoGrupo(null)}
          onLancado={(corridaId) => {
            const qtd = acionandoGrupo.length;
            setAcionandoGrupo(null);
            depoisDeMudar(`${qtd} lembrete${qtd === 1 ? '' : 's'} acionado${qtd === 1 ? '' : 's'} — corrida ${corridaId} registrada.`);
          }}
        />
      )}
    </div>
  );
}

/** Lembrete anotado à mão — mesma anatomia do "Abrir card avulso" da Quarentena. */
function ModalLembreteAvulso({ praca, tipoRota, onFechar, onCriado }: {
  praca: 'SP' | 'MG'; tipoRota: 'CLIENTE' | 'FORNECEDOR'; onFechar: () => void;
  onCriado: (lembreteId: string, agruparCom?: ParaAcionarGrupo[]) => void;
}) {
  const [clienteNome, setClienteNome] = useState('');
  const [endereco, setEndereco] = useState('');
  const [sugestoes, setSugestoes] = useState<ClienteBusca[]>([]);
  const [mostrarSugestoes, setMostrarSugestoes] = useState(false);
  const [itemId, setItemId] = useState('');
  const [peca, setPeca] = useState('');
  const [observacao, setObservacao] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pecaAutoPreenchida = useRef('');

  // Avisa, antes de criar, se o mesmo cliente já tem outro lembrete aberto
  // esperando acionamento — ver buscarLembretesAbertosPorCliente em
  // service.ts. Marcado por padrão: é a escolha melhor na maioria dos
  // casos (2 IDs do mesmo cliente combinados numa corrida só).
  const [lembretesAbertos, setLembretesAbertos] = useState<LembreteAbertoResumo[]>([]);
  const [agrupar, setAgrupar] = useState(true);
  useEffect(() => {
    const nome = clienteNome.trim();
    if (!nome) { setLembretesAbertos([]); return; }
    const timer = setTimeout(async () => {
      try {
        const r: any = await Api.lembretesAbertosDoCliente(nome);
        setLembretesAbertos(r.data || []);
      } catch { /* busca falhar não deve travar o form */ }
    }, 400);
    return () => clearTimeout(timer);
  }, [clienteNome]);

  // Mesma busca por ID usada na Rota avulsa Lalamove — puxa a peça pelo
  // histórico do item. Só sobrescreve o campo se ele ainda estiver vazio ou
  // com o valor que a própria busca preencheu antes (não some com o que o
  // usuário digitou à mão).
  useEffect(() => {
    const id = itemId.trim();
    if (!id) return;
    const timer = setTimeout(async () => {
      try {
        const r: any = await Api.buscarPecasPorId([id], tipoRota);
        const encontrada = r.data?.[id];
        if (encontrada) {
          setPeca((atual) => (!atual.trim() || atual === pecaAutoPreenchida.current ? encontrada : atual));
          pecaAutoPreenchida.current = encontrada;
        }
      } catch { /* busca falhar não deve travar o form */ }
    }, 400);
    return () => clearTimeout(timer);
  }, [itemId, tipoRota]);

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

  const criar = async () => {
    if (!clienteNome.trim()) { setErro('Informe o cliente ou destinatário.'); return; }
    if (!observacao.trim()) { setErro('Descreva o que precisa ser acionado.'); return; }
    setEnviando(true);
    setErro('');
    try {
      const r: any = await Api.abrirLembreteLalamove({
        praca, tipoRota, clienteNome, endereco, itemId: itemId.trim() || undefined, peca: peca.trim() || undefined, observacao,
      });
      if (agrupar && lembretesAbertos.length) {
        const comum = { clienteNome: clienteNome.trim(), endereco: endereco.trim(), praca, tipoRota };
        onCriado(r.lembreteId, [
          { lembreteId: r.lembreteId, itemId: itemId.trim(), ...comum },
          ...lembretesAbertos.map((m) => ({ lembreteId: m.lembreteId, itemId: m.itemId, ...comum })),
        ]);
        return;
      }
      onCriado(r.lembreteId);
    } catch (err: any) {
      setErro(err?.message || 'Não foi possível abrir o lembrete.');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-6">
      <div className="bg-surface rounded-2xl w-full max-w-md border border-border p-6">
        <h2 className="font-display text-lg font-bold mb-1 flex items-center gap-2">
          <BellRing className="w-[18px] h-[18px] text-primary" /> Abrir lembrete avulso
        </h2>
        <p className="text-[12.5px] text-text-muted mb-4">Praça {praca} · vai pra coluna "A acionar".</p>

        <label className="block text-sm font-semibold mb-1.5">Cliente ou destinatário</label>
        <div className="relative mb-4">
          <input value={clienteNome} onChange={(e) => digitarCliente(e.target.value)}
            onFocus={() => setMostrarSugestoes(true)} onBlur={() => setTimeout(() => setMostrarSugestoes(false), 150)}
            placeholder="Comece a digitar o nome cadastrado..."
            className="w-full h-11 px-3 rounded-lg border border-border bg-surface text-sm" />
          {mostrarSugestoes && sugestoes.length > 0 && (
            <div className="absolute z-10 mt-1 w-full rounded-lg border border-border bg-surface shadow-lg max-h-48 overflow-y-auto">
              {sugestoes.map((s) => (
                <button key={s.clienteId + s.enderecoCru} type="button" onClick={() => escolherCliente(s)}
                  className="w-full text-left px-3 py-2 text-[13px] hover:bg-surface-alt">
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
            <label className="block text-sm font-semibold mb-1.5">ID (opcional)</label>
            <input value={itemId} onChange={(e) => setItemId(e.target.value)} placeholder="Se souber o Item ID"
              className="w-full h-11 px-3 rounded-lg border border-border bg-surface text-sm" />
          </div>
          <div>
            <label className="block text-sm font-semibold mb-1.5">Peça (opcional)</label>
            <input value={peca} onChange={(e) => setPeca(e.target.value)}
              placeholder="Preenche sozinho se o ID tiver histórico"
              className="w-full h-11 px-3 rounded-lg border border-border bg-surface text-sm" />
          </div>
        </div>

        <label className="block text-sm font-semibold mb-1.5">O que precisa ser acionado</label>
        <textarea value={observacao} onChange={(e) => setObservacao(e.target.value)} rows={3}
          placeholder="Ex.: ponto saiu da rota da É Pra Já, acionar Lalamove amanhã cedo"
          className="w-full px-3 py-2 mb-4 rounded-lg border border-border bg-surface text-sm resize-none" />

        {lembretesAbertos.length > 0 && (
          <label className="flex items-start gap-2.5 p-3 mb-4 rounded-lg border border-primary/40 bg-primary-tint/30 cursor-pointer">
            <input type="checkbox" checked={agrupar} onChange={(e) => setAgrupar(e.target.checked)}
              className="mt-0.5 w-4 h-4 flex-shrink-0 accent-primary" />
            <span className="text-[12.5px]">
              <strong className="font-bold">
                Esse cliente já tem {lembretesAbertos.length} lembrete{lembretesAbertos.length === 1 ? '' : 's'} aberto{lembretesAbertos.length === 1 ? '' : 's'}
              </strong>
              {' '}({lembretesAbertos[0].peca || lembretesAbertos[0].itemId || 'sem peça'}
              {lembretesAbertos.length > 1 ? ` e mais ${lembretesAbertos.length - 1}` : ''}, há {lembretesAbertos[0].diasNoStatusAtual} dia{lembretesAbertos[0].diasNoStatusAtual === 1 ? '' : 's'}) —
              marcado, abre direto o acionamento combinado dos dois numa corrida só.
            </span>
          </label>
        )}

        {erro && <div className="mb-4 px-3 py-2 rounded-lg bg-danger-tint text-danger text-sm">{erro}</div>}

        <div className="flex justify-end gap-2.5">
          <button onClick={onFechar} className="h-10 px-4 rounded-lg border border-border text-sm font-semibold">Cancelar</button>
          <button onClick={criar} disabled={enviando} className="h-10 px-4 rounded-lg bg-primary text-white text-sm font-bold disabled:opacity-60">
            {enviando ? 'Abrindo...' : 'Abrir lembrete'}
          </button>
        </div>
      </div>
    </div>
  );
}
