import { useState } from 'react';
import { Api } from '../api';
import { ItemRota } from '../types';

/**
 * Confirmação de troca de modal. Pra item de cliente, além de arrumar a
 * linha, a decisão vira exceção gravada por PEÇA no banco — a mesma peça
 * nunca precisa ser corrigida duas vezes. Devolução de fornecedor não tem
 * peça pra aprender (não vem classificada por palavra-chave nenhuma), então
 * é seleção manual direta, sem exceção nenhuma.
 */
export function ModalAlterarModal({ item, tipoRota, onFechar, onAlterado }: {
  item: ItemRota; tipoRota: 'CLIENTE' | 'FORNECEDOR'; onFechar: () => void; onAlterado: () => void;
}) {
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  const novo = item.modal === 'CARRO' ? 'MOTO' : 'CARRO';
  const ehFornecedor = tipoRota === 'FORNECEDOR';

  const confirmar = async () => {
    setSalvando(true);
    setErro('');
    try {
      if (ehFornecedor) await Api.alterarModalDevolucao(item.itemId, novo);
      else await Api.alterarModalItem(item.itemId, novo);
      onAlterado();
    } catch (err: any) {
      setErro(err?.message || 'Erro ao alterar o modal.');
      setSalvando(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-6" onClick={onFechar}>
      <div className="bg-surface rounded-2xl w-full max-w-sm border border-border p-6" onClick={(e) => e.stopPropagation()}>
        <h2 className="font-display text-lg font-bold mb-1">Deseja alterar o modal?</h2>
        <p className="text-sm text-text-muted mb-4">{item.itemId} · {ehFornecedor ? item.cliente : (item.peca || 'sem peça')}</p>

        <div className="flex items-center justify-center gap-3 mb-4 py-3 rounded-xl bg-surface-alt border border-border">
          <span className={`text-[13px] font-bold px-3 py-1.5 rounded-full opacity-50 line-through ${
            item.modal === 'CARRO' ? 'bg-primary-tint text-primary' : 'bg-success-tint text-success'
          }`}>{item.modal}</span>
          <span className="text-text-faint">→</span>
          <span className={`text-[13px] font-bold px-3 py-1.5 rounded-full ${
            novo === 'CARRO' ? 'bg-primary-tint text-primary' : 'bg-success-tint text-success'
          }`}>{novo}</span>
        </div>

        {!ehFornecedor && item.peca && (
          <p className="text-[12px] text-text-muted mb-4 leading-relaxed">
            A partir de agora, toda peça <strong className="text-text">"{item.peca}"</strong> que
            entrar vai ser classificada como <strong className="text-text">{novo}</strong>.
          </p>
        )}

        {erro && <div className="mb-4 px-3 py-2 rounded-lg bg-danger-tint text-danger text-sm">{erro}</div>}

        <div className="flex justify-end gap-2.5">
          <button onClick={onFechar} className="h-10 px-4 rounded-lg border border-border text-sm font-semibold">Cancelar</button>
          <button onClick={confirmar} disabled={salvando} className="h-10 px-4 rounded-lg bg-primary text-white text-sm font-bold disabled:opacity-60">
            {salvando ? 'Alterando...' : 'Confirmar'}
          </button>
        </div>
      </div>
    </div>
  );
}
