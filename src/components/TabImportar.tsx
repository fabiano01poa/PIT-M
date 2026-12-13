import {
  ArrowRight, Building2, CheckCircle2, ChevronDown, ChevronRight, Inbox, MoreHorizontal,
  PackageSearch, ShieldAlert, Trash2, Truck, Upload, X,
} from 'lucide-react';
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import * as XLSX from 'xlsx';
import { Api } from '../api';
import { ItemRota, LembreteAbertoResumo, SugestaoConciliacaoEstoque } from '../types';
import { formatarData } from '../utils/datas';
import {
  lerRetornoRota, observacaoRepeteStatus, resumirRetornoRota, type PontoRetornoRota,
} from '../utils/retornoRota';
import { Header } from './Header';
import { ModalEnviarQuarentena } from './ModalEnviarQuarentena';
import { ModalExcluirItem } from './ModalExcluirItem';
import { ModalRotaAvulsaLalamove } from './ModalRotaAvulsaLalamove';

/** Só os campos que o acionamento agrupado de fato lê (ver ModalRotaAvulsaLalamove com `lembrete`). */
interface ParaAcionarGrupo { lembreteId: string; itemId: string; praca: string; tipoRota: string; clienteNome: string; endereco: string }

/**
 * Os grupos da auditoria, na ordem em que a tela os apresenta: primeiro o que
 * quase certamente é problema, por último o que é só falta de dado.
 *
 * `sugerida` é a ação que a linha põe na frente das outras. É sugestão, nunca
 * decisão: nada sai da auditoria sozinho, e os outros botões continuam do lado.
 * Onde o relatório não dá base pra opinar (sem status, sem relatório, primeira
 * tentativa) não há sugestão nenhuma e os botões ficam todos neutros.
 */
const GRUPOS = [
  {
    chave: 'INSUCESSO', rotulo: 'Insucesso', explica: 'foi ao ponto e não coletou',
    barra: 'bg-danger-ink', texto: 'text-danger-ink', sugerida: 'QUARENTENA' as const, abertoPorPadrao: true,
  },
  {
    chave: 'CONTRADICAO', rotulo: 'Divergente', explica: 'marcou coletado e a peça voltou na extração',
    barra: 'bg-warning-ink', texto: 'text-warning-ink', sugerida: 'ESTOQUE' as const, abertoPorPadrao: true,
  },
  {
    chave: 'PARCIAL', rotulo: 'Coleta parcial', explica: 'o ponto tinha mais de um ID e só parte saiu',
    barra: 'bg-primary-hover', texto: 'text-primary-hover', sugerida: 'ESTOQUE' as const, abertoPorPadrao: false,
  },
  {
    chave: 'SEM_STATUS', rotulo: 'Sem ocorrência', explica: 'finalizou o ponto sem marcar status',
    barra: 'bg-text-soft', texto: 'text-text-soft', sugerida: null, abertoPorPadrao: false,
  },
  {
    chave: 'SEM_RELATORIO', rotulo: 'Sem relatório da rota',
    explica: 'já saiu antes, mas nenhum relatório importado cobre essa tentativa',
    barra: 'bg-text-soft', texto: 'text-text-soft', sugerida: null, abertoPorPadrao: false,
  },
  {
    chave: 'PRIMEIRA', rotulo: 'Primeira tentativa', explica: 'não apareceu na rota anterior, não há o que decidir',
    barra: 'bg-border', texto: 'text-text-muted', sugerida: null, abertoPorPadrao: false,
  },
];

/**
 * Em que faixa o item cai. Item com retorno vai pela classe que a regra deu;
 * sem retorno, o que separa é ter ou não histórico: quem já saiu antes e não
 * tem motivo é um buraco a preencher, quem nunca saiu é o caso normal.
 */
function grupoDoItem(i: ItemRota): string {
  if (i.retorno) return i.retorno.classe;
  return (i.acionamentosAnteriores || 0) > 0 || i.qtdTentativas > 0 ? 'SEM_RELATORIO' : 'PRIMEIRA';
}

/**
 * As ações que não cabem na linha. Lalamove e excluir saem daqui de propósito:
 * em 128 linhas, quatro botões sempre visíveis viram mais de 500 controles
 * gritando ao mesmo tempo, e esses dois são os menos usados dos quatro.
 */
function MenuLinha({ itemId, ocupado, aberto, aoAlternar, aoLalamove, aoExcluir }: {
  itemId: string; ocupado: boolean; aberto: boolean;
  aoAlternar: (id: string | null) => void; aoLalamove: () => void; aoExcluir: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!aberto) return;
    const aoClicar = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) aoAlternar(null);
    };
    document.addEventListener('mousedown', aoClicar);
    return () => document.removeEventListener('mousedown', aoClicar);
  }, [aberto, aoAlternar]);

  return (
    <div className="relative" ref={ref}>
      <button onClick={() => aoAlternar(aberto ? null : itemId)} disabled={ocupado}
        aria-label={`Mais ações para o ID ${itemId}`} aria-expanded={aberto}
        className="w-9 h-9 flex items-center justify-center rounded-[10px] border border-hairline text-text-muted hover:border-border hover:text-text disabled:opacity-50">
        <MoreHorizontal className="w-4 h-4" />
      </button>
      {aberto && (
        <div className="absolute right-0 top-[38px] min-w-[210px] rounded-xl border border-border bg-surface shadow-lg z-30 overflow-hidden">
          <button onClick={() => { aoAlternar(null); aoLalamove(); }}
            className="w-full flex items-center gap-2 px-3.5 py-2.5 text-left text-[12.5px] font-semibold text-lalamove-ink hover:bg-surface-alt">
            <Truck className="w-3.5 h-3.5 flex-shrink-0" /> Acionar como Lalamove
          </button>
          <button onClick={() => { aoAlternar(null); aoExcluir(); }}
            className="w-full flex items-center gap-2 px-3.5 py-2.5 text-left text-[12.5px] font-semibold text-text-muted border-t border-hairline hover:bg-surface-alt hover:text-danger-ink">
            <Trash2 className="w-3.5 h-3.5 flex-shrink-0" /> Excluir esse ID
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * Uma linha da tabela de auditoria.
 *
 * A coluna de motivo é o ponto da tela: mostra o que o motorista marcou na
 * última rota, pra decidir sem abrir o site da transportadora. Quando não há
 * relatório importado ela diz isso com todas as letras, em vez de ficar vazia —
 * célula vazia é indistinguível de "não tem problema nenhum aqui".
 *
 * O status não tem coluna própria nem pílula: a faixa do grupo já diz a classe,
 * e a cor do próprio texto do motivo diz o resto.
 */
function LinhaAuditoria({
  item, sugerida, corMotivo, ocupado, menuAberto, aoAlternarMenu,
  aoLalamove, aoValidarEstoque, aoQuarentena, aoExcluir, marcado, aoMarcar,
}: {
  item: ItemRota;
  marcado: boolean;
  aoMarcar: () => void;
  sugerida: 'QUARENTENA' | 'ESTOQUE' | null;
  corMotivo: string;
  ocupado: boolean;
  menuAberto: boolean;
  aoAlternarMenu: (id: string | null) => void;
  aoLalamove: () => void;
  aoValidarEstoque: () => void;
  aoQuarentena: () => void;
  aoExcluir: () => void;
}) {
  const retorno = item.retorno;
  // Observação que só repete o status viraria a mesma frase duas vezes, uma
  // embaixo da outra (numa rota real isso acontece em 4 dos 8 "Local fechado":
  // status "Local fechado", observação "Fechado"). A segunda linha só aparece
  // quando acrescenta alguma coisa.
  const obsAcrescenta = Boolean(retorno?.observacao
    && !observacaoRepeteStatus(retorno.observacao, retorno.status));
  const peca = [item.peca, item.marca].filter(Boolean).join(' ');
  const modal = item.modal === 'CARRO' ? 'carro' : 'moto';

  const quarentena = (
    <button onClick={aoQuarentena} disabled={ocupado}
      title="Abre um card de quarentena pra esse item"
      className={`h-9 px-3 rounded-[10px] border text-[12.5px] font-bold whitespace-nowrap disabled:opacity-50 ${
        sugerida === 'QUARENTENA'
          ? 'border-danger-ink/30 text-danger-ink hover:bg-danger-tint/50'
          : 'border-hairline text-text hover:border-border'
      }`}>
      Quarentena
    </button>
  );

  const estoque = (
    <button onClick={aoValidarEstoque} disabled={ocupado}
      title="Tira o item da auditoria e abre um card em Operação > Validação estoque pra conferir se a peça já está no físico"
      className={`h-9 px-3 rounded-[10px] border text-[12.5px] font-bold whitespace-nowrap disabled:opacity-50 ${
        sugerida === 'ESTOQUE'
          ? 'border-warning-ink/30 text-warning-ink hover:bg-warning-tint/50'
          : 'border-hairline text-text hover:border-border'
      }`}>
      {ocupado ? '...' : 'Estoque'}
    </button>
  );

  return (
    <tr className={`border-t border-hairline-soft align-top transition-colors ${
      marcado ? 'bg-primary-tint/30' : 'hover:bg-surface-alt/40'}`}>
      <td className="pl-3 pr-0 py-3">
        <input type="checkbox" checked={marcado} onChange={aoMarcar} disabled={ocupado}
          aria-label={`Selecionar ID ${item.itemId}`} className="mt-1 w-4 h-4 accent-primary cursor-pointer" />
      </td>
      <td className="px-3 py-3">
        <div className="text-[13.5px] font-bold truncate" title={item.cliente}>{item.cliente}</div>
        <div className="text-[12px] text-text-soft truncate"
          title={`${item.endereco} · ${item.bairro} · ${item.cidade}/${item.uf}`}>
          {[item.endereco, item.bairro, item.uf].filter(Boolean).join(' · ')}
        </div>
      </td>

      <td className="px-3 py-3 whitespace-nowrap" title={peca || undefined}>
        <div className="font-display text-[13.5px] font-semibold tabular-nums">{item.itemId}</div>
        <div className="text-[11.5px] text-text-soft">
          {modal}{item.qtdTentativas > 0 ? ` · ${item.qtdTentativas}ª` : ''}
        </div>
      </td>

      <td className="px-3 py-3 whitespace-nowrap text-[12.5px] tabular-nums text-text-muted">
        {item.ultimoAcionamentoEm ? formatarData(item.ultimoAcionamentoEm) : '—'}
      </td>

      <td className="px-3 py-3">
        {retorno ? (
          <>
            <div className={`text-[13.5px] font-bold truncate ${corMotivo}`} title={retorno.status || 'Sem ocorrência'}>
              {retorno.status || 'Sem ocorrência'}
            </div>
            {obsAcrescenta && (
              <div className="text-[12.5px] text-text-muted truncate" title={retorno.observacao}>
                “{retorno.observacao}”
              </div>
            )}
          </>
        ) : (
          <span className="text-[12.5px] text-text-soft italic">
            {(item.acionamentosAnteriores || 0) > 0 || item.qtdTentativas > 0
              ? 'Sem relatório de rota importado pra essa tentativa'
              : 'Primeira vez que esse ID sai'}
          </span>
        )}
        {(item.historicoTentativas?.length || 0) > 1 && (
          <div className="text-[11px] text-text-faint truncate mt-0.5"
            title={item.historicoTentativas!.map((t) => `${t.numero}ª: ${t.status || 'sem relatório'}`).join(' · ')}>
            Histórico: {item.historicoTentativas!.map((t) => `${t.numero}ª ${t.status || 'sem relatório'}`).join(' · ')}
          </div>
        )}
      </td>

      <td className="px-3 py-3">
        {/* A sugerida vem primeiro e com a cor da classe; a outra fica neutra
            do lado. É a única diferença entre as duas, de propósito: destacar
            não pode virar decidir. */}
        <div className="flex items-center justify-end gap-2">
          {sugerida === 'ESTOQUE' ? <>{estoque}{quarentena}</> : <>{quarentena}{estoque}</>}
          <MenuLinha itemId={item.itemId} ocupado={ocupado} aberto={menuAberto}
            aoAlternar={aoAlternarMenu} aoLalamove={aoLalamove} aoExcluir={aoExcluir} />
        </div>
      </td>
    </tr>
  );
}

/**
 * Auditoria da praça: lista TODO item em AGUARDANDO_AUDITORIA daquela praça,
 * buscando sozinha ao abrir a tela — não depende mais de ter acabado de
 * importar. Antes ela só aparecia como efeito colateral do import que criou
 * o lote, então bastava recarregar a página (ou fazer um import que não
 * trouxesse nada novo) pra uma leva inteira ficar invisível e inalcançável.
 */
export function CardAuditoria({ praca, onAprovado, aoTransferir }: {
  praca: string; onAprovado: () => void; aoTransferir?: () => void;
}) {
  const [itens, setItens] = useState<ItemRota[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [aprovando, setAprovando] = useState(false);
  const [erro, setErro] = useState('');
  const [alvo, setAlvo] = useState<ItemRota | null>(null);
  const [alvoExclusao, setAlvoExclusao] = useState<ItemRota | null>(null);
  // Seleção com checkbox pra excluir vários IDs de uma vez (ex.: 50 que já
  // foram coletados e só precisam sair da rota de hoje).
  const [selecionados, setSelecionados] = useState<Set<string>>(new Set());
  const [excluindoLote, setExcluindoLote] = useState(false);
  const [avisoLote, setAvisoLote] = useState('');
  const [transferindo, setTransferindo] = useState<string | null>(null);
  // Pergunta se quer agrupar antes de criar o lembrete — ver
  // buscarLembretesAbertosPorCliente em service.ts.
  const [confirmandoAgrupar, setConfirmandoAgrupar] = useState<{ item: ItemRota; matches: LembreteAbertoResumo[] } | null>(null);
  const [acionandoGrupo, setAcionandoGrupo] = useState<ParaAcionarGrupo[] | null>(null);
  const [conciliando, setConciliando] = useState(false);
  const [sugestoesEstoque, setSugestoesEstoque] = useState<SugestaoConciliacaoEstoque[] | null>(null);
  const [erroConciliacao, setErroConciliacao] = useState('');
  // Abre nas duas faixas que quase sempre pedem decisão e deixa o resto
  // recolhido: o caso comum é não precisar abrir nenhuma das outras.
  const [fechados, setFechados] = useState<Set<string>>(
    () => new Set(GRUPOS.filter((g) => !g.abertoPorPadrao).map((g) => g.chave)));
  const [menuAberto, setMenuAberto] = useState<string | null>(null);
  // Celular: tocar no cartão abre uma folha com as ações do item (a tabela some abaixo de md).
  const [itemFolha, setItemFolha] = useState<ItemRota | null>(null);

  const carregar = async () => {
    setCarregando(true);
    setErro('');
    try {
      const r: any = await Api.auditoria(praca);
      setItens((r.data || []) as ItemRota[]);
    } catch (err: any) {
      setErro(err?.message || 'Erro ao carregar a auditoria.');
    } finally {
      setCarregando(false);
    }
  };

  useEffect(() => { carregar(); setSelecionados(new Set()); setAvisoLote(''); }, [praca]);

  // Dentro de cada faixa, o mais acionado primeiro: o pior caso aparece no
  // topo do grupo, sem precisar rolar atrás dele.
  const todosItens = [...itens].sort((a, b) => {
    const na = (a.acionamentosAnteriores || 0) + a.qtdTentativas;
    const nb = (b.acionamentosAnteriores || 0) + b.qtdTentativas;
    return nb - na;
  });

  // A tela inteira é essa divisão. Faixa vazia não entra: cabeçalho escrito
  // "0" ocupa a mesma altura de um que tem conteúdo e não diz nada.
  const faixas = GRUPOS
    .map((g) => ({ ...g, itens: todosItens.filter((i) => grupoDoItem(i) === g.chave) }))
    .filter((g) => g.itens.length > 0);
  const comMotivo = todosItens.filter((i) => i.retorno).length;
  const primeiras = todosItens.filter((i) => grupoDoItem(i) === 'PRIMEIRA').length;

  const alternarFaixa = (chave: string) => setFechados((prev) => {
    const proximo = new Set(prev);
    if (proximo.has(chave)) proximo.delete(chave);
    else proximo.add(chave);
    return proximo;
  });

  const aprovar = async () => {
    setAprovando(true);
    setErro('');
    try {
      await Api.aprovarAuditoria(praca);
      await carregar();
      onAprovado();
    } catch (err: any) {
      setErro(err?.message || 'Erro ao aprovar a auditoria.');
    } finally {
      setAprovando(false);
    }
  };

  const removerDaLista = (itemId: string) => {
    setItens((prev) => prev.filter((i) => i.itemId !== itemId));
    setSelecionados((prev) => {
      if (!prev.has(itemId)) return prev;
      const proximo = new Set(prev);
      proximo.delete(itemId);
      return proximo;
    });
  };

  const alternarSelecao = (itemId: string) => setSelecionados((prev) => {
    const proximo = new Set(prev);
    if (proximo.has(itemId)) proximo.delete(itemId); else proximo.add(itemId);
    return proximo;
  });
  // Marca/desmarca um grupo inteiro (faixa ou a lista toda): se todos já
  // estão marcados desmarca, senão marca os que faltam.
  const alternarGrupo = (ids: string[]) => setSelecionados((prev) => {
    const proximo = new Set(prev);
    const todos = ids.length > 0 && ids.every((id) => proximo.has(id));
    for (const id of ids) { if (todos) proximo.delete(id); else proximo.add(id); }
    return proximo;
  });

  // Item fora de abrangência do provedor padrão (ex. É Pra Já não cobre o
  // endereço) — sai da auditoria e vira um card em Operação > Lembretes. Não
  // fica PENDENTE: pendente entrava na rota da É Pra Já e a decisão se perdia.
  // Sempre cria o lembrete (comportamento de sempre). Devolve o lembreteId
  // pra quem quiser encadear um acionamento agrupado na sequência.
  const acionarComoLalamoveDireto = async (item: ItemRota): Promise<string | undefined> => {
    setTransferindo(item.itemId);
    setErro('');
    try {
      const r: any = await Api.acionarLalamoveDaAuditoria(item.itemId);
      removerDaLista(item.itemId);
      aoTransferir?.();
      return r.lembreteId as string;
    } catch (err: any) {
      setErro(err?.message || 'Erro ao acionar como Lalamove.');
      return undefined;
    } finally {
      setTransferindo(null);
    }
  };

  // Ponto de entrada do menu — só pergunta se agrupa quando o cliente já
  // tem outro lembrete aberto esperando; checagem falhar não trava o
  // acionamento normal.
  const iniciarAcionarComoLalamove = async (item: ItemRota) => {
    try {
      const r: any = await Api.lembretesAbertosDoCliente(item.cliente);
      if (r.data?.length) { setConfirmandoAgrupar({ item, matches: r.data }); return; }
    } catch { /* segue pro acionamento normal */ }
    await acionarComoLalamoveDireto(item);
  };

  const confirmarSeparado = async () => {
    if (!confirmandoAgrupar) return;
    const { item } = confirmandoAgrupar;
    setConfirmandoAgrupar(null);
    await acionarComoLalamoveDireto(item);
  };

  const confirmarAgrupar = async () => {
    if (!confirmandoAgrupar) return;
    const { item, matches } = confirmandoAgrupar;
    setConfirmandoAgrupar(null);
    const lembreteId = await acionarComoLalamoveDireto(item);
    if (!lembreteId) return;
    const comum = {
      clienteNome: item.cliente, endereco: item.endereco,
      praca: matches[0].praca || praca, tipoRota: matches[0].tipoRota || 'CLIENTE',
    };
    setAcionandoGrupo([
      { lembreteId, itemId: item.itemId, ...comum },
      ...matches.map((m) => ({ lembreteId: m.lembreteId, itemId: m.itemId, ...comum })),
    ]);
  };

  // Dúvida que não é (ainda) caso de quarentena: a peça pode já estar no
  // estoque e a solicitação só não ter sido baixada na origem. Sai da
  // auditoria e espera a conferência física em Operação > Validação estoque,
  // fora de rota — depois vira coletado ou quarentena, lá.
  const validarNoEstoque = async (itemId: string) => {
    setTransferindo(itemId);
    setErro('');
    try {
      await Api.validarEstoqueDaAuditoria(itemId);
      removerDaLista(itemId);
      aoTransferir?.();
    } catch (err: any) {
      setErro(err?.message || 'Erro ao enviar para validação de estoque.');
    } finally {
      setTransferindo(null);
    }
  };

  // Sugestão (nunca resolve sozinho): busca na planilha de estoque quem já
  // bate pelo nome do cliente e deixa pra revisão de 1 clique em
  // ModalConciliarEstoque — ver sugerirConciliacaoEstoqueAuditoria no service.
  const buscarConciliacaoEstoque = async () => {
    setConciliando(true);
    setErroConciliacao('');
    try {
      const r: any = await Api.sugerirConciliacaoEstoque(praca);
      const dados: SugestaoConciliacaoEstoque[] = r.data || [];
      if (!dados.length) {
        setErroConciliacao('Nenhum item da auditoria bate com a planilha de estoque agora.');
        return;
      }
      setSugestoesEstoque(dados);
    } catch (err: any) {
      setErroConciliacao(err?.message || 'Não foi possível consultar a planilha de estoque.');
    } finally {
      setConciliando(false);
    }
  };

  if (!carregando && !erro && todosItens.length === 0) {
    return (
      <div className="px-5 py-4 rounded-2xl bg-surface-alt border border-border text-[13px] text-text-muted text-center">
        Nada aguardando auditoria em {praca} agora — importe uma extração acima pra começar.
      </div>
    );
  }

  return (
    <div className="mb-5">
      <div>
        <h2 className="font-display text-[22px] font-bold tracking-tight">Auditoria da rota</h2>
        <p className="mt-1 text-[13px] text-text-muted">
          {praca} · <b className="font-bold text-text">{comMotivo}</b> com motivo da última rota
          {primeiras > 0 && <>, <b className="font-bold text-text">{primeiras}</b> na primeira tentativa</>}
          {' '}· nada vai pra Rota do dia até você aprovar aqui embaixo.
        </p>
      </div>

      {carregando && <p className="text-sm text-text-muted mt-5">Carregando relação da rota...</p>}
      {erro && <div className="mt-5 px-3 py-2 rounded-lg bg-danger-tint text-danger-ink text-sm">{erro}</div>}

      {avisoLote && (
        <div className="mt-5 px-3 py-2 rounded-lg bg-success-tint text-success-ink text-sm flex items-center gap-2">
          <span className="flex-1">{avisoLote}</span>
          <button onClick={() => setAvisoLote('')} aria-label="Fechar aviso"><X className="w-4 h-4" /></button>
        </div>
      )}

      {/* Barra da seleção: fica grudada no topo enquanto rola a lista, pra
          dar pra marcar 50 linhas e excluir sem voltar lá em cima. */}
      {selecionados.size > 0 && (
        <div className="hidden md:flex sticky top-0 z-20 mt-5 items-center gap-3 px-4 py-2.5 rounded-xl border border-primary/30 bg-surface shadow-sm">
          <span className="text-[13px] font-bold">{selecionados.size} ID(s) selecionado(s)</span>
          <button onClick={() => setSelecionados(new Set())}
            className="text-[12.5px] font-semibold text-text-muted hover:text-text">Limpar seleção</button>
          <span className="flex-1" />
          <button onClick={() => setExcluindoLote(true)}
            className="h-9 px-3.5 rounded-[10px] bg-danger text-white text-[13px] font-bold flex items-center gap-2 hover:opacity-90">
            <Trash2 className="w-4 h-4" /> Excluir selecionados
          </button>
        </div>
      )}

      {/* Sem card e sem moldura: a tabela mora direto na página. O único fio
          forte é o do cabeçalho; o resto separa com o fio mais leve. */}
      {!carregando && !erro && todosItens.length > 0 && (
        <div className="hidden md:block mt-6 overflow-x-auto custom-scrollbar">
          {/* table-fixed com colgroup, não largura automática: sem isso o
              `truncate` das células não funciona (a coluna cresce em vez de
              cortar) e o endereço quebra em 3 linhas. O motivo é a coluna
              elástica porque é o que esta tela existe pra mostrar. */}
          <table className="w-full min-w-[1100px] table-fixed border-collapse text-left">
            <colgroup>
              <col className="w-[36px]" />
              <col className="w-[300px]" />
              <col className="w-[104px]" />
              <col className="w-[104px]" />
              <col />
              <col className="w-[296px]" />
            </colgroup>
            <thead>
              <tr className="text-[10.5px] font-bold uppercase tracking-[0.08em] text-text-soft">
                <th className="pl-3 pr-0 pb-2.5 border-b border-hairline">
                  <input type="checkbox" aria-label="Selecionar todos os IDs da auditoria"
                    checked={todosItens.length > 0 && todosItens.every((i) => selecionados.has(i.itemId))}
                    ref={(el) => {
                      if (el) el.indeterminate = selecionados.size > 0
                        && !todosItens.every((i) => selecionados.has(i.itemId));
                    }}
                    onChange={() => alternarGrupo(todosItens.map((i) => i.itemId))}
                    className="w-4 h-4 accent-primary cursor-pointer" />
                </th>
                <th className="px-3 pb-2.5 font-bold border-b border-hairline">Cliente</th>
                <th className="px-3 pb-2.5 font-bold border-b border-hairline">ID</th>
                <th className="px-3 pb-2.5 font-bold border-b border-hairline whitespace-nowrap">Última rota</th>
                <th className="px-3 pb-2.5 font-bold border-b border-hairline">Motivo informado pelo motorista</th>
                <th className="px-3 pb-2.5 border-b border-hairline" />
              </tr>
            </thead>
            <tbody>
              {faixas.map((faixa) => {
                const fechada = fechados.has(faixa.chave);
                return (
                  <Fragment key={faixa.chave}>
                    <tr>
                      <td className="pl-3 pr-0 pt-5 pb-2 align-middle">
                        <input type="checkbox" aria-label={`Selecionar todos de ${faixa.rotulo}`}
                          checked={faixa.itens.every((i) => selecionados.has(i.itemId))}
                          ref={(el) => {
                            if (el) el.indeterminate = faixa.itens.some((i) => selecionados.has(i.itemId))
                              && !faixa.itens.every((i) => selecionados.has(i.itemId));
                          }}
                          onChange={() => alternarGrupo(faixa.itens.map((i) => i.itemId))}
                          className="w-4 h-4 accent-primary cursor-pointer" />
                      </td>
                      <td colSpan={5} className="px-3 pt-5 pb-2">
                        <button onClick={() => alternarFaixa(faixa.chave)} aria-expanded={!fechada}
                          className="flex items-center gap-2.5 text-left">
                          <span className={`w-[3px] h-[15px] rounded-sm flex-shrink-0 ${faixa.barra}`} />
                          {fechada
                            ? <ChevronRight className="w-3.5 h-3.5 text-text-muted flex-shrink-0" />
                            : <ChevronDown className="w-3.5 h-3.5 text-text-muted flex-shrink-0" />}
                          <span className={`text-[12px] font-extrabold uppercase tracking-[0.07em] ${faixa.texto}`}>
                            {faixa.rotulo}
                          </span>
                          <span className="text-[12px] font-bold text-text-soft">{faixa.itens.length}</span>
                          <span className="text-[12.5px] text-text-soft">{faixa.explica}</span>
                        </button>
                      </td>
                    </tr>
                    {!fechada && faixa.itens.map((item) => (
                      <LinhaAuditoria key={item.itemId} item={item}
                        sugerida={faixa.sugerida} corMotivo={faixa.texto}
                        ocupado={transferindo === item.itemId}
                        menuAberto={menuAberto === item.itemId}
                        aoAlternarMenu={setMenuAberto}
                        aoLalamove={() => iniciarAcionarComoLalamove(item)}
                        aoValidarEstoque={() => validarNoEstoque(item.itemId)}
                        aoQuarentena={() => setAlvo(item)}
                        aoExcluir={() => setAlvoExclusao(item)}
                        marcado={selecionados.has(item.itemId)}
                        aoMarcar={() => alternarSelecao(item.itemId)} />
                    ))}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Celular: a tabela de 5 colunas vira lista de cartões; as ações ficam
          numa folha que sobe de baixo ao tocar no cartão (canvas mobile da Operação). */}
      {!carregando && !erro && todosItens.length > 0 && (
        <div className="md:hidden mt-4 flex flex-col gap-2.5">
          {faixas.map((faixa) => {
            const fechada = fechados.has(faixa.chave);
            return (
              <Fragment key={`m-${faixa.chave}`}>
                <button onClick={() => alternarFaixa(faixa.chave)} aria-expanded={!fechada}
                  className="flex items-center gap-2 text-left h-11 mt-1">
                  <span className={`w-[3px] h-[15px] rounded-sm flex-shrink-0 ${faixa.barra}`} />
                  {fechada ? <ChevronRight className="w-4 h-4 text-text-muted" /> : <ChevronDown className="w-4 h-4 text-text-muted" />}
                  <span className={`text-[12.5px] font-extrabold uppercase tracking-[0.07em] ${faixa.texto}`}>{faixa.rotulo}</span>
                  <span className="text-[12.5px] font-bold text-text-soft">{faixa.itens.length}</span>
                </button>
                {!fechada && faixa.itens.map((item) => {
                  const r = item.retorno;
                  const tentativa = (item.acionamentosAnteriores || 0) + item.qtdTentativas;
                  return (
                    <button key={item.itemId} onClick={() => setItemFolha(item)}
                      disabled={transferindo === item.itemId}
                      className="text-left rounded-2xl border border-border bg-surface px-4 py-3.5 flex items-center gap-3 disabled:opacity-50">
                      <span className="flex-1 min-w-0">
                        <span className="flex items-center gap-2 flex-wrap">
                          {tentativa > 0 && (
                            <span className="px-2 py-0.5 rounded-lg bg-warning-tint text-warning-ink text-[12px] font-bold">{tentativa + 1}ª tentativa</span>
                          )}
                          <span className="text-[12px] text-text-soft">{item.modal === 'CARRO' ? 'Carro' : 'Moto'}</span>
                        </span>
                        <span className="block text-[16px] font-bold mt-1.5">{item.peca || `ID ${item.itemId}`}</span>
                        <span className="block text-[13.5px] text-text-muted mt-0.5">{item.cliente} · ID {item.itemId}</span>
                        {r && (
                          <span className={`block text-[13px] font-semibold mt-2 ${faixa.texto}`}>
                            <span className="text-text-soft font-normal">Transportadora: </span>{r.status || 'Sem ocorrência'}
                          </span>
                        )}
                      </span>
                      <ChevronRight className="w-5 h-5 text-text-faint flex-shrink-0" />
                    </button>
                  );
                })}
              </Fragment>
            );
          })}
        </div>
      )}

      {/* Aprovar mora no rodapé, depois da lista: é a última coisa que se faz
          na tela, então é a última coisa que se lê. */}
      <div className="flex flex-col md:flex-row md:items-center gap-3 md:gap-4 md:flex-wrap mt-6 pt-4 border-t border-hairline max-md:sticky max-md:bottom-0 max-md:bg-bg max-md:pb-3 max-md:z-10">
        <span className="text-[12.5px] text-text-soft hidden md:inline">
          <b className="font-bold text-text">{todosItens.length}</b> item(ns) vão pra Rota do dia
          {primeiras > 0 && (
            <> · <b className="font-bold text-text">{primeiras}</b> são primeira tentativa, nada a decidir</>
          )}
        </span>
        <span className="flex-1" />
        {erroConciliacao && <span className="text-[12px] text-danger">{erroConciliacao}</span>}
        <button onClick={buscarConciliacaoEstoque} disabled={conciliando || carregando}
          className="h-12 md:h-10 px-4 rounded-[10px] border border-border text-[14px] md:text-[13px] font-semibold flex items-center justify-center gap-2 disabled:opacity-60 order-2 md:order-none">
          <PackageSearch className="w-[15px] h-[15px]" />
          {conciliando ? 'Consultando estoque...' : 'Conciliar estoque'}
        </button>
        <button onClick={aprovar} disabled={aprovando || carregando}
          className="h-14 md:h-10 px-[18px] rounded-[14px] md:rounded-[10px] bg-primary md:bg-text text-white md:text-surface text-[16px] md:text-[13px] font-bold flex items-center justify-center gap-2 hover:opacity-90 disabled:opacity-60 order-1 md:order-none">
          {aprovando ? 'Aprovando...' : 'Aprovar e ir pra rota'}
          {!aprovando && <ArrowRight className="w-[15px] h-[15px]" />}
        </button>
      </div>

      {itemFolha && (
        <div className="md:hidden fixed inset-0 z-[60] flex flex-col justify-end">
          <button aria-label="Fechar" onClick={() => setItemFolha(null)} className="absolute inset-0 bg-black/50" />
          <div role="dialog" aria-modal="true" aria-label={`Ações do ID ${itemFolha.itemId}`}
            className="relative bg-surface rounded-t-3xl border-t border-border"
            style={{ paddingBottom: 'max(20px, env(safe-area-inset-bottom))' }}>
            <div className="flex justify-center pt-2.5"><span className="w-11 h-1.5 rounded-full bg-border" /></div>
            <div className="flex items-start gap-3 px-5 pt-2 pb-3 border-b border-border">
              <div className="min-w-0 flex-1">
                <div className="text-[12.5px] text-text-muted">ID {itemFolha.itemId} · {itemFolha.modal === 'CARRO' ? 'Carro' : 'Moto'}</div>
                <div className="font-display text-[20px] font-bold truncate">{itemFolha.peca || itemFolha.cliente}</div>
                <div className="text-[13.5px] text-text-muted truncate">{itemFolha.cliente}</div>
              </div>
              <button onClick={() => setItemFolha(null)} aria-label="Fechar"
                className="w-11 h-11 rounded-xl bg-surface-alt flex items-center justify-center text-text-muted flex-shrink-0">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="px-3 pt-2 flex flex-col">
              <button onClick={() => { const i = itemFolha; setItemFolha(null); setAlvo(i); }}
                className="h-[60px] px-3 rounded-2xl flex items-center gap-3.5 text-left text-[16px] font-semibold">
                <span className="w-10 h-10 rounded-xl bg-danger-tint text-danger-ink flex items-center justify-center"><ShieldAlert className="w-5 h-5" /></span>
                Enviar pra Quarentena
              </button>
              <button onClick={() => { const i = itemFolha; setItemFolha(null); validarNoEstoque(i.itemId); }}
                className="h-[60px] px-3 rounded-2xl flex items-center gap-3.5 text-left text-[16px] font-semibold">
                <span className="w-10 h-10 rounded-xl bg-warning-tint text-warning-ink flex items-center justify-center"><PackageSearch className="w-5 h-5" /></span>
                <span>Validar no estoque<span className="block text-[12.5px] text-text-muted font-normal">A peça pode já ter chegado</span></span>
              </button>
              <button onClick={() => { const i = itemFolha; setItemFolha(null); iniciarAcionarComoLalamove(i); }}
                className="h-[60px] px-3 rounded-2xl flex items-center gap-3.5 text-left text-[16px] font-semibold">
                <span className="w-10 h-10 rounded-xl bg-lalamove-tint text-lalamove-ink flex items-center justify-center"><Truck className="w-5 h-5" /></span>
                Acionar como Lalamove
              </button>
              <button onClick={() => { const i = itemFolha; setItemFolha(null); setAlvoExclusao(i); }}
                className="h-[60px] px-3 rounded-2xl flex items-center gap-3.5 text-left text-[16px] font-semibold text-danger-ink">
                <span className="w-10 h-10 rounded-xl bg-danger-tint flex items-center justify-center"><Trash2 className="w-5 h-5" /></span>
                Excluir ID…
              </button>
            </div>
          </div>
        </div>
      )}

      {alvo && (
        <ModalEnviarQuarentena item={alvo} onFechar={() => setAlvo(null)} onEnviado={() => { removerDaLista(alvo.itemId); setAlvo(null); }} />
      )}

      {excluindoLote && (
        <ModalExcluirItem origem="AUDITORIA"
          itens={todosItens.filter((i) => selecionados.has(i.itemId)).map((i) => ({ itemId: i.itemId, cliente: i.cliente }))}
          onFechar={() => setExcluindoLote(false)}
          onExcluido={(destino, excluidos) => {
            excluidos.forEach(removerDaLista);
            aoTransferir?.();
            const como = destino === 'ESTOQUE' ? 'dados como já no estoque (coletados)'
              : destino === 'CLIENTE_MANTEVE_PECA' ? 'saíram: cliente ficou com a peça'
              : 'cancelados (não contam como coletados)';
            setAvisoLote(`${excluidos.length} ID(s) ${como}.`);
            // Se todos saíram, fecha; se algum falhou, o modal segue aberto mostrando qual.
            const sobra = [...selecionados].filter((id) => !excluidos.includes(id));
            setSelecionados(new Set(sobra));
            if (!sobra.length) setExcluindoLote(false);
          }} />
      )}

      {alvoExclusao && (
        <ModalExcluirItem item={alvoExclusao} origem="AUDITORIA" onFechar={() => setAlvoExclusao(null)}
          onExcluido={() => { removerDaLista(alvoExclusao.itemId); setAlvoExclusao(null); aoTransferir?.(); }} />
      )}

      {confirmandoAgrupar && (
        <ConfirmarAgruparLalamove clienteNome={confirmandoAgrupar.item.cliente} matches={confirmandoAgrupar.matches}
          onFechar={() => setConfirmandoAgrupar(null)} onSeparado={confirmarSeparado} onAgrupar={confirmarAgrupar} />
      )}

      {acionandoGrupo && (
        <ModalRotaAvulsaLalamove
          praca={acionandoGrupo[0].praca}
          tipoRota={acionandoGrupo[0].tipoRota}
          lembrete={{
            destinatario: acionandoGrupo[0].clienteNome,
            ids: acionandoGrupo.map((l) => l.itemId).filter(Boolean).join(';'),
            idsFixos: true, endereco: acionandoGrupo[0].endereco,
          }}
          lancar={(args) => Api.acionarLembretesLalamoveAgrupado(acionandoGrupo.map((l) => l.lembreteId), args)}
          onFechar={() => setAcionandoGrupo(null)}
          onLancado={() => setAcionandoGrupo(null)}
        />
      )}

      {sugestoesEstoque && (
        <ModalConciliarEstoque sugestoes={sugestoesEstoque} onFechar={() => setSugestoesEstoque(null)}
          onConciliado={(itemIds) => { itemIds.forEach(removerDaLista); aoTransferir?.(); }} />
      )}
    </div>
  );
}

/**
 * Revisão antes de aplicar a conciliação com a planilha de estoque — nunca
 * resolve sozinho. O match é só pelo Item ID (ver sugerirConciliacaoEstoque
 * no service), em dois grupos:
 * - "Match exato" (ID da peça no ID STOCK = item_id): vem marcado; confirmar dá o
 *   item como COLETADO, gravando qual ID STOCK foi usado.
 * - "Possível" (item_id aparece no ID STOCK em outro formato, dentro da
 *   janela de dias): vem desmarcado; confirmar NÃO baixa o item — abre um
 *   card em Operação > Validação estoque pra alguém conferir na prateleira.
 * Com mais de 1 linha candidata, a pessoa escolhe qual é a peça.
 */
function ModalConciliarEstoque({ sugestoes, onFechar, onConciliado }: {
  sugestoes: SugestaoConciliacaoEstoque[]; onFechar: () => void; onConciliado: (itemIds: string[]) => void;
}) {
  const exatas = sugestoes.filter((s) => s.confianca === 'EXATA');
  const provaveis = sugestoes.filter((s) => s.confianca !== 'EXATA');
  const porItem = new Map(sugestoes.map((s) => [s.itemId, s]));
  const [selecionados, setSelecionados] = useState<Set<string>>(() => new Set(exatas.map((s) => s.itemId)));
  // ID STOCK escolhido por item (começa no 1º candidato).
  const [escolhido, setEscolhido] = useState<Record<string, string>>(
    () => Object.fromEntries(sugestoes.map((s) => [s.itemId, s.candidatos[0]?.idStock || ''])));
  const [aplicando, setAplicando] = useState(false);
  const [erro, setErro] = useState('');

  const alternar = (itemId: string) => setSelecionados((prev) => {
    const proximo = new Set(prev);
    if (proximo.has(itemId)) proximo.delete(itemId); else proximo.add(itemId);
    return proximo;
  });

  const qtdColetado = [...selecionados].filter((id) => porItem.get(id)?.confianca === 'EXATA').length;
  const qtdValidacao = selecionados.size - qtdColetado;

  const confirmar = async () => {
    const itens = [...selecionados].map((itemId) => ({ itemId, idStock: escolhido[itemId] || '' }));
    if (!itens.length) { onFechar(); return; }
    setAplicando(true);
    setErro('');
    try {
      const r: any = await Api.conciliarEstoqueAuditoria(itens);
      const resultado: { itemId: string; ok: boolean; erro?: string }[] = r.data || [];
      const resolvidos = resultado.filter((x) => x.ok).map((x) => x.itemId);
      const falharam = resultado.filter((x) => !x.ok);
      onConciliado(resolvidos);
      if (falharam.length) {
        setErro(`${falharam.length} item(ns) não conciliaram: ${falharam.map((f) => `${f.itemId} (${f.erro || 'erro'})`).join('; ')}`);
        setSelecionados((prev) => new Set([...prev].filter((id) => falharam.some((f) => f.itemId === id))));
      } else {
        onFechar();
      }
    } catch (err: any) {
      setErro(err?.message || 'Não foi possível conciliar.');
    } finally {
      setAplicando(false);
    }
  };

  const linhaSugestao = (s: SugestaoConciliacaoEstoque, exata: boolean) => (
    <div key={s.itemId}
      className={`flex items-start gap-3 p-3 rounded-xl border ${exata ? 'border-success-ink/30 bg-success-tint/40' : 'border-border'}`}>
      <input type="checkbox" className="mt-1 cursor-pointer" checked={selecionados.has(s.itemId)}
        onChange={() => alternar(s.itemId)} aria-label={`Selecionar ID ${s.itemId}`} />
      <div className="flex-1 min-w-0">
        <div className="text-[13px] font-semibold">
          {s.cliente} <span className="text-text-faint font-normal">· {s.itemId}</span>
        </div>
        <div className="text-[12.5px] text-text-muted">Peça na auditoria: {s.peca || '—'}</div>
        <div className="flex flex-col gap-1 mt-1.5">
          {s.candidatos.map((c) => {
            const marcado = escolhido[s.itemId] === c.idStock;
            const texto = (
              <>
                <strong className="font-semibold text-text-muted">{c.idStock}</strong>
                {' · '}{c.descricao || '(sem descrição)'}{c.marca ? ` (${c.marca})` : ''}
                {c.dataRecebimento ? ` — recebido em ${c.dataRecebimento}` : ''}
                {c.semData && (
                  <span className="ml-1.5 text-[11px] font-bold px-1.5 py-0.5 rounded bg-warning-tint text-warning">
                    sem data de recebimento
                  </span>
                )}
              </>
            );
            return s.candidatos.length > 1 ? (
              <label key={c.idStock} className="flex items-start gap-2 text-[12px] text-text-faint cursor-pointer">
                <input type="radio" className="mt-0.5" name={`cand-${s.itemId}`} checked={marcado}
                  onChange={() => setEscolhido((prev) => ({ ...prev, [s.itemId]: c.idStock }))} />
                <span>{texto}</span>
              </label>
            ) : (
              <div key={c.idStock} className="text-[12px] text-text-faint">No estoque: {texto}</div>
            );
          })}
        </div>
      </div>
    </div>
  );

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-6">
      <div className="bg-surface rounded-2xl w-full max-w-2xl max-h-[80vh] flex flex-col border border-border">
        <div className="px-6 py-4 border-b border-border">
          <h2 className="font-display text-lg font-bold flex items-center gap-2">
            <PackageSearch className="w-[18px] h-[18px]" /> Conciliar com o estoque
          </h2>
          <p className="text-sm text-text-muted mt-1">
            Busca só pelo Item ID na planilha de estoque.
            {exatas.length > 0 && ` ${exatas.length} com o ID da peça no estoque já vêm marcados e viram coletado.`}
            {provaveis.length > 0 && ` ${provaveis.length} possível(is): se marcar, vão pra Validação de estoque pra conferir na prateleira.`}
          </p>
        </div>
        <div className="flex-1 overflow-auto custom-scrollbar px-6 py-3">
          {erro && <div className="mb-3 px-3 py-2 rounded-lg bg-danger-tint text-danger-ink text-sm">{erro}</div>}
          <div className="flex flex-col gap-4">
            {exatas.length > 0 && (
              <div className="flex flex-col gap-2.5">
                <div className="text-[11px] font-bold uppercase tracking-wide text-success-ink">
                  Match exato · ID da peça · vira coletado
                </div>
                {exatas.map((s) => linhaSugestao(s, true))}
              </div>
            )}
            {provaveis.length > 0 && (
              <div className="flex flex-col gap-2.5">
                <div className="text-[11px] font-bold uppercase tracking-wide text-text-faint">
                  Possível · ID em outro formato · vai pra Validação de estoque
                </div>
                {provaveis.map((s) => linhaSugestao(s, false))}
              </div>
            )}
          </div>
        </div>
        <div className="px-6 py-4 border-t border-border flex items-center justify-end gap-2.5">
          {selecionados.size > 0 && (
            <span className="mr-auto text-[12px] text-text-muted">
              {qtdColetado > 0 && `${qtdColetado} vira(m) coletado`}
              {qtdColetado > 0 && qtdValidacao > 0 && ' · '}
              {qtdValidacao > 0 && `${qtdValidacao} vai(vão) pra validação`}
            </span>
          )}
          <button onClick={onFechar} className="h-10 px-4 rounded-lg border border-border text-sm font-semibold">
            Cancelar
          </button>
          <button onClick={confirmar} disabled={aplicando}
            className="h-10 px-4 rounded-lg bg-primary text-white text-sm font-bold disabled:opacity-60">
            {aplicando ? 'Conciliando...' : `Confirmar (${selecionados.size})`}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Confirmação antes de criar o lembrete, só quando o cliente já tem outro aberto — ver iniciarAcionarComoLalamove acima. */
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

/**
 * Sem campo de data aqui de propósito: o import não cria mais lote, então
 * não tem onde guardar data nessa etapa — as 2 datas são preenchidas no
 * "Salvar rota", que é quando o lote nasce de verdade.
 */

/**
 * Descobre o separador de campo do CSV pela 1ª linha — Excel em pt-BR
 * costuma exportar com ";" (a vírgula já é o decimal nesse locale), não ",".
 * Conta ocorrências fora de aspas e usa o que aparecer mais; empate vai pra vírgula.
 */
function detectarSeparador(primeiraLinha: string): ',' | ';' | '\t' {
  const contar = (sep: string) => {
    let n = 0, dentroDeAspas = false;
    for (const c of primeiraLinha) {
      if (c === '"') dentroDeAspas = !dentroDeAspas;
      else if (c === sep && !dentroDeAspas) n++;
    }
    return n;
  };
  const candidatos: (',' | ';' | '\t')[] = [';', '\t', ','];
  let melhor: ',' | ';' | '\t' = ',';
  let melhorContagem = 0;
  for (const sep of candidatos) {
    const n = contar(sep);
    if (n > melhorContagem) { melhorContagem = n; melhor = sep; }
  }
  return melhorContagem > 0 ? melhor : ',';
}

// Faixa dos acentos combinantes (U+0300-U+036F) montada por código em vez de
// caractere literal — direto no arquivo, o range vira um punhado de
// caractere invisível que qualquer ferramenta que reencode o arquivo
// corrompe sem ninguém perceber (mesma razão em TabQuarentena.tsx/regras.ts).
const DIACRITICOS_CSV = new RegExp(`[${String.fromCharCode(0x0300)}-${String.fromCharCode(0x036f)}]`, 'g');

function normalizarChave(s: string): string {
  return String(s || '')
    .normalize('NFD').replace(DIACRITICOS_CSV, '')
    .toLowerCase().trim().replace(/\s+/g, ' ');
}

/**
 * Lê um CSV genérico e remapeia o cabeçalho pros nomes de coluna exatos que
 * o Sheets espera (`colunasEsperadas`), tolerando acento/maiúscula/espaço
 * diferente — pra planilha exportada de outro sistema não precisar bater
 * caractere por caractere com o que o banco usa. Coluna que não casa com
 * nenhuma esperada é ignorada.
 */
function lerCsvGenerico(texto: string, colunasEsperadas: string[]): Record<string, string>[] {
  const primeiraLinha = texto.split(/\r?\n/, 1)[0] || '';
  const FS = detectarSeparador(primeiraLinha);
  // raw: true lê cada célula como texto, sem adivinhar tipo. Sem isso a
  // biblioteca reconhece "11/08/2026" como data no formato americano (mês/dia)
  // e grava 8 de novembro como número de série — foi o que corrompeu a data
  // de solicitação de 151 itens no primeiro import por CSV.
  const wb = XLSX.read(texto, { type: 'string', FS, raw: true });
  const linhasBrutas = XLSX.utils.sheet_to_json<Record<string, string>>(wb.Sheets[wb.SheetNames[0]], { defval: '' });
  const porNormalizado = new Map(colunasEsperadas.map((c) => [normalizarChave(c), c]));
  return linhasBrutas.map((bruta) => {
    const linha: Record<string, string> = {};
    for (const [chaveOriginal, valor] of Object.entries(bruta)) {
      const canonica = porNormalizado.get(normalizarChave(chaveOriginal));
      if (canonica) linha[canonica] = String(valor ?? '').trim();
    }
    return linha;
  });
}

/** Lê "Fornecedor"/"O.I"/"Notas" do cabeçalho aceitando variação de maiúscula/pontuação. */
function lerCsvFornecedor(texto: string): { fornecedor: string; oi: string; notas?: string }[] {
  const primeiraLinha = texto.split(/\r?\n/, 1)[0] || '';
  const FS = detectarSeparador(primeiraLinha);
  // raw: true lê cada célula como texto, sem adivinhar tipo. Sem isso a
  // biblioteca reconhece "11/08/2026" como data no formato americano (mês/dia)
  // e grava 8 de novembro como número de série — foi o que corrompeu a data
  // de solicitação de 151 itens no primeiro import por CSV.
  const wb = XLSX.read(texto, { type: 'string', FS, raw: true });
  const linhas = XLSX.utils.sheet_to_json<Record<string, string>>(wb.Sheets[wb.SheetNames[0]], { defval: '' });
  const valor = (l: Record<string, string>, ...nomes: string[]) => {
    const chave = Object.keys(l).find((k) => nomes.some((n) => k.trim().toLowerCase() === n.toLowerCase()));
    return chave ? String(l[chave] ?? '').trim() : '';
  };
  return linhas.map((l) => ({
    fornecedor: valor(l, 'Fornecedor'), oi: valor(l, 'O.I', 'OI', 'O.I.'), notas: valor(l, 'Notas'),
  }));
}

/**
 * Devolução pra fornecedor via arquivo CSV — substitui a colagem direto na
 * aba `entrada_rota_fornecedor` do Sheets, pra quem importa não precisar
 * abrir a planilha. Mesmo resultado final do CardImportar (fornecedor
 * cadastrado + devolução pendente), só muda como os dados chegam.
 *
 * Mostra uma prévia antes de gravar — cabeçalho com nome de coluna diferente
 * do esperado, ou separador errado (";" vs ","), dá pra pegar aqui em vez de
 * só descobrir depois de já ter ido pro banco.
 */
export function CardImportarFornecedorCSV({ aposImportar }: { aposImportar?: (resultado: any) => void }) {
  const [linhas, setLinhas] = useState<{ fornecedor: string; oi: string; notas?: string }[] | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [resultado, setResultado] = useState('');
  const [erro, setErro] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  const escolherArquivo = async (arquivo: File) => {
    setErro('');
    setResultado('');
    setLinhas(null);
    try {
      const texto = await arquivo.text();
      const lidas = lerCsvFornecedor(texto);
      if (!lidas.length) throw new Error('O arquivo não tem nenhuma linha — confira se é um CSV com cabeçalho.');
      setLinhas(lidas);
    } catch (err: any) {
      setErro(err?.message || 'Erro ao ler o arquivo.');
    }
  };

  const confirmarImport = async () => {
    if (!linhas) return;
    setCarregando(true);
    setErro('');
    try {
      const r: any = await Api.importarFornecedorCSV(linhas);
      setResultado(`${r.novos} novo(s) importado(s) · ${r.ignorados} já existia(m) · ${r.lidas} linha(s) lida(s)${r.coletadosConfirmados ? ` · ${r.coletadosConfirmados} coleta(s) confirmada(s) por terem saído da extração` : ''}`);
      setLinhas(null);
      aposImportar?.(r);
    } catch (err: any) {
      setErro(err?.message || 'Erro ao importar o CSV.');
    } finally {
      setCarregando(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const validas = linhas?.filter((l) => l.fornecedor && l.oi).length || 0;

  return (
    <div className="p-6 rounded-2xl bg-surface border border-border flex flex-col gap-4">
      <div className="w-11 h-11 rounded-xl bg-primary-tint text-primary flex items-center justify-center">
        <Truck className="w-5 h-5" />
      </div>
      <div>
        <h3 className="font-display text-base font-bold mb-1">Devolução para fornecedor</h3>
        <p className="text-[13px] text-text-muted leading-relaxed">
          Envie um arquivo CSV com as colunas "Fornecedor", "O.I" e "Notas" (opcional) — não precisa mais colar
          nada na planilha. Cada fornecedor vira um cadastro; cada linha, uma devolução pendente.
        </p>
      </div>

      {resultado && <div className="px-3 py-2 rounded-lg bg-success-tint text-success text-sm">{resultado}</div>}
      {erro && <div className="px-3 py-2 rounded-lg bg-danger-tint text-danger text-sm">{erro}</div>}

      {linhas && (
        <div className="rounded-lg border border-border overflow-hidden">
          <div className="px-3 py-2 bg-surface-alt text-[11.5px] font-bold uppercase tracking-wide text-text-faint flex items-center justify-between">
            <span>Prévia — {linhas.length} linha(s), {validas} válida(s)</span>
          </div>
          <div className="max-h-40 overflow-y-auto">
            <table className="w-full text-[12px]">
              <thead>
                <tr className="border-b border-border">
                  <th className="text-left px-3 py-1.5 font-semibold text-text-muted">Fornecedor</th>
                  <th className="text-left px-3 py-1.5 font-semibold text-text-muted">O.I</th>
                  <th className="text-left px-3 py-1.5 font-semibold text-text-muted">Notas</th>
                </tr>
              </thead>
              <tbody>
                {linhas.slice(0, 8).map((l, i) => (
                  <tr key={i} className={`border-t border-border ${!l.fornecedor || !l.oi ? 'bg-danger-tint/30' : ''}`}>
                    <td className="px-3 py-1.5 truncate max-w-[140px]">{l.fornecedor || <span className="text-danger">vazio</span>}</td>
                    <td className="px-3 py-1.5 truncate max-w-[100px]">{l.oi || <span className="text-danger">vazio</span>}</td>
                    <td className="px-3 py-1.5 truncate max-w-[100px] text-text-muted">{l.notas || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {linhas.length > 8 && <div className="px-3 py-1.5 text-[11px] text-text-faint border-t border-border">+ {linhas.length - 8} linha(s)</div>}
        </div>
      )}

      {linhas ? (
        <div className="flex gap-2 mt-auto">
          <button onClick={() => { setLinhas(null); if (inputRef.current) inputRef.current.value = ''; }} disabled={carregando}
            className="h-10 px-4 rounded-lg border border-border text-sm font-semibold flex-1 disabled:opacity-60">
            Cancelar
          </button>
          <button onClick={confirmarImport} disabled={carregando || !validas}
            className="h-10 px-4 rounded-lg bg-primary text-white text-sm font-bold flex-1 disabled:opacity-60">
            {carregando ? 'Importando...' : `Confirmar (${validas})`}
          </button>
        </div>
      ) : (
        <>
          <input ref={inputRef} type="file" accept=".csv,text/csv" id="csv-fornecedor"
            onChange={(e) => { const arquivo = e.target.files?.[0]; if (arquivo) escolherArquivo(arquivo); }}
            className="hidden" />
          <label htmlFor="csv-fornecedor"
            className="h-10 rounded-lg bg-primary text-white text-sm font-bold mt-auto flex items-center justify-center gap-2 cursor-pointer">
            <Upload className="w-3.5 h-3.5" /> Escolher arquivo CSV
          </label>
        </>
      )}
    </div>
  );
}

/**
 * Moldura das duas prévias. Existe pra as duas serem idênticas por fora: o que
 * muda entre elas são as colunas da tabela, não a casca.
 */
function BlocoPrevia({ titulo, complemento, rodape, children }: {
  titulo: string; complemento?: string; rodape?: string; children: ReactNode;
}) {
  return (
    <div className="flex-1 min-h-[172px] rounded-xl border border-border overflow-hidden flex flex-col">
      <div className="px-3.5 py-2.5 bg-surface-alt text-[11.5px] font-bold uppercase tracking-wide text-text-muted flex-shrink-0">
        {titulo}
        {complemento && (
          <span className="font-normal normal-case tracking-normal"> {complemento}</span>
        )}
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar">{children}</div>
      {rodape && (
        <div className="px-3.5 py-1.5 text-[11.5px] text-text-soft border-t border-border flex-shrink-0">{rodape}</div>
      )}
    </div>
  );
}

/** O lugar da prévia antes do arquivo entrar: diz o que vai aparecer ali. */
function PlaceholderPrevia({ numero, texto }: { numero: number; texto: string }) {
  return (
    <div className="flex-1 min-h-[140px] rounded-xl border border-dashed border-border flex flex-col items-center justify-center gap-2.5 px-8 text-center">
      <span className="w-8 h-8 rounded-lg bg-surface-alt text-text-soft flex items-center justify-center text-[12.5px] font-bold">
        {numero}
      </span>
      <span className="text-[12.5px] text-text-soft max-w-[380px] leading-relaxed">{texto}</span>
    </div>
  );
}

const COLUNAS_ENTRADA_ROTA = [
  'Protocolo', 'Pedido', 'Item ID', 'Oficina', 'Nível', 'Peça', 'Marca', 'Código de Fábrica',
  'Motivo', 'Descrição do Motivo', 'Status', 'Método de Estorno', 'Valor Solicitado', 'Valor Estornado',
  'Data Solicitação', 'Endereço de Coleta', 'Bairro', 'Cidade', 'UF', 'CEP',
];

/**
 * Um dos arquivos obrigatórios do import de rota de cliente. Vazio mostra o
 * botão de escolher; preenchido mostra o nome, o que foi lido dele e um X pra
 * trocar. Existe como componente porque são dois slots com o mesmo
 * comportamento, e porque o estado "qual dos dois ainda falta" precisa ficar
 * óbvio na tela — é a informação que explica o botão desabilitado.
 */
function ArquivoDoImport({
  numero, titulo, formato, nome, detalhe, inputId, accept, inputRef, desabilitado, aoEscolher, aoLimpar,
}: {
  numero: number;
  titulo: string;
  formato: string;
  nome: string;
  detalhe: string;
  inputId: string;
  accept: string;
  inputRef: React.RefObject<HTMLInputElement | null>;
  desabilitado: boolean;
  aoEscolher: (arquivo: File) => void;
  aoLimpar: () => void;
}) {
  return (
    <div className={`flex items-center gap-3 px-4 py-4 md:px-3 md:py-2.5 rounded-2xl md:rounded-lg border-2 md:border ${
      nome ? 'border-success/50 md:border-success/40 bg-success-tint/25' : 'border-border border-dashed bg-surface-alt'
    }`}>
      <div className={`w-6 h-6 rounded-full flex items-center justify-center flex-shrink-0 text-[11px] font-bold ${
        nome ? 'bg-success text-white' : 'bg-border text-text-muted'
      }`}>
        {nome ? <CheckCircle2 className="w-3.5 h-3.5" /> : numero}
      </div>
      <div className="flex-1 min-w-0">
        <div className="text-[16px] md:text-[12.5px] font-bold md:font-semibold truncate">
          {titulo} <span className="text-text-faint font-normal">({formato})</span>
        </div>
        <div className="text-[14px] md:text-[11.5px] text-text-muted truncate">
          {nome ? (detalhe || nome) : 'Nenhum arquivo escolhido'}
        </div>
      </div>
      {nome ? (
        <button onClick={aoLimpar} disabled={desabilitado} aria-label={`Trocar o arquivo de ${titulo}`}
          className="flex-shrink-0 w-11 h-11 md:w-7 md:h-7 flex items-center justify-center rounded-lg border border-border text-text-muted hover:text-danger hover:border-danger/50 disabled:opacity-50">
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      ) : (
        <>
          <input ref={inputRef} type="file" accept={accept} id={inputId} className="hidden"
            onChange={(e) => { const arquivo = e.target.files?.[0]; if (arquivo) aoEscolher(arquivo); }} />
          <label htmlFor={inputId}
            className={`flex-shrink-0 h-11 md:h-8 px-4 md:px-3 rounded-lg border border-border text-[14px] md:text-[12.5px] font-semibold flex items-center gap-1.5 cursor-pointer hover:bg-surface ${
              desabilitado ? 'opacity-50 pointer-events-none' : ''
            }`}>
            <Upload className="w-3.5 h-3.5" /> Escolher
          </label>
        </>
      )}
    </div>
  );
}

/**
 * Import de uma praça esperando confirmação.
 *
 * Uma extração quase sempre mistura SP e MG. Só a praça que estava na tela na
 * hora do import cai na auditoria; a outra fica parada aqui, na etapa de Import
 * dela, até alguém dizer que quer tratar aquele lote. É o que impede MG de
 * aparecer no meio de um dia de SP sem ninguém ter pedido.
 *
 * Confirmar não relê arquivo nem pede a conciliação de novo: as linhas já
 * entraram no import que as trouxe, só o status muda.
 */
export function CardConfirmarImportPraca({ praca, quantidade, aposConfirmar }: {
  praca: string; quantidade: number; aposConfirmar: () => void;
}) {
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');

  const confirmar = async () => {
    setCarregando(true);
    setErro('');
    try {
      await Api.confirmarImportPraca(praca);
      aposConfirmar();
    } catch (err: any) {
      setErro(err?.message || 'Erro ao confirmar o import.');
    } finally {
      setCarregando(false);
    }
  };

  return (
    <div className="p-5 rounded-2xl border border-warning/40 bg-warning-tint/40 flex flex-col gap-3">
      <div className="flex items-start gap-3">
        <div className="w-9 h-9 rounded-xl bg-warning-tint text-warning flex items-center justify-center flex-shrink-0">
          <Inbox className="w-4.5 h-4.5" />
        </div>
        <div className="min-w-0">
          <h3 className="font-display text-[15px] font-bold mb-0.5">
            Import de {praca} disponível — {quantidade} item(ns)
          </h3>
          <p className="text-[13px] text-text-muted leading-relaxed">
            Vieram na mesma extração de outra praça e ficaram esperando. Enquanto você não
            confirmar, eles não aparecem na auditoria nem na rota de {praca}.
          </p>
        </div>
      </div>

      {erro && <div className="px-3 py-2 rounded-lg bg-danger-tint text-danger text-sm">{erro}</div>}

      <button onClick={confirmar} disabled={carregando}
        className="h-10 px-4 rounded-lg bg-warning text-white text-sm font-bold disabled:opacity-60">
        {carregando ? 'Confirmando...' : `Confirmar import de ${praca} e liberar pra auditoria`}
      </button>
    </div>
  );
}

/**
 * Rota de cliente: os DOIS arquivos num import só.
 *
 * 1. A extração nova de solicitações aprovadas (CSV), que é o que cria os itens.
 * 2. O relatório da última rota da transportadora (xlsx), que é o que explica
 *    por que cada item repetido voltou.
 *
 * Os dois são obrigatórios. Não é preferência de tela: sem o segundo a auditoria
 * volta a ser uma lista de itens repetidos sem motivo, e a pessoa tem que caçar
 * no site da transportadora caso a caso. O servidor recusa o import sem ele
 * (ver importarRotaCSV em server/service.ts), então o botão desabilitado aqui é
 * só cortesia, não é onde a regra vive.
 *
 * A prévia mostra os dois lados antes de gravar: do CSV, as 3 colunas que mais
 * importam pra conferir de relance (Item ID, Oficina, Peça) — as outras 17 vão
 * junto sem aparecer; do relatório, a contagem e os pontos que valem conferir
 * (insucesso e ponto que o entregador finalizou sem marcar status).
 */
export function CardImportarClienteCSV({ praca, aposImportar }: {
  praca: string; aposImportar?: (resultado: any) => void;
}) {
  const [linhas, setLinhas] = useState<Record<string, string>[] | null>(null);
  const [nomeCsv, setNomeCsv] = useState('');
  const [pontos, setPontos] = useState<PontoRetornoRota[] | null>(null);
  const [nomeRetorno, setNomeRetorno] = useState('');
  const [carregando, setCarregando] = useState(false);
  const [resultado, setResultado] = useState('');
  const [erro, setErro] = useState('');
  const inputCsv = useRef<HTMLInputElement>(null);
  const inputRetorno = useRef<HTMLInputElement>(null);

  const limparTudo = () => {
    setLinhas(null);
    setNomeCsv('');
    setPontos(null);
    setNomeRetorno('');
    if (inputCsv.current) inputCsv.current.value = '';
    if (inputRetorno.current) inputRetorno.current.value = '';
  };

  const escolherCsv = async (arquivo: File) => {
    setErro('');
    setResultado('');
    try {
      const lidas = lerCsvGenerico(await arquivo.text(), COLUNAS_ENTRADA_ROTA);
      if (!lidas.length) throw new Error('O arquivo não tem nenhuma linha — confira se é um CSV com cabeçalho.');
      setLinhas(lidas);
      setNomeCsv(arquivo.name);
    } catch (err: any) {
      setErro(err?.message || 'Erro ao ler a extração.');
      setLinhas(null);
      setNomeCsv('');
      if (inputCsv.current) inputCsv.current.value = '';
    }
  };

  const escolherRetorno = async (arquivo: File) => {
    setErro('');
    setResultado('');
    try {
      // A aba do arquivo dela se chama "Title2", não "Planilha1" — por isso lê
      // pelo índice e nunca por nome. raw: true pela mesma razão do CSV: não
      // deixar a biblioteca adivinhar tipo de célula.
      const wb = XLSX.read(new Uint8Array(await arquivo.arrayBuffer()), { type: 'array', raw: true });
      const lidos = lerRetornoRota(XLSX.utils.sheet_to_json<Record<string, unknown>>(
        wb.Sheets[wb.SheetNames[0]], { defval: '' }));
      if (!lidos.length) {
        throw new Error('Nenhum ponto de rota no arquivo. Confira se é o relatório de serviços finalizados.');
      }
      setPontos(lidos);
      setNomeRetorno(arquivo.name);
    } catch (err: any) {
      setErro(err?.message || 'Erro ao ler o relatório da rota.');
      setPontos(null);
      setNomeRetorno('');
      if (inputRetorno.current) inputRetorno.current.value = '';
    }
  };

  const confirmarImport = async () => {
    if (!linhas || !pontos) return;
    setCarregando(true);
    setErro('');
    try {
      const r: any = await Api.importarRotaCSV(linhas, pontos, nomeRetorno, praca);
      if (r.lidas === 0 || r.novos === 0 && r.ignorados === 0 && !r.foraDoEscopo) {
        setResultado('Nenhuma linha com "Item ID" preenchido — confira o cabeçalho do arquivo.');
      } else {
        const pracas = Object.entries(r.porPraca || {}).map(([p, n]) => `${n} em ${p}`).join(' · ');
        setResultado(
          `${r.novos} novo(s) importado(s)${pracas ? ` (${pracas})` : ''} · ${r.ignorados} já existia(m)`
          + ` · ${r.lidas} linha(s) lida(s)`
          + (r.foraDoEscopo ? ` · ${r.foraDoEscopo} fora do escopo (protocolo não é RET-)` : '')
          + (r.coletadosConfirmados ? ` · ${r.coletadosConfirmados} coleta(s) confirmada(s) por terem saído da extração` : '')
          + (r.retorno ? ` · conciliação: ${r.retorno.casados} tentativa(s) com motivo preenchido` : '')
          // A extração mistura as praças: o que não era da praça da tela ficou
          // esperando confirmação, e isso precisa ser dito na hora, senão a
          // pessoa acha que o arquivo veio incompleto.
          + Object.entries(r.aguardandoImport || {})
            .map(([p, n]) => ` · ${n} de ${p} aguardando confirmação de import`).join(''));
      }
      limparTudo();
      aposImportar?.(r);
    } catch (err: any) {
      setErro(err?.message || 'Erro ao importar.');
    } finally {
      setCarregando(false);
    }
  };

  const validas = linhas?.filter((l) => l['Item ID']).length || 0;
  const resumo = pontos ? resumirRetornoRota(pontos) : null;
  // Pontos que valem conferir: o que a transportadora marcou como erro, e o que
  // o entregador finalizou sem marcar status nenhum.
  const paraConferir = pontos
    ? pontos.filter((p) => /^erro$/i.test(p.ocorrencia.trim()) || !p.statusTransportadora.trim())
    : [];
  const prontoPraImportar = Boolean(validas && pontos);

  return (
    <div className="p-6 rounded-2xl bg-surface border border-border flex flex-col gap-5">
      <div className="flex items-start gap-3.5">
        <div className="w-11 h-11 rounded-xl bg-primary-tint text-primary flex items-center justify-center flex-shrink-0">
          <Building2 className="w-5 h-5" />
        </div>
        <div className="min-w-0">
          <h3 className="font-display text-base font-bold mb-1">Rota de cliente</h3>
          <p className="text-[13px] text-text-muted leading-relaxed max-w-[74ch]">
            Os dois arquivos vão juntos: a extração nova de solicitações aprovadas e o relatório da
            última rota da transportadora. A auditoria sai conciliada, com o motivo do lado de cada
            item que voltou, em vez de você ter que procurar no site dela.
          </p>
        </div>
      </div>

      {/* Duas colunas a partir de lg: o formulário não precisa de mais que uns
          380px, e antes ele arrastava as prévias junto pra dentro de uma coluna
          estreita, deixando metade da tela vazia. Abaixo de lg empilha. */}
      <div className="flex flex-col lg:flex-row lg:items-start gap-5">
        <div className="w-full lg:w-[380px] lg:flex-shrink-0 flex flex-col gap-3">
          {resultado && <div className="px-3 py-2 rounded-lg bg-success-tint text-success-ink text-sm">{resultado}</div>}
          {erro && <div className="px-3 py-2 rounded-lg bg-danger-tint text-danger-ink text-sm">{erro}</div>}

          <ArquivoDoImport
            numero={1}
            titulo="Extração de solicitações"
            formato="CSV"
            nome={nomeCsv}
            detalhe={linhas ? `${validas} item(ns) com Item ID de ${linhas.length} linha(s)` : ''}
            inputId="csv-cliente"
            accept=".csv,text/csv"
            inputRef={inputCsv}
            desabilitado={carregando}
            aoEscolher={escolherCsv}
            aoLimpar={() => { setLinhas(null); setNomeCsv(''); if (inputCsv.current) inputCsv.current.value = ''; }}
          />
          <ArquivoDoImport
            numero={2}
            titulo="Relatório da última rota"
            formato="xlsx"
            nome={nomeRetorno}
            detalhe={resumo
              ? `${resumo.total} ponto(s) · ${resumo.comErro} insucesso(s)`
                + (resumo.semStatus ? ` · ${resumo.semStatus} sem ocorrência` : '')
              : ''}
            inputId="xlsx-retorno-rota"
            accept=".xlsx,.xls"
            inputRef={inputRetorno}
            desabilitado={carregando}
            aoEscolher={escolherRetorno}
            aoLimpar={() => { setPontos(null); setNomeRetorno(''); if (inputRetorno.current) inputRetorno.current.value = ''; }}
          />

          {prontoPraImportar && (
            <div className="rounded-xl border border-border bg-surface-alt/60 px-3.5 py-3">
              <div className="text-[11.5px] font-bold uppercase tracking-wide text-text-muted">
                O que este import faz
              </div>
              <ul className="mt-2 flex flex-col gap-1.5 text-[12.5px] text-text">
                <li>
                  <b className="font-bold">{validas}</b> item(ns) entram na auditoria de {praca}
                </li>
                <li>
                  <b className="font-bold">{resumo?.total ?? 0}</b> ponto(s) da última rota ficam gravados
                </li>
                <li>
                  <b className="font-bold">{paraConferir.length}</b> deles são insucesso ou ficaram sem status
                </li>
              </ul>
              <p className="mt-2.5 text-[11.5px] text-text-soft leading-relaxed">
                Item de outra praça entra esperando confirmação, não cai direto na auditoria.
              </p>
            </div>
          )}

          <div className="flex gap-2 pt-1 max-md:sticky max-md:bottom-0 max-md:bg-bg max-md:py-3 max-md:z-10">
            {(linhas || pontos) && (
              <button onClick={limparTudo} disabled={carregando}
                className="h-14 md:h-10 px-4 rounded-xl md:rounded-lg border border-border text-sm font-semibold flex-1 disabled:opacity-60">
                Limpar
              </button>
            )}
            <button onClick={confirmarImport} disabled={carregando || !prontoPraImportar}
              title={prontoPraImportar ? undefined : 'Escolha os dois arquivos pra liberar o import'}
              className="h-14 md:h-10 px-4 rounded-xl md:rounded-lg bg-primary text-white text-base md:text-sm font-bold flex-[2] md:flex-1 disabled:opacity-60">
              {carregando ? 'Importando...'
                : !validas ? 'Falta a extração'
                  : !pontos ? 'Falta o relatório da rota'
                    : `Importar e conciliar (${validas})`}
            </button>
          </div>
        </div>

        {/* A coluna das prévias nunca fica vazia: sem arquivo escolhido ela
            explica o que vai cair ali, que é justamente o que a pessoa precisa
            saber antes de escolher o arquivo errado. */}
        <div className={`hidden md:flex flex-1 min-w-0 flex-col gap-4 ${
          linhas || pontos ? 'lg:h-[452px]' : ''
        }`}>
          {linhas ? (
            <BlocoPrevia
              titulo={`Extração — ${linhas.length} linha(s), ${validas} com Item ID`}
              rodape={linhas.length > 12 ? `+ ${linhas.length - 12} linha(s)` : undefined}>
              <table className="w-full text-[12.5px]">
                <thead className="sticky top-0 bg-surface">
                  <tr className="border-b border-border">
                    <th className="text-left px-3.5 py-2 font-semibold text-text-muted w-[110px]">Item ID</th>
                    <th className="text-left px-3.5 py-2 font-semibold text-text-muted w-[38%]">Oficina</th>
                    <th className="text-left px-3.5 py-2 font-semibold text-text-muted">Peça</th>
                  </tr>
                </thead>
                <tbody>
                  {linhas.slice(0, 12).map((l, i) => (
                    <tr key={i} className={`border-t border-hairline-soft ${!l['Item ID'] ? 'bg-danger-tint/30' : ''}`}>
                      <td className="px-3.5 py-2 tabular-nums">{l['Item ID'] || <span className="text-danger-ink">vazio</span>}</td>
                      <td className="px-3.5 py-2 truncate">{l['Oficina'] || '—'}</td>
                      <td className="px-3.5 py-2 truncate text-text-muted">{l['Peça'] || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </BlocoPrevia>
          ) : (
            <PlaceholderPrevia numero={1} texto="A prévia da extração aparece aqui: os primeiros Item IDs, a oficina e a peça, pra conferir que o arquivo é o certo antes de gravar." />
          )}

          {pontos ? (
            <BlocoPrevia
              titulo={`Última rota — ${paraConferir.length} de ${pontos.length} ponto(s) pra conferir`}
              complemento={`(os outros ${pontos.length - paraConferir.length} foram coletados sem problema)`}
              rodape={paraConferir.length > 12 ? `+ ${paraConferir.length - 12} ponto(s)` : undefined}>
              {paraConferir.length > 0 ? (
                <table className="w-full text-[12.5px]">
                  <thead className="sticky top-0 bg-surface">
                    <tr className="border-b border-border">
                      <th className="text-left px-3.5 py-2 font-semibold text-text-muted w-[110px]">Ponto</th>
                      <th className="text-left px-3.5 py-2 font-semibold text-text-muted w-[32%]">Status</th>
                      <th className="text-left px-3.5 py-2 font-semibold text-text-muted">Observação</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paraConferir.slice(0, 12).map((p, i) => (
                      <tr key={`${p.os}-${p.ponto}-${i}`} className="border-t border-hairline-soft">
                        <td className="px-3.5 py-2 whitespace-nowrap text-text-muted">OS {p.os} · {p.ponto}</td>
                        <td className="px-3.5 py-2 truncate">
                          {p.statusTransportadora || <span className="text-text-muted">Sem ocorrência</span>}
                        </td>
                        <td className="px-3.5 py-2 truncate text-text-muted">
                          {p.observacao || <span className="text-text-soft">(em branco)</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="px-3.5 py-4 text-[12.5px] text-text-muted">
                  Nenhum ponto pra conferir nessa rota: a transportadora não marcou erro nem deixou
                  ponto sem status.
                </p>
              )}
            </BlocoPrevia>
          ) : (
            <PlaceholderPrevia numero={2} texto="A prévia da rota aparece aqui: só os pontos que valem conferir, com o status e a observação que o motorista deixou em cada um." />
          )}
        </div>
      </div>
    </div>
  );
}

