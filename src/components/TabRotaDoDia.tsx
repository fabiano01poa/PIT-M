import {
  AlertTriangle, ArrowDown, ArrowUp, CheckCircle2, ChevronDown, ChevronLeft, ChevronUp, Copy, Download,
  FileCheck, GripVertical, Layers, ListOrdered, PenLine, Send, ShieldAlert, Trash2, Wand2, XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Api } from '../api';
import { useAuth } from '../auth/AuthContext';
import { CorridaLalamoveAvulsa, GrupoParada, ItemRota } from '../types';
import {
  exportarEPJXLSX, exportarLalamoveCSV, gerarDescricaoLalamove, LIMITE_DESCRICAO_LALAMOVE,
  PONTO_MECANIZOU,
} from '../utils/exporting';
import { formatarData } from '../utils/datas';
import { sugerirOrdemPorEndereco } from '../utils/roteirizacao';
import { DatePicker } from './DatePicker';
import { Header } from './Header';
import { ModalEditarEndereco } from './ModalEditarEndereco';
import { ModalEditarEnderecoFornecedor } from './ModalEditarEnderecoFornecedor';
import { ModalEnviarQuarentena } from './ModalEnviarQuarentena';
import { ModalExcluirItem } from './ModalExcluirItem';
import { ModalRotaAvulsaLalamove } from './ModalRotaAvulsaLalamove';

const HOJE = () => new Date().toISOString().slice(0, 10);
const AMANHA = () => new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);

/**
 * Painel da rota do dia. Praça/tipo vêm da tela de Operação (o pai), que é
 * a mesma seleção usada pelo import e pela auditoria — antes cada tela tinha
 * o seu próprio par de botões e dava pra ficar olhando praças diferentes em
 * cada aba sem perceber.
 */
export function PainelRotaDoDia({ praca, tipoRota, provedor, sinalRecarregar, aoMudar, aoSalvarRota }: {
  praca: 'SP' | 'MG'; tipoRota: 'CLIENTE' | 'FORNECEDOR'; provedor: 'EPJ' | 'LALAMOVE';
  sinalRecarregar: number; aoMudar: () => void;
  // Quem monta o stepper acima usa isso pra fechar os 3 passos num aviso só.
  // Opcional porque a tela de Rota do dia também usa este painel sem stepper.
  aoSalvarRota?: (resumo: { paradas: number; itens: number }) => void;
}) {

  // As 2 datas do lote vivem aqui agora: o lote só nasce no "Salvar rota",
  // então é aqui que faz sentido escolher quando a rota foi/será operada.
  const [dataRoteirizacao, setDataRoteirizacao] = useState(HOJE());
  const [dataOperacao, setDataOperacao] = useState(AMANHA());

  const [itens, setItens] = useState<ItemRota[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');
  const [sucesso, setSucesso] = useState('');
  const [expandido, setExpandido] = useState(false);

  const [revisando, setRevisando] = useState(false);
  const [grupos, setGrupos] = useState<GrupoParada[]>([]);
  const [salvando, setSalvando] = useState(false);
  const [alvoQuarentena, setAlvoQuarentena] = useState<ItemRota | null>(null);
  const [alvoExclusao, setAlvoExclusao] = useState<ItemRota | null>(null);
  const [alvoEndereco, setAlvoEndereco] = useState<ItemRota | null>(null);
  const [alvoEnderecoFornecedor, setAlvoEnderecoFornecedor] = useState<ItemRota | null>(null);
  const [confirmandoDescarte, setConfirmandoDescarte] = useState(false);
  const [descartando, setDescartando] = useState(false);
  const [selecionandoLalamove, setSelecionandoLalamove] = useState(false);
  const [vendoCorridas, setVendoCorridas] = useState(false);
  const [cancelando, setCancelando] = useState<string | null>(null);

  // Guarda contra condição de corrida: se o usuário troca praça/tipo rápido,
  // uma resposta antiga não pode sobrescrever o resultado da troca mais nova.
  const requestId = useRef(0);

  // O aviso de erro/sucesso fica no topo do painel, mas os botões que o
  // disparam ("Salvar rota", "Baixar") ficam no rodapé, embaixo da tabela.
  // Numa rota de 80 pontos isso deixava o resultado fora da tela: a pessoa
  // clicava em Salvar, a gravação falhava, e da onde ela estava olhando não
  // acontecia nada. Rolar até o aviso é o que garante que ele seja visto.
  const avisoRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (erro || sucesso) avisoRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [erro, sucesso]);

  // Troca de modal (Carro ⇄ Moto) num clique só: a tela muda na hora e a
  // gravação vai atrás. Clicar de novo troca de novo. As gravações do MESMO
  // item entram numa fila (uma espera a anterior) pra ordem final no banco ser
  // sempre a do último clique. Se uma falhar, recarrega a rota pra tela voltar
  // a mostrar o que está gravado de verdade e avisa o erro.
  const filaModal = useRef(new Map<string, Promise<unknown>>());
  const trocarModal = (item: ItemRota) => {
    const novo: 'CARRO' | 'MOTO' = item.modal === 'CARRO' ? 'MOTO' : 'CARRO';
    setErro('');
    setSucesso('');
    setItens((atual) => atual.map((i) => (i.itemId === item.itemId ? { ...i, modal: novo } : i)));
    const anterior = filaModal.current.get(item.itemId) || Promise.resolve();
    const proxima = anterior.then(() => (tipoRota === 'FORNECEDOR'
      ? Api.alterarModalDevolucao(item.itemId, novo)
      : Api.alterarModalItem(item.itemId, novo)));
    const comTratamento = proxima.catch((err: any) => {
      setErro(`Não foi possível trocar o modal do ID ${item.itemId}: ${err?.message || 'erro desconhecido'}`);
      carregar();
    });
    filaModal.current.set(item.itemId, comTratamento);
    comTratamento.finally(() => {
      if (filaModal.current.get(item.itemId) === comTratamento) filaModal.current.delete(item.itemId);
    });
  };

  const carregar = useCallback(async () => {
    const meuId = ++requestId.current;
    setCarregando(true);
    setErro('');
    try {
      const r: any = await Api.rotaDoDia(praca, tipoRota);
      if (meuId !== requestId.current) return;
      setItens(r.data);
    } catch (err: any) {
      if (meuId !== requestId.current) return;
      setErro(err?.message || 'Não foi possível carregar a rota do dia.');
    } finally {
      if (meuId === requestId.current) setCarregando(false);
    }
  }, [praca, tipoRota]);

  useEffect(() => { carregar(); }, [carregar, sinalRecarregar]);
  // Prévia de outra praça/tipo nunca deve vazar pro download — some assim que o filtro muda.
  useEffect(() => { setGrupos([]); }, [praca, tipoRota]);

  const abrirRevisao = async () => {
    try {
      const r: any = await Api.revisarRota(praca, tipoRota);
      setGrupos(r.data);
      setRevisando(true);
    } catch (err: any) {
      setErro(err?.message || 'Não foi possível montar a prévia.');
    }
  };

  const baixarRota = async () => {
    // Sempre busca fresco — nunca reaproveita `grupos` de uma praça/tipo diferente.
    const r: any = await Api.revisarRota(praca, tipoRota);
    const nome = `Rota_${provedor}_${praca}_${HOJE()}`;
    if (provedor === 'LALAMOVE') {
      // O ponto de entrega final (Mecanizou) é sempre o último da lista —
      // mesma regra do "Selecionar pontos", pra não faltar em nenhum dos 2
      // jeitos de baixar o CSV.
      const mecanizou = PONTO_MECANIZOU[praca];
      const linhas = [...r.data, { endereco: mecanizou.endereco, clienteNome: mecanizou.nome, modal: '' }];
      exportarLalamoveCSV(linhas, `${nome}.csv`);
    } else {
      exportarEPJXLSX(r.data, `${nome}.xlsx`);
    }
  };

  const salvarRota = async () => {
    if (!dataOperacao) { setErro('Escolha a data da operação antes de salvar a rota.'); return; }
    setSalvando(true);
    setErro('');
    setSucesso('');
    try {
      const r: any = await Api.salvarRota(praca, tipoRota, provedor, dataOperacao, dataRoteirizacao);
      setRevisando(false);
      setGrupos([]);
      await carregar();
      aoMudar();
      // Com stepper em cima, o sucesso é ele que anuncia — repetir a mesma
      // frase aqui embaixo deixaria o aviso duas vezes na tela.
      if (aoSalvarRota) aoSalvarRota({ paradas: Number(r.paradas || 0), itens: Number(r.itens || 0) });
      else setSucesso(r.resumo || `Rota salva: ${r.paradas} parada(s), ${r.itens} item(ns).`);
    } catch (err: any) {
      setErro(err?.message || 'Erro ao salvar a rota.');
    } finally {
      setSalvando(false);
    }
  };

  // "Salvar rota" do Lalamove não é o mesmo botão do É Pra Já: confirma de
  // vez todos os rascunhos que "Gerar rota" já criou (código LLA na coluna
  // "Rota" da tabela) — item sem rascunho nenhum fica de fora, sem erro.
  const confirmarRotas = async () => {
    setSalvando(true);
    setErro('');
    setSucesso('');
    try {
      const r: any = await Api.confirmarRotasLalamove(praca, tipoRota);
      setSucesso(r.confirmadas
        ? `${r.confirmadas} rota(s) confirmada(s), ${r.itens} item(ns) — já entram no Dashboard.`
        : 'Nenhuma rota pra confirmar ainda — gere pelo menos 1 em "Selecionar pontos".');
      await carregar();
      aoMudar();
    } catch (err: any) {
      setErro(err?.message || 'Erro ao confirmar as rotas.');
    } finally {
      setSalvando(false);
    }
  };

  // Descarta um rascunho de "Gerar rota" que ainda não foi confirmado — os
  // pontos voltam a aparecer em "Selecionar pontos" pra serem organizados de novo.
  const cancelarRascunho = async (corridaId: string) => {
    setCancelando(corridaId);
    setErro('');
    setSucesso('');
    try {
      await Api.cancelarRascunhoLalamove(corridaId);
      setSucesso(`Rota ${corridaId} cancelada — os pontos voltaram pra "Selecionar pontos".`);
      await carregar();
      aoMudar();
    } catch (err: any) {
      setErro(err?.message || 'Erro ao cancelar a rota.');
    } finally {
      setCancelando(null);
    }
  };

  const descartarLote = async () => {
    setDescartando(true);
    setErro('');
    setSucesso('');
    try {
      const r: any = await Api.descartarPendentes(praca, tipoRota);
      setSucesso(`${r.descartados} registro(s) descartado(s) — inclui o que estava aguardando auditoria nessa praça/tipo.`);
      setConfirmandoDescarte(false);
      await carregar();
      aoMudar();
    } catch (err: any) {
      setErro(err?.message || 'Erro ao descartar.');
    } finally {
      setDescartando(false);
    }
  };

  const carro = itens.filter((i) => i.modal === 'CARRO').length;
  const moto = itens.filter((i) => i.modal === 'MOTO').length;
  const rotuloItem = tipoRota === 'FORNECEDOR' ? 'Detalhe' : 'Peça';
  const rotasParaConfirmar = new Set(itens.map((i) => i.rotaGeradaId).filter(Boolean)).size;

  return (
    <>
      <div>
        {(itens.length > 0 || provedor === 'LALAMOVE') && (
          <div className="flex items-center gap-3 mb-5 flex-wrap">
            {provedor === 'LALAMOVE' && (
              <button onClick={() => setVendoCorridas(true)}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-[10px] border border-border text-[13px] font-semibold hover:bg-surface-alt">
                <ListOrdered className="w-[15px] h-[15px]" /> Corridas lançadas
              </button>
            )}
            {itens.length > 0 && (
              <button onClick={() => setConfirmandoDescarte(true)}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-[10px] border border-border text-[13px] font-semibold text-danger hover:bg-danger-tint ml-auto">
                <XCircle className="w-[15px] h-[15px]" /> Descartar pendentes
              </button>
            )}
          </div>
        )}

        <div ref={avisoRef} className="scroll-mt-24">
          {sucesso && (
            <div className="flex items-center gap-2.5 mb-4 px-4 py-3 rounded-lg bg-success-tint text-success text-sm font-medium">
              <CheckCircle2 className="w-[18px] h-[18px] flex-shrink-0" />
              {sucesso}
            </div>
          )}
          {erro && <div className="mb-4 px-4 py-2.5 rounded-lg bg-danger-tint text-danger text-sm">{erro}</div>}
        </div>

        {/* Stats */}
        <div className="grid grid-cols-3 gap-2 md:gap-4 mb-4 md:mb-6">
          <Stat titulo={tipoRota === 'FORNECEDOR' ? 'Devoluções pendentes' : 'Itens pendentes'} valor={itens.length} cor="primary" />
          <Stat titulo="Modal Carro" valor={carro} cor="warning" />
          <Stat titulo="Modal Moto" valor={moto} cor="success" />
        </div>

        {/* Celular: cada item vira um cartão (cliente, endereço, peça, modal tocável e
            ações com 44px) — a tabela de 7 colunas só aparece de md pra cima. */}
        <div className="md:hidden flex flex-col gap-2.5 mb-5">
          <span className="text-[11.5px] font-bold uppercase tracking-wide text-text-faint">{itens.length} registro(s)</span>
          {carregando && <p className="py-6 text-center text-sm text-text-muted">Carregando...</p>}
          {!carregando && itens.length === 0 && (
            <p className="py-6 text-center text-sm text-text-muted">Nenhum item pendente para essa praça/tipo de rota.</p>
          )}
          {itens.map((item) => (
            <div key={item.itemId} className="rounded-2xl border border-border bg-surface p-3.5">
              <div className="flex items-start gap-2">
                <div className="flex-1 min-w-0">
                  <div className="text-[15px] font-bold">{item.cliente}</div>
                  <div className="text-[13px] text-text-muted mt-0.5">{item.endereco}</div>
                </div>
                <button onClick={() => trocarModal(item)} aria-label={`Trocar o modal do ID ${item.itemId} (agora ${item.modal === 'CARRO' ? 'Carro' : 'Moto'})`}
                  className={`h-10 px-3.5 rounded-[10px] text-[13px] font-bold flex-shrink-0 ${
                    item.modal === 'CARRO' ? 'bg-primary-tint text-primary' : 'bg-success-tint text-success'}`}>
                  {item.modal === 'CARRO' ? 'Carro' : 'Moto'}
                </button>
              </div>
              <div className="flex items-center gap-2 mt-2.5 flex-wrap">
                <span className="px-2 py-1 rounded-lg bg-surface-alt text-[13px] font-semibold">{item.itemId}</span>
                {item.alerta && (
                  <span className="flex items-center gap-1 text-[11.5px] font-bold px-2 py-1 rounded-lg bg-warning-tint text-warning">
                    <AlertTriangle className="w-3 h-3" /> {item.qtdTentativas}ª tentativa
                  </span>
                )}
                {provedor === 'LALAMOVE' && item.rotaGeradaId && (
                  <span className="text-[11.5px] font-bold px-2 py-1 rounded-lg bg-primary-tint text-primary">{item.rotaGeradaId}</span>
                )}
              </div>
              {[item.peca, item.marca].filter(Boolean).join(' ') && (
                <div className="text-[13px] text-text-muted mt-1.5">{[item.peca, item.marca].filter(Boolean).join(' ')}</div>
              )}
              {tipoRota === 'CLIENTE' && (
                <div className="grid grid-cols-3 gap-2 mt-3">
                  <button onClick={() => setAlvoEndereco(item)}
                    className="h-11 rounded-xl border border-border text-[13px] font-semibold flex items-center justify-center gap-1.5">
                    <PenLine className="w-4 h-4" /> Endereço
                  </button>
                  <button onClick={() => setAlvoQuarentena(item)}
                    className="h-11 rounded-xl border border-border text-[13px] font-semibold flex items-center justify-center gap-1.5">
                    <ShieldAlert className="w-4 h-4" /> Quarent.
                  </button>
                  <button onClick={() => setAlvoExclusao(item)}
                    className="h-11 rounded-xl border border-border text-[13px] font-semibold text-danger flex items-center justify-center gap-1.5">
                    <Trash2 className="w-4 h-4" /> Excluir
                  </button>
                </div>
              )}
              {tipoRota === 'FORNECEDOR' && (
                <button onClick={() => setAlvoEnderecoFornecedor(item)}
                  className="mt-3 w-full h-11 rounded-xl border border-border text-[13px] font-semibold flex items-center justify-center gap-1.5">
                  <PenLine className="w-4 h-4" /> {item.endereco ? 'Editar endereço do fornecedor' : 'Preencher endereço (sem endereço)'}
                </button>
              )}
            </div>
          ))}
        </div>

        {/* Tabela */}
        <div className="hidden md:block rounded-2xl border border-border bg-surface overflow-hidden mb-5">
          <div className="flex items-center justify-between px-5 py-2.5 bg-surface-alt border-b border-border">
            <span className="text-[11.5px] font-bold uppercase tracking-wide text-text-faint">
              {itens.length} registro(s)
            </span>
          </div>
          <div className={expandido ? '' : 'max-h-[420px] overflow-y-auto custom-scrollbar'}>
            <table className="w-full">
              <thead>
                <tr className="bg-surface-alt sticky top-0 z-10">
                  {[...(provedor === 'LALAMOVE' ? ['Rota'] : []), 'ID', 'Cliente', 'Endereço', rotuloItem, 'Modal', 'Ações'].map((h) => (
                    <th key={h} className="text-left px-5 py-3 text-[11.5px] font-bold uppercase tracking-wide text-text-faint bg-surface-alt">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {carregando && (
                  <tr><td colSpan={provedor === 'LALAMOVE' ? 7 : 6} className="px-5 py-8 text-center text-sm text-text-muted">Carregando...</td></tr>
                )}
                {!carregando && itens.length === 0 && (
                  <tr><td colSpan={provedor === 'LALAMOVE' ? 7 : 6} className="px-5 py-8 text-center text-sm text-text-muted">Nenhum item pendente para essa praça/tipo de rota.</td></tr>
                )}
                {itens.map((item) => (
                  <tr key={item.itemId} className="border-t border-border">
                    {provedor === 'LALAMOVE' && (
                      <td className="px-5 py-3.5">
                        {item.rotaGeradaId ? (
                          <div className="inline-flex items-center gap-1">
                            <span title="Rota já gerada — falta confirmar em 'Salvar rota'"
                              className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-primary-tint text-primary">
                              {item.rotaGeradaId}
                            </span>
                            <button onClick={() => cancelarRascunho(item.rotaGeradaId!)}
                              disabled={cancelando === item.rotaGeradaId}
                              title="Cancelar rascunho — os pontos voltam pra 'Selecionar pontos'"
                              className="w-5 h-5 rounded-full flex items-center justify-center text-text-faint hover:text-danger hover:bg-danger-tint disabled:opacity-50">
                              <XCircle className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <span className="text-[11.5px] text-text-faint">—</span>
                        )}
                      </td>
                    )}
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-2">
                        <span className="text-[13px] font-semibold">{item.itemId}</span>
                        {item.alerta && (
                          <span className="flex items-center gap-1 text-[10.5px] font-bold px-1.5 py-0.5 rounded-full bg-warning-tint text-warning">
                            <AlertTriangle className="w-3 h-3" /> {item.qtdTentativas}ª tentativa
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-3.5 text-[13px]">{item.cliente}</td>
                    <td className="px-3 py-3.5 text-[13px] text-text-muted max-w-[280px] truncate">{item.endereco}</td>
                    <td className="px-3 py-3.5 text-[13px] text-text-muted max-w-[220px] truncate">{[item.peca, item.marca].filter(Boolean).join(' ')}</td>
                    <td className="px-3 py-3.5">
                      {/* Um clique troca Carro ⇄ Moto na hora (ver trocarModal) —
                          é o caminho de correção da classificação automática,
                          que nunca vai acertar 100% dos nomes de peça. */}
                      <button onClick={() => trocarModal(item)} title={tipoRota === 'FORNECEDOR'
                        ? 'Clique para trocar Carro ⇄ Moto'
                        : 'Clique para trocar Carro ⇄ Moto (a peça fica decidida pras próximas importações)'}
                        className={`inline-flex items-center gap-1 text-[11.5px] font-bold px-2.5 py-1 rounded-full hover:ring-2 hover:ring-border ${
                          item.modal === 'CARRO' ? 'bg-primary-tint text-primary' : 'bg-success-tint text-success'
                        }`}>
                        {item.modal}
                      </button>
                    </td>
                    <td className="px-5 py-3.5">
                      {tipoRota === 'CLIENTE' && (
                        <div className="flex items-center justify-end gap-1.5">
                          <IconBtn titulo="Editar endereço" onClick={() => setAlvoEndereco(item)}>
                            <PenLine className="w-3.5 h-3.5" />
                          </IconBtn>
                          <IconBtn titulo="Excluir esse ID da rota" onClick={() => setAlvoExclusao(item)}>
                            <Trash2 className="w-3.5 h-3.5 text-danger" />
                          </IconBtn>
                          <IconBtn titulo="Enviar para quarentena" onClick={() => setAlvoQuarentena(item)}>
                            <ShieldAlert className="w-3.5 h-3.5" />
                          </IconBtn>
                        </div>
                      )}
                      {tipoRota === 'FORNECEDOR' && (
                        <div className="flex items-center justify-end gap-1.5">
                          {!item.endereco && (
                            <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-full bg-warning-tint text-warning">
                              sem endereço
                            </span>
                          )}
                          <IconBtn titulo="Editar endereço do fornecedor" onClick={() => setAlvoEnderecoFornecedor(item)}>
                            <PenLine className="w-3.5 h-3.5" />
                          </IconBtn>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Barra de ação */}
        {itens.length === 0 && !carregando ? (
          <div className="px-5 py-4 rounded-2xl bg-surface-alt border border-border text-[13px] text-text-muted text-center">
            Nada pendente pra rotear agora nessa praça/tipo — a rota já foi salva ou ainda não tem entrada.
          </div>
        ) : (
          <div className="px-5 py-4 rounded-2xl bg-surface-alt border border-border">
            <div className="flex flex-col md:flex-row md:items-end gap-3 md:flex-wrap">
              <span className="text-[13px] text-text-muted md:mb-2.5">
                <strong className="text-text">{itens.length}</strong> pendentes de roteirização
              </span>
              {/* As 2 datas do lote só valem pra "Salvar rota" (lote nasce
                  nesse momento) — sem sentido pra Lalamove, que não tem esse
                  botão: cada corrida tem sua própria data no "Gerar rota". */}
              {provedor !== 'LALAMOVE' && (
                <div className="grid grid-cols-2 gap-3 md:contents">
                  <div className="md:ml-auto">
                    <label className="block text-[11px] font-semibold text-text-muted mb-1">Data da roteirização</label>
                    <DatePicker valor={dataRoteirizacao} onChange={setDataRoteirizacao}
                      className="h-[42px] px-3 rounded-[10px] text-[12.5px] font-semibold min-w-[148px]" />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-text-muted mb-1">Data da operação</label>
                    <DatePicker valor={dataOperacao} onChange={setDataOperacao}
                      className="h-[42px] px-3 rounded-[10px] text-[12.5px] font-semibold min-w-[148px]" />
                  </div>
                </div>
              )}
              {provedor === 'LALAMOVE' && (
                <button onClick={() => setSelecionandoLalamove(true)} disabled={!itens.length}
                  className="md:ml-auto flex items-center justify-center gap-2 h-12 md:h-[42px] px-4 rounded-[10px] text-[13.5px] font-semibold border border-border bg-surface disabled:opacity-50">
                  <ListOrdered className="w-3.5 h-3.5" /> Selecionar pontos
                </button>
              )}
              <PassoBtn n={1} onClick={abrirRevisao} disabled={!itens.length}>Revisar rota</PassoBtn>
              <PassoBtn n={2} onClick={baixarRota} disabled={!itens.length} icone={<Download className="w-3.5 h-3.5" />}>Baixar rota</PassoBtn>
              {/* Lalamove não usa mais tarifa estimada — "Salvar rota" aqui só
                  confirma os rascunhos que "Gerar rota" já criou (coluna
                  "Rota" da tabela). Item sem rascunho fica de fora, sem erro. */}
              {provedor === 'LALAMOVE' ? (
                <PassoBtn n={3} primario onClick={confirmarRotas} disabled={!rotasParaConfirmar || salvando} icone={<FileCheck className="w-3.5 h-3.5" />}>
                  {salvando ? 'Salvando...' : `Salvar rota${rotasParaConfirmar ? ` (${rotasParaConfirmar})` : ''}`}
                </PassoBtn>
              ) : (
                <PassoBtn n={3} primario onClick={salvarRota} disabled={!itens.length || salvando} icone={<FileCheck className="w-3.5 h-3.5" />}>
                  {salvando ? 'Salvando...' : 'Salvar rota'}
                </PassoBtn>
              )}
            </div>
            {provedor === 'LALAMOVE' && itens.length > 0 && (
              <p className="text-[11.5px] text-text-muted mt-3">
                Cada ponto (sozinho ou agrupado) precisa passar por "Selecionar pontos" → "Gerar rota" antes — "Salvar rota" só confirma o que já tem código na coluna "Rota".
              </p>
            )}
          </div>
        )}
      </div>

      {revisando && (
        <ModalRevisao grupos={grupos} onFechar={() => setRevisando(false)} onBaixar={baixarRota} />
      )}
      {alvoQuarentena && (
        <ModalEnviarQuarentena
          item={alvoQuarentena}
          onFechar={() => setAlvoQuarentena(null)}
          onEnviado={() => { setAlvoQuarentena(null); carregar(); }}
        />
      )}
      {alvoExclusao && (
        <ModalExcluirItem
          item={alvoExclusao} origem="ROTA"
          onFechar={() => setAlvoExclusao(null)}
          onExcluido={(destino) => {
            setSucesso(destino === 'CANCELADO'
              ? `ID ${alvoExclusao.itemId} cancelado: saiu da rota e não conta como coletado.`
              : destino === 'CLIENTE_MANTEVE_PECA'
              ? `ID ${alvoExclusao.itemId} saiu da rota: cliente ficou com a peça.`
              : `ID ${alvoExclusao.itemId} dado como já no estoque. Ficou registrado em Operação > Validação estoque.`);
            setAlvoExclusao(null);
            carregar();
            aoMudar();
          }}
        />
      )}
      {alvoEndereco && (
        <ModalEditarEndereco
          item={alvoEndereco}
          onFechar={() => setAlvoEndereco(null)}
          onSalvo={() => { setAlvoEndereco(null); setSucesso('Endereço atualizado.'); carregar(); }}
        />
      )}
      {alvoEnderecoFornecedor && (
        <ModalEditarEnderecoFornecedor
          item={alvoEnderecoFornecedor}
          onFechar={() => setAlvoEnderecoFornecedor(null)}
          onSalvo={() => { setAlvoEnderecoFornecedor(null); setSucesso('Endereço do fornecedor atualizado.'); carregar(); }}
        />
      )}
      {confirmandoDescarte && (
        <ModalConfirmarDescarte
          quantidade={itens.length}
          descartando={descartando}
          onFechar={() => setConfirmandoDescarte(false)}
          onConfirmar={descartarLote}
        />
      )}
      {selecionandoLalamove && (
        <ModalSelecaoLalamove
          praca={praca} tipoRota={tipoRota}
          onFechar={() => setSelecionandoLalamove(false)}
          onGerado={() => { carregar(); aoMudar(); }}
        />
      )}
      {vendoCorridas && (
        <ModalCorridasLalamove
          praca={praca} tipoRota={tipoRota}
          onFechar={() => setVendoCorridas(false)}
          onAlterada={() => { carregar(); aoMudar(); }}
        />
      )}
      {/* Flutuante em vez de ficar em cima da tabela — numa lista grande, o
          botão fixo na tela evita ter que rolar tudo de volta pro topo só
          pra encolher de novo. */}
      {itens.length > 8 && (
        <button onClick={() => setExpandido((v) => !v)} title={expandido ? 'Encolher a lista' : 'Expandir a lista'}
          className="fixed bottom-6 right-6 z-40 w-11 h-11 rounded-full bg-primary text-white shadow-lg flex items-center justify-center hover:opacity-90">
          {expandido ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </button>
      )}
    </>
  );
}

type ModoLalamove = 'ESCOLHER' | 'AVULSA' | 'AGRUPAR';

/**
 * Tela dedicada ao Lalamove — só aparece quando o provedor é escolhido na
 * mão (não no default automático de MG), no lugar das 3 etapas normais de
 * Operação. 2 caminhos: "Rota avulsa" (lançamento manual, sem depender de
 * item nenhum no sistema) ou "Agrupar rota" (reaproveita o painel normal de
 * pendentes — mesma lógica de sempre, só que forçando provedor Lalamove).
 */
export function PainelLalamove({ praca, tipoRota, sinalRecarregar, aoMudar }: {
  praca: 'SP' | 'MG'; tipoRota: 'CLIENTE' | 'FORNECEDOR'; sinalRecarregar: number; aoMudar: () => void;
}) {
  const [modo, setModo] = useState<ModoLalamove>('ESCOLHER');
  const [avulsaLancada, setAvulsaLancada] = useState('');

  useEffect(() => { setModo('ESCOLHER'); setAvulsaLancada(''); }, [praca, tipoRota]);

  if (modo === 'AGRUPAR') {
    return (
      <div>
        <VoltarEscolha onClick={() => setModo('ESCOLHER')} />
        <PainelRotaDoDia praca={praca} tipoRota={tipoRota} provedor="LALAMOVE"
          sinalRecarregar={sinalRecarregar} aoMudar={aoMudar} />
      </div>
    );
  }

  return (
    <div className="max-w-4xl">
      {avulsaLancada && (
        <div className="flex items-center gap-2.5 mb-5 px-4 py-3 rounded-lg bg-success-tint text-success text-sm font-medium">
          <CheckCircle2 className="w-[18px] h-[18px] flex-shrink-0" /> {avulsaLancada}
        </div>
      )}
      <div className="grid grid-cols-2 gap-5">
        <button onClick={() => setModo('AVULSA')}
          className="text-left p-6 rounded-2xl border border-border bg-surface hover:border-primary hover:bg-primary-tint/30 transition-colors">
          <div className="w-11 h-11 rounded-xl bg-primary-tint text-primary flex items-center justify-center mb-4">
            <Send className="w-5 h-5" />
          </div>
          <h3 className="text-[15px] font-bold mb-1">Rota avulsa</h3>
          <p className="text-[12.5px] text-text-muted">
            Errança fora do fluxo normal — retirada no cliente, envio/coleta no fornecedor. Preenche os dados
            na mão, sem precisar de item importado no sistema nem baixar CSV pra 1 destino só.
          </p>
        </button>
        <button onClick={() => setModo('AGRUPAR')}
          className="text-left p-6 rounded-2xl border border-border bg-surface hover:border-primary hover:bg-primary-tint/30 transition-colors">
          <div className="w-11 h-11 rounded-xl bg-primary-tint text-primary flex items-center justify-center mb-4">
            <Layers className="w-5 h-5" />
          </div>
          <h3 className="text-[15px] font-bold mb-1">Agrupar rota</h3>
          <p className="text-[12.5px] text-text-muted">
            Reúne os itens pendentes dessa praça/tipo numa rota Lalamove com vários pontos — mesma lógica de
            sempre: revisar, selecionar pontos, baixar e salvar.
          </p>
        </button>
      </div>

      {modo === 'AVULSA' && (
        <ModalRotaAvulsaLalamove
          praca={praca} tipoRota={tipoRota}
          onFechar={() => setModo('ESCOLHER')}
          onLancado={(corridaId) => {
            setModo('ESCOLHER');
            setAvulsaLancada(`Corrida ${corridaId} lançada — já entra no Custo Total do Dashboard.`);
            aoMudar();
          }}
        />
      )}
    </div>
  );
}

function VoltarEscolha({ onClick }: { onClick: () => void }) {
  return (
    <button onClick={onClick} className="flex items-center gap-1.5 mb-4 text-[13px] font-semibold text-text-muted hover:text-text">
      <ChevronLeft className="w-4 h-4" /> Rota avulsa ou agrupar
    </button>
  );
}

function Stat({ titulo, valor, cor }: { titulo: string; valor: number; cor: 'primary' | 'warning' | 'success' }) {
  const cores = {
    primary: 'bg-primary-tint text-primary',
    warning: 'bg-warning-tint text-warning',
    success: 'bg-success-tint text-success',
  } as const;
  return (
    <div className="p-3 md:p-[18px] rounded-2xl bg-surface border border-border flex items-center gap-3.5">
      <div className={`hidden md:flex w-[42px] h-[42px] rounded-[11px] items-center justify-center font-bold ${cores[cor]}`}>{valor}</div>
      <div>
        <div className="text-xl font-bold">{valor}</div>
        <div className="text-[12px] md:text-[12.5px] text-text-muted leading-tight">{titulo}</div>
      </div>
    </div>
  );
}

function IconBtn({ children, titulo, onClick }: { children: React.ReactNode; titulo: string; onClick?: () => void }) {
  return (
    <button title={titulo} onClick={onClick} className="w-[30px] h-[30px] rounded-lg border border-border flex items-center justify-center hover:bg-surface-alt">
      {children}
    </button>
  );
}

function PassoBtn({ n, children, onClick, disabled, primario, icone }: {
  n: number; children: React.ReactNode; onClick: () => void; disabled?: boolean; primario?: boolean; icone?: React.ReactNode;
}) {
  return (
    <button onClick={onClick} disabled={disabled}
      className={`flex items-center justify-center md:justify-start gap-2 h-12 md:h-[42px] px-4 rounded-[10px] text-[14px] md:text-[13.5px] font-semibold disabled:opacity-50 ${
        primario ? 'bg-primary text-white' : 'border border-border bg-surface'
      }`}>
      <span className={`w-[18px] h-[18px] rounded-full text-[11px] font-bold flex items-center justify-center ${
        primario ? 'bg-white/25 text-white' : 'bg-surface-alt text-text-muted'
      }`}>{n}</span>
      {icone}
      {children}
    </button>
  );
}

function ModalRevisao({ grupos, onFechar, onBaixar }: {
  grupos: GrupoParada[]; onFechar: () => void; onBaixar: () => void;
}) {
  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-6">
      <div className="bg-surface rounded-2xl w-full max-w-3xl max-h-[80vh] flex flex-col border border-border">
        <div className="px-6 py-4 border-b border-border flex items-center justify-between">
          <div>
            <h2 className="font-display text-lg font-bold">Revisar rota — {grupos.length} paradas</h2>
            <p className="text-[12.5px] text-text-muted mt-0.5">
              Só pré-visualização. Feche e use "Salvar rota" no rodapé da tela pra confirmar — cada linha aqui vira 1 parada agrupada e cada ID dentro dela vira 1 registro individual (fracionado), os dois ficam gravados juntos.
            </p>
          </div>
          <button onClick={onFechar} className="text-text-muted text-sm flex-shrink-0">Fechar</button>
        </div>
        <div className="flex-1 overflow-auto custom-scrollbar">
          <table className="w-full">
            <thead>
              <tr className="bg-surface-alt sticky top-0">
                {['Modal', 'Endereço', 'Cliente', 'Itens'].map((h) => (
                  <th key={h} className="text-left px-4 py-2.5 text-[11px] font-bold uppercase text-text-faint">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {grupos.map((g) => (
                <tr key={g.chave} className="border-t border-border">
                  <td className="px-4 py-3">
                    <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${g.modal === 'CARRO' ? 'bg-primary-tint text-primary' : 'bg-success-tint text-success'}`}>
                      {g.modal}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-[13px] text-text-muted max-w-[220px] truncate">{g.endereco}</td>
                  <td className="px-4 py-3 text-[13px]">{g.clienteNome}</td>
                  <td className="px-4 py-3 text-[13px] text-text-muted max-w-[260px] truncate">{g.descricaoItens} <span className="text-text-faint">({g.itemIds.length} ID{g.itemIds.length === 1 ? '' : 's'})</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="px-6 py-4 border-t border-border flex items-center justify-end gap-2.5">
          <button onClick={onFechar} className="h-10 px-4 rounded-lg border border-border text-sm font-semibold">Fechar</button>
          <button onClick={onBaixar} className="h-10 px-4 rounded-lg border border-border text-sm font-semibold">Baixar rota</button>
        </div>
      </div>
    </div>
  );
}

/**
 * Só pra MG/Cliente: escolhe um subconjunto dos pontos pendentes, define a
 * ordem (P1, P2...) com as setas, e gera a descrição pronta pra colar no
 * site da Lalamove — o ponto de entrega final (Mecanizou) sempre entra
 * sozinho como o último, sem precisar selecionar. Busca os pontos direto
 * (não reaproveita o estado de "Revisar rota"), então funciona mesmo sem
 * abrir a revisão antes.
 */
function ModalSelecaoLalamove({ praca, tipoRota, onFechar, onGerado }: {
  praca: 'SP' | 'MG'; tipoRota: 'CLIENTE' | 'FORNECEDOR'; onFechar: () => void; onGerado: () => void;
}) {
  const [grupos, setGrupos] = useState<GrupoParada[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');
  const [ordem, setOrdem] = useState<string[]>([]);
  const [copiado, setCopiado] = useState(false);
  const [arrastando, setArrastando] = useState<number | null>(null);
  const [gerandoRota, setGerandoRota] = useState(false);
  const [rotaGerada, setRotaGerada] = useState('');

  useEffect(() => {
    (async () => {
      try {
        const r: any = await Api.revisarRota(praca, tipoRota);
        setGrupos(r.data);
      } catch (err: any) {
        setErro(err?.message || 'Não foi possível carregar os pontos.');
      } finally {
        setCarregando(false);
      }
    })();
  }, [praca, tipoRota]);

  const porChave = new Map(grupos.map((g) => [g.chave, g]));
  const selecionados = ordem.map((chave) => porChave.get(chave)).filter((g): g is GrupoParada => Boolean(g));
  const idsSelecionados = selecionados.flatMap((g) => g.itemIds);

  // Sem geocodificação (nenhuma API paga envolvida): usa o CEP como proxy de
  // proximidade só pra dar um ponto de partida — pontos do mesmo
  // bairro/região tendem a compartilhar prefixo de CEP. Reordena a lista da
  // esquerda pra ficar mais fácil enxergar quem é vizinho de quem ao marcar,
  // e o botão "Sugerir ordem" aplica o mesmo critério só nos já marcados.
  const gruposOrdenadosPorEndereco = sugerirOrdemPorEndereco(grupos);
  const sugerirOrdem = () => {
    setOrdem(sugerirOrdemPorEndereco(selecionados).map((g) => g.chave));
  };

  // Rascunho gerado: os pontos usados saem da lista (já têm código, não fazem
  // mais sentido aparecer aqui pra serem organizados numa 2ª rota) — mas
  // continuam pendentes de verdade até "Salvar rota" confirmar.
  const rotaFoiGerada = (corridaId: string) => {
    const chavesUsadas = new Set(ordem);
    setGrupos((prev) => prev.filter((g) => !chavesUsadas.has(g.chave)));
    setOrdem([]);
    setGerandoRota(false);
    setRotaGerada(`Rota ${corridaId} gerada com ${idsSelecionados.length} ID(s) — falta confirmar em "Salvar rota".`);
    onGerado();
  };

  const alternar = (chave: string) => {
    setOrdem((prev) => (prev.includes(chave) ? prev.filter((c) => c !== chave) : [...prev, chave]));
  };
  const mover = (indice: number, delta: number) => {
    setOrdem((prev) => {
      const alvo = indice + delta;
      if (alvo < 0 || alvo >= prev.length) return prev;
      const novo = [...prev];
      [novo[indice], novo[alvo]] = [novo[alvo], novo[indice]];
      return novo;
    });
  };
  const moverParaPosicao = (de: number, para: number) => {
    setOrdem((prev) => {
      if (de === para) return prev;
      const novo = [...prev];
      const [item] = novo.splice(de, 1);
      novo.splice(para, 0, item);
      return novo;
    });
  };

  const descricao = gerarDescricaoLalamove(selecionados, praca);
  // O campo de descrição da Lalamove trava em 500 caracteres — não dá pra
  // "encolher" texto de qualquer seleção pra sempre caber, então acima do
  // limite a saída é avisar e travar até a pessoa tirar algum ponto.
  const descricaoExcedeLimite = descricao.length > LIMITE_DESCRICAO_LALAMOVE;

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(descricao);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      setErro('Não foi possível copiar automaticamente — selecione o texto e copie manualmente.');
    }
  };

  const baixarSelecionados = () => {
    const mecanizou = PONTO_MECANIZOU[praca];
    const linhas = [...selecionados, { endereco: mecanizou.endereco, clienteNome: mecanizou.nome, modal: '' }];
    exportarLalamoveCSV(linhas, `Rota_Lalamove_${praca}_selecionados_${HOJE()}.csv`);
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-6">
      <div className="bg-surface rounded-2xl w-full max-w-4xl max-h-[85vh] flex flex-col border border-border">
        <div className="px-6 py-4 border-b border-border flex items-center justify-between flex-shrink-0">
          <div>
            <h2 className="font-display text-lg font-bold">Selecionar pontos — Lalamove ({praca})</h2>
            <p className="text-[12.5px] text-text-muted mt-0.5">
              Marque os pontos dessa rota, defina a ordem arrastando (ou com as setas), e copie a descrição pronta pra colar no site da Lalamove.
            </p>
          </div>
          <button onClick={onFechar} className="text-text-muted text-sm flex-shrink-0">Fechar</button>
        </div>

        {erro && <div className="mx-6 mt-4 px-4 py-2.5 rounded-lg bg-danger-tint text-danger text-sm flex-shrink-0">{erro}</div>}
        {rotaGerada && (
          <div className="flex items-center gap-2.5 mx-6 mt-4 px-4 py-3 rounded-lg bg-success-tint text-success text-sm font-medium flex-shrink-0">
            <CheckCircle2 className="w-[18px] h-[18px] flex-shrink-0" /> {rotaGerada}
          </div>
        )}

        <div className="flex-1 overflow-hidden grid grid-cols-2 divide-x divide-border">
          <div className="overflow-y-auto custom-scrollbar p-4">
            <h3 className="text-[11px] font-bold uppercase tracking-wide text-text-faint mb-3">Todos os pontos ({grupos.length})</h3>
            {carregando && <p className="text-sm text-text-muted">Carregando...</p>}
            {!carregando && grupos.length === 0 && <p className="text-sm text-text-muted">Nenhum ponto pendente pra essa praça.</p>}
            <div className="flex flex-col gap-1.5">
              {gruposOrdenadosPorEndereco.map((g) => (
                <label key={g.chave}
                  className="flex items-start gap-2.5 px-3 py-2.5 rounded-lg border border-border cursor-pointer hover:bg-surface-alt">
                  <input type="checkbox" className="mt-0.5 w-4 h-4 rounded border-border flex-shrink-0"
                    checked={ordem.includes(g.chave)} onChange={() => alternar(g.chave)} />
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold truncate">{g.clienteNome}</div>
                    <div className="text-[12px] text-text-muted truncate">{g.endereco}{g.bairro ? ` — ${g.bairro}` : ''}</div>
                    <div className="text-[11.5px] text-text-faint truncate">{g.pecas.join(' | ')}</div>
                  </div>
                </label>
              ))}
            </div>
          </div>

          <div className="overflow-y-auto custom-scrollbar p-4">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-[11px] font-bold uppercase tracking-wide text-text-faint">Ordem escolhida ({selecionados.length})</h3>
              {selecionados.length > 1 && (
                <button onClick={sugerirOrdem} title="Reordena os marcados por proximidade aproximada (CEP) — sem API, é só um ponto de partida"
                  className="flex items-center gap-1.5 text-[12px] font-semibold text-primary">
                  <Wand2 className="w-3.5 h-3.5" /> Sugerir ordem
                </button>
              )}
            </div>
            {!selecionados.length && <p className="text-sm text-text-muted">Marque pontos à esquerda pra definir a ordem.</p>}
            <div className="flex flex-col gap-1.5 mb-5">
              {selecionados.map((g, i) => (
                <div key={g.chave} draggable
                  onDragStart={() => setArrastando(i)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => { if (arrastando !== null) moverParaPosicao(arrastando, i); setArrastando(null); }}
                  onDragEnd={() => setArrastando(null)}
                  className={`flex items-center gap-2 px-3 py-2 rounded-lg border cursor-grab active:cursor-grabbing ${
                    arrastando === i ? 'opacity-40 border-primary' : 'border-border'
                  }`}>
                  <GripVertical className="w-3.5 h-3.5 text-text-faint flex-shrink-0" />
                  <span className="w-6 h-6 rounded-full bg-primary-tint text-primary text-[11px] font-bold flex items-center justify-center flex-shrink-0">
                    P{i + 1}
                  </span>
                  <div className="min-w-0 flex-1 text-[13px] font-semibold truncate">{g.clienteNome}</div>
                  <div className="flex items-center gap-1 flex-shrink-0">
                    <button onClick={() => mover(i, -1)} disabled={i === 0}
                      className="w-6 h-6 rounded border border-border flex items-center justify-center disabled:opacity-30">
                      <ArrowUp className="w-3 h-3" />
                    </button>
                    <button onClick={() => mover(i, 1)} disabled={i === selecionados.length - 1}
                      className="w-6 h-6 rounded border border-border flex items-center justify-center disabled:opacity-30">
                      <ArrowDown className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ))}
              {selecionados.length > 0 && (
                <div className="flex items-center gap-2 px-3 py-2 rounded-lg border border-dashed border-border opacity-70">
                  <span className="w-6 h-6 rounded-full bg-surface-alt text-text-muted text-[11px] font-bold flex items-center justify-center flex-shrink-0">
                    P{selecionados.length + 1}
                  </span>
                  <div className="text-[13px] font-semibold">{PONTO_MECANIZOU[praca].nome} <span className="font-normal text-text-muted">(entrega final, automático)</span></div>
                </div>
              )}
            </div>

            {selecionados.length > 0 && (
              <>
                <div className="flex items-center justify-between mb-1.5">
                  <h3 className="text-[11px] font-bold uppercase tracking-wide text-text-faint">Descrição pra colar na Lalamove</h3>
                  <div className="flex items-center gap-3">
                    <span className={`text-[11.5px] font-semibold ${descricaoExcedeLimite ? 'text-danger' : 'text-text-faint'}`}>
                      {descricao.length}/{LIMITE_DESCRICAO_LALAMOVE}
                    </span>
                    <button onClick={copiar} disabled={descricaoExcedeLimite}
                      className="flex items-center gap-1.5 text-[12px] font-semibold text-primary disabled:opacity-40 disabled:cursor-not-allowed">
                      <Copy className="w-3.5 h-3.5" /> {copiado ? 'Copiado!' : 'Copiar'}
                    </button>
                  </div>
                </div>
                <textarea readOnly value={descricao} rows={10}
                  className={`w-full text-[12.5px] font-mono px-3 py-2.5 rounded-lg border bg-surface-alt resize-none ${
                    descricaoExcedeLimite ? 'border-danger' : 'border-border'
                  }`} />
                {descricaoExcedeLimite && (
                  <p className="mt-1.5 text-[12px] font-semibold text-danger">
                    Descrição passou de {LIMITE_DESCRICAO_LALAMOVE} caracteres ({descricao.length}) — remova pontos da seleção pra conseguir colar no site da Lalamove.
                  </p>
                )}
              </>
            )}
          </div>
        </div>

        <div className="px-6 py-4 border-t border-border flex items-center justify-end gap-2.5 flex-shrink-0">
          <button onClick={onFechar} className="h-10 px-4 rounded-lg border border-border text-sm font-semibold">Fechar</button>
          <button onClick={baixarSelecionados} disabled={!selecionados.length}
            className="h-10 px-4 rounded-lg border border-border text-sm font-semibold disabled:opacity-50 flex items-center gap-2">
            <Download className="w-3.5 h-3.5" /> Baixar selecionados nessa ordem
          </button>
          <button onClick={() => setGerandoRota(true)} disabled={!selecionados.length}
            title="Gera o código da rota com o valor real — confirma de vez só em 'Salvar rota'"
            className="h-10 px-4 rounded-lg bg-primary text-white text-sm font-bold disabled:opacity-50 flex items-center gap-2">
            <FileCheck className="w-3.5 h-3.5" /> Gerar rota
          </button>
        </div>
      </div>

      {gerandoRota && (
        <ModalRotaAvulsaLalamove
          praca={praca} tipoRota={tipoRota} idsPreDefinidos={idsSelecionados}
          onFechar={() => setGerandoRota(false)}
          onLancado={rotaFoiGerada}
        />
      )}
    </div>
  );
}

/**
 * Corridas Lalamove já confirmadas (contam no Dashboard) dessa praça/tipo —
 * rascunho não aparece aqui, esse já tem seu jeito de sumir (X na coluna
 * "Rota" da tabela). Excluir é só ADMIN: pra quando a corrida foi lançada
 * mas a Lalamove cancelou e não vai cobrar de verdade, o valor precisa sumir
 * do Custo Total sem deixar rastro.
 */
function ModalCorridasLalamove({ praca, tipoRota, onFechar, onAlterada }: {
  praca: 'SP' | 'MG'; tipoRota: 'CLIENTE' | 'FORNECEDOR'; onFechar: () => void; onAlterada: () => void;
}) {
  const { permissoes } = useAuth();
  const ehAdmin = permissoes.includes('admin');
  const [corridas, setCorridas] = useState<CorridaLalamoveAvulsa[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');
  const [confirmandoExcluir, setConfirmandoExcluir] = useState<string | null>(null);
  const [excluindo, setExcluindo] = useState<string | null>(null);
  const [editando, setEditando] = useState<string | null>(null);
  const [novoValor, setNovoValor] = useState('');
  const [salvando, setSalvando] = useState<string | null>(null);

  const carregar = useCallback(() => {
    setCarregando(true);
    Api.listarLalamoveAvulso({ praca, tipoRota })
      .then((r: any) => setCorridas(r.data))
      .catch((err: any) => setErro(err?.message || 'Não foi possível carregar as corridas.'))
      .finally(() => setCarregando(false));
  }, [praca, tipoRota]);

  useEffect(() => { carregar(); }, [carregar]);

  const excluir = async (corridaId: string) => {
    setExcluindo(corridaId);
    setErro('');
    try {
      await Api.excluirCorridaLalamoveConfirmada(corridaId);
      setConfirmandoExcluir(null);
      carregar();
      onAlterada();
    } catch (err: any) {
      setErro(err?.message || 'Erro ao excluir a corrida.');
    } finally {
      setExcluindo(null);
    }
  };

  const iniciarEdicao = (c: CorridaLalamoveAvulsa) => {
    setConfirmandoExcluir(null);
    setErro('');
    setEditando(c.corridaId);
    setNovoValor(c.valorCorrida.toFixed(2).replace('.', ','));
  };

  const salvarValor = async (corridaId: string) => {
    const valor = Number(novoValor.replace(',', '.'));
    if (!(valor > 0)) { setErro('Informe um valor maior que zero.'); return; }
    setSalvando(corridaId);
    setErro('');
    try {
      await Api.editarValorCorridaLalamoveConfirmada(corridaId, valor);
      setEditando(null);
      carregar();
      onAlterada();
    } catch (err: any) {
      setErro(err?.message || 'Erro ao salvar o valor.');
    } finally {
      setSalvando(null);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-6">
      <div className="bg-surface rounded-2xl w-full max-w-2xl max-h-[80vh] flex flex-col border border-border">
        <div className="px-6 py-4 border-b border-border flex items-center justify-between flex-shrink-0">
          <div>
            <h2 className="font-display text-lg font-bold">Corridas lançadas — Lalamove ({praca})</h2>
            <p className="text-[12.5px] text-text-muted mt-0.5">Confirmadas, já somando no Dashboard.</p>
          </div>
          <button onClick={onFechar} className="text-text-muted text-sm flex-shrink-0">Fechar</button>
        </div>

        {erro && <div className="mx-6 mt-4 px-4 py-2.5 rounded-lg bg-danger-tint text-danger text-sm flex-shrink-0">{erro}</div>}

        <div className="flex-1 overflow-y-auto custom-scrollbar p-4">
          {carregando && <p className="text-sm text-text-muted">Carregando...</p>}
          {!carregando && !corridas.length && <p className="text-sm text-text-muted">Nenhuma corrida confirmada nessa praça/tipo ainda.</p>}
          <div className="flex flex-col gap-1.5">
            {corridas.map((c) => (
              <div key={c.corridaId} className="rounded-lg border border-border overflow-hidden">
                <div className="flex items-center gap-3 px-3.5 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-semibold truncate">
                      {c.corridaId} · {c.destinatario || `${c.quantidadeId} ID(s)`}
                    </div>
                    <div className="text-[11.5px] text-text-muted truncate">
                      {formatarData(c.dataAcionamento)} · {c.tipoLogistica === 'Outro' ? c.descricaoOutro : c.tipoLogistica} · {c.modal} · {c.quantidadeId} ID(s)
                      {c.origem === 'HISTORICO_IMPORTADO' && ' · histórico importado'}
                    </div>
                  </div>
                  <div className="text-[13px] font-bold flex-shrink-0">
                    R$ {c.valorCorrida.toFixed(2)}
                  </div>
                  {ehAdmin && (
                    <div className="flex items-center gap-1 flex-shrink-0">
                      <button onClick={() => iniciarEdicao(c)} title="Editar valor — só admin"
                        className="w-8 h-8 rounded-lg flex items-center justify-center text-text-faint hover:text-primary hover:bg-primary-tint">
                        <PenLine className="w-3.5 h-3.5" />
                      </button>
                      <button onClick={() => { setEditando(null); setConfirmandoExcluir(c.corridaId); }} title="Excluir de vez — só admin"
                        className="w-8 h-8 rounded-lg flex items-center justify-center text-text-faint hover:text-danger hover:bg-danger-tint">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
                {editando === c.corridaId && (
                  <div className="flex items-center justify-between gap-2.5 px-3.5 py-2.5 border-t border-border bg-primary-tint/30">
                    <div className="flex items-center gap-2 flex-1 min-w-0">
                      <span className="text-[12px] font-semibold text-text-muted flex-shrink-0">R$</span>
                      <input value={novoValor} onChange={(e) => setNovoValor(e.target.value)} inputMode="decimal" autoFocus
                        className="w-28 h-8 px-2 rounded-lg border border-border bg-surface text-[13px] font-semibold" />
                    </div>
                    <div className="flex items-center gap-2 flex-shrink-0">
                      <button onClick={() => setEditando(null)} disabled={salvando === c.corridaId}
                        className="h-8 px-3 rounded-lg border border-border text-[12.5px] font-semibold">
                        Cancelar
                      </button>
                      <button onClick={() => salvarValor(c.corridaId)} disabled={salvando === c.corridaId}
                        className="h-8 px-3 rounded-lg bg-primary text-white text-[12.5px] font-bold disabled:opacity-60">
                        {salvando === c.corridaId ? 'Salvando...' : 'Salvar'}
                      </button>
                    </div>
                  </div>
                )}
                {confirmandoExcluir === c.corridaId && (
                  <div className="flex items-center justify-between gap-2.5 px-3.5 py-2.5 border-t border-border bg-danger-tint">
                    <span className="text-[12px] font-semibold text-danger">
                      Excluir essa corrida? O valor sai do Dashboard e não dá pra desfazer.
                    </span>
                    <div className="flex items-center gap-2 flex-shrink-0">
                      <button onClick={() => setConfirmandoExcluir(null)} disabled={excluindo === c.corridaId}
                        className="h-8 px-3 rounded-lg border border-border text-[12.5px] font-semibold">
                        Cancelar
                      </button>
                      <button onClick={() => excluir(c.corridaId)} disabled={excluindo === c.corridaId}
                        className="h-8 px-3 rounded-lg bg-danger text-white text-[12.5px] font-bold disabled:opacity-60">
                        {excluindo === c.corridaId ? 'Excluindo...' : 'Sim, excluir'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function ModalConfirmarDescarte({ quantidade, descartando, onFechar, onConfirmar }: {
  quantidade: number; descartando: boolean; onFechar: () => void; onConfirmar: () => void;
}) {
  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-6">
      <div className="bg-surface rounded-2xl w-full max-w-sm border border-border p-6">
        <h2 className="font-display text-lg font-bold mb-2">Descartar lote pendente?</h2>
        <p className="text-sm text-text-muted mb-6">
          Isso descarta <strong className="text-text">{quantidade}</strong> registro(s) pendente(s) dessa praça/tipo —
          eles não somem do banco, só param de aparecer na Rota do dia (viram CANCELADO). Pra rotear de novo, precisaria reimportar.
        </p>
        <div className="flex justify-end gap-2.5">
          <button onClick={onFechar} className="h-10 px-4 rounded-lg border border-border text-sm font-semibold">Cancelar</button>
          <button onClick={onConfirmar} disabled={descartando} className="h-10 px-4 rounded-lg bg-danger text-white text-sm font-bold disabled:opacity-60">
            {descartando ? 'Descartando...' : 'Descartar'}
          </button>
        </div>
      </div>
    </div>
  );
}
