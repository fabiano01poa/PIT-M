import { Download, Search, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Cell, Pie, PieChart, ResponsiveContainer } from 'recharts';
import { Api, FiltroDashboard } from '../api';
import { useTheme } from '../theme/ThemeContext';
import { CardQuarentena, DashboardData, QuarentenaExtraida } from '../types';
import { formatarData } from '../utils/datas';
import { exportarQuarentenasCSV, exportarQuarentenasXLSX } from '../utils/exporting';
import {
  BarraAnimada, Card, CORES_CLARO, CORES_ESCURO, FiltroDropdown, Kpi, mesAtual, normalizarDashboard,
} from './DashboardCompartilhado';
import { DateRangePicker } from './DateRangePicker';
import { Header } from './Header';
import { filtrarCards } from './TabQuarentena';

const ESTILO_STATUS_BADGE: Record<string, string> = {
  NOVO: 'bg-danger-tint text-danger',
  EM_TRATATIVA: 'bg-warning-tint text-warning',
  TIME_OUT: 'bg-primary-tint text-primary',
  FINALIZADO: 'bg-success-tint text-success',
};

/**
 * Campo de histórico de quarentena: digita um cliente ou ID e mostra TODOS os
 * cards dele, de qualquer data — ignora o filtro de data/praça da tela de
 * propósito, mesmo espírito do BuscaRotas em Custos de Rota ("quem busca um
 * cliente/ID quer o histórico inteiro, não o recorte do painel"). Carrega o
 * histórico completo uma vez só e filtra no navegador, reaproveitando a mesma
 * busca por ID/cliente/código já usada no Kanban de Quarentena.
 */
function BuscaHistoricoQuarentena() {
  const [q, setQ] = useState('');
  const [aberto, setAberto] = useState(false);
  const [todos, setTodos] = useState<CardQuarentena[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    Api.quarentena()
      .then((r: any) => setTodos(r.data || []))
      .catch((err: any) => setErro(err?.message || 'Não foi possível carregar o histórico.'))
      .finally(() => setCarregando(false));
  }, []);

  useEffect(() => {
    const aoClicarFora = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setAberto(false);
    };
    document.addEventListener('mousedown', aoClicarFora);
    return () => document.removeEventListener('mousedown', aoClicarFora);
  }, []);

  const termo = q.trim();
  const resultado = useMemo(
    () => (termo.length >= 3 ? filtrarCards(todos, termo) : []),
    [todos, termo],
  );

  return (
    <div className="relative ml-auto" ref={ref}>
      <div className="flex items-center gap-2 h-9 pl-3 pr-2 rounded-lg border border-border bg-surface w-[280px]">
        <Search className="w-3.5 h-3.5 text-text-muted flex-shrink-0" />
        <input value={q} onChange={(e) => { setQ(e.target.value); setAberto(true); }} onFocus={() => setAberto(true)}
          placeholder="Histórico por ID ou cliente..." autoComplete="off"
          className="flex-1 min-w-0 bg-transparent text-[12.5px] font-semibold outline-none placeholder:font-normal" />
        {q && (
          <button onClick={() => setQ('')} title="Limpar busca" className="p-0.5 rounded-full hover:bg-surface-alt text-text-faint">
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {aberto && termo.length >= 3 && (
        <div className="absolute right-0 z-20 top-[calc(100%+6px)] w-[420px] max-w-[90vw] max-h-[440px] overflow-y-auto custom-scrollbar rounded-2xl border border-border bg-surface shadow-lg">
          {carregando && <p className="px-4 py-3 text-[12.5px] text-text-muted">Carregando histórico...</p>}
          {!carregando && erro && <p className="px-4 py-3 text-[12.5px] text-danger">{erro}</p>}
          {!carregando && !erro && !resultado.length && (
            <p className="px-4 py-3 text-[12.5px] text-text-muted">Nenhum card de quarentena pra "{termo}".</p>
          )}
          {!carregando && !erro && resultado.length > 0 && (
            <>
              <div className="px-4 py-2.5 text-[11.5px] text-text-muted border-b border-border sticky top-0 bg-surface">
                {resultado.length} card(s) de quarentena pra "{termo}" — histórico completo, sem o filtro da tela
              </div>
              {resultado.map((c) => (
                <div key={c.quarentenaId} className="px-4 py-3 border-b border-border last:border-b-0">
                  <div className="flex items-center gap-2 mb-1">
                    <span className={`text-[10.5px] font-bold px-1.5 py-0.5 rounded-full ${ESTILO_STATUS_BADGE[c.status] || 'bg-surface-alt text-text-muted'}`}>
                      {c.status.replace('_', ' ')}
                    </span>
                    <span className="text-[11px] font-bold text-primary">{c.quarentenaId}</span>
                  </div>
                  <div className="text-[13px] font-semibold truncate">{c.clienteNome || 'Sem cliente'}</div>
                  <div className="text-[12px] text-text-muted truncate">{c.motivoPrincipal}</div>
                  <div className="text-[11px] text-text-faint mt-1">
                    Aberto {formatarData(c.abertoEm)}
                    {c.finalizadoEm && ` · Fechado ${formatarData(c.finalizadoEm)}`}
                    {c.resolucaoTipo && ` · ${c.resolucaoTipo}`}
                  </div>
                </div>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** "Quarentenas" do Centro de Custos — clientes com mais quarentena, motivos e histórico por cliente/ID. */
export function DashboardQuarentena() {
  const { escuro } = useTheme();
  const cores = escuro ? CORES_ESCURO : CORES_CLARO;

  const padrao = useMemo(() => mesAtual(), []);
  const [dataInicio, setDataInicio] = useState<string | undefined>(padrao.inicio);
  const [dataFim, setDataFim] = useState<string | undefined>(padrao.fim);
  // Quarentena é sempre fluxo de cliente — "Fornecedor" nem existe aqui.
  const [tipoRota, setTipoRota] = useState<'TODOS' | 'CLIENTE'>('TODOS');
  const [praca, setPraca] = useState<'TODOS' | 'SP' | 'MG'>('TODOS');

  const filtro: FiltroDashboard = useMemo(() => ({
    dataInicio, dataFim,
    tipoRota: tipoRota === 'TODOS' ? undefined : tipoRota,
    praca: praca === 'TODOS' ? undefined : praca,
  }), [dataInicio, dataFim, tipoRota, praca]);

  const [dados, setDados] = useState<DashboardData | null>(null);
  const [erro, setErro] = useState('');
  const [clienteQuarentenaSelecionado, setClienteQuarentenaSelecionado] = useState<DashboardData['clientesComMaisQuarentena'][number] | null>(null);
  const [motivoSelecionado, setMotivoSelecionado] = useState<DashboardData['quarentenaPorMotivo'][number] | null>(null);
  const [baixandoQuarentena, setBaixandoQuarentena] = useState<'CSV' | 'XLSX' | null>(null);
  const [erroExtracao, setErroExtracao] = useState('');

  useEffect(() => {
    setDados(null);
    setErro('');
    Api.dashboard(filtro).then((r: any) => setDados(normalizarDashboard(r.data))).catch((err) => setErro(err?.message));
  }, [filtro]);

  // A extração busca na hora em vez de vir junto do /dashboard: é a lista
  // inteira de casos do recorte, e carregar isso a cada troca de filtro
  // deixaria a tela lenta pra quem nunca baixa.
  const baixarQuarentenas = async (formato: 'CSV' | 'XLSX') => {
    setBaixandoQuarentena(formato);
    setErroExtracao('');
    try {
      const r: any = await Api.dashboardQuarentenas(filtro);
      const linhas: QuarentenaExtraida[] = r.data || [];
      if (!linhas.length) {
        setErroExtracao('Nenhum caso de quarentena nesse filtro.');
        return;
      }
      const nome = `Quarentenas_${dataInicio}_a_${dataFim}`;
      if (formato === 'CSV') exportarQuarentenasCSV(linhas, `${nome}.csv`);
      else exportarQuarentenasXLSX(linhas, `${nome}.xlsx`);
    } catch (err: any) {
      setErroExtracao(err?.message || 'Não foi possível montar a extração.');
    } finally {
      setBaixandoQuarentena(null);
    }
  };

  return (
    <div className="flex-1 flex flex-col h-screen overflow-hidden">
      <Header titulo="Quarentenas" subtitulo="Clientes com mais casos, motivos mais comuns e histórico por cliente/ID" />
      <div className="flex-1 overflow-auto p-8 custom-scrollbar">
      <div className="flex items-center gap-3 mb-5 flex-wrap">
        <DateRangePicker inicio={dataInicio} fim={dataFim} onChange={(inicio, fim) => { setDataInicio(inicio); setDataFim(fim); }} />
        <FiltroDropdown rotulo="Operação" valor={tipoRota} onChange={setTipoRota}
          opcoes={[
            { valor: 'TODOS', rotulo: 'Toda operação' },
            { valor: 'CLIENTE', rotulo: 'Cliente' },
          ]} />
        <FiltroDropdown rotulo="Praça" valor={praca} onChange={setPraca}
          opcoes={[
            { valor: 'TODOS', rotulo: 'SP + MG' },
            { valor: 'SP', rotulo: 'SP' },
            { valor: 'MG', rotulo: 'MG' },
          ]} />
        <BuscaHistoricoQuarentena />
      </div>

      {erro && <div className="mb-4 px-4 py-2.5 rounded-lg bg-danger-tint text-danger text-sm">{erro}</div>}

      {!dados ? (
        <p className="text-sm text-text-muted">Carregando...</p>
      ) : (
        <>
          <div className="grid grid-cols-4 gap-4 mb-5">
            <Kpi titulo="Quarentena em aberto" valor={String(dados.quarentenaAberta)} />
            <Kpi titulo="Em time-out" valor={String(dados.quarentenaEmTimeout)}
              sub="esperando confirmação de Cliente Comunicado" destaque={dados.quarentenaEmTimeout > 0 ? 'warning' : undefined} />
            <Kpi titulo="Comunicados ao cliente" valor={String(dados.quarentenaComunicadaCliente)}
              sub="encerrados por falta de retorno, nesse recorte" />
            <Kpi titulo="Taxa de reacionamento" valor={`${(dados.taxaReacionamento * 100).toFixed(0)}%`} />
          </div>

          {/* Extração dos casos de quarentena: mesmo recorte de data, praça e
              operação dos 2 cards abaixo, pra levar pra planilha sem abrir
              card por card na tela de Quarentena. */}
          <div className="flex items-center justify-between gap-3 mb-2.5 flex-wrap">
            <span className="text-[13.5px] font-bold">Extração</span>
            <div className="flex items-center gap-2">
              {erroExtracao && <span className="text-[12px] text-danger">{erroExtracao}</span>}
              <button onClick={() => baixarQuarentenas('CSV')} disabled={baixandoQuarentena !== null}
                className="flex items-center gap-2 h-9 px-3.5 rounded-lg border border-border text-[12.5px] font-semibold disabled:opacity-60">
                <Download className="w-3.5 h-3.5" />
                {baixandoQuarentena === 'CSV' ? 'Baixando...' : 'Extração CSV'}
              </button>
              <button onClick={() => baixarQuarentenas('XLSX')} disabled={baixandoQuarentena !== null}
                className="flex items-center gap-2 h-9 px-3.5 rounded-lg border border-border text-[12.5px] font-semibold disabled:opacity-60">
                <Download className="w-3.5 h-3.5" />
                {baixandoQuarentena === 'XLSX' ? 'Baixando...' : 'Extração XLSX'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 items-start">
            <Card titulo="Quarentena por motivo" sub="Clique numa cor ou fatia pra ver os clientes">
              <div className="flex items-center gap-5 mt-1">
                <ResponsiveContainer width={110} height={110}>
                  <PieChart>
                    <Pie data={dados.quarentenaPorMotivo} dataKey="qtd" innerRadius={38} outerRadius={52} paddingAngle={2}
                      isAnimationActive animationDuration={800} animationBegin={100} animationEasing="ease-out"
                      cursor="pointer" onClick={(entry: any) => setMotivoSelecionado(entry?.payload ?? entry)}>
                      {dados.quarentenaPorMotivo.map((_, i) => (
                        <Cell key={i} fill={[cores.primary, cores.warning, cores.danger, cores.success][i % 4]} />
                      ))}
                    </Pie>
                  </PieChart>
                </ResponsiveContainer>
                <div className="flex flex-col gap-2.5">
                  {dados.quarentenaPorMotivo.map((m, i) => (
                    <button key={i} onClick={() => setMotivoSelecionado(m)}
                      className="flex items-center gap-2 text-[11.5px] text-text-muted hover:text-text group">
                      <span className="w-2.5 h-2.5 rounded-sm flex-shrink-0" style={{ background: [cores.primary, cores.warning, cores.danger, cores.success][i % 4] }} />
                      <span className="group-hover:underline">{m.motivo} · {m.qtd}</span>
                    </button>
                  ))}
                  {!dados.quarentenaPorMotivo.length && <p className="text-sm text-text-muted">Sem casos nesse filtro.</p>}
                </div>
              </div>
            </Card>

            <Card titulo="Clientes com mais quarentena" sub="Clique num cliente pra ver os motivos mais comuns dele">
              <div className="flex flex-col gap-3.5 mt-1">
                {dados.clientesComMaisQuarentena.map((c, i) => {
                  const max = dados.clientesComMaisQuarentena[0]?.qtd || 1;
                  return (
                    <button key={i} onClick={() => setClienteQuarentenaSelecionado(c)}
                      className="text-left group">
                      <div className="flex justify-between mb-1.5 text-[12.5px]">
                        <span className="truncate max-w-[180px] group-hover:text-primary group-hover:underline">{c.cliente}</span>
                        <span className="font-bold text-text-muted">{c.qtd}</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-surface-alt">
                        <BarraAnimada pct={(c.qtd / max) * 100} className="h-1.5 rounded-full bg-warning" />
                      </div>
                    </button>
                  );
                })}
                {!dados.clientesComMaisQuarentena.length && <p className="text-sm text-text-muted">Sem casos nesse filtro.</p>}
              </div>
            </Card>
          </div>
        </>
      )}

      {clienteQuarentenaSelecionado && (
        <ModalMotivosCliente dados={clienteQuarentenaSelecionado} cores={cores} onFechar={() => setClienteQuarentenaSelecionado(null)} />
      )}
      {motivoSelecionado && (
        <ModalClientesMotivo dados={motivoSelecionado} onFechar={() => setMotivoSelecionado(null)} />
      )}
      </div>
    </div>
  );
}

/** Detalhe de 1 cliente da lista "Clientes com mais quarentena" — motivo já vem pronto (agrupado) do Dashboard, sem chamada extra. */
function ModalMotivosCliente({ dados, cores, onFechar }: {
  dados: DashboardData['clientesComMaisQuarentena'][number];
  cores: { primary: string; success: string; warning: string; danger: string };
  onFechar: () => void;
}) {
  const paleta = [cores.primary, cores.warning, cores.danger, cores.success];
  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-6">
      <div className="bg-surface rounded-2xl w-full max-w-md border border-border">
        <div className="px-6 py-4 border-b border-border flex items-center justify-between">
          <div>
            <h2 className="font-display text-lg font-bold">{dados.cliente}</h2>
            <p className="text-[12.5px] text-text-muted mt-0.5">{dados.qtd} caso(s) de quarentena nesse filtro</p>
          </div>
          <button onClick={onFechar} className="text-text-muted"><X className="w-5 h-5" /></button>
        </div>
        <div className="p-6">
          <div className="flex items-center gap-5">
            <ResponsiveContainer width={120} height={120}>
              <PieChart>
                <Pie data={dados.porMotivo} dataKey="qtd" innerRadius={40} outerRadius={56} paddingAngle={2}
                  isAnimationActive animationDuration={800} animationBegin={100} animationEasing="ease-out">
                  {dados.porMotivo.map((_, i) => <Cell key={i} fill={paleta[i % 4]} />)}
                </Pie>
              </PieChart>
            </ResponsiveContainer>
            <div className="flex flex-col gap-2.5">
              {dados.porMotivo.map((m, i) => (
                <div key={i} className="flex items-center gap-2 text-[12px] text-text-muted">
                  <span className="w-2.5 h-2.5 rounded-sm flex-shrink-0" style={{ background: paleta[i % 4] }} />
                  {m.motivo} · {m.qtd}
                </div>
              ))}
              {!dados.porMotivo.length && <p className="text-sm text-text-muted">Sem motivo registrado.</p>}
            </div>
          </div>
        </div>
        <div className="px-6 py-4 border-t border-border flex items-center justify-end">
          <button onClick={onFechar} className="h-10 px-4 rounded-lg border border-border text-sm font-semibold">Fechar</button>
        </div>
      </div>
    </div>
  );
}

/** Contra-mão de ModalMotivosCliente — clicou numa cor/fatia de "Quarentena por motivo", vê quais clientes tiveram esse motivo. */
function ModalClientesMotivo({ dados, onFechar }: {
  dados: DashboardData['quarentenaPorMotivo'][number];
  onFechar: () => void;
}) {
  const clientes = dados.clientes || [];
  const max = clientes[0]?.qtd || 1;
  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-6">
      <div className="bg-surface rounded-2xl w-full max-w-md max-h-[80vh] flex flex-col border border-border">
        <div className="px-6 py-4 border-b border-border flex items-center justify-between flex-shrink-0">
          <div>
            <h2 className="font-display text-lg font-bold">{dados.motivo}</h2>
            <p className="text-[12.5px] text-text-muted mt-0.5">{dados.qtd} caso(s) de quarentena nesse filtro</p>
          </div>
          <button onClick={onFechar} className="text-text-muted flex-shrink-0"><X className="w-5 h-5" /></button>
        </div>
        <div className="p-6 overflow-y-auto custom-scrollbar flex-1">
          <div className="flex flex-col gap-3.5">
            {clientes.map((c, i) => (
              <div key={i}>
                <div className="flex justify-between mb-1.5 text-[12.5px]">
                  <span className="truncate max-w-[220px]">{c.cliente}</span>
                  <span className="font-bold text-text-muted">{c.qtd}</span>
                </div>
                <div className="h-1.5 rounded-full bg-surface-alt">
                  <BarraAnimada pct={(c.qtd / max) * 100} className="h-1.5 rounded-full bg-primary" />
                </div>
              </div>
            ))}
            {!clientes.length && (
              <p className="text-sm text-text-muted">Nenhum cliente identificado nesses casos (avulso sem cadastro vinculado).</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
