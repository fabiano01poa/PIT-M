import { Plus, RotateCcw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Api } from '../api';
import { Generico, OrigemGenerico, StatusEnvioGenerico } from '../types';
import { Header } from './Header';
import { ModalGenerico } from './ModalGenerico';

/**
 * Setor "Genéricos" da Quarentena: lista todo lançamento de `estoque_generico`
 * — item que não volta pro cliente nem pro fluxo normal (card de Quarentena em
 * Time-out, recebimento da Logística/Mecanilog, ou avulso aberto direto
 * aqui). Cada linha tenta ir pra planilha de estoque EXTERNA sozinha ao ser
 * criada; "Reenviar" cobre quando isso falhou ou ainda não rodou.
 */

const ORIGEM_ROTULO: Record<OrigemGenerico, string> = {
  QUARENTENA: 'Quarentena', LOGISTICA: 'Logística', AVULSO: 'Avulso',
};

const ESTILO_ENVIO: Record<StatusEnvioGenerico, { classe: string; rotulo: string }> = {
  PENDENTE: { classe: 'bg-warning-tint text-warning', rotulo: 'Pendente' },
  ENVIADO: { classe: 'bg-success-tint text-success', rotulo: 'Enviado' },
  ERRO: { classe: 'bg-danger-tint text-danger', rotulo: 'Erro' },
};

// `criadoEm` é gravado por agora() em UTC — mesmo cuidado de
// formatarTimestamp em PainelMecanilog.tsx (cópia local de propósito).
function formatarTimestamp(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('pt-BR');
}

export function TabGenericos() {
  const [itens, setItens] = useState<Generico[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  // Alerta informativo (não erro) — ex: lançamento criado, mas o envio pra
  // planilha externa falhou (registro local existe; "Reenviar" cobre o resto).
  const [alerta, setAlerta] = useState('');
  const [abrindoAvulso, setAbrindoAvulso] = useState(false);
  const [reenviandoId, setReenviandoId] = useState('');

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro('');
    try {
      const r: any = await Api.listarGenericos();
      setItens(r.data || []);
    } catch (err: any) {
      setErro(err?.message || 'Não foi possível carregar os lançamentos.');
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => { carregar(); }, [carregar]);

  const reenviar = async (genericoId: string) => {
    setReenviandoId(genericoId);
    setErro(''); setAviso(''); setAlerta('');
    try {
      const r: any = await Api.reenviarGenerico(genericoId);
      if (r.ok) setAviso(`${genericoId} enviado com sucesso (ID STOCK ${r.idStock}).`);
      else setAlerta(`${genericoId} continua sem conseguir enviar: ${r.erro}`);
      await carregar();
    } catch (err: any) {
      setErro(err?.message || 'Não foi possível reenviar.');
    } finally {
      setReenviandoId('');
    }
  };

  return (
    <div className="flex-1 flex flex-col h-screen overflow-hidden">
      <Header titulo="Genéricos" subtitulo="Itens que não voltam pro cliente — lançamento no estoque genérico e envio pra planilha de estoque externa" />
      <div className="flex-1 overflow-auto p-8 custom-scrollbar">
        <div className="flex items-center justify-end mb-5">
          <button onClick={() => setAbrindoAvulso(true)}
            className="flex items-center gap-2 h-10 px-4 rounded-[10px] bg-primary text-white text-[13.5px] font-bold hover:opacity-90 transition-opacity">
            <Plus className="w-[15px] h-[15px]" /> Abrir genérico avulso
          </button>
        </div>

        {aviso && <div className="mb-4 px-4 py-2.5 rounded-lg bg-success-tint text-success text-sm font-medium">{aviso}</div>}
        {alerta && <div className="mb-4 px-4 py-2.5 rounded-lg bg-warning-tint text-warning text-sm font-medium">{alerta}</div>}
        {erro && <div role="alert" className="mb-4 px-4 py-2.5 rounded-lg bg-danger-tint text-danger text-sm">{erro}</div>}

        {carregando ? (
          <p className="text-sm text-text-muted">Carregando...</p>
        ) : !itens.length ? (
          <p className="text-sm text-text-muted">Nenhum lançamento ainda. Clique em "Abrir genérico avulso" pra começar.</p>
        ) : (
          <div className="rounded-2xl border border-border overflow-hidden overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="bg-surface-alt">
                  {['Criado em', 'Origem', 'Cliente', 'Descrição', 'ID Stock', 'Envio', 'Lançado por', ''].map((h) => (
                    <th key={h} className="text-left px-4 py-2.5 text-[11px] font-bold uppercase text-text-faint whitespace-nowrap">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {itens.map((item) => {
                  const estilo = ESTILO_ENVIO[item.statusEnvio] || ESTILO_ENVIO.PENDENTE;
                  const podeReenviar = item.statusEnvio === 'PENDENTE' || item.statusEnvio === 'ERRO';
                  return (
                    <tr key={item.genericoId} className="border-t border-border align-top">
                      <td className="px-4 py-2.5 text-[13px] text-text-muted whitespace-nowrap">{formatarTimestamp(item.criadoEm)}</td>
                      <td className="px-4 py-2.5 text-[13px]">
                        <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-full bg-surface-alt text-text-muted whitespace-nowrap">
                          {ORIGEM_ROTULO[item.origem] || item.origem}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-[13px] font-semibold max-w-[180px] truncate" title={item.cliente}>{item.cliente || '—'}</td>
                      <td className="px-4 py-2.5 text-[13px] max-w-[220px] truncate" title={item.descricao}>{item.descricao || '—'}</td>
                      <td className="px-4 py-2.5 text-[13px] font-mono">{item.idStock || '—'}</td>
                      <td className="px-4 py-2.5 text-[13px]">
                        <span className={`text-[10.5px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap ${estilo.classe}`}>
                          {estilo.rotulo}
                        </span>
                        {item.statusEnvio === 'ERRO' && item.erroEnvio && (
                          <div className="text-[11px] text-danger mt-1 max-w-[220px]" title={item.erroEnvio}>{item.erroEnvio}</div>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-[13px] text-text-muted whitespace-nowrap">{item.criadoPorNome || item.criadoPor || '—'}</td>
                      <td className="px-4 py-2.5 text-[13px] text-right">
                        {podeReenviar && (
                          <button onClick={() => reenviar(item.genericoId)} disabled={reenviandoId === item.genericoId}
                            className="flex items-center gap-1.5 h-8 px-3 rounded-lg border border-border text-[12px] font-semibold hover:bg-surface-alt transition-colors disabled:opacity-60 ml-auto">
                            <RotateCcw className="w-3 h-3" /> {reenviandoId === item.genericoId ? 'Reenviando...' : 'Reenviar'}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {abrindoAvulso && (
          <ModalGenerico origem="AVULSO" salvar={Api.criarGenericoAvulso}
            onFechar={() => setAbrindoAvulso(false)}
            onCriado={(resultado) => {
              setAbrindoAvulso(false);
              setAviso(''); setAlerta('');
              if (resultado.envio.ok) {
                setAviso(`Lançamento ${resultado.genericoId} criado e enviado pra planilha de estoque externa (ID STOCK ${resultado.envio.idStock}).`);
              } else {
                setAlerta(resultado.aviso
                  || `Lançamento ${resultado.genericoId} criado, mas o envio pra planilha de estoque externa falhou: ${resultado.envio.erro} — use "Reenviar" na tela Genéricos.`);
              }
              carregar();
            }} />
        )}
      </div>
    </div>
  );
}
