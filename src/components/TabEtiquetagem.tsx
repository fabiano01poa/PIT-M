import { AlertTriangle, CheckCircle2, Plus, Printer, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Api } from '../api';
import { Header } from './Header';

interface Linha { id: string; codigo: string; marca: string; descricao: string; qtd: string }

let proximoLinhaId = 1;
const novaLinha = (): Linha & { linhaId: number } =>
  ({ linhaId: proximoLinhaId++, id: '', codigo: '', marca: '', descricao: '', qtd: '1' });

/**
 * Substitui a planilha + botão de script que hoje gera o CSV de etiquetas:
 * a pessoa monta a lista aqui, clica "Enviar pra impressão" e o backend
 * sobe o CSV pro Drive (ver enviarEtiquetas em server/service.ts) — a
 * pasta compartilhada, o watcher.js e a impressora Brother continuam
 * exatamente os mesmos de antes, só não precisa mais abrir a planilha.
 *
 * "Normal" e "Avulsa" espelham os 2 nomes de CSV que o watcher.js já trata
 * hoje — qual delas usar em cada caso ainda está em confirmação com quem
 * usa no dia a dia; os dois botões já funcionam, então nada travou nisso.
 */
export function TabEtiquetagem() {
  const [modo, setModo] = useState<'NORMAL' | 'AVULSA'>('NORMAL');
  const [linhas, setLinhas] = useState<(Linha & { linhaId: number })[]>(() => [novaLinha()]);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');
  const [sucesso, setSucesso] = useState('');

  const atualizarLinha = (linhaId: number, campo: keyof Linha, valor: string) => {
    setSucesso('');
    setLinhas((atual) => atual.map((l) => (l.linhaId === linhaId ? { ...l, [campo]: valor } : l)));
  };

  const adicionarLinha = () => setLinhas((atual) => [...atual, novaLinha()]);

  const removerLinha = (linhaId: number) =>
    setLinhas((atual) => (atual.length > 1 ? atual.filter((l) => l.linhaId !== linhaId) : atual));

  const enviar = async () => {
    // Nenhum campo é obrigatório por si só — às vezes só quer imprimir 1
    // informação (ex: só o código). A única exigência é a linha não ir
    // totalmente em branco pro CSV, o que não imprimiria nada.
    const preenchidas = linhas.filter((l) => l.id.trim() || l.codigo.trim() || l.marca.trim() || l.descricao.trim());
    if (!preenchidas.length) { setErro('Preencha pelo menos um campo em alguma linha antes de enviar.'); return; }

    setErro(''); setSucesso(''); setEnviando(true);
    try {
      await Api.enviarEtiquetas(modo, preenchidas.map((l) => ({
        id: l.id.trim() || undefined, codigo: l.codigo.trim(), marca: l.marca.trim(),
        descricao: l.descricao.trim(), qtd: Number(l.qtd) || 1,
      })));
      setSucesso(`${preenchidas.length} etiqueta(s) enviada(s) pra impressão.`);
      setLinhas([novaLinha()]);
    } catch (err: any) {
      setErro(err?.message || 'Não foi possível enviar as etiquetas.');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col h-screen overflow-hidden">
      <Header titulo="Etiquetagem" subtitulo="Monta a lista e envia direto pra impressão na Brother, sem abrir planilha" />
      <div className="flex-1 overflow-auto p-8 custom-scrollbar">

        <div className="flex items-center justify-between gap-4 mb-5 flex-wrap">
          <div className="inline-flex gap-1.5">
            <button onClick={() => setModo('NORMAL')}
              className={`px-4 py-1.5 rounded-[10px] border text-[13px] font-semibold transition-colors ${
                modo === 'NORMAL' ? 'border-primary bg-primary-tint text-primary' : 'border-border bg-surface text-text-muted hover:text-text'}`}>
              Normal
            </button>
            <button onClick={() => setModo('AVULSA')}
              className={`px-4 py-1.5 rounded-[10px] border text-[13px] font-semibold transition-colors ${
                modo === 'AVULSA' ? 'border-warning bg-warning-tint text-warning' : 'border-border bg-surface text-text-muted hover:text-text'}`}>
              Avulsa
            </button>
          </div>
          <button onClick={adicionarLinha}
            className="flex items-center gap-2 h-10 px-4 rounded-[10px] border border-border bg-surface text-[13.5px] font-semibold hover:bg-surface-alt transition-colors">
            <Plus className="w-[15px] h-[15px]" /> Adicionar linha
          </button>
        </div>

        <p className="text-[12px] text-text-muted mb-3">
          Nenhum campo é obrigatório — deixe em branco o que não quiser imprimir nessa etiqueta.
        </p>

        <div className="rounded-2xl border border-border overflow-hidden mb-5">
          <table className="w-full">
            <thead>
              <tr className="bg-surface-alt">
                {['ID', 'Código', 'Marca', 'Descrição do item', 'Qtd.', ''].map((h) => (
                  <th key={h} className="text-left px-3 py-2.5 text-[11px] font-bold uppercase text-text-faint">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {linhas.map((l) => (
                <tr key={l.linhaId} className="border-t border-border">
                  <td className="px-2 py-1.5">
                    <input value={l.id} onChange={(e) => atualizarLinha(l.linhaId, 'id', e.target.value)}
                      className="w-full h-9 px-2 rounded-lg border border-border bg-surface text-[13px]" />
                  </td>
                  <td className="px-2 py-1.5">
                    <input value={l.codigo} onChange={(e) => atualizarLinha(l.linhaId, 'codigo', e.target.value)}
                      className="w-full h-9 px-2 rounded-lg border border-border bg-surface text-[13px]" />
                  </td>
                  <td className="px-2 py-1.5">
                    <input value={l.marca} onChange={(e) => atualizarLinha(l.linhaId, 'marca', e.target.value)}
                      className="w-full h-9 px-2 rounded-lg border border-border bg-surface text-[13px]" />
                  </td>
                  <td className="px-2 py-1.5">
                    <input value={l.descricao} onChange={(e) => atualizarLinha(l.linhaId, 'descricao', e.target.value)}
                      className="w-full h-9 px-2 rounded-lg border border-border bg-surface text-[13px]" />
                  </td>
                  <td className="px-2 py-1.5">
                    <input type="number" min={1} value={l.qtd} onChange={(e) => atualizarLinha(l.linhaId, 'qtd', e.target.value)}
                      className="w-16 h-9 px-2 rounded-lg border border-border bg-surface text-[13px]" />
                  </td>
                  <td className="px-2 py-1.5 w-10">
                    <button onClick={() => removerLinha(l.linhaId)} title="Remover linha" aria-label="Remover linha"
                      disabled={linhas.length === 1}
                      className="w-8 h-8 flex items-center justify-center rounded-lg text-text-faint hover:text-danger hover:bg-danger-tint transition-colors disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-text-faint">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {erro && (
          <div role="alert" className="mb-4 flex items-center gap-2 px-4 py-2.5 rounded-lg bg-danger-tint text-danger text-sm">
            <AlertTriangle className="w-4 h-4 flex-shrink-0" /> {erro}
          </div>
        )}
        {sucesso && (
          <div role="status" className="mb-4 flex items-center gap-2 px-4 py-2.5 rounded-lg bg-success-tint text-success text-sm">
            <CheckCircle2 className="w-4 h-4 flex-shrink-0" /> {sucesso}
          </div>
        )}

        <button onClick={enviar} disabled={enviando}
          className="flex items-center gap-2 h-11 px-5 rounded-[10px] bg-primary text-white text-[13.5px] font-bold hover:opacity-90 transition-opacity disabled:opacity-60">
          <Printer className="w-[16px] h-[16px]" /> {enviando ? 'Enviando...' : 'Enviar pra impressão'}
        </button>
      </div>
    </div>
  );
}
