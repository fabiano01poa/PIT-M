import { useState } from 'react';
import { Api } from '../api';
import { ItemRota } from '../types';
import { formatarData } from '../utils/datas';
import { DatePicker } from './DatePicker';

const hoje = () => new Date().toISOString().slice(0, 10);

/** "1ª tentativa (12/09/2026): Local fechado · 2ª tentativa (20/09/2026): Cliente ausente" — vira a abertura da observação do card. */
function resumoHistorico(item: ItemRota): string {
  const tentativas = item.historicoTentativas || [];
  if (tentativas.length < 2) return '';
  const linhas = tentativas
    .map((t) => `${t.numero}ª tentativa${t.data ? ` (${formatarData(t.data)})` : ''}: ${t.status || 'sem relatório importado'}`)
    .join(' · ');
  return `Histórico de tentativas — ${linhas}`;
}

export function ModalEnviarQuarentena({ item, onFechar, onEnviado }: { item: ItemRota; onFechar: () => void; onEnviado: () => void }) {
  const OUTRO = 'Outro (especifique)';
  const [motivo, setMotivo] = useState('Mais de 2 tentativas de coleta');
  const [motivoLivre, setMotivoLivre] = useState('');
  const [observacao, setObservacao] = useState('');
  const [identificadoEm, setIdentificadoEm] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');

  const historico = resumoHistorico(item);

  const enviar = async () => {
    const motivoFinal = motivo === OUTRO ? motivoLivre.trim() : motivo;
    if (!motivoFinal) { setErro('Descreva o motivo.'); return; }
    if (!observacao.trim()) { setErro('Descreva a primeira observação.'); return; }
    setEnviando(true);
    try {
      const observacaoFinal = historico ? `${historico}\n\n${observacao}` : observacao;
      await Api.enviarQuarentenaDaRota({
        itemId: item.itemId, motivo: motivoFinal, observacao: observacaoFinal, clienteNome: item.cliente, endereco: item.endereco,
        identificadoEm: identificadoEm || undefined,
      });
      onEnviado();
    } catch (err: any) {
      setErro(err?.message || 'Erro ao enviar para a quarentena.');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-6">
      <div className="bg-surface rounded-2xl w-full max-w-md border border-border p-6">
        <h2 className="font-display text-lg font-bold mb-1">Enviar para Quarentena</h2>
        <p className="text-sm text-text-muted mb-4">{item.itemId} · {item.cliente}</p>

        {historico && (
          <div className="mb-4 px-3 py-2.5 rounded-lg bg-surface-alt text-[12.5px]">
            <p className="font-semibold mb-1">Histórico de tentativas</p>
            {item.historicoTentativas!.map((t) => (
              <p key={t.numero} className="text-text-muted">
                {t.numero}ª tentativa{t.data ? ` (${formatarData(t.data)})` : ''}:{' '}
                <strong className="text-text">{t.status || 'sem relatório importado'}</strong>
              </p>
            ))}
            <p className="text-[11px] text-text-faint mt-1">Isso vai entrar automaticamente na observação do card.</p>
          </div>
        )}

        <label className="block text-sm font-semibold mb-1.5">Motivo</label>
        <select value={motivo} onChange={(e) => setMotivo(e.target.value)}
          className="w-full h-11 px-3 mb-4 rounded-lg border border-border bg-surface text-sm">
          <option>Mais de 2 tentativas de coleta</option>
          <option>Endereço não localizado</option>
          <option>{OUTRO}</option>
        </select>
        {motivo === OUTRO && (
          <input value={motivoLivre} onChange={(e) => setMotivoLivre(e.target.value)} placeholder="Descreva o motivo"
            className="w-full h-11 px-3 mb-4 rounded-lg border border-border bg-surface text-sm" />
        )}

        <label className="block text-sm font-semibold mb-1.5">Primeira observação</label>
        <textarea value={observacao} onChange={(e) => setObservacao(e.target.value)} rows={3}
          className="w-full px-3 py-2 mb-4 rounded-lg border border-border bg-surface text-sm resize-none" />

        <label className="block text-sm font-semibold mb-1.5">Identificado em (opcional)</label>
        <DatePicker valor={identificadoEm} max={hoje()} onChange={setIdentificadoEm} opcional placeholder="Não informada" />
        <p className="text-[11.5px] text-text-muted mt-1.5 mb-4">
          Item retroativo? Preencha quando o problema foi identificado pra manter o histórico real de quanto tempo está parado.
        </p>

        {erro && <div className="mb-4 px-3 py-2 rounded-lg bg-danger-tint text-danger text-sm">{erro}</div>}

        <div className="flex justify-end gap-2.5">
          <button onClick={onFechar} className="h-10 px-4 rounded-lg border border-border text-sm font-semibold">Cancelar</button>
          <button onClick={enviar} disabled={enviando} className="h-10 px-4 rounded-lg bg-primary text-white text-sm font-bold disabled:opacity-60">
            {enviando ? 'Enviando...' : 'Enviar'}
          </button>
        </div>
      </div>
    </div>
  );
}
