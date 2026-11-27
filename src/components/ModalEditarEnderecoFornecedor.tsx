import { useState } from 'react';
import { Api } from '../api';
import { ItemRota } from '../types';

/**
 * Endereço de devolução pra fornecedor vive no cadastro do fornecedor, não
 * no item — mexe em todas as devoluções pendentes desse fornecedor de uma
 * vez (é o mesmo endereço pra todas). `item.clienteId` aqui é o
 * fornecedor_id (ver getRotaDoDiaFornecedor em server/service.ts).
 */
export function ModalEditarEnderecoFornecedor({ item, onFechar, onSalvo }: {
  item: ItemRota; onFechar: () => void; onSalvo: () => void;
}) {
  const [endereco, setEndereco] = useState(item.endereco || '');
  const [bairro, setBairro] = useState(item.bairro || '');
  const [cidade, setCidade] = useState(item.cidade || '');
  const [uf, setUf] = useState(item.uf || '');
  const [cep, setCep] = useState(item.cep || '');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');

  const salvar = async () => {
    if (!endereco.trim()) { setErro('O endereço não pode ficar em branco.'); return; }
    if (!uf.trim()) { setErro('A UF é obrigatória — é ela que decide se o fornecedor aparece em SP ou MG.'); return; }
    setSalvando(true);
    setErro('');
    try {
      await Api.editarEnderecoFornecedor(item.clienteId, { endereco, bairro, cidade, uf, cep });
      onSalvo();
    } catch (err: any) {
      setErro(err?.message || 'Erro ao salvar o endereço.');
      setSalvando(false);
    }
  };

  const campo = 'w-full h-11 px-3 rounded-lg border border-border bg-surface text-sm';
  const rotulo = 'block text-sm font-semibold mb-1.5';

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-6" onClick={onFechar}>
      <div className="bg-surface rounded-2xl w-full max-w-md border border-border p-6" onClick={(e) => e.stopPropagation()}>
        <h2 className="font-display text-lg font-bold mb-1">Editar endereço do fornecedor</h2>
        <p className="text-sm text-text-muted mb-4">{item.cliente}</p>
        <p className="text-[11.5px] text-text-muted -mt-2 mb-4">
          Vale pra todas as devoluções pendentes desse fornecedor, não só essa.
        </p>

        <label className={rotulo}>Endereço</label>
        <input value={endereco} onChange={(e) => setEndereco(e.target.value)} placeholder="Rua, número, complemento"
          className={`${campo} mb-4`} />

        <label className={rotulo}>Bairro</label>
        <input value={bairro} onChange={(e) => setBairro(e.target.value)} className={`${campo} mb-4`} />

        <div className="flex gap-3 mb-4">
          <div className="flex-1">
            <label className={rotulo}>Cidade</label>
            <input value={cidade} onChange={(e) => setCidade(e.target.value)} className={campo} />
          </div>
          <div className="w-20">
            <label className={rotulo}>UF</label>
            <input value={uf} onChange={(e) => setUf(e.target.value.toUpperCase())} maxLength={2} className={campo} />
          </div>
          <div className="w-32">
            <label className={rotulo}>CEP</label>
            <input value={cep} onChange={(e) => setCep(e.target.value)} className={campo} />
          </div>
        </div>

        {erro && <div className="mb-4 px-3 py-2 rounded-lg bg-danger-tint text-danger text-sm">{erro}</div>}

        <div className="flex justify-end gap-2.5">
          <button onClick={onFechar} className="h-10 px-4 rounded-lg border border-border text-sm font-semibold">Cancelar</button>
          <button onClick={salvar} disabled={salvando} className="h-10 px-4 rounded-lg bg-primary text-white text-sm font-bold disabled:opacity-60">
            {salvando ? 'Salvando...' : 'Salvar'}
          </button>
        </div>
      </div>
    </div>
  );
}
