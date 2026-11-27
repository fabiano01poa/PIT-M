import { useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { EstadoPecaGenerico, OrigemGenerico } from '../types';
import { formatarData } from '../utils/datas';
import { DatePicker } from './DatePicker';

/**
 * Formulário único de lançamento em `estoque_generico` (setor "Genéricos" da
 * Quarentena) — reaproveitado nos 3 pontos de entrada (TabQuarentena/card em
 * Time-out, TabGenericos/avulso, PainelMecanilog/logística). O modal não sabe
 * de rota nenhuma: quem o abre decide qual `Api.criarGenerico*` vira `salvar`.
 *
 * Mesmo espírito visual do ModalAvulso em TabQuarentena.tsx: rolagem própria
 * (max-h-[85vh]) com cabeçalho/rodapé fixos.
 */

const hoje = () => new Date().toISOString().slice(0, 10);

// Valores em reais digitados com vírgula (200,99). O backend (paraNumero) já
// aceita vírgula, então o texto vai como está; aqui só limpamos o que é digitado
// e convertemos pra número pro cálculo automático do total.
const limparValorBR = (v: string) => v.replace(/\./g, ',').replace(/[^\d,]/g, '').replace(/,(?=.*,)/g, '');
const numeroBR = (v: string) => Number(v.replace(',', '.')) || 0;
const formatarBR = (n: number) => String(n).replace('.', ',');

const ESTADOS_PECA: EstadoPecaGenerico[] = ['1. Ok', '2. Pequeno Dano', '3. Danificado'];

const TITULOS: Record<OrigemGenerico, string> = {
  AVULSO: 'Abrir genérico avulso',
  QUARENTENA: 'Enviar pro estoque genérico',
  LOGISTICA: 'Lançar item genérico',
};

export interface ResultadoGenerico {
  genericoId: string;
  envio: { ok: boolean; idStock?: string; erro?: string };
  /** Texto pronto do backend pra quando o envio falha — já condicionado à origem (ex: LOGISTICA não vê a tela Genéricos, então não manda a pessoa "Reenviar" lá). Usar no lugar de montar a mensagem na mão. */
  aviso?: string;
}

interface Props {
  origem: OrigemGenerico;
  /** QUARENTENA chega com o cliente do card já preenchido (editável depois). */
  prefill?: { cliente?: string };
  salvar: (dados: Record<string, any>) => Promise<ResultadoGenerico>;
  onFechar: () => void;
  /** Chamado nos dois casos (envio ok ou não) — quem abriu o modal decide fechar/mostrar aviso. */
  onCriado: (resultado: ResultadoGenerico) => void;
}

export function ModalGenerico({ origem, prefill, salvar, onFechar, onCriado }: Props) {
  const { sessao } = useAuth();

  const [descricao, setDescricao] = useState('');
  const [codigo, setCodigo] = useState('');
  const [marca, setMarca] = useState('');
  const [quantOriginal, setQuantOriginal] = useState('');
  const [novaQtd, setNovaQtd] = useState('');
  const [quantEstoque, setQuantEstoque] = useState('');
  const [quantEstoqueTocado, setQuantEstoqueTocado] = useState(false);
  const [cliente, setCliente] = useState(prefill?.cliente || '');
  const [fornecedor, setFornecedor] = useState('');
  const [novoFornecedorFilial, setNovoFornecedorFilial] = useState('');
  const [precoUnitCompra, setPrecoUnitCompra] = useState('');
  const [precoTotalCompra, setPrecoTotalCompra] = useState('');
  const [precoTotalTocado, setPrecoTotalTocado] = useState(false);
  const [dataCompra, setDataCompra] = useState('');
  const [dataIncidencia, setDataIncidencia] = useState('');
  const [observacoes, setObservacoes] = useState('');
  const [embalagem, setEmbalagem] = useState('');
  const [condicaoPeca, setCondicaoPeca] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');

  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent) => { if (e.key === 'Escape') onFechar(); };
    window.addEventListener('keydown', aoTeclar);
    return () => window.removeEventListener('keydown', aoTeclar);
  }, [onFechar]);

  // Quant. em Estoque acompanha Nova (QTD) até a pessoa editar à mão — mesma
  // regra de default que o backend aplica (ver normalizarGenerico em
  // server/regras.ts), só que já refletida na tela antes de salvar.
  useEffect(() => {
    if (!quantEstoqueTocado) setQuantEstoque(novaQtd);
  }, [novaQtd, quantEstoqueTocado]);

  // Preço Total Compra = Nova (QTD) × Preço Unit. Compra até a pessoa editar
  // à mão — mesmo default do backend.
  useEffect(() => {
    if (precoTotalTocado) return;
    const qtd = Number(novaQtd) || 0;
    const unit = numeroBR(precoUnitCompra);
    setPrecoTotalCompra(qtd && unit ? formatarBR(Math.round(qtd * unit * 100) / 100) : '');
  }, [novaQtd, precoUnitCompra, precoTotalTocado]);

  const confirmar = async () => {
    if (!descricao.trim()) { setErro('Descreva o item.'); return; }
    if (origem === 'AVULSO' && !dataIncidencia) { setErro('Informe a data de incidência.'); return; }
    setErro('');
    setSalvando(true);
    try {
      const resultado = await salvar({
        descricao: descricao.trim(), codigo: codigo.trim(), marca: marca.trim(),
        quant_original: quantOriginal, nova_qtd: novaQtd, quant_estoque: quantEstoque,
        cliente: cliente.trim(), fornecedor: fornecedor.trim(), novo_fornecedor_filial: novoFornecedorFilial.trim(),
        preco_unit_compra: precoUnitCompra, preco_total_compra: precoTotalCompra,
        data_compra: dataCompra, data_incidencia: dataIncidencia,
        observacoes: observacoes.trim(), embalagem, condicao_peca: condicaoPeca,
      });
      onCriado(resultado);
    } catch (err: any) {
      setErro(err?.message || 'Não foi possível criar o lançamento.');
    } finally {
      setSalvando(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-6">
      <div role="dialog" aria-modal="true" aria-labelledby="generico-titulo"
        className="bg-surface rounded-2xl w-full max-w-lg max-h-[85vh] flex flex-col border border-border">
        <h2 id="generico-titulo" className="font-display text-lg font-bold px-6 pt-6 pb-4 flex-shrink-0">
          {TITULOS[origem]}
        </h2>

        <div className="flex-1 overflow-y-auto custom-scrollbar px-6">
          <label className="block text-sm font-semibold mb-1.5">Descrição</label>
          <input value={descricao} onChange={(e) => setDescricao(e.target.value)}
            className="w-full h-11 px-3 mb-4 rounded-lg border border-border bg-surface text-sm" />

          <div className="grid grid-cols-2 gap-3 mb-4">
            <div>
              <label className="block text-sm font-semibold mb-1.5">Código</label>
              <input value={codigo} onChange={(e) => setCodigo(e.target.value)}
                className="w-full h-11 px-3 rounded-lg border border-border bg-surface text-sm" />
            </div>
            <div>
              <label className="block text-sm font-semibold mb-1.5">Marca</label>
              <input value={marca} onChange={(e) => setMarca(e.target.value)}
                className="w-full h-11 px-3 rounded-lg border border-border bg-surface text-sm" />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 mb-4">
            <div>
              <label className="block text-sm font-semibold mb-1.5">Quant. Original</label>
              <input type="number" value={quantOriginal} onChange={(e) => setQuantOriginal(e.target.value)}
                className="w-full h-11 px-3 rounded-lg border border-border bg-surface text-sm" />
            </div>
            <div>
              <label className="block text-sm font-semibold mb-1.5">Nova (QTD)</label>
              <input type="number" value={novaQtd} onChange={(e) => setNovaQtd(e.target.value)}
                className="w-full h-11 px-3 rounded-lg border border-border bg-surface text-sm" />
            </div>
          </div>

          <label className="block text-sm font-semibold mb-1.5">Quant. em Estoque</label>
          <input type="number" value={quantEstoque}
            onChange={(e) => { setQuantEstoque(e.target.value); setQuantEstoqueTocado(true); }}
            className="w-full h-11 px-3 mb-4 rounded-lg border border-border bg-surface text-sm" />

          <label className="block text-sm font-semibold mb-1.5">Cliente</label>
          <input value={cliente} onChange={(e) => setCliente(e.target.value)}
            className="w-full h-11 px-3 mb-4 rounded-lg border border-border bg-surface text-sm" />

          <div className="grid grid-cols-2 gap-3 mb-4">
            <div>
              <label className="block text-sm font-semibold mb-1.5">Fornecedor</label>
              <input value={fornecedor} onChange={(e) => setFornecedor(e.target.value)}
                className="w-full h-11 px-3 rounded-lg border border-border bg-surface text-sm" />
            </div>
            <div>
              <label className="block text-sm font-semibold mb-1.5">Novo Fornecedor/Filial</label>
              <input value={novoFornecedorFilial} onChange={(e) => setNovoFornecedorFilial(e.target.value)}
                className="w-full h-11 px-3 rounded-lg border border-border bg-surface text-sm" />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 mb-4">
            <div>
              <label className="block text-sm font-semibold mb-1.5">Preço Unit. Compra</label>
              <input type="text" inputMode="decimal" placeholder="0,00" value={precoUnitCompra}
                onChange={(e) => setPrecoUnitCompra(limparValorBR(e.target.value))}
                className="w-full h-11 px-3 rounded-lg border border-border bg-surface text-sm" />
            </div>
            <div>
              <label className="block text-sm font-semibold mb-1.5">Preço Total Compra</label>
              <input type="text" inputMode="decimal" placeholder="0,00" value={precoTotalCompra}
                onChange={(e) => { setPrecoTotalCompra(limparValorBR(e.target.value)); setPrecoTotalTocado(true); }}
                className="w-full h-11 px-3 rounded-lg border border-border bg-surface text-sm" />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 mb-4">
            <div>
              <label className="block text-sm font-semibold mb-1.5">Data Compra</label>
              <DatePicker valor={dataCompra} max={hoje()} onChange={setDataCompra} opcional placeholder="Não informada" />
            </div>
            {origem === 'AVULSO' ? (
              <div>
                <label className="block text-sm font-semibold mb-1.5">Data de Incidência</label>
                <DatePicker valor={dataIncidencia} max={hoje()} onChange={setDataIncidencia} />
              </div>
            ) : (
              <div>
                <label className="block text-sm font-semibold mb-1.5">Data de Incidência</label>
                <p className="h-11 flex items-center px-3 rounded-lg border border-dashed border-border bg-surface-alt text-[12px] text-text-muted leading-tight">
                  {origem === 'QUARENTENA' ? 'Será a de abertura do card' : 'Será a de hoje'}
                </p>
              </div>
            )}
          </div>

          <label className="block text-sm font-semibold mb-1.5">Observações Gerais do Item</label>
          <textarea value={observacoes} onChange={(e) => setObservacoes(e.target.value)} rows={3}
            className="w-full px-3 py-2 mb-4 rounded-lg border border-border bg-surface text-sm resize-none" />

          <div className="grid grid-cols-2 gap-3 mb-4">
            <div>
              <label className="block text-sm font-semibold mb-1.5">Embalagem</label>
              <select value={embalagem} onChange={(e) => setEmbalagem(e.target.value)}
                className="w-full h-11 px-3 rounded-lg border border-border bg-surface text-sm">
                <option value="">Não informado</option>
                {ESTADOS_PECA.map((op) => <option key={op} value={op}>{op}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-sm font-semibold mb-1.5">Condição da Peça</label>
              <select value={condicaoPeca} onChange={(e) => setCondicaoPeca(e.target.value)}
                className="w-full h-11 px-3 rounded-lg border border-border bg-surface text-sm">
                <option value="">Não informado</option>
                {ESTADOS_PECA.map((op) => <option key={op} value={op}>{op}</option>)}
              </select>
            </div>
          </div>

          <div className="mb-4 p-3 rounded-lg bg-surface-alt border border-border text-[12px] text-text-muted leading-relaxed">
            <p>Responsável pela abertura: <strong className="text-text font-semibold">{sessao?.nome || '—'}</strong></p>
            <p>Recebedor: <strong className="text-text font-semibold">{sessao?.nome || '—'}</strong></p>
            <p>Data de recebimento: <strong className="text-text font-semibold">hoje ({formatarData(hoje())})</strong></p>
          </div>

          {erro && <div role="alert" className="mb-4 px-3 py-2 rounded-lg bg-danger-tint text-danger text-sm">{erro}</div>}
        </div>

        <div className="flex justify-end gap-2.5 px-6 py-4 border-t border-border flex-shrink-0">
          <button onClick={onFechar} className="h-10 px-4 rounded-lg border border-border text-sm font-semibold hover:bg-surface-alt transition-colors">Cancelar</button>
          <button onClick={confirmar} disabled={salvando}
            className="h-10 px-4 rounded-lg bg-primary text-white text-sm font-bold hover:opacity-90 transition-opacity disabled:opacity-60">
            {salvando ? 'Salvando...' : 'Salvar lançamento'}
          </button>
        </div>
      </div>
    </div>
  );
}
