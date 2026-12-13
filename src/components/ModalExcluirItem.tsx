import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Api } from '../api';
import { DestinoExclusao } from '../types';

/**
 * Exclusão de um ID de coleta, usada pela auditoria e pela rota do dia.
 *
 * A lixeira não decide sozinha o que fazer porque os motivos que levam
 * alguém a tirar um ID gravam coisas diferentes na planilha: ID que não
 * deveria existir vira CANCELADO (não conta como coletado, não entra no
 * financeiro); cliente que desistiu da devolução vira CLIENTE_MANTEVE_PECA
 * (mesmo efeito prático, status próprio pra não misturar com erro de dado);
 * e peça que já está na prateleira vira COLETADO com registro em Validação
 * estoque. Errar isso mexe no Dashboard, então a escolha é explícita.
 */

interface Props {
  /** 1 ID (lixeira da linha) ou vários (seleção com checkbox — grava em lote). */
  item?: { itemId: string; cliente: string };
  itens?: { itemId: string; cliente: string }[];
  origem: 'AUDITORIA' | 'ROTA';
  onFechar: () => void;
  /** `excluidos`: IDs que saíram de fato (no lote, algum pode falhar sozinho). */
  onExcluido: (destino: DestinoExclusao, excluidos: string[]) => void;
}

export function ModalExcluirItem({ item, itens, origem, onFechar, onExcluido }: Props) {
  const lista = itens?.length ? itens : item ? [item] : [];
  const emLote = lista.length > 1;
  const [destino, setDestino] = useState<DestinoExclusao>('CANCELADO');
  const [observacao, setObservacao] = useState('');
  const [excluindo, setExcluindo] = useState(false);
  const [erro, setErro] = useState('');

  const excluir = async () => {
    setExcluindo(true);
    setErro('');
    try {
      if (!emLote) {
        await Api.excluirItemDaOperacao(lista[0].itemId, destino, observacao);
        onExcluido(destino, [lista[0].itemId]);
        return;
      }
      const r: any = await Api.excluirItensDaOperacao(lista.map((i) => i.itemId), destino, observacao);
      const resultados: { itemId: string; ok: boolean; erro?: string }[] = r.resultados || [];
      const ok = resultados.filter((x) => x.ok).map((x) => x.itemId);
      const falhas = resultados.filter((x) => !x.ok);
      if (falhas.length) {
        // Quem saiu já saiu — avisa a tela, mas deixa o modal aberto mostrando o que não foi.
        if (ok.length) onExcluido(destino, ok);
        setErro(`${ok.length} excluído(s). ${falhas.length} não saíram: `
          + falhas.map((f) => `${f.itemId} (${f.erro || 'erro'})`).join('; '));
        return;
      }
      onExcluido(destino, ok);
    } catch (err: any) {
      setErro(err?.message || 'Erro ao excluir o ID.');
    } finally {
      setExcluindo(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-6">
      <div className="bg-surface rounded-2xl w-full max-w-md border border-border p-6">
        <h2 className="font-display text-lg font-bold mb-1 flex items-center gap-2">
          <Trash2 className="w-[18px] h-[18px] text-danger" />
          {emLote ? `Excluir ${lista.length} IDs` : 'Excluir ID'} {origem === 'AUDITORIA' ? 'da auditoria' : 'da rota'}
        </h2>
        <p className="text-sm text-text-muted mb-4 max-h-16 overflow-auto custom-scrollbar">
          {emLote
            ? lista.map((i) => i.itemId).join(', ')
            : `${lista[0]?.itemId} · ${lista[0]?.cliente}`}
        </p>

        <p className="text-sm font-semibold mb-2">{emLote ? 'Por que esses IDs estão saindo? (vale pra todos)' : 'Por que esse ID está saindo?'}</p>
        <div className="flex flex-col gap-2 mb-4">
          <Opcao
            valor="CANCELADO" atual={destino} aoEscolher={setDestino}
            titulo="Não deveria estar aqui"
            texto="ID duplicado, extração errada ou pedido cancelado. Some da lista sem contar como coletado, sem abrir quarentena e sem entrar no financeiro."
          />
          <Opcao
            valor="CLIENTE_MANTEVE_PECA" atual={destino} aoEscolher={setDestino}
            titulo="Cliente ficou com a peça"
            texto="O cliente desistiu da devolução e decidiu manter a peça. Some da lista sem contar como coletado, sem abrir quarentena e sem entrar no financeiro — igual 'Não deveria estar aqui', mas gravado com motivo próprio."
          />
          <Opcao
            valor="ESTOQUE" atual={destino} aoEscolher={setDestino}
            titulo="A peça já está no estoque"
            texto="Só não teve a entrada registrada. O ID é dado como coletado e a exclusão fica em Operação > Validação estoque, na coluna Conferidos. Nenhuma quarentena é aberta."
          />
        </div>

        {destino === 'ESTOQUE' && (
          <>
            <label className="block text-sm font-semibold mb-1.5" htmlFor="motivo-exclusao">Motivo (opcional)</label>
            <textarea id="motivo-exclusao" value={observacao} onChange={(e) => setObservacao(e.target.value)} rows={3}
              placeholder="Ex.: peça conferida na prateleira, entrada não lançada no sistema de devolução"
              className="w-full px-3 py-2 mb-4 rounded-lg border border-border bg-surface text-sm resize-none" />
          </>
        )}

        {(destino === 'CANCELADO' || destino === 'CLIENTE_MANTEVE_PECA') && (
          <p className="text-[12.5px] text-text-muted mb-4">
            Fica gravado quem excluiu e quando. Se a extração seguinte trouxer {emLote ? 'algum desses IDs' : 'esse ID'} de novo, ele volta pra auditoria normalmente.
          </p>
        )}

        {erro && <div className="mb-4 px-3 py-2 rounded-lg bg-danger-tint text-danger text-sm">{erro}</div>}

        <div className="flex justify-end gap-2.5">
          <button onClick={onFechar} disabled={excluindo}
            className="h-10 px-4 rounded-lg border border-border text-sm font-semibold disabled:opacity-60">
            Voltar
          </button>
          <button onClick={excluir} disabled={excluindo}
            className="h-10 px-4 rounded-lg bg-danger text-white text-sm font-bold disabled:opacity-60">
            {excluindo ? 'Excluindo...' : emLote ? `Excluir ${lista.length} IDs` : 'Excluir ID'}
          </button>
        </div>
      </div>
    </div>
  );
}

function Opcao({ valor, atual, aoEscolher, titulo, texto }: {
  valor: DestinoExclusao; atual: DestinoExclusao; aoEscolher: (v: DestinoExclusao) => void;
  titulo: string; texto: string;
}) {
  const ativo = atual === valor;
  return (
    <label className={`flex gap-2.5 p-3 rounded-lg border cursor-pointer ${
      ativo ? 'border-primary bg-primary-tint/40' : 'border-border hover:bg-surface-alt'
    }`}>
      <input type="radio" name="destino-exclusao" value={valor} checked={ativo}
        onChange={() => aoEscolher(valor)} className="mt-0.5 accent-primary" />
      <span className="min-w-0">
        <span className="block text-[13px] font-bold">{titulo}</span>
        <span className="block text-[12px] text-text-muted leading-relaxed mt-0.5">{texto}</span>
      </span>
    </label>
  );
}
