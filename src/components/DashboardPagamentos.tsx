import { Download, FileText } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Api, FiltroDashboard } from '../api';
import { useTheme } from '../theme/ThemeContext';
import { ComparativoTrimestral, PagamentoProvedorMes, TrimestreComparativo } from '../types';
import { exportarComparativoTrimestralPDF, exportarRelatorioRotasXLSX } from '../utils/exporting';
import { Card, CORES_CLARO, CORES_ESCURO, FiltroDropdown, formatoMoeda, Kpi, mesAtual } from './DashboardCompartilhado';
import { DateRangePicker } from './DateRangePicker';
import { Header } from './Header';

const rotuloProvedor = (p: string) => (p === 'EPJ' ? 'É Pra Já' : p === 'LALAMOVE' ? 'Lalamove' : p);

const formatarPercentual = (v: number) => `${v.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;

function rotuloMes(mes: string): string {
  const [ano, m] = mes.split('-').map(Number);
  if (!ano || !m) return mes;
  return new Date(ano, m - 1, 1).toLocaleDateString('pt-BR', { month: 'short', year: 'numeric' });
}

function situacaoTrimestre(t: TrimestreComparativo): string {
  if (t.origem === 'PROJECAO') return 'Projeção';
  if (t.origem === 'HISTORICO') return 'Antes do PIT-M';
  return t.completo ? 'Fechado' : 'Em andamento';
}

function TooltipTrimestre({ active, payload }: any) {
  if (!active || !payload?.length) return null;
  const t: TrimestreComparativo | undefined = payload[0]?.payload;
  if (!t) return null;
  return (
    <div className="rounded-lg border border-border bg-surface px-3 py-2 text-[12px] shadow-lg">
      <div className="font-bold mb-1">{t.rotulo}</div>
      <div className="text-text-muted">Custo: {formatoMoeda(t.custoTotal)}</div>
      <div className="text-text-muted">Pontos: {t.pontosTotal}</div>
      <div className="text-text-muted">Custo médio/ponto: {formatoMoeda(t.custoMedioPorPonto)}</div>
      {t.origem === 'PROJECAO' && <div className="text-warning mt-1 font-semibold">Projeção — não é dado real</div>}
      {t.origem === 'SISTEMA' && !t.completo && <div className="text-text-faint mt-1">Trimestre ainda em andamento</div>}
    </div>
  );
}

/**
 * "Pagamentos" do Centro de Custos — fechamento de custo por provedor, mês a
 * mês. O mesmo card de gráfico também é o comparativo trimestral (botão
 * "Trimestral" dentro do card): histórico pré-PIT-M (fixo, sempre SP + É Pra
 * Já — ver getComparativoTrimestral no service) vs. o sistema, com tendência/
 * projeção e comparação entre 2 trimestres quaisquer.
 */
export function DashboardPagamentos() {
  const { escuro } = useTheme();
  const cores = escuro ? CORES_ESCURO : CORES_CLARO;
  const paleta = [cores.primary, cores.success, cores.warning, cores.danger];

  const padrao = useMemo(() => mesAtual(), []);
  const [dataInicio, setDataInicio] = useState<string | undefined>(padrao.inicio);
  const [dataFim, setDataFim] = useState<string | undefined>(padrao.fim);
  const [praca, setPraca] = useState<'TODOS' | 'SP' | 'MG'>('TODOS');
  const [provedor, setProvedor] = useState<'TODOS' | 'EPJ' | 'LALAMOVE'>('TODOS');

  const filtro: FiltroDashboard = useMemo(() => ({
    dataInicio, dataFim,
    praca: praca === 'TODOS' ? undefined : praca,
    provedor: provedor === 'TODOS' ? undefined : provedor,
  }), [dataInicio, dataFim, praca, provedor]);

  const [dados, setDados] = useState<PagamentoProvedorMes[] | null>(null);
  const [erro, setErro] = useState('');
  const [baixandoRelatorio, setBaixandoRelatorio] = useState(false);
  const [erroRelatorio, setErroRelatorio] = useState('');

  const [modo, setModo] = useState<'MENSAL' | 'TRIMESTRAL'>('MENSAL');
  const [trimestral, setTrimestral] = useState<ComparativoTrimestral | null>(null);
  const [erroTrimestral, setErroTrimestral] = useState('');
  const [mostrarProjecao, setMostrarProjecao] = useState(false);
  const [comparando, setComparando] = useState(false);
  const [chaveA, setChaveA] = useState('');
  const [chaveB, setChaveB] = useState('');

  useEffect(() => {
    setDados(null);
    setErro('');
    Api.dashboardPagamentos(filtro)
      .then((r: any) => setDados(Array.isArray(r.data) ? r.data : []))
      .catch((err: any) => setErro(err?.message));
  }, [filtro]);

  // Comparativo trimestral não usa o filtro da tela — é sempre SP + É Pra
  // Já, mesmo escopo do histórico pré-PIT-M, com todos os meses disponíveis.
  useEffect(() => {
    Api.comparativoTrimestral()
      .then((r: any) => setTrimestral(r.data))
      .catch((err: any) => setErroTrimestral(err?.message || 'Não foi possível carregar o comparativo trimestral.'));
  }, []);

  // O relatório busca na hora em vez de vir junto do /pagamentos: é a lista
  // de pontos inteira do recorte, e carregar isso a cada troca de filtro
  // deixaria a tela lenta pra quem nunca baixa. XLSX com 2 abas (Resumo +
  // Histórico detalhado) — ver exportarRelatorioRotasXLSX.
  const baixarRelatorioRotas = async () => {
    setBaixandoRelatorio(true);
    setErroRelatorio('');
    try {
      const r: any = await Api.dashboardRelatorioRotasDetalhado(filtro);
      const pontos = r.data || [];
      if (!pontos.length) {
        setErroRelatorio('Nenhum ponto de rota nesse filtro.');
        return;
      }
      exportarRelatorioRotasXLSX(pontos, `Relatorio_Rotas_${dataInicio}_a_${dataFim}.xlsx`);
    } catch (err: any) {
      setErroRelatorio(err?.message || 'Não foi possível montar o relatório.');
    } finally {
      setBaixandoRelatorio(false);
    }
  };

  const meses = useMemo(() => [...new Set((dados || []).map((d) => d.mes))].sort(), [dados]);
  const provedores = useMemo(() => [...new Set((dados || []).map((d) => d.provedor))].sort(), [dados]);
  const porChave = useMemo(() => {
    const m = new Map<string, number>();
    for (const d of dados || []) m.set(`${d.mes}|${d.provedor}`, d.total);
    return m;
  }, [dados]);
  const grafico = useMemo(() => meses.map((mes) => {
    const linha: Record<string, any> = { mes };
    for (const p of provedores) linha[p] = porChave.get(`${mes}|${p}`) || 0;
    return linha;
  }), [meses, provedores, porChave]);

  const ultimoMes = meses[meses.length - 1];
  const penultimoMes = meses[meses.length - 2];
  const linhasTabela = useMemo(
    () => [...(dados || [])].sort((a, b) => (b.mes.localeCompare(a.mes) || a.provedor.localeCompare(b.provedor))),
    [dados],
  );

  const trimestres = trimestral?.trimestres || [];
  const historico = trimestres[0];
  const ultimoCompleto = useMemo(
    () => [...trimestres].reverse().find((t) => t.origem === 'SISTEMA' && t.completo),
    [trimestres],
  );

  // Padrão do comparativo A/B: histórico vs. último trimestre completo do
  // sistema (ou o mais recente disponível, se ainda não houver nenhum completo).
  useEffect(() => {
    if (!trimestres.length || chaveA) return;
    setChaveA(trimestres[0].chave);
    setChaveB((ultimoCompleto || trimestres[trimestres.length - 1]).chave);
  }, [trimestres, ultimoCompleto, chaveA]);

  const graficoTrimestral: TrimestreComparativo[] = useMemo(() => {
    const futuros = mostrarProjecao ? (trimestral?.projecao?.trimestresFuturos || []) : [];
    return [...trimestres, ...futuros];
  }, [trimestres, trimestral, mostrarProjecao]);

  const linhasTrimestralTabela = useMemo(() => [...graficoTrimestral].reverse(), [graficoTrimestral]);

  const trimestreA = trimestres.find((t) => t.chave === chaveA);
  const trimestreB = trimestres.find((t) => t.chave === chaveB);
  const deltaTrimestre = trimestreA && trimestreB ? {
    custo: trimestreB.custoTotal - trimestreA.custoTotal,
    custoPct: trimestreA.custoTotal ? ((trimestreB.custoTotal - trimestreA.custoTotal) / trimestreA.custoTotal) * 100 : null,
    pontos: trimestreB.pontosTotal - trimestreA.pontosTotal,
    custoPorPonto: trimestreB.custoMedioPorPonto - trimestreA.custoMedioPorPonto,
  } : null;

  // Economia já realizada (histórico vs. último trimestre do sistema já
  // fechado) — independente do par escolhido em "Comparar trimestres",
  // vira a frase de impacto sempre visível no modo Trimestral. Custo/3 =
  // custo médio mensal, já que cada trimestre aqui é sempre 3 meses.
  const deltaRealizado = historico && ultimoCompleto ? {
    custo: historico.custoTotal - ultimoCompleto.custoTotal,
    custoPct: historico.custoTotal ? ((historico.custoTotal - ultimoCompleto.custoTotal) / historico.custoTotal) * 100 : null,
    mensalAntes: historico.custoTotal / 3,
    mensalDepois: ultimoCompleto.custoTotal / 3,
  } : null;

  // Camadas de linha sobre as barras: "linhaReal"/"linhaProjetada" desenham a
  // tendência (sólida até o último trimestre real, tracejada daí pra frente —
  // o ponto de fronteira entra nas duas pra elas se conectarem sem buraco) e
  // "linhaComparativo" liga só o par A/B escolhido (os outros pontos ficam
  // null e o connectNulls do Line ignora o vão entre eles).
  const dadosGraficoComLinhas = useMemo(() => {
    let ultimoRealIdx = -1;
    graficoTrimestral.forEach((t, i) => { if (t.origem !== 'PROJECAO') ultimoRealIdx = i; });
    return graficoTrimestral.map((t, i) => ({
      ...t,
      linhaReal: i <= ultimoRealIdx ? t.custoTotal : null,
      linhaProjetada: i >= ultimoRealIdx ? t.custoTotal : null,
      linhaComparativo: comparando && (t.chave === chaveA || t.chave === chaveB) ? t.custoTotal : null,
    }));
  }, [graficoTrimestral, comparando, chaveA, chaveB]);

  const corComparativo = deltaTrimestre && deltaTrimestre.custo <= 0 ? cores.success : cores.warning;

  const baixarPdfTrimestral = () => {
    exportarComparativoTrimestralPDF({
      trimestres: graficoTrimestral,
      comparando, trimestreA, trimestreB, delta: deltaTrimestre,
      projecao: trimestral?.projecao ? {
        economiaPorTrimestre: trimestral.projecao.economiaPorTrimestre,
        economiaAcumuladaProjetada: trimestral.projecao.economiaAcumuladaProjetada,
      } : null,
      mostrarProjecao,
    });
  };

  return (
    <div className="flex-1 flex flex-col h-screen overflow-hidden">
      <Header titulo="Pagamentos" subtitulo="Fechamento de custo por provedor, mês a mês" />
      <div className="flex-1 overflow-auto p-8 custom-scrollbar">
      <div className="flex items-center gap-3 mb-5 flex-wrap">
        {modo === 'MENSAL' ? (
          <>
            <DateRangePicker inicio={dataInicio} fim={dataFim} onChange={(inicio, fim) => { setDataInicio(inicio); setDataFim(fim); }} />
            <FiltroDropdown rotulo="Praça" valor={praca} onChange={setPraca}
              opcoes={[
                { valor: 'TODOS', rotulo: 'SP + MG' },
                { valor: 'SP', rotulo: 'SP' },
                { valor: 'MG', rotulo: 'MG' },
              ]} />
            <FiltroDropdown rotulo="Provedor" valor={provedor} onChange={setProvedor}
              opcoes={[
                { valor: 'TODOS', rotulo: 'Todo provedor' },
                { valor: 'EPJ', rotulo: 'É Pra Já' },
                { valor: 'LALAMOVE', rotulo: 'Lalamove' },
              ]} />
          </>
        ) : (
          <span className="text-[12px] text-text-faint">
            Comparativo trimestral sempre em São Paulo · É Pra Já — mesmo escopo do histórico pré-PIT-M, filtros de mês/praça/provedor não se aplicam aqui.
          </span>
        )}
      </div>

      {modo === 'MENSAL' && erro && <div className="mb-4 px-4 py-2.5 rounded-lg bg-danger-tint text-danger text-sm">{erro}</div>}
      {modo === 'TRIMESTRAL' && erroTrimestral && <div className="mb-4 px-4 py-2.5 rounded-lg bg-danger-tint text-danger text-sm">{erroTrimestral}</div>}

      {modo === 'MENSAL' ? (
        !dados ? (
          <p className="text-sm text-text-muted">Carregando...</p>
        ) : !ultimoMes ? (
          <p className="text-sm text-text-muted">Sem custo de rota nesse recorte.</p>
        ) : (
          <>
            <div className="grid gap-4 mb-5" style={{ gridTemplateColumns: `repeat(${provedores.length}, minmax(0, 1fr))` }}>
              {provedores.map((p) => {
                const atual = porChave.get(`${ultimoMes}|${p}`) || 0;
                const anterior = penultimoMes ? porChave.get(`${penultimoMes}|${p}`) : undefined;
                const variacao = anterior ? ((atual - anterior) / anterior) * 100 : null;
                return (
                  <Kpi key={p} titulo={`${rotuloProvedor(p)} — ${rotuloMes(ultimoMes)}`} valor={formatoMoeda(atual)}
                    sub={variacao === null ? 'sem mês anterior pra comparar' : `${variacao >= 0 ? '▲' : '▼'} ${Math.abs(Math.round(variacao))}% vs. mês anterior`}
                    destaque={variacao === null ? undefined : variacao > 0 ? 'warning' : 'success'} />
                );
              })}
            </div>

            {/* Relatório de rotas: mesmo recorte de data/praça/provedor dos
                cards acima, pra levar quantidade de paradas e custo por rota
                pra planilha. */}
            <div className="flex items-center justify-between gap-3 mb-5 flex-wrap">
              <span className="text-[13.5px] font-bold">Relatório de rotas</span>
              <div className="flex items-center gap-2">
                {erroRelatorio && <span className="text-[12px] text-danger">{erroRelatorio}</span>}
                <button onClick={baixarRelatorioRotas} disabled={baixandoRelatorio}
                  className="flex items-center gap-2 h-9 px-3.5 rounded-lg border border-border text-[12.5px] font-semibold disabled:opacity-60">
                  <Download className="w-3.5 h-3.5" />
                  {baixandoRelatorio ? 'Baixando...' : 'Relatório XLSX'}
                </button>
              </div>
            </div>
          </>
        )
      ) : !trimestral ? (
        <p className="text-sm text-text-muted mb-5">Carregando...</p>
      ) : historico && (
        <div className="flex items-center gap-4 mb-5 flex-wrap">
          <Kpi titulo={`Custo médio/ponto · ${historico.rotulo}`} valor={formatoMoeda(historico.custoMedioPorPonto)} />
          {ultimoCompleto && (
            <Kpi titulo={`Custo médio/ponto · ${ultimoCompleto.rotulo}`} valor={formatoMoeda(ultimoCompleto.custoMedioPorPonto)}
              destaque={ultimoCompleto.custoMedioPorPonto <= historico.custoMedioPorPonto ? 'success' : 'warning'} />
          )}
        </div>
      )}

      <div className="mb-5">
        <Card
          titulo={modo === 'MENSAL' ? 'Custo por provedor, mês a mês' : 'Comparativo trimestral — antes x depois do PIT-M'}
          sub={modo === 'MENSAL'
            ? 'Comparativo pra ver se o gasto está subindo ou caindo'
            : 'São Paulo · É Pra Já — Lalamove e outras praças ficam fora, não há histórico levantado pra elas'}>
          <div className="flex items-center justify-between gap-3 mt-3 mb-3 flex-wrap">
            <div className="flex items-center h-9 rounded-lg border border-border overflow-hidden">
              <button onClick={() => setModo('MENSAL')}
                className={`h-full px-3.5 text-[12.5px] font-semibold transition-colors ${
                  modo === 'MENSAL' ? 'bg-primary text-white' : 'hover:bg-surface-alt'
                }`}>
                Mensal
              </button>
              <button onClick={() => setModo('TRIMESTRAL')}
                className={`h-full px-3.5 text-[12.5px] font-semibold transition-colors ${
                  modo === 'TRIMESTRAL' ? 'bg-primary text-white' : 'hover:bg-surface-alt'
                }`}>
                Trimestral
              </button>
            </div>

            {modo === 'TRIMESTRAL' && (
              <div className="flex items-center gap-2">
                <button onClick={() => setComparando((v) => !v)}
                  className={`h-9 px-3.5 rounded-lg border text-[12.5px] font-semibold transition-colors ${
                    comparando ? 'border-primary text-primary bg-primary-tint/30' : 'border-border hover:bg-surface-alt'
                  }`}>
                  Comparar trimestres
                </button>
                {trimestral?.projecao && (
                  <button onClick={() => setMostrarProjecao((v) => !v)}
                    className={`h-9 px-3.5 rounded-lg border text-[12.5px] font-semibold transition-colors ${
                      mostrarProjecao ? 'border-primary text-primary bg-primary-tint/30' : 'border-border hover:bg-surface-alt'
                    }`}>
                    Tendência e projeção
                  </button>
                )}
                <button onClick={baixarPdfTrimestral} disabled={!graficoTrimestral.length}
                  className="flex items-center gap-2 h-9 px-3.5 rounded-lg border border-border text-[12.5px] font-semibold hover:bg-surface-alt disabled:opacity-60">
                  <FileText className="w-3.5 h-3.5" />
                  Baixar PDF
                </button>
              </div>
            )}
          </div>

          {modo === 'TRIMESTRAL' && deltaRealizado && ultimoCompleto && (() => {
            const positivo = deltaRealizado.custo >= 0;
            const pct = deltaRealizado.custoPct;
            const mensalDelta = deltaRealizado.mensalAntes - deltaRealizado.mensalDepois;
            return (
              <div className={`mb-4 px-4 py-3 rounded-lg text-[12.5px] font-semibold leading-relaxed ${positivo ? 'bg-success-tint text-success' : 'bg-warning-tint text-warning'}`}>
                <p className="mb-1 text-[10px] font-bold uppercase tracking-wide opacity-70">Análise do período</p>
                <p>
                  {positivo ? 'Redução' : 'Aumento'} de custos de transporte de{' '}
                  {pct !== null ? formatarPercentual(Math.abs(pct)) : '—'} no {ultimoCompleto.rotulo} desde a implantação do sistema —{' '}
                  {positivo ? 'economia' : 'aumento'} de {formatoMoeda(Math.abs(deltaRealizado.custo))} no período.
                </p>
                <p className="mt-1 text-[11.5px] font-normal opacity-85">
                  O custo médio mensal {positivo ? 'caiu' : 'subiu'} de {formatoMoeda(deltaRealizado.mensalAntes)} para{' '}
                  {formatoMoeda(deltaRealizado.mensalDepois)}, uma {positivo ? 'redução' : 'alta'} média de aproximadamente{' '}
                  {formatoMoeda(Math.abs(mensalDelta))} por mês.
                </p>
              </div>
            );
          })()}

          {modo === 'TRIMESTRAL' && comparando && trimestreA && trimestreB && deltaTrimestre && (
            <div className="mb-4 p-4 rounded-xl bg-surface-alt flex items-center gap-5 flex-wrap">
              <FiltroDropdown rotulo="De" valor={chaveA} onChange={setChaveA}
                opcoes={trimestres.map((t) => ({ valor: t.chave, rotulo: t.rotulo }))} />
              <FiltroDropdown rotulo="Para" valor={chaveB} onChange={setChaveB}
                opcoes={trimestres.map((t) => ({ valor: t.chave, rotulo: t.rotulo }))} />
              <span className="text-[12.5px]">
                Custo:{' '}
                <strong className={deltaTrimestre.custo <= 0 ? 'text-success' : 'text-warning'}>
                  {deltaTrimestre.custo <= 0 ? '▼' : '▲'} {formatoMoeda(Math.abs(deltaTrimestre.custo))}
                  {deltaTrimestre.custoPct !== null && ` (${Math.abs(Math.round(deltaTrimestre.custoPct))}%)`}
                </strong>
              </span>
              <span className="text-[12.5px]">Pontos: <strong>{deltaTrimestre.pontos >= 0 ? '+' : ''}{deltaTrimestre.pontos}</strong></span>
              <span className="text-[12.5px]">
                Custo médio/ponto:{' '}
                <strong className={deltaTrimestre.custoPorPonto <= 0 ? 'text-success' : 'text-warning'}>
                  {formatoMoeda(Math.abs(deltaTrimestre.custoPorPonto))} {deltaTrimestre.custoPorPonto <= 0 ? 'mais barato' : 'mais caro'}
                </strong>
              </span>
            </div>
          )}

          {modo === 'TRIMESTRAL' && mostrarProjecao && trimestral?.projecao && (() => {
            const p = trimestral.projecao;
            const positiva = p.economiaPorTrimestre >= 0;
            const ultimoFuturo = p.trimestresFuturos[p.trimestresFuturos.length - 1];
            const economiaAnualizada = Math.abs(p.economiaPorTrimestre) * 4;
            return (
              <div className={`mb-4 px-4 py-2.5 rounded-lg text-[12.5px] font-medium leading-relaxed ${positiva ? 'bg-success-tint text-success' : 'bg-warning-tint text-warning'}`}>
                <p>
                  Mantendo a média de {ultimoCompleto?.rotulo}: {positiva ? 'economia' : 'aumento'} de{' '}
                  {formatoMoeda(Math.abs(p.economiaPorTrimestre))} por trimestre vs. antes do PIT-M — projeção acumulada de{' '}
                  {formatoMoeda(Math.abs(p.economiaAcumuladaProjetada))} {positiva ? 'economizados' : 'a mais'} até {ultimoFuturo?.rotulo}.
                </p>
                <p className="mt-1 text-[11.5px] font-normal opacity-85">
                  Se esse patamar se mantiver por 12 meses, {positiva ? 'a economia anualizada seria' : 'o aumento anualizado seria'} de aproximadamente{' '}
                  {formatoMoeda(economiaAnualizada)}.
                </p>
              </div>
            );
          })()}

          <ResponsiveContainer width="100%" height={260}
            key={modo === 'TRIMESTRAL' ? `trimestral-${mostrarProjecao}-${comparando}-${chaveA}-${chaveB}` : 'mensal'}>
            {modo === 'MENSAL' ? (
              <BarChart data={grafico}>
                <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 3" opacity={0.6} />
                <XAxis dataKey="mes" tickFormatter={rotuloMes} tick={{ fontSize: 11, fill: 'var(--text-faint)' }}
                  axisLine={{ stroke: 'var(--border)' }} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: 'var(--text-faint)' }} axisLine={{ stroke: 'var(--border)' }}
                  tickLine={false} width={72} tickFormatter={(v: number) => formatoMoeda(v)} />
                <Tooltip formatter={(v: any) => formatoMoeda(Number(v))} labelFormatter={(label: any) => rotuloMes(String(label))}
                  cursor={false} contentStyle={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12 }} />
                {provedores.map((p, i) => (
                  <Bar key={p} dataKey={p} name={rotuloProvedor(p)} fill={paleta[i % paleta.length]} radius={[4, 4, 0, 0]}
                    isAnimationActive animationDuration={700} animationBegin={i * 100} animationEasing="ease-out" />
                ))}
              </BarChart>
            ) : (
              <ComposedChart data={dadosGraficoComLinhas}>
                <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 3" opacity={0.6} />
                <XAxis dataKey="rotulo" tick={{ fontSize: 11, fill: 'var(--text-faint)' }}
                  axisLine={{ stroke: 'var(--border)' }} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: 'var(--text-faint)' }} axisLine={{ stroke: 'var(--border)' }}
                  tickLine={false} width={72} tickFormatter={(v: number) => formatoMoeda(v)} />
                <Tooltip content={<TooltipTrimestre />} cursor={false} />
                <Bar dataKey="custoTotal" radius={[4, 4, 0, 0]} isAnimationActive animationDuration={700} animationEasing="ease-out"
                  label={(props: any) => {
                    const { x, y, width, value, index } = props;
                    if (value == null) return <></>;
                    const item = dadosGraficoComLinhas[index];
                    return (
                      <text x={x + width / 2} y={y - 8} textAnchor="middle" fontSize={11} fontWeight={700} fill="var(--text)">
                        {item?.origem === 'PROJECAO' ? '≈ ' : ''}{formatoMoeda(value)}
                      </text>
                    );
                  }}>
                  {dadosGraficoComLinhas.map((t, i) => {
                    const destacado = !comparando || t.chave === chaveA || t.chave === chaveB;
                    return (
                      <Cell key={i} fill={cores.primary}
                        opacity={t.origem === 'PROJECAO' ? 0.35 : destacado ? 1 : 0.22}
                        stroke={t.origem === 'PROJECAO' ? cores.primary : 'none'}
                        strokeDasharray={t.origem === 'PROJECAO' ? '4 3' : undefined}
                        strokeWidth={t.origem === 'PROJECAO' ? 1.5 : 0} />
                    );
                  })}
                </Bar>
                {mostrarProjecao && (
                  <>
                    <Line type="monotone" dataKey="linhaReal" stroke={cores.primary} strokeWidth={2} connectNulls={false}
                      dot={{ r: 4, fill: cores.primary, stroke: 'var(--surface)', strokeWidth: 2 }}
                      activeDot={{ r: 5, fill: cores.primary, stroke: 'var(--surface)', strokeWidth: 2 }}
                      isAnimationActive animationDuration={900} animationEasing="ease-out" />
                    <Line type="monotone" dataKey="linhaProjetada" stroke={cores.primary} strokeWidth={2} strokeDasharray="6 4" connectNulls={false}
                      dot={{ r: 4, fill: cores.primary, stroke: 'var(--surface)', strokeWidth: 2 }}
                      isAnimationActive animationDuration={900} animationBegin={150} animationEasing="ease-out" />
                  </>
                )}
                {comparando && trimestreA && trimestreB && (
                  <Line key={`comp-${chaveA}-${chaveB}`} type="linear" dataKey="linhaComparativo"
                    stroke={corComparativo} strokeWidth={2.5} connectNulls
                    dot={{ r: 5, fill: corComparativo, stroke: 'var(--surface)', strokeWidth: 2 }}
                    isAnimationActive animationDuration={800} animationEasing="ease-out"
                    label={(props: any) => {
                      const { x, y, index, value } = props;
                      if (value == null || !deltaTrimestre) return <></>;
                      const item = dadosGraficoComLinhas[index];
                      if (!item || item.chave !== chaveB) return <></>;
                      const pct = deltaTrimestre.custoPct;
                      const texto = pct === null
                        ? formatoMoeda(deltaTrimestre.custo)
                        : `${deltaTrimestre.custo <= 0 ? '▼' : '▲'} ${Math.abs(Math.round(pct))}%`;
                      return (
                        <text x={x} y={y - 24} textAnchor="middle" fontSize={11} fontWeight={700} fill={corComparativo}>
                          {texto}
                        </text>
                      );
                    }} />
                )}
              </ComposedChart>
            )}
          </ResponsiveContainer>
          {modo === 'TRIMESTRAL' && mostrarProjecao && (
            <p className="text-[11.5px] text-text-faint mt-2">
              Barras tracejadas são projeção (mantendo a média de {ultimoCompleto?.rotulo}), não dado real.
            </p>
          )}
        </Card>
      </div>

      <div className="rounded-2xl border border-border overflow-hidden">
        <table className="w-full">
          {modo === 'MENSAL' ? (
            <>
              <thead>
                <tr className="bg-surface-alt">
                  {['Mês', 'Provedor', 'Total', 'Corridas', 'Variação vs. mês anterior'].map((h) => (
                    <th key={h} className="text-left px-4 py-2.5 text-[11px] font-bold uppercase text-text-faint">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {linhasTabela.map((d) => {
                  const idxMes = meses.indexOf(d.mes);
                  const mesAnterior = idxMes > 0 ? meses[idxMes - 1] : undefined;
                  const anterior = mesAnterior ? porChave.get(`${mesAnterior}|${d.provedor}`) : undefined;
                  const variacao = anterior ? ((d.total - anterior) / anterior) * 100 : null;
                  return (
                    <tr key={`${d.mes}-${d.provedor}`} className="border-t border-border">
                      <td className="px-4 py-2.5 text-[13px] capitalize">{rotuloMes(d.mes)}</td>
                      <td className="px-4 py-2.5 text-[13px]">{rotuloProvedor(d.provedor)}</td>
                      <td className="px-4 py-2.5 text-[13px] font-semibold">{formatoMoeda(d.total)}</td>
                      <td className="px-4 py-2.5 text-[13px] text-text-muted">{d.paradas}</td>
                      <td className={`px-4 py-2.5 text-[13px] font-semibold ${
                        variacao === null ? 'text-text-faint' : variacao > 0 ? 'text-warning' : 'text-success'
                      }`}>
                        {variacao === null ? '—' : `${variacao >= 0 ? '▲' : '▼'} ${Math.abs(Math.round(variacao))}%`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </>
          ) : (
            <>
              <thead>
                <tr className="bg-surface-alt">
                  {['Trimestre', 'Situação', 'Custo total', 'Pontos', 'Custo médio/ponto', 'Variação vs. trimestre anterior'].map((h) => (
                    <th key={h} className="text-left px-4 py-2.5 text-[11px] font-bold uppercase text-text-faint whitespace-nowrap">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {linhasTrimestralTabela.map((t) => {
                  const idx = graficoTrimestral.findIndex((x) => x.chave === t.chave);
                  const anterior = idx > 0 ? graficoTrimestral[idx - 1] : undefined;
                  const variacao = anterior?.custoTotal ? ((t.custoTotal - anterior.custoTotal) / anterior.custoTotal) * 100 : null;
                  return (
                    <tr key={t.chave} className="border-t border-border">
                      <td className="px-4 py-2.5 text-[13px] font-semibold whitespace-nowrap">{t.rotulo}</td>
                      <td className="px-4 py-2.5 text-[13px] text-text-muted whitespace-nowrap">{situacaoTrimestre(t)}</td>
                      <td className="px-4 py-2.5 text-[13px] font-semibold">{formatoMoeda(t.custoTotal)}</td>
                      <td className="px-4 py-2.5 text-[13px] text-text-muted">{t.pontosTotal}</td>
                      <td className="px-4 py-2.5 text-[13px] text-text-muted">{formatoMoeda(t.custoMedioPorPonto)}</td>
                      <td className={`px-4 py-2.5 text-[13px] font-semibold ${
                        variacao === null ? 'text-text-faint' : variacao > 0 ? 'text-warning' : 'text-success'
                      }`}>
                        {variacao === null ? '—' : `${variacao >= 0 ? '▲' : '▼'} ${Math.abs(Math.round(variacao))}%`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </>
          )}
        </table>
      </div>
      </div>
    </div>
  );
}
