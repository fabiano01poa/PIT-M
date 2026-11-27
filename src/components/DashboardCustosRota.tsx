import { useEffect, useMemo, useState } from 'react';
import {
  Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { Api, FiltroDashboard } from '../api';
import { useTheme } from '../theme/ThemeContext';
import { DashboardData } from '../types';
import { formatarDataCurta } from '../utils/datas';
import {
  BarraAnimada, BuscaRotas, Card, CardDespachoLalamove, CORES_CLARO, CORES_ESCURO, FiltroDropdown, Kpi,
  mesAtual, ModalDia, normalizarDashboard, formatoMoeda, TooltipCustoPorDia,
} from './DashboardCompartilhado';
import { DateRangePicker } from './DateRangePicker';
import { Header } from './Header';

/** "Custos de Rotas" do Centro de Custos — custo de coleta, margem, custo por praça/provedor. */
export function DashboardCustosRota() {
  const { escuro } = useTheme();
  const cores = escuro ? CORES_ESCURO : CORES_CLARO;

  const padrao = useMemo(() => mesAtual(), []);
  const [dataInicio, setDataInicio] = useState<string | undefined>(padrao.inicio);
  const [dataFim, setDataFim] = useState<string | undefined>(padrao.fim);
  const [tipoRota, setTipoRota] = useState<'TODOS' | 'CLIENTE' | 'FORNECEDOR'>('TODOS');
  const [praca, setPraca] = useState<'TODOS' | 'SP' | 'MG'>('TODOS');
  const [provedor, setProvedor] = useState<'TODOS' | 'EPJ' | 'LALAMOVE'>('TODOS');

  const filtro: FiltroDashboard = useMemo(() => ({
    dataInicio, dataFim,
    tipoRota: tipoRota === 'TODOS' ? undefined : tipoRota,
    praca: praca === 'TODOS' ? undefined : praca,
    provedor: provedor === 'TODOS' ? undefined : provedor,
  }), [dataInicio, dataFim, tipoRota, praca, provedor]);

  const [dados, setDados] = useState<DashboardData | null>(null);
  const [erro, setErro] = useState('');
  const [diaSelecionado, setDiaSelecionado] = useState<string | null>(null);
  const [diaDaBusca, setDiaDaBusca] = useState<string | null>(null);

  useEffect(() => {
    setDados(null);
    setErro('');
    Api.dashboard(filtro).then((r: any) => setDados(normalizarDashboard(r.data))).catch((err) => setErro(err?.message));
  }, [filtro]);

  return (
    <div className="flex-1 flex flex-col h-screen overflow-hidden">
      <Header titulo="Custos de Rotas" subtitulo="Custo de coleta, margem e devolução por praça e provedor" />
      <div className="flex-1 overflow-auto p-8 custom-scrollbar">
      {/* Filtros */}
      <div className="flex items-center gap-3 mb-5 flex-wrap">
        <DateRangePicker inicio={dataInicio} fim={dataFim} onChange={(inicio, fim) => { setDataInicio(inicio); setDataFim(fim); }} />
        <FiltroDropdown rotulo="Operação" valor={tipoRota} onChange={setTipoRota}
          opcoes={[
            { valor: 'TODOS', rotulo: 'Toda operação' },
            { valor: 'CLIENTE', rotulo: 'Cliente' },
            { valor: 'FORNECEDOR', rotulo: 'Fornecedor' },
          ]} />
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
        <BuscaRotas onAbrirDia={setDiaDaBusca} />
      </div>

      {erro && <div className="mb-4 px-4 py-2.5 rounded-lg bg-danger-tint text-danger text-sm">{erro}</div>}

      {(praca === 'MG' || provedor === 'LALAMOVE') && <CardDespachoLalamove />}

      {!dados ? (
        <p className="text-sm text-text-muted">Carregando...</p>
      ) : (
        <>
          <div className="grid grid-cols-4 gap-4 mb-4">
            <Kpi titulo="Custo de coleta" valor={formatoMoeda(dados.custoTotal)}
              sub={dados.custoLalamoveAvulso > 0 ? `inclui ${formatoMoeda(dados.custoLalamoveAvulso)} de corrida avulsa Lalamove` : undefined} />
            <Kpi titulo="Custo médio por coleta" valor={formatoMoeda(dados.custoMedio)} />
            {/* Sem peça no recorte, "Valor total das peças: R$ 0,00" e
                "estornado: R$ 0,00" não informam nada. O indicador que
                existe pra corrida avulsa é custo por ID transportado. */}
            {dados.margemOperacional === null && dados.custoPorIdAvulso !== null ? (
              <>
                <Kpi titulo="Custo por ID transportado" valor={formatoMoeda(dados.custoPorIdAvulso)}
                  sub={`${dados.idsAvulso} ID(s) em ${dados.custoLalamoveAvulso > 0 ? formatoMoeda(dados.custoLalamoveAvulso) : 'R$ 0,00'}`} />
                <Kpi titulo="Valor das peças" valor="—" sub="não informado nas corridas avulsas" />
              </>
            ) : (
              <>
                <Kpi titulo="Valor total das peças" valor={formatoMoeda(dados.valorTotalPecas)} />
                <Kpi titulo="Valor total estornado" valor={formatoMoeda(dados.valorTotalEstornado)} sub="reembolsado ao cliente" />
              </>
            )}
          </div>
          <div className="grid grid-cols-2 gap-4 mb-5">
            {/* Margem null = o recorte não tem peça com valor pra comparar
                (corrida avulsa do Lalamove não passa por `itens`). Mostrar
                "—" em vez de um número evita publicar prejuízo que ninguém
                apurou. */}
            {dados.margemOperacional === null ? (
              <Kpi titulo="Margem operacional" valor="—"
                sub="sem valor de peça neste recorte — só custo de logística" />
            ) : (
              <Kpi titulo="Margem operacional" valor={formatoMoeda(dados.margemOperacional)}
                sub="valor das peças − custo da coleta" destaque={dados.margemOperacional < 0 ? 'danger' : 'success'} />
            )}
            <Kpi titulo="Pontos que não compensaram" valor={String(dados.pontosComPrejuizo)}
              sub="custo da coleta maior que o valor da peça" destaque={dados.pontosComPrejuizo > 0 ? 'warning' : undefined} />
          </div>

          {dados.exemplosPrejuizo.length > 0 && (
            <div className="mb-5 p-4 rounded-2xl bg-warning-tint border border-warning/30">
              <span className="text-[12.5px] font-bold text-warning">Exemplos de pontos que não compensaram</span>
              <div className="flex flex-col gap-1.5 mt-2">
                {dados.exemplosPrejuizo.map((e, i) => (
                  <div key={i} className="text-[12px] text-text-muted">
                    {e.cliente} — custo {formatoMoeda(e.custo)} vs. peça(s) {formatoMoeda(e.valorPecas)}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-[2fr_1fr] gap-4 mb-4">
            <Card titulo="Quantidade de ID por dia" sub="Custo da rota no hover · clique numa barra pra ver a relação do dia">
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={dados.custoPorDia}>
                  <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 3" opacity={0.6} />
                  <XAxis dataKey="data" tickFormatter={formatarDataCurta}
                    tick={{ fontSize: 11, fill: 'var(--text-faint)' }}
                    axisLine={{ stroke: 'var(--border)' }} tickLine={false} />
                  <YAxis allowDecimals={false}
                    tick={{ fontSize: 11, fill: 'var(--text-faint)' }}
                    axisLine={{ stroke: 'var(--border)' }} tickLine={false} width={36} />
                  <Tooltip
                    content={<TooltipCustoPorDia />}
                    cursor={{ fill: escuro ? 'rgba(255,255,255,0.06)' : 'rgba(18,23,43,0.05)' }}
                  />
                  <Bar dataKey="qtdIdsMoto" stackId="a" fill={cores.success} name="Moto" radius={[0, 0, 0, 0]}
                    isAnimationActive animationDuration={700} animationBegin={0} animationEasing="ease-out"
                    cursor="pointer" onClick={(entry: any) => setDiaSelecionado(entry?.payload?.data || entry?.data)} />
                  <Bar dataKey="qtdIdsCarro" stackId="a" fill={cores.primary} name="Carro" radius={[4, 4, 0, 0]}
                    isAnimationActive animationDuration={700} animationBegin={120} animationEasing="ease-out"
                    cursor="pointer" onClick={(entry: any) => setDiaSelecionado(entry?.payload?.data || entry?.data)} />
                </BarChart>
              </ResponsiveContainer>
            </Card>

            <Card titulo="Clientes com mais devolução">
              <div className="flex flex-col gap-3.5 mt-1">
                {dados.clientesComMaisDevolucao.map((c, i) => {
                  const max = dados.clientesComMaisDevolucao[0]?.qtd || 1;
                  return (
                    <div key={i}>
                      <div className="flex justify-between mb-1.5 text-[12.5px]">
                        <span className="truncate max-w-[140px]">{c.cliente}</span>
                        <span className="font-bold text-text-muted">{c.qtd}</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-surface-alt">
                        <BarraAnimada pct={(c.qtd / max) * 100} className="h-1.5 rounded-full bg-primary" />
                      </div>
                    </div>
                  );
                })}
                {!dados.clientesComMaisDevolucao.length && <p className="text-sm text-text-muted">Sem dados nesse filtro.</p>}
              </div>
            </Card>
          </div>

          {provedor === 'LALAMOVE' && (() => {
            const paleta = [cores.primary, cores.success, cores.warning, cores.danger, 'var(--text-faint)'];
            const total = dados.lalamovePorMotivo.reduce((s, m) => s + m.qtd, 0) || 1;
            return (
              <div className="mb-4">
                <Card titulo="Motivos de acionamento do Lalamove" sub="Tipo de logística de cada corrida lançada no período">
                  <div className="flex items-center gap-8 mt-3 flex-wrap">
                    <ResponsiveContainer width={130} height={130}>
                      <PieChart>
                        <Pie data={dados.lalamovePorMotivo} dataKey="qtd" nameKey="motivo" innerRadius={44} outerRadius={60} paddingAngle={2}
                        isAnimationActive animationDuration={800} animationBegin={100} animationEasing="ease-out">
                          {dados.lalamovePorMotivo.map((_, i) => <Cell key={i} fill={paleta[i % paleta.length]} />)}
                        </Pie>
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="flex flex-col gap-2.5 min-w-0 flex-1">
                      {dados.lalamovePorMotivo.map((m, i) => (
                        <div key={i} className="flex items-center gap-2.5 text-[12.5px]">
                          <span className="w-2.5 h-2.5 rounded-sm flex-shrink-0" style={{ background: paleta[i % paleta.length] }} />
                          <span className="text-text">{m.motivo}</span>
                          <span className="text-text-muted">
                            · {m.qtd} corrida(s) ({Math.round((m.qtd / total) * 100)}%) · {formatoMoeda(m.valor)}
                          </span>
                        </div>
                      ))}
                      {!dados.lalamovePorMotivo.length && <p className="text-sm text-text-muted">Sem corridas lançadas nesse filtro.</p>}
                    </div>
                  </div>
                </Card>
              </div>
            );
          })()}

          <div className="grid grid-cols-2 gap-4 items-start">
            <Card titulo="Custo de logística por praça">
              <div className="flex flex-col gap-4 mt-1">
                {dados.custoPorPraca.map((p, i) => {
                  const max = Math.max(...dados.custoPorPraca.map((x) => x.total), 1);
                  return (
                    <div key={i}>
                      <div className="flex justify-between mb-1.5 text-[12.5px]">
                        {/* O rótulo não amarra mais praça a provedor: SP passou a ter custo de
                            Lalamove (corrida avulsa) além das rotas da EPJ, e dizer
                            "São Paulo · É Pra Já" escondia isso. Quem quer o corte por
                            provedor usa o card ao lado. */}
                        <span>{p.praca === 'SP' ? 'São Paulo' : p.praca === 'MG' ? 'Minas Gerais' : p.praca}</span>
                        <span className="font-bold">{formatoMoeda(p.total)}</span>
                      </div>
                      <div className="h-2.5 rounded-full bg-surface-alt">
                        <BarraAnimada pct={(p.total / max) * 100} className="h-2.5 rounded-full"
                          style={{ background: p.praca === 'SP' ? cores.primary : cores.success }} />
                      </div>
                    </div>
                  );
                })}
                {!dados.custoPorPraca.length && <p className="text-sm text-text-muted">Sem rotas salvas nesse filtro.</p>}
              </div>
            </Card>

            <Card titulo="Custo de logística por provedor" sub="Rotas salvas + corridas avulsas do Lalamove">
              <div className="flex flex-col gap-4 mt-1">
                {dados.custoPorProvedor.map((pv, i) => {
                  const max = Math.max(...dados.custoPorProvedor.map((x) => x.total), 1);
                  return (
                    <div key={i}>
                      <div className="flex justify-between mb-1.5 text-[12.5px]">
                        <span>
                          {pv.provedor === 'EPJ' ? 'É Pra Já' : pv.provedor === 'LALAMOVE' ? 'Lalamove' : pv.provedor}
                          <span className="text-text-faint"> · {pv.paradas} corrida(s)</span>
                        </span>
                        <span className="font-bold">{formatoMoeda(pv.total)}</span>
                      </div>
                      <div className="h-2.5 rounded-full bg-surface-alt">
                        <BarraAnimada pct={(pv.total / max) * 100} className="h-2.5 rounded-full"
                          style={{ background: pv.provedor === 'LALAMOVE' ? cores.success : cores.primary }} />
                      </div>
                    </div>
                  );
                })}
                {!dados.custoPorProvedor.length && <p className="text-sm text-text-muted">Sem custo nesse filtro.</p>}

                {/* As corridas importadas do histórico não têm praça gravada.
                    Sem esse aviso, filtrar "Lalamove + SP" mostra R$ 0,00 e
                    parece que não houve custo, quando na verdade o dado existe
                    e só não está classificado. */}
                {praca !== 'TODOS' && dados.avulsasSemPraca > 0 && (
                  <p className="text-[12px] text-warning bg-warning-tint rounded-lg px-3 py-2 leading-relaxed">
                    <strong>{dados.avulsasSemPraca} corrida(s) avulsa(s)</strong> do Lalamove estão fora desta conta
                    por não terem praça gravada (vieram do histórico manual, que não tinha essa coluna).
                    Use "SP + MG" pra incluí-las.
                  </p>
                )}
              </div>
            </Card>
          </div>
        </>
      )}

      {diaSelecionado && (
        <ModalDia data={diaSelecionado} filtro={filtro} onFechar={() => setDiaSelecionado(null)} />
      )}
      {diaDaBusca && (
        // Sem os filtros da tela: quem buscou um ID/cliente quer ver o dia inteiro, não o recorte do painel.
        <ModalDia data={diaDaBusca} filtro={{}} onFechar={() => setDiaDaBusca(null)} />
      )}
      </div>
    </div>
  );
}
