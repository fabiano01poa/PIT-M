import { PackageSearch, ShieldAlert, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Api } from '../api';
import { ValidacaoEstoque } from '../types';

/**
 * Operação > Validação estoque: itens tirados da auditoria pra alguém conferir
 * a prateleira antes de decidir.
 *
 * Existe porque nem todo item duvidoso é caso de quarentena. O caso mais comum
 * é o item que reaparece na extração: em boa parte das vezes a peça já chegou e
 * só não foi baixada na origem. Mandar direto pra quarentena enche a fila do CX
 * de caso que não é problema; deixar seguir pra rota paga uma coleta de peça que
 * já está em casa. Aqui ele espera a conferência, fora de rota.
 *
 * Achou a peça, o caso morre aqui (item vira COLETADO). Não achou, aí sim abre
 * o card de Quarentena — mesma linguagem visual dos cards de lá.
 */

const COLUNAS = [
  { chave: 'PENDENTE', titulo: 'A conferir no estoque' },
  { chave: 'RESOLVIDO', titulo: 'Conferidos' },
] as const;

const ESTILO_STATUS: Record<string, { ponto: string; borda: string }> = {
  PENDENTE: { ponto: 'bg-warning', borda: 'border-warning/45 border-l-warning hover:border-warning' },
  ENCONTRADO: { ponto: 'bg-success', borda: 'border-success/45 border-l-success hover:border-success' },
  NAO_ENCONTRADO: { ponto: 'bg-danger', borda: 'border-danger/45 border-l-danger hover:border-danger' },
};

const SEVERIDADE_ESTILO: Record<string, string> = {
  OK: 'bg-success-tint text-success',
  ATENCAO: 'bg-warning-tint text-warning',
  PRIORIDADE: 'bg-danger-tint text-danger',
};
const SEVERIDADE_TEXTO: Record<string, string> = { OK: 'OK', ATENCAO: 'Atenção', PRIORIDADE: 'Prioridade' };

/** Timestamp gravado por agora() está em UTC — converte pro fuso local antes de virar dia. */
function diaMes(iso: string): string {
  return iso ? new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : '';
}

export function PainelValidacaoEstoque({ praca, sinalRecarregar, aoMudar }: {
  praca: 'SP' | 'MG'; sinalRecarregar: number; aoMudar: () => void;
}) {
  const [validacoes, setValidacoes] = useState<ValidacaoEstoque[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [mandandoQuarentena, setMandandoQuarentena] = useState<ValidacaoEstoque | null>(null);
  const [confirmando, setConfirmando] = useState<{ id: string; acao: 'ENCONTRADO' | 'CANCELAR' } | null>(null);
  const [salvando, setSalvando] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro('');
    try {
      const r: any = await Api.listarValidacoesEstoque(praca);
      setValidacoes(r.data);
    } catch (err: any) {
      setErro(err?.message || 'Não foi possível carregar as validações.');
    } finally {
      setCarregando(false);
    }
  }, [praca]);

  useEffect(() => { carregar(); }, [carregar, sinalRecarregar]);

  const depoisDeMudar = (mensagem: string) => {
    setAviso(mensagem);
    setConfirmando(null);
    carregar();
    aoMudar();
  };

  const confirmarEncontrada = async (v: ValidacaoEstoque) => {
    setSalvando(v.validacaoId);
    setErro('');
    try {
      await Api.confirmarPecaNoEstoque(v.validacaoId);
      depoisDeMudar(`${v.validacaoId} fechado — o item ${v.itemId || ''} foi marcado como coletado e sai da fila de rota.`);
    } catch (err: any) {
      setErro(err?.message || 'Não foi possível confirmar a peça no estoque.');
    } finally {
      setSalvando(null);
    }
  };

  const cancelar = async (v: ValidacaoEstoque) => {
    setSalvando(v.validacaoId);
    setErro('');
    try {
      const r: any = await Api.cancelarValidacaoEstoque(v.validacaoId);
      depoisDeMudar(r.voltouPraAuditoria
        ? `${v.validacaoId} cancelado — o item ${v.itemId} voltou pra auditoria.`
        : `${v.validacaoId} cancelado.`);
    } catch (err: any) {
      setErro(err?.message || 'Não foi possível cancelar a validação.');
    } finally {
      setSalvando(null);
    }
  };

  return (
    <div>
      <div className="flex items-center gap-3 mb-5">
        <div>
          <h2 className="font-display text-[17px] font-bold">Validação de estoque · {praca}</h2>
          <p className="text-[12.5px] text-text-muted">
            Itens tirados da auditoria pra conferir no físico. Enquanto estão aqui não entram em nenhuma rota.
          </p>
        </div>
      </div>

      {aviso && <div className="mb-4 px-4 py-2.5 rounded-lg bg-success-tint text-success text-sm font-medium">{aviso}</div>}
      {erro && <div className="mb-4 px-4 py-2.5 rounded-lg bg-danger-tint text-danger text-sm">{erro}</div>}

      {carregando ? (
        <p className="text-sm text-text-muted">Carregando...</p>
      ) : (
        <div className="grid grid-cols-2 gap-4 items-start">
          {COLUNAS.map((col) => {
            const daColuna = validacoes.filter((v) =>
              col.chave === 'PENDENTE' ? v.status === 'PENDENTE' : v.status !== 'PENDENTE');
            return (
              <div key={col.chave} className="flex flex-col gap-3">
                <div className="flex items-center gap-2 px-1">
                  <span className={`w-2 h-2 rounded-full ${col.chave === 'PENDENTE' ? 'bg-warning' : 'bg-success'}`} />
                  <span className="text-[12.5px] font-bold uppercase tracking-wide text-text-muted">{col.titulo}</span>
                  <span className="ml-auto text-xs font-bold text-text-faint">{daColuna.length}</span>
                </div>

                {!daColuna.length && (
                  <div className="px-3 py-6 rounded-2xl border border-dashed border-border text-center text-[12.5px] text-text-muted">
                    {col.chave === 'PENDENTE'
                      ? 'Nada esperando conferência nessa praça.'
                      : 'Nenhuma conferência fechada ainda.'}
                  </div>
                )}

                {daColuna.map((v) => (
                  <div key={v.validacaoId}
                    className={`p-4 rounded-2xl bg-surface border border-l-[3px] flex flex-col gap-2.5 transition-[color,border-color,box-shadow] hover:shadow-md ${ESTILO_STATUS[v.status]?.borda || 'border-border'}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[13.5px] font-bold truncate">{v.clienteNome || 'Sem cliente'}</div>
                        <div className="text-[11.5px] text-text-muted mt-0.5 truncate">{v.endereco || 'Sem endereço'}</div>
                      </div>
                      <div className="flex flex-col items-end gap-1 flex-shrink-0">
                        <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-full bg-primary-tint text-primary">{v.validacaoId}</span>
                        <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-full bg-surface-alt text-text-muted">
                          {v.itemId || 'sem ID'}
                        </span>
                      </div>
                    </div>

                    <div className="p-2.5 rounded-lg bg-surface-alt">
                      {v.peca && <div className="text-xs font-bold truncate">{v.peca}</div>}
                      <div className="text-[11.5px] text-text-muted mt-0.5 line-clamp-2">{v.observacao}</div>
                    </div>

                    {v.status === 'PENDENTE' ? (
                      <div className="flex flex-col gap-2">
                        <span className={`self-start text-[10.5px] font-bold px-2 py-0.5 rounded-full ${SEVERIDADE_ESTILO[v.severidade || 'OK']}`}>
                          Aberto em {diaMes(v.abertoEm)} · {v.diasNoStatusAtual} dia{v.diasNoStatusAtual === 1 ? '' : 's'} · {SEVERIDADE_TEXTO[v.severidade || 'OK']}
                        </span>

                        {confirmando?.id === v.validacaoId ? (
                          <div className="flex items-center gap-2 p-2.5 rounded-lg bg-surface-alt">
                            <span className="text-[11.5px] text-text-muted leading-snug">
                              {confirmando.acao === 'ENCONTRADO'
                                ? 'A peça está no estoque? O item é dado como coletado e não volta pra rota.'
                                : 'Cancelar a validação devolve o item pra auditoria.'}
                            </span>
                            <div className="ml-auto flex items-center gap-1.5 flex-shrink-0">
                              <button onClick={() => setConfirmando(null)}
                                className="h-8 px-2.5 rounded-lg border border-border text-[12px] font-semibold">Voltar</button>
                              <button
                                onClick={() => (confirmando.acao === 'ENCONTRADO' ? confirmarEncontrada(v) : cancelar(v))}
                                disabled={salvando === v.validacaoId}
                                className={`h-8 px-2.5 rounded-lg text-white text-[12px] font-bold disabled:opacity-60 ${
                                  confirmando.acao === 'ENCONTRADO' ? 'bg-success' : 'bg-danger'
                                }`}>
                                {salvando === v.validacaoId ? 'Salvando...' : 'Confirmar'}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-center gap-1.5">
                            <button onClick={() => setConfirmando({ id: v.validacaoId, acao: 'CANCELAR' })}
                              title="Cancelar validação e devolver o item pra auditoria"
                              className="h-8 w-8 flex items-center justify-center rounded-lg border border-border text-text-muted hover:text-danger">
                              <X className="w-3.5 h-3.5" />
                            </button>
                            <button onClick={() => { setAviso(''); setMandandoQuarentena(v); }}
                              className="flex items-center gap-1.5 h-8 px-3 rounded-lg border border-danger/50 text-danger text-[12.5px] font-bold hover:bg-danger-tint">
                              <ShieldAlert className="w-3.5 h-3.5" /> Não achei — quarentena
                            </button>
                            <button onClick={() => { setAviso(''); setConfirmando({ id: v.validacaoId, acao: 'ENCONTRADO' }); }}
                              className="ml-auto flex items-center gap-1.5 h-8 px-3 rounded-lg bg-success text-white text-[12.5px] font-bold">
                              <PackageSearch className="w-3.5 h-3.5" /> Achei no estoque
                            </button>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="flex flex-col gap-1.5">
                        <span className={`self-start text-[10.5px] font-bold px-2 py-0.5 rounded-full ${
                          v.status === 'ENCONTRADO' ? 'bg-success-tint text-success' : 'bg-danger-tint text-danger'
                        }`}>
                          {v.status === 'ENCONTRADO'
                            ? `Achada no estoque em ${diaMes(v.resolvidoEm)} · item dado como coletado`
                            : `Não achada em ${diaMes(v.resolvidoEm)} · quarentena ${v.quarentenaId}`}
                        </span>
                        {v.resultadoObservacao && (
                          <span className="text-[11.5px] text-text-muted line-clamp-2">{v.resultadoObservacao}</span>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      )}

      {mandandoQuarentena && (
        <ModalNaoEncontrada
          validacao={mandandoQuarentena}
          onFechar={() => setMandandoQuarentena(null)}
          onEnviado={(quarentenaId) => {
            setMandandoQuarentena(null);
            depoisDeMudar(`Card ${quarentenaId} aberto na Quarentena.`);
          }}
        />
      )}
    </div>
  );
}

/** Peça não achada na prateleira: vira card de Quarentena com motivo e observação. */
function ModalNaoEncontrada({ validacao, onFechar, onEnviado }: {
  validacao: ValidacaoEstoque; onFechar: () => void; onEnviado: (quarentenaId: string) => void;
}) {
  const OUTRO = 'Outro (especifique)';
  const [motivo, setMotivo] = useState('Peça não localizada no estoque físico');
  const [motivoLivre, setMotivoLivre] = useState('');
  const [observacao, setObservacao] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');

  const enviar = async () => {
    const motivoFinal = motivo === OUTRO ? motivoLivre.trim() : motivo;
    if (!motivoFinal) { setErro('Descreva o motivo.'); return; }
    if (!observacao.trim()) { setErro('Descreva o que foi conferido.'); return; }
    setEnviando(true);
    setErro('');
    try {
      const r: any = await Api.validacaoParaQuarentena(validacao.validacaoId, { motivo: motivoFinal, observacao });
      onEnviado(r.quarentenaId);
    } catch (err: any) {
      setErro(err?.message || 'Não foi possível abrir a quarentena.');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-6">
      <div className="bg-surface rounded-2xl w-full max-w-md border border-border p-6">
        <h2 className="font-display text-lg font-bold mb-1 flex items-center gap-2">
          <ShieldAlert className="w-[18px] h-[18px] text-danger" /> Peça não encontrada
        </h2>
        <p className="text-[12.5px] text-text-muted mb-4">
          {validacao.validacaoId}{validacao.itemId ? ` · item ${validacao.itemId}` : ''} · {validacao.clienteNome}
        </p>

        <label className="block text-sm font-semibold mb-1.5">Motivo</label>
        <select value={motivo} onChange={(e) => setMotivo(e.target.value)}
          className="w-full h-11 px-3 mb-4 rounded-lg border border-border bg-surface text-sm">
          <option>Peça não localizada no estoque físico</option>
          <option>Mais de 2 tentativas de coleta</option>
          <option>Item sem solicitação de devolução</option>
          <option>{OUTRO}</option>
        </select>
        {motivo === OUTRO && (
          <input value={motivoLivre} onChange={(e) => setMotivoLivre(e.target.value)} placeholder="Descreva o motivo"
            className="w-full h-11 px-3 mb-4 rounded-lg border border-border bg-surface text-sm" />
        )}

        <label className="block text-sm font-semibold mb-1.5">O que foi conferido</label>
        <textarea value={observacao} onChange={(e) => setObservacao(e.target.value)} rows={3}
          placeholder="Ex.: conferido no endereço de estoque e no recebimento, peça não está lá"
          className="w-full px-3 py-2 mb-4 rounded-lg border border-border bg-surface text-sm resize-none" />

        {erro && <div className="mb-4 px-3 py-2 rounded-lg bg-danger-tint text-danger text-sm">{erro}</div>}

        <div className="flex justify-end gap-2.5">
          <button onClick={onFechar} className="h-10 px-4 rounded-lg border border-border text-sm font-semibold">Cancelar</button>
          <button onClick={enviar} disabled={enviando} className="h-10 px-4 rounded-lg bg-danger text-white text-sm font-bold disabled:opacity-60">
            {enviando ? 'Enviando...' : 'Enviar pra quarentena'}
          </button>
        </div>
      </div>
    </div>
  );
}
