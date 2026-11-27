import { ChevronDown, Download, PackageCheck, Search, X } from 'lucide-react';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Api, FiltroDashboard } from '../api';
import { DashboardData, GrupoParada, ParadaLalamovePendente } from '../types';
import { formatarData } from '../utils/datas';
import { exportarEPJCSV, exportarEPJXLSX } from '../utils/exporting';

export const CORES_CLARO = { primary: '#2A5CFA', success: '#1A9A6B', warning: '#C98A12', danger: '#D93A46' };
export const CORES_ESCURO = { primary: '#5B8CFF', success: '#35C08A', warning: '#E5A93B', danger: '#FF6B76' };

// Nunca confia cegamente que todo campo numérico veio preenchido da API —
// undefined/null vira 0 em vez de derrubar a tela inteira.
export const formatoMoeda = (v: number | undefined | null) =>
  (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/**
 * Mês atual inteiro (dia 1 até o último dia) — filtro padrão de qualquer aba
 * do Dashboard ao abrir. Quem quiser mais meses ajusta no próprio filtro de
 * data; sem isso, abrir a tela pela primeira vez trazia o histórico inteiro
 * (ou nada filtrado), lento e sem foco no que importa no dia a dia.
 *
 * `fim` é o ÚLTIMO DIA do mês, não "hoje": "Rota do dia" salva rota com
 * data_rota = AMANHA() por padrão (rota planejada hoje pra coletar amanhã —
 * ver TabRotaDoDia.tsx), então uma rota salva hoje já nasce com data no
 * futuro. Se `fim` parasse em "hoje", essa rota (e qualquer outra data
 * futura do mesmo mês) ficava invisível no dashboard até o calendário
 * alcançar ela — bug real que fez "salvei uma rota e não caiu no mês"
 * aparecer bem no dia 1 de um mês novo, quando o filtro virava só 1 dia.
 */
export function mesAtual(): { inicio: string; fim: string } {
  const hoje = new Date();
  const inicio = new Date(hoje.getFullYear(), hoje.getMonth(), 1);
  const fim = new Date(hoje.getFullYear(), hoje.getMonth() + 1, 0);
  return { inicio: inicio.toISOString().slice(0, 10), fim: fim.toISOString().slice(0, 10) };
}

// Tooltip próprio em vez do formatter padrão: barra empilhada (carro/moto)
// só mostra 1 série por vez no formatter — aqui dá pra juntar as duas com o
// total de ID da rota do dia e o custo real (o eixo/barra mostra quantidade
// de ID, não R$; o custo continua visível aqui no hover).
export function TooltipCustoPorDia({ active, payload, label }: any) {
  if (!active || !payload?.length) return null;
  const linha = payload[0]?.payload || {};
  const totalIds = (Number(linha.qtdIdsCarro) || 0) + (Number(linha.qtdIdsMoto) || 0);
  const totalReais = (Number(linha.carro) || 0) + (Number(linha.moto) || 0);
  return (
    <div className="rounded-lg border border-border bg-surface px-3 py-2 text-[12px] shadow-lg">
      <div className="font-bold mb-1">{formatarData(String(label))}</div>
      <div className="text-text-muted">Carro: {Number(linha.qtdIdsCarro) || 0} ID · {formatoMoeda(linha.carro)}</div>
      <div className="text-text-muted">Moto: {Number(linha.qtdIdsMoto) || 0} ID · {formatoMoeda(linha.moto)}</div>
      <div className="font-bold mt-1">Total: {totalIds} ID(s)</div>
      <div className="text-text-muted mt-0.5">Custo da rota: {formatoMoeda(totalReais)}</div>
    </div>
  );
}

// Blinda contra resposta de um backend antigo (sem reiniciar o servidor, por
// exemplo) que ainda não manda os campos novos — nunca deixa a tela quebrar.
export function normalizarDashboard(d: any): DashboardData {
  return {
    custoTotal: Number(d?.custoTotal) || 0,
    custoMedio: Number(d?.custoMedio) || 0,
    custoLalamoveAvulso: Number(d?.custoLalamoveAvulso) || 0,
    quarentenaAberta: Number(d?.quarentenaAberta) || 0,
    taxaReacionamento: Number(d?.taxaReacionamento) || 0,
    quarentenaEmTimeout: Number(d?.quarentenaEmTimeout) || 0,
    quarentenaComunicadaCliente: Number(d?.quarentenaComunicadaCliente) || 0,
    valorTotalPecas: Number(d?.valorTotalPecas) || 0,
    valorTotalEstornado: Number(d?.valorTotalEstornado) || 0,
    // `?? null` em vez de `|| 0`: margem null quer dizer "não dá pra apurar",
    // e virar 0 aqui apagaria justamente a distinção que o backend fez.
    margemOperacional: d?.margemOperacional === null || d?.margemOperacional === undefined
      ? null : Number(d.margemOperacional),
    custoPorIdAvulso: d?.custoPorIdAvulso === null || d?.custoPorIdAvulso === undefined
      ? null : Number(d.custoPorIdAvulso),
    idsAvulso: Number(d?.idsAvulso) || 0,
    pontosComPrejuizo: Number(d?.pontosComPrejuizo) || 0,
    exemplosPrejuizo: Array.isArray(d?.exemplosPrejuizo) ? d.exemplosPrejuizo : [],
    custoPorDia: Array.isArray(d?.custoPorDia) ? d.custoPorDia : [],
    custoPorPraca: Array.isArray(d?.custoPorPraca) ? d.custoPorPraca : [],
    custoPorProvedor: Array.isArray(d?.custoPorProvedor) ? d.custoPorProvedor : [],
    avulsasSemPraca: Number(d?.avulsasSemPraca) || 0,
    clientesComMaisDevolucao: Array.isArray(d?.clientesComMaisDevolucao) ? d.clientesComMaisDevolucao : [],
    quarentenaPorMotivo: Array.isArray(d?.quarentenaPorMotivo) ? d.quarentenaPorMotivo : [],
    clientesComMaisQuarentena: Array.isArray(d?.clientesComMaisQuarentena) ? d.clientesComMaisQuarentena : [],
    lalamovePorMotivo: Array.isArray(d?.lalamovePorMotivo) ? d.lalamovePorMotivo : [],
  };
}

/**
 * Barra horizontal que cresce ao aparecer, em vez de já nascer no tamanho
 * final. Monta com largura 0 e vai pro valor real no frame seguinte: sem esse
 * frame de intervalo o browser pinta direto no destino e não há transição
 * nenhuma. Trocar o filtro muda `pct` e ela anda do tamanho atual pro novo,
 * o que lê melhor do que saltar.
 */
export function BarraAnimada({ pct, className, style }: { pct: number; className?: string; style?: CSSProperties }) {
  const [largura, setLargura] = useState(0);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setLargura(pct));
    return () => cancelAnimationFrame(frame);
  }, [pct]);
  return (
    <div className={`${className || ''} transition-[width] duration-700 ease-out`}
      style={{ ...style, width: `${largura}%` }} />
  );
}

/**
 * Filtro em lista suspensa em vez de grupo de botões — o cabeçalho do
 * Dashboard tinha 3 grupos de botões lado a lado (9 opções visíveis de uma
 * vez) só pra escolher 3 valores. Reaproveitado pra qualquer filtro com
 * mais de 2 opções.
 */
export function FiltroDropdown<T extends string>({ rotulo, valor, opcoes, onChange }: {
  rotulo: string; valor: T; opcoes: { valor: T; rotulo: string }[]; onChange: (v: T) => void;
}) {
  const [aberto, setAberto] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!aberto) return;
    const aoClicar = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setAberto(false);
    };
    document.addEventListener('mousedown', aoClicar);
    return () => document.removeEventListener('mousedown', aoClicar);
  }, [aberto]);

  const atual = opcoes.find((o) => o.valor === valor);

  return (
    <div className="relative" ref={containerRef}>
      <button onClick={() => setAberto((v) => !v)}
        className="flex items-center gap-1.5 h-9 px-3.5 rounded-[10px] bg-surface-alt border border-border text-[12.5px] font-semibold hover:border-primary">
        <span className="text-text-faint">{rotulo}:</span> {atual?.rotulo ?? valor}
        <ChevronDown className="w-3.5 h-3.5 text-text-faint" />
      </button>
      {aberto && (
        <div className="absolute left-0 top-[42px] min-w-[170px] rounded-lg border border-border bg-surface shadow-lg z-30 overflow-hidden">
          {opcoes.map((o) => (
            <button key={o.valor} onClick={() => { onChange(o.valor); setAberto(false); }}
              className={`w-full text-left px-3.5 py-2 text-[12.5px] font-semibold hover:bg-surface-alt ${
                o.valor === valor ? 'text-primary bg-primary-tint/40' : 'text-text'
              }`}>
              {o.rotulo}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function Kpi({ titulo, valor, sub, destaque }: { titulo: string; valor: string; sub?: string; destaque?: 'success' | 'warning' | 'danger' }) {
  const cor = destaque === 'danger' ? 'text-danger' : destaque === 'warning' ? 'text-warning' : destaque === 'success' ? 'text-success' : 'text-text';
  return (
    <div className="p-[18px] rounded-2xl bg-surface border border-border">
      <div className="text-xs text-text-muted mb-2">{titulo}</div>
      <div className={`text-2xl font-bold ${cor}`}>{valor}</div>
      {sub && <div className="text-[11px] text-text-faint mt-1">{sub}</div>}
    </div>
  );
}

export function Card({ titulo, sub, children }: { titulo: string; sub?: string; children: React.ReactNode }) {
  return (
    <div className="p-[22px] rounded-2xl bg-surface border border-border">
      <span className="text-[13.5px] font-bold">{titulo}</span>
      {sub && <span className="block text-[11.5px] text-text-faint mt-0.5">{sub}</span>}
      {children}
    </div>
  );
}

export function ModalDia({ data, filtro, onFechar }: { data: string; filtro: FiltroDashboard; onFechar: () => void }) {
  const [paradas, setParadas] = useState<GrupoParada[] | null>(null);
  const [erro, setErro] = useState('');

  useEffect(() => {
    Api.dashboardDia(data, filtro).then((r: any) => setParadas(r.data)).catch((err) => setErro(err?.message));
  }, [data, filtro]);

  const baixarXlsx = () => {
    if (paradas) exportarEPJXLSX(paradas, `Rota_${data}.xlsx`);
  };
  const baixarCsv = () => {
    if (paradas) exportarEPJCSV(paradas, `Rota_${data}.csv`);
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-6">
      <div className="bg-surface rounded-2xl w-full max-w-3xl max-h-[80vh] flex flex-col border border-border">
        <div className="px-6 py-4 border-b border-border flex items-center justify-between">
          <h2 className="font-display text-lg font-bold">Rota de {formatarData(data)}</h2>
          <button onClick={onFechar} className="text-text-muted"><X className="w-5 h-5" /></button>
        </div>
        <div className="flex-1 overflow-auto custom-scrollbar">
          {erro && <div className="m-6 px-4 py-2.5 rounded-lg bg-danger-tint text-danger text-sm">{erro}</div>}
          {!paradas ? (
            <p className="p-6 text-sm text-text-muted">Carregando...</p>
          ) : (
            <table className="w-full">
              <thead>
                <tr className="bg-surface-alt sticky top-0">
                  {['Modal', 'ID', 'Endereço', 'Cliente', 'Itens', 'Custo'].map((h) => (
                    <th key={h} className="text-left px-4 py-2.5 text-[11px] font-bold uppercase text-text-faint">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {paradas.map((p: any) => (
                  <tr key={p.chave} className="border-t border-border">
                    <td className="px-4 py-3">
                      <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${p.modal === 'CARRO' ? 'bg-primary-tint text-primary' : 'bg-success-tint text-success'}`}>{p.modal}</span>
                    </td>
                    <td className="px-4 py-3 text-[13px] font-semibold max-w-[140px] break-words">{(p.itemIds || []).join(', ') || '—'}</td>
                    <td className="px-4 py-3 text-[13px] text-text-muted max-w-[220px] truncate">{p.endereco}</td>
                    <td className="px-4 py-3 text-[13px]">{p.clienteNome}</td>
                    <td className="px-4 py-3 text-[13px] text-text-muted max-w-[220px] truncate">{p.descricaoItens}</td>
                    <td className="px-4 py-3 text-[13px] font-semibold">{formatoMoeda(p.valorCorrida || 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <div className="px-6 py-4 border-t border-border flex items-center justify-end gap-2.5">
          <button onClick={onFechar} className="h-10 px-4 rounded-lg border border-border text-sm font-semibold">Fechar</button>
          <button onClick={baixarCsv} disabled={!paradas?.length} className="flex items-center gap-2 h-10 px-4 rounded-lg border border-border text-sm font-semibold disabled:opacity-60">
            <Download className="w-4 h-4" /> Baixar CSV
          </button>
          <button onClick={baixarXlsx} disabled={!paradas?.length} className="flex items-center gap-2 h-10 px-4 rounded-lg bg-primary text-white text-sm font-bold disabled:opacity-60">
            <Download className="w-4 h-4" /> Baixar XLSX
          </button>
        </div>
      </div>
    </div>
  );
}

type ResultadoBusca = {
  termo: string;
  totalDatas: number;
  datas: { data: string; ocorrencias: { provedor: string; praca: string; tipoRota: string; cliente: string; ids: string[]; modal: string }[] }[];
};

/**
 * Campo de busca de rota (Custos de Rota): digita um ID ou cliente e lista as
 * datas em que ele teve rota (independente dos filtros da tela). Clicar numa
 * data abre a relação daquele dia.
 */
export function BuscaRotas({ onAbrirDia }: { onAbrirDia: (data: string) => void }) {
  const [q, setQ] = useState('');
  const [resultado, setResultado] = useState<ResultadoBusca | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');
  const [aberto, setAberto] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const aoClicarFora = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setAberto(false);
    };
    document.addEventListener('mousedown', aoClicarFora);
    return () => document.removeEventListener('mousedown', aoClicarFora);
  }, []);

  useEffect(() => {
    const termo = q.trim();
    if (termo.length < 3) { setResultado(null); setErro(''); setCarregando(false); return; }
    setCarregando(true);
    const timer = setTimeout(() => {
      Api.dashboardBuscar(termo)
        .then((r: any) => { setResultado(r.data); setErro(''); })
        .catch((err: any) => { setResultado(null); setErro(err?.message || 'Não foi possível buscar.'); })
        .finally(() => setCarregando(false));
    }, 400);
    return () => clearTimeout(timer);
  }, [q]);

  const rotuloProvedor = (p: string) => (p === 'EPJ' ? 'É Pra Já' : p === 'LALAMOVE' ? 'Lalamove' : p);

  return (
    <div className="relative ml-auto" ref={ref}>
      <div className="flex items-center gap-2 h-9 pl-3 pr-2 rounded-lg border border-border bg-surface w-[260px]">
        <Search className="w-3.5 h-3.5 text-text-muted flex-shrink-0" />
        <input value={q} onChange={(e) => { setQ(e.target.value); setAberto(true); }} onFocus={() => setAberto(true)}
          placeholder="Buscar ID ou cliente..." autoComplete="off"
          className="flex-1 min-w-0 bg-transparent text-[12.5px] font-semibold outline-none placeholder:font-normal" />
        {q && (
          <button onClick={() => { setQ(''); setResultado(null); }} title="Limpar busca" className="p-0.5 rounded-full hover:bg-surface-alt text-text-faint">
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {aberto && q.trim().length >= 3 && (
        <div className="absolute right-0 z-20 top-[calc(100%+6px)] w-[440px] max-w-[90vw] max-h-[420px] overflow-y-auto custom-scrollbar rounded-2xl border border-border bg-surface shadow-lg">
          {carregando && <p className="px-4 py-3 text-[12.5px] text-text-muted">Buscando...</p>}
          {!carregando && erro && <p className="px-4 py-3 text-[12.5px] text-danger">{erro}</p>}
          {!carregando && !erro && resultado && !resultado.datas.length && (
            <p className="px-4 py-3 text-[12.5px] text-text-muted">Nenhuma rota encontrada pra "{resultado.termo}".</p>
          )}
          {!carregando && !erro && resultado && resultado.datas.length > 0 && (
            <>
              <div className="px-4 py-2.5 text-[11.5px] text-text-muted border-b border-border sticky top-0 bg-surface">
                {resultado.totalDatas} data(s) com rota pra "{resultado.termo}" — clique numa data pra ver a relação do dia
                {resultado.totalDatas > resultado.datas.length && ` (mostrando as ${resultado.datas.length} mais recentes)`}
              </div>
              {resultado.datas.map((d) => (
                <button key={d.data} onClick={() => { onAbrirDia(d.data); setAberto(false); }}
                  className="w-full text-left px-4 py-3 border-b border-border last:border-b-0 hover:bg-surface-alt">
                  <div className="text-[13px] font-bold mb-1">{formatarData(d.data)}</div>
                  <div className="flex flex-col gap-1">
                    {d.ocorrencias.map((o, i) => (
                      <div key={i} className="text-[12px] text-text-muted flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="text-[10.5px] font-bold px-1.5 py-0.5 rounded-full bg-primary-tint text-primary">
                          {rotuloProvedor(o.provedor)}{o.praca ? ` · ${o.praca}` : ''}
                        </span>
                        <span className="text-text">{o.cliente}</span>
                        <span>ID {o.ids.join(', ')}</span>
                      </div>
                    ))}
                  </div>
                </button>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Paradas de Lalamove que "Salvar Rota" criou com o valor estimado da tarifa
 * e ainda não tiveram o despacho real registrado — fica listando aqui até
 * ser registrado, então cobre tanto o de hoje quanto qualquer um esquecido.
 * Pode selecionar mais de uma parada junto (mesmo pedido na Lalamove): o
 * valor total digitado é dividido entre elas.
 */
export function CardDespachoLalamove() {
  const [pendentes, setPendentes] = useState<ParadaLalamovePendente[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [selecionadas, setSelecionadas] = useState<string[]>([]);
  const [valorTotal, setValorTotal] = useState('');
  const [codigo, setCodigo] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  const [sucesso, setSucesso] = useState('');

  const carregar = () => {
    setCarregando(true);
    Api.lalamovePendentes()
      .then((r: any) => setPendentes(r.data))
      .catch((err: any) => setErro(err?.message || 'Não foi possível carregar os despachos pendentes.'))
      .finally(() => setCarregando(false));
  };

  useEffect(() => { carregar(); }, []);

  if (!carregando && pendentes.length === 0) return null;

  const alternar = (paradaId: string) => {
    setSelecionadas((prev) => (prev.includes(paradaId) ? prev.filter((id) => id !== paradaId) : [...prev, paradaId]));
  };

  // Paradas do mesmo lote nasceram do mesmo clique em "Salvar Rota" — não é
  // garantia de terem saído juntas no mesmo pedido da Lalamove (se um dia
  // dividir o despacho do mesmo lote em 2 pedidos, precisa desmarcar manual),
  // mas cobre o caso comum e evita ter que reconhecer parada por parada nesse
  // segundo momento, bem depois de já ter escolhido a ordem na outra tela.
  const porLote = new Map<string, ParadaLalamovePendente[]>();
  for (const p of pendentes) {
    if (!porLote.has(p.loteId)) porLote.set(p.loteId, []);
    porLote.get(p.loteId)!.push(p);
  }

  const alternarGrupo = (idsDoGrupo: string[]) => {
    const todasMarcadas = idsDoGrupo.every((id) => selecionadas.includes(id));
    setSelecionadas((prev) => (
      todasMarcadas
        ? prev.filter((id) => !idsDoGrupo.includes(id))
        : [...new Set([...prev, ...idsDoGrupo])]
    ));
  };

  const registrar = async () => {
    setSalvando(true);
    setErro('');
    setSucesso('');
    try {
      const valor = Number(valorTotal.replace(',', '.'));
      await Api.registrarDespachoLalamove(selecionadas, valor, codigo);
      setSucesso(`Despacho registrado em ${selecionadas.length} parada(s).`);
      setSelecionadas([]);
      setValorTotal('');
      setCodigo('');
      carregar();
    } catch (err: any) {
      setErro(err?.message || 'Erro ao registrar o despacho.');
    } finally {
      setSalvando(false);
    }
  };

  return (
    <div className="mb-5 p-6 rounded-2xl bg-surface border border-border">
      <div className="flex items-center gap-3 mb-1">
        <div className="w-11 h-11 rounded-xl bg-warning-tint text-warning flex items-center justify-center flex-shrink-0">
          <PackageCheck className="w-5 h-5" />
        </div>
        <div>
          <h3 className="font-display text-base font-bold">Registrar despacho Lalamove</h3>
          <p className="text-[13px] text-text-muted">
            {pendentes.length} parada(s) ainda com valor estimado da tarifa — marque as que saíram juntas no mesmo
            pedido, digite o valor total cobrado e o código do pedido pra substituir a estimativa pelo valor real.
          </p>
        </div>
      </div>

      {erro && <div className="mt-3 px-3 py-2 rounded-lg bg-danger-tint text-danger text-sm">{erro}</div>}
      {sucesso && <div className="mt-3 px-3 py-2 rounded-lg bg-success-tint text-success text-sm">{sucesso}</div>}

      {carregando ? (
        <p className="text-sm text-text-muted mt-4">Carregando...</p>
      ) : (
        <>
          <div className="flex flex-col gap-3 mt-4 max-h-[300px] overflow-y-auto custom-scrollbar pr-1">
            {[...porLote.entries()].map(([loteId, paradasDoLote]) => {
              const ids = paradasDoLote.map((p) => p.paradaId);
              const todasMarcadas = ids.every((id) => selecionadas.includes(id));
              return (
                <div key={loteId} className="rounded-lg border border-border overflow-hidden">
                  <label className="flex items-center gap-2.5 px-3 py-2 bg-surface-alt cursor-pointer">
                    <input type="checkbox" className="w-4 h-4 rounded border-border flex-shrink-0"
                      checked={todasMarcadas} onChange={() => alternarGrupo(ids)} />
                    <span className="text-[11.5px] font-bold text-text-muted">
                      {loteId} · {formatarData(paradasDoLote[0].dataRota)} · {paradasDoLote.length} parada(s) — provavelmente saíram juntas
                    </span>
                  </label>
                  <div className="flex flex-col">
                    {paradasDoLote.map((p) => (
                      <label key={p.paradaId}
                        className="flex items-center gap-2.5 px-3 py-2 pl-8 border-t border-border cursor-pointer hover:bg-surface">
                        <input type="checkbox" className="w-4 h-4 rounded border-border flex-shrink-0"
                          checked={selecionadas.includes(p.paradaId)} onChange={() => alternar(p.paradaId)} />
                        <div className="min-w-0 flex-1">
                          <div className="text-[13px] font-semibold truncate">{p.clienteNome}</div>
                          <div className="text-[12px] text-text-muted truncate">{p.endereco}</div>
                        </div>
                        <span className="flex-shrink-0 text-[12px] text-text-faint">estimado {formatoMoeda(p.valorEstimado)}</span>
                      </label>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex items-end gap-3 mt-4">
            <div className="flex-1">
              <label className="block text-[11px] font-semibold text-text-muted mb-1">Valor total cobrado</label>
              <input type="text" placeholder="45,00" value={valorTotal} onChange={(e) => setValorTotal(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-border bg-surface-alt text-[13px]" />
            </div>
            <div className="flex-1">
              <label className="block text-[11px] font-semibold text-text-muted mb-1">Código do pedido na Lalamove</label>
              <input type="text" placeholder="LL-123456" value={codigo} onChange={(e) => setCodigo(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-border bg-surface-alt text-[13px]" />
            </div>
            <button onClick={registrar} disabled={!selecionadas.length || !valorTotal || !codigo || salvando}
              className="h-10 px-4 rounded-lg bg-primary text-white text-sm font-bold disabled:opacity-50 flex-shrink-0">
              {salvando ? 'Registrando...' : `Registrar (${selecionadas.length})`}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
