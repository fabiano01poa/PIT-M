import { Check, Pencil, Plus, ShieldAlert, Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Api } from '../api';
import { useAuth } from '../auth/AuthContext';
import { Fornecedor, PermissaoDisponivel, Tarifa, Usuario } from '../types';
import { DatePicker } from './DatePicker';
import { Header } from './Header';

export function TabCadastros() {
  const { sessao, permissoes } = useAuth();
  const podeUsuarios = permissoes.includes('usuarios');
  const [usuarios, setUsuarios] = useState<Usuario[]>([]);
  const [solicitacoes, setSolicitacoes] = useState<any[]>([]);
  const [tarifas, setTarifas] = useState<Tarifa[]>([]);
  const [fornecedores, setFornecedores] = useState<Fornecedor[]>([]);
  const [criando, setCriando] = useState(false);
  const [prefill, setPrefill] = useState<{ nome: string; email: string; perfil: string; solicitacaoId: string } | null>(null);
  const [editando, setEditando] = useState<Usuario | null>(null);
  const [excluindo, setExcluindo] = useState<Usuario | null>(null);
  const [criandoFornecedor, setCriandoFornecedor] = useState(false);
  const [editandoFornecedor, setEditandoFornecedor] = useState<Fornecedor | null>(null);
  const [criandoTarifa, setCriandoTarifa] = useState(false);
  const [editandoTarifa, setEditandoTarifa] = useState<Tarifa | null>(null);

  const carregar = () => {
    if (podeUsuarios) {
      Api.usuarios().then((r: any) => setUsuarios(r.data)).catch(() => {});
      Api.solicitacoesAcesso().then((r: any) => setSolicitacoes(r.data)).catch(() => {});
    }
    Api.tarifas().then((r: any) => setTarifas(r.data)).catch(() => {});
    Api.fornecedores().then((r: any) => setFornecedores(r.data)).catch(() => {});
  };
  useEffect(carregar, [podeUsuarios]);

  const solicitacoesPendentes = solicitacoes.filter((s) => s.status === 'PENDENTE');

  const aprovar = (s: any) => {
    setPrefill({ nome: s.nome, email: s.email, perfil: s.perfil_sugerido || 'OPERACAO', solicitacaoId: s.solicitacao_id });
    setCriando(true);
  };

  const recusar = async (s: any) => {
    await Api.decidirSolicitacaoAcesso(s.solicitacao_id, 'RECUSADA');
    carregar();
  };

  return (
    <div className="flex-1 flex flex-col h-screen overflow-hidden">
      <Header titulo="Cadastros & usuários" subtitulo="Tarifas, fornecedores e acesso ao sistema" />
      <div className="flex-1 overflow-auto p-8 custom-scrollbar flex flex-col gap-6">
        {podeUsuarios && solicitacoesPendentes.length > 0 && (
          <Secao titulo={`Solicitações de acesso (${solicitacoesPendentes.length})`}>
            <Tabela colunas={['Nome', 'E-mail', 'Área pedida', 'Justificativa', '']}>
              {solicitacoesPendentes.map((s) => (
                <tr key={s.solicitacao_id} className="border-t border-border">
                  <td className="px-4 py-2.5 text-[13px]">{s.nome}</td>
                  <td className="px-4 py-2.5 text-[13px] text-text-muted">{s.email}</td>
                  <td className="px-4 py-2.5 text-[13px]">{s.perfil_sugerido}</td>
                  <td className="px-4 py-2.5 text-[13px] text-text-muted max-w-[220px] truncate">{s.justificativa || '—'}</td>
                  <td className="px-4 py-2.5">
                    <div className="flex items-center justify-end gap-1.5">
                      <button onClick={() => recusar(s)} title="Recusar" className="w-8 h-8 rounded-lg border border-border flex items-center justify-center hover:bg-danger-tint hover:text-danger">
                        <X className="w-3.5 h-3.5" />
                      </button>
                      <button onClick={() => aprovar(s)} title="Aprovar e criar usuário" className="w-8 h-8 rounded-lg bg-primary text-white flex items-center justify-center">
                        <Check className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </Tabela>
          </Secao>
        )}

        {podeUsuarios && (
          <Secao titulo="Usuários" acao={
            <button onClick={() => { setPrefill(null); setCriando(true); }} className="flex items-center gap-1.5 text-[13px] font-semibold text-primary">
              <Plus className="w-3.5 h-3.5" /> Novo usuário
            </button>
          }>
            <Tabela colunas={['Nome', 'E-mail', 'Perfil', 'Ativo', '']}>
              {usuarios.map((u) => (
                <tr key={u.id} className="border-t border-border">
                  <td className="px-4 py-2.5 text-[13px]">{u.nome}</td>
                  <td className="px-4 py-2.5 text-[13px] text-text-muted">{u.email}</td>
                  <td className="px-4 py-2.5 text-[13px]">{u.perfil}</td>
                  <td className="px-4 py-2.5 text-[13px]">{u.ativo ? 'Sim' : 'Não'}</td>
                  <td className="px-4 py-2.5">
                    <div className="flex items-center justify-end gap-1.5">
                      <button onClick={() => setEditando(u)} title="Editar permissões" className="w-8 h-8 rounded-lg border border-border flex items-center justify-center hover:bg-surface-alt">
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      {u.id !== sessao?.usuario_id && (
                        <button onClick={() => setExcluindo(u)} title="Excluir usuário" className="w-8 h-8 rounded-lg border border-border flex items-center justify-center text-text-faint hover:text-danger hover:bg-danger-tint">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </Tabela>
          </Secao>
        )}

        <Secao titulo="Tarifas por vigência" acao={
          <button onClick={() => setCriandoTarifa(true)} className="flex items-center gap-1.5 text-[13px] font-semibold text-primary">
            <Plus className="w-3.5 h-3.5" /> Nova tarifa
          </button>
        }>
          <Tabela colunas={['Modal', 'Provedor', 'Praça', 'Valor', 'Vigência início', 'Vigência fim', '']}>
            {tarifas.map((t) => (
              <tr key={t.tarifa_id} className="border-t border-border">
                <td className="px-4 py-2.5 text-[13px]">{t.modal}</td>
                <td className="px-4 py-2.5 text-[13px]">{t.provedor}</td>
                <td className="px-4 py-2.5 text-[13px]">{t.praca}</td>
                <td className="px-4 py-2.5 text-[13px] font-semibold">R$ {Number(t.valor).toFixed(2)}</td>
                <td className="px-4 py-2.5 text-[13px] text-text-muted">{t.vigencia_inicio}</td>
                <td className="px-4 py-2.5 text-[13px] text-text-muted">{t.vigencia_fim || 'vigente'}</td>
                <td className="px-4 py-2.5">
                  <div className="flex items-center justify-end">
                    <button onClick={() => setEditandoTarifa(t)} title="Editar tarifa" className="w-8 h-8 rounded-lg border border-border flex items-center justify-center hover:bg-surface-alt">
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </Tabela>
        </Secao>

        <Secao titulo="Fornecedores" acao={
          <button onClick={() => setCriandoFornecedor(true)} className="flex items-center gap-1.5 text-[13px] font-semibold text-primary">
            <Plus className="w-3.5 h-3.5" /> Novo fornecedor
          </button>
        }>
          <Tabela colunas={['Nome', 'Endereço', 'Cidade/UF', 'Ativo', '']}>
            {fornecedores.map((f) => (
              <tr key={f.fornecedor_id} className="border-t border-border">
                <td className="px-4 py-2.5 text-[13px]">{f.nome}</td>
                <td className="px-4 py-2.5 text-[13px] text-text-muted">{f.endereco || '—'}</td>
                <td className="px-4 py-2.5 text-[13px] text-text-muted">{[f.cidade, f.uf].filter(Boolean).join('/') || '—'}</td>
                <td className="px-4 py-2.5 text-[13px]">{String(f.ativo).toUpperCase() !== 'NAO' ? 'Sim' : 'Não'}</td>
                <td className="px-4 py-2.5">
                  <div className="flex items-center justify-end">
                    <button onClick={() => setEditandoFornecedor(f)} title="Editar fornecedor" className="w-8 h-8 rounded-lg border border-border flex items-center justify-center hover:bg-surface-alt">
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </Tabela>
        </Secao>
      </div>

      {criando && (
        <ModalNovoUsuario
          prefill={prefill}
          onFechar={() => { setCriando(false); setPrefill(null); }}
          onCriado={async () => {
            if (prefill?.solicitacaoId) await Api.decidirSolicitacaoAcesso(prefill.solicitacaoId, 'APROVADA').catch(() => {});
            setCriando(false);
            setPrefill(null);
            carregar();
          }}
        />
      )}

      {editando && (
        <ModalEditarPermissoes
          usuario={editando}
          onFechar={() => setEditando(null)}
          onSalvo={() => {
            setEditando(null);
            carregar();
          }}
        />
      )}

      {excluindo && (
        <ModalExcluirUsuario
          usuario={excluindo}
          onFechar={() => setExcluindo(null)}
          onExcluido={() => {
            setExcluindo(null);
            carregar();
          }}
        />
      )}

      {(criandoFornecedor || editandoFornecedor) && (
        <ModalFornecedor
          fornecedor={editandoFornecedor || undefined}
          onFechar={() => { setCriandoFornecedor(false); setEditandoFornecedor(null); }}
          onSalvo={() => {
            setCriandoFornecedor(false);
            setEditandoFornecedor(null);
            carregar();
          }}
        />
      )}

      {(criandoTarifa || editandoTarifa) && (
        <ModalTarifa
          tarifa={editandoTarifa || undefined}
          tarifas={tarifas}
          onFechar={() => { setCriandoTarifa(false); setEditandoTarifa(null); }}
          onSalvo={() => {
            setCriandoTarifa(false);
            setEditandoTarifa(null);
            carregar();
          }}
        />
      )}
    </div>
  );
}

function Secao({ titulo, acao, children }: { titulo: string; acao?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <h2 className="font-display text-base font-bold">{titulo}</h2>
        {acao}
      </div>
      <div className="rounded-2xl border border-border bg-surface overflow-hidden">{children}</div>
    </div>
  );
}

function Tabela({ colunas, children }: { colunas: string[]; children: React.ReactNode }) {
  return (
    <table className="w-full">
      <thead>
        <tr className="bg-surface-alt">
          {colunas.map((c) => (
            <th key={c} className="text-left px-4 py-2.5 text-[11px] font-bold uppercase tracking-wide text-text-faint">{c}</th>
          ))}
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  );
}

function ModalNovoUsuario({ onFechar, onCriado, prefill }: {
  onFechar: () => void; onCriado: () => void;
  prefill: { nome: string; email: string; perfil: string; solicitacaoId: string } | null;
}) {
  const [nome, setNome] = useState(prefill?.nome || '');
  const [email, setEmail] = useState(prefill?.email || '');
  const [perfil, setPerfil] = useState(prefill?.perfil || 'OPERACAO');
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');

  const criar = async () => {
    if (!nome.trim() || !email.trim()) { setErro('Nome e e-mail são obrigatórios.'); return; }
    setEnviando(true);
    try {
      await Api.salvarUsuario({ nome, email, perfil });
      onCriado();
    } catch (err: any) { setErro(err?.message); }
    finally { setEnviando(false); }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-6">
      <div className="bg-surface rounded-2xl w-full max-w-md border border-border p-6">
        <h2 className="font-display text-lg font-bold mb-4">{prefill ? 'Aprovar e criar usuário' : 'Novo usuário'}</h2>

        <label className="block text-sm font-semibold mb-1.5">Nome</label>
        <input value={nome} onChange={(e) => setNome(e.target.value)} className="w-full h-11 px-3 mb-4 rounded-lg border border-border bg-surface text-sm" />

        <label className="block text-sm font-semibold mb-1.5">E-mail</label>
        <input value={email} onChange={(e) => setEmail(e.target.value)} className="w-full h-11 px-3 mb-4 rounded-lg border border-border bg-surface text-sm" />

        <label className="block text-sm font-semibold mb-1.5">Perfil</label>
        <select value={perfil} onChange={(e) => setPerfil(e.target.value)} className="w-full h-11 px-3 mb-4 rounded-lg border border-border bg-surface text-sm">
          <option value="ADMIN">Administrador</option>
          <option value="CX">CX</option>
          <option value="OPERACAO">Operação</option>
          <option value="LEITURA">Leitura</option>
          <option value="ESTOQUE">Estoque</option>
          <option value="LOGISTICA">Logística</option>
        </select>

        {erro && <div className="mb-4 px-3 py-2 rounded-lg bg-danger-tint text-danger text-sm">{erro}</div>}

        <div className="flex justify-end gap-2.5">
          <button onClick={onFechar} className="h-10 px-4 rounded-lg border border-border text-sm font-semibold">Cancelar</button>
          <button onClick={criar} disabled={enviando} className="h-10 px-4 rounded-lg bg-primary text-white text-sm font-bold disabled:opacity-60">
            {enviando ? 'Criando...' : 'Criar (senha inicial: Mudar@123)'}
          </button>
        </div>
      </div>
    </div>
  );
}

const ROTULO_PERFIL: Record<string, string> = {
  ADMIN: 'Administrador', CX: 'CX', OPERACAO: 'Operação', LEITURA: 'Leitura', ESTOQUE: 'Estoque', LOGISTICA: 'Logística',
};

function ModalEditarPermissoes({ usuario, onFechar, onSalvo }: {
  usuario: Usuario; onFechar: () => void; onSalvo: () => void;
}) {
  const perfilAtual = String(usuario.perfil).toUpperCase();
  const [perfil, setPerfil] = useState(perfilAtual);
  const [disponiveis, setDisponiveis] = useState<PermissaoDisponivel[]>([]);
  const [porPerfil, setPorPerfil] = useState<Record<string, string[]>>({});
  const [marcadas, setMarcadas] = useState<string[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');

  useEffect(() => {
    Api.permissoes()
      .then((r) => {
        const { disponiveis: lista, porPerfil: mapa } = r.data;
        setDisponiveis(lista);
        setPorPerfil(mapa);
        // Filtra chave legada/inválida (ex. editada à mão na planilha) que não
        // existe mais no catálogo — senão ela entra marcada mas sem checkbox
        // pra desmarcar, e o backend rejeita ao salvar sem dar jeito de corrigir.
        const base = usuario.permissoesCustomizadas !== null
          ? usuario.permissoesCustomizadas
          : (mapa[perfilAtual] || []);
        setMarcadas(base.filter((c) => lista.some((p) => p.chave === c)));
      })
      .catch((err: any) => setErro(err?.message || 'Não foi possível carregar as permissões.'))
      .finally(() => setCarregando(false));
  }, [usuario, perfilAtual]);

  const trocarPerfil = (novoPerfil: string) => {
    setPerfil(novoPerfil as Usuario['perfil']);
    setMarcadas(porPerfil[novoPerfil] || []);
  };

  const alternar = (chave: string) => {
    setMarcadas((atual) => (atual.includes(chave) ? atual.filter((c) => c !== chave) : [...atual, chave]));
  };

  const salvar = async () => {
    if (marcadas.length === 0) { setErro('Marque ao menos uma permissão.'); return; }
    setErro('');
    setEnviando(true);
    try {
      await Api.salvarUsuario({ id: usuario.id, perfil, permissoesCustomizadas: marcadas });
      onSalvo();
    } catch (err: any) { setErro(err?.message || 'Não foi possível salvar.'); }
    finally { setEnviando(false); }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-6">
      <div className="bg-surface rounded-2xl w-full max-w-md border border-border p-6 max-h-[90vh] overflow-auto custom-scrollbar">
        <h2 className="font-display text-lg font-bold mb-1">Editar permissões</h2>
        <p className="text-[13px] text-text-muted mb-4">{usuario.nome} · {usuario.email}</p>

        <label className="block text-sm font-semibold mb-1.5">Perfil</label>
        <select value={perfil} onChange={(e) => trocarPerfil(e.target.value)} disabled={carregando}
          className="w-full h-11 px-3 mb-4 rounded-lg border border-border bg-surface text-sm disabled:opacity-60">
          {(Object.keys(porPerfil).length ? Object.keys(porPerfil) : [perfil]).map((p) => (
            <option key={p} value={p}>{ROTULO_PERFIL[p] || p}</option>
          ))}
        </select>

        <label className="block text-sm font-semibold mb-1.5">Telas liberadas</label>
        {carregando ? (
          <div className="text-[13px] text-text-muted mb-4">Carregando...</div>
        ) : (
          <div className="mb-4 rounded-lg border border-border divide-y divide-border">
            {disponiveis.map((p) => (
              <label key={p.chave} className="flex items-center gap-2.5 px-3 py-2.5 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={marcadas.includes(p.chave)}
                  onChange={() => alternar(p.chave)}
                  className="w-4 h-4 accent-primary"
                />
                <span className="flex-1">{p.rotulo}</span>
                {p.sensivel && (
                  <span title="Permissão sensível: libera ação administrativa" className="flex items-center gap-1 text-[10.5px] font-bold px-1.5 py-0.5 rounded-full bg-warning-tint text-warning">
                    <ShieldAlert className="w-3 h-3" /> sensível
                  </span>
                )}
              </label>
            ))}
          </div>
        )}

        {erro && <div className="mb-4 px-3 py-2 rounded-lg bg-danger-tint text-danger text-sm">{erro}</div>}

        <div className="flex justify-end gap-2.5">
          <button onClick={onFechar} className="h-10 px-4 rounded-lg border border-border text-sm font-semibold">Cancelar</button>
          <button onClick={salvar} disabled={enviando || carregando} className="h-10 px-4 rounded-lg bg-primary text-white text-sm font-bold disabled:opacity-60">
            {enviando ? 'Salvando...' : 'Salvar'}
          </button>
        </div>
      </div>
    </div>
  );
}

function ModalExcluirUsuario({ usuario, onFechar, onExcluido }: {
  usuario: Usuario; onFechar: () => void; onExcluido: () => void;
}) {
  const [excluindo, setExcluindo] = useState(false);
  const [erro, setErro] = useState('');

  const excluir = async () => {
    setExcluindo(true);
    setErro('');
    try {
      await Api.excluirUsuario(usuario.id);
      onExcluido();
    } catch (err: any) { setErro(err?.message || 'Não foi possível excluir o usuário.'); }
    finally { setExcluindo(false); }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-6">
      <div className="bg-surface rounded-2xl w-full max-w-md border border-border p-6">
        <h2 className="font-display text-lg font-bold mb-1 flex items-center gap-2">
          <Trash2 className="w-[18px] h-[18px] text-danger" />
          Excluir usuário
        </h2>
        <p className="text-[13px] text-text-muted mb-4">{usuario.nome} · {usuario.email}</p>
        <p className="text-sm text-text-muted mb-4">
          Essa ação remove o usuário e o acesso ao sistema permanentemente — não tem como desfazer.
        </p>

        {erro && <div className="mb-4 px-3 py-2 rounded-lg bg-danger-tint text-danger text-sm">{erro}</div>}

        <div className="flex justify-end gap-2.5">
          <button onClick={onFechar} disabled={excluindo}
            className="h-10 px-4 rounded-lg border border-border text-sm font-semibold disabled:opacity-60">
            Cancelar
          </button>
          <button onClick={excluir} disabled={excluindo}
            className="h-10 px-4 rounded-lg bg-danger text-white text-sm font-bold disabled:opacity-60">
            {excluindo ? 'Excluindo...' : 'Excluir usuário'}
          </button>
        </div>
      </div>
    </div>
  );
}

function ModalFornecedor({ fornecedor, onFechar, onSalvo }: {
  fornecedor?: Fornecedor; onFechar: () => void; onSalvo: () => void;
}) {
  const [nome, setNome] = useState(fornecedor?.nome || '');
  const [endereco, setEndereco] = useState(fornecedor?.endereco || '');
  const [numero, setNumero] = useState(fornecedor?.numero || '');
  const [bairro, setBairro] = useState(fornecedor?.bairro || '');
  const [cidade, setCidade] = useState(fornecedor?.cidade || '');
  const [uf, setUf] = useState(fornecedor?.uf || '');
  const [cep, setCep] = useState(fornecedor?.cep || '');
  const [ativo, setAtivo] = useState(fornecedor ? String(fornecedor.ativo).toUpperCase() !== 'NAO' : true);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');

  const salvar = async () => {
    if (!nome.trim()) { setErro('Nome é obrigatório.'); return; }
    setErro('');
    setEnviando(true);
    try {
      await Api.salvarFornecedor({
        id: fornecedor?.fornecedor_id,
        nome, endereco, numero, bairro, cidade, uf, cep,
        ...(fornecedor ? { ativo } : {}),
      });
      onSalvo();
    } catch (err: any) { setErro(err?.message || 'Não foi possível salvar.'); }
    finally { setEnviando(false); }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-6">
      <div className="bg-surface rounded-2xl w-full max-w-md border border-border p-6 max-h-[90vh] overflow-auto custom-scrollbar">
        <h2 className="font-display text-lg font-bold mb-4">{fornecedor ? 'Editar fornecedor' : 'Novo fornecedor'}</h2>

        <label className="block text-sm font-semibold mb-1.5">Nome</label>
        <input value={nome} onChange={(e) => setNome(e.target.value)} className="w-full h-11 px-3 mb-4 rounded-lg border border-border bg-surface text-sm" />

        <label className="block text-sm font-semibold mb-1.5">Endereço</label>
        <input value={endereco} onChange={(e) => setEndereco(e.target.value)} className="w-full h-11 px-3 mb-4 rounded-lg border border-border bg-surface text-sm" />

        <div className="grid grid-cols-2 gap-3 mb-4">
          <div>
            <label className="block text-sm font-semibold mb-1.5">Número</label>
            <input value={numero} onChange={(e) => setNumero(e.target.value)} className="w-full h-11 px-3 rounded-lg border border-border bg-surface text-sm" />
          </div>
          <div>
            <label className="block text-sm font-semibold mb-1.5">Bairro</label>
            <input value={bairro} onChange={(e) => setBairro(e.target.value)} className="w-full h-11 px-3 rounded-lg border border-border bg-surface text-sm" />
          </div>
        </div>

        <div className="grid grid-cols-[1fr_72px_120px] gap-3 mb-4">
          <div>
            <label className="block text-sm font-semibold mb-1.5">Cidade</label>
            <input value={cidade} onChange={(e) => setCidade(e.target.value)} className="w-full h-11 px-3 rounded-lg border border-border bg-surface text-sm" />
          </div>
          <div>
            <label className="block text-sm font-semibold mb-1.5">UF</label>
            <input value={uf} onChange={(e) => setUf(e.target.value.toUpperCase())} maxLength={2} className="w-full h-11 px-3 rounded-lg border border-border bg-surface text-sm" />
          </div>
          <div>
            <label className="block text-sm font-semibold mb-1.5">CEP</label>
            <input value={cep} onChange={(e) => setCep(e.target.value)} className="w-full h-11 px-3 rounded-lg border border-border bg-surface text-sm" />
          </div>
        </div>

        {fornecedor && (
          <label className="flex items-center gap-2.5 mb-4 cursor-pointer">
            <input type="checkbox" checked={ativo} onChange={(e) => setAtivo(e.target.checked)} className="w-4 h-4 accent-primary" />
            <span className="text-sm font-semibold">Ativo</span>
          </label>
        )}

        {erro && <div className="mb-4 px-3 py-2 rounded-lg bg-danger-tint text-danger text-sm">{erro}</div>}

        <div className="flex justify-end gap-2.5">
          <button onClick={onFechar} className="h-10 px-4 rounded-lg border border-border text-sm font-semibold">Cancelar</button>
          <button onClick={salvar} disabled={enviando} className="h-10 px-4 rounded-lg bg-primary text-white text-sm font-bold disabled:opacity-60">
            {enviando ? 'Salvando...' : 'Salvar'}
          </button>
        </div>
      </div>
    </div>
  );
}

function ModalTarifa({ tarifa, tarifas, onFechar, onSalvo }: {
  tarifa?: Tarifa; tarifas: Tarifa[]; onFechar: () => void; onSalvo: () => void;
}) {
  const [modal, setModal] = useState(tarifa?.modal || '');
  const [provedor, setProvedor] = useState(tarifa?.provedor || '');
  const [praca, setPraca] = useState(tarifa?.praca || '');
  const [valor, setValor] = useState(tarifa ? String(tarifa.valor) : '');
  const [vigenciaInicio, setVigenciaInicio] = useState(tarifa?.vigencia_inicio || '');
  const [vigenciaFim, setVigenciaFim] = useState(tarifa?.vigencia_fim || '');
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');

  // Sugestão de autocomplete a partir dos valores já cadastrados — os campos
  // continuam texto livre pra permitir modal/provedor/praça novos.
  const modais = Array.from(new Set(tarifas.map((t) => t.modal).filter(Boolean)));
  const provedores = Array.from(new Set(tarifas.map((t) => t.provedor).filter(Boolean)));
  const pracas = Array.from(new Set(tarifas.map((t) => t.praca).filter(Boolean)));

  const salvar = async () => {
    if (!modal.trim() || !provedor.trim() || !praca.trim()) { setErro('Modal, provedor e praça são obrigatórios.'); return; }
    const valorNum = Number(String(valor).replace(',', '.'));
    if (!valor || !(valorNum > 0)) { setErro('Informe um valor maior que zero.'); return; }
    if (!vigenciaInicio) { setErro('Informe a vigência início.'); return; }
    setErro('');
    setEnviando(true);
    try {
      await Api.salvarTarifa({
        id: tarifa?.tarifa_id,
        modal, provedor, praca, valor: valorNum, vigenciaInicio, vigenciaFim,
      });
      onSalvo();
    } catch (err: any) { setErro(err?.message || 'Não foi possível salvar.'); }
    finally { setEnviando(false); }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-6">
      <div className="bg-surface rounded-2xl w-full max-w-md border border-border p-6 max-h-[90vh] overflow-auto custom-scrollbar">
        <h2 className="font-display text-lg font-bold mb-4">{tarifa ? 'Editar tarifa' : 'Nova tarifa'}</h2>

        <label className="block text-sm font-semibold mb-1.5">Modal</label>
        <input value={modal} onChange={(e) => setModal(e.target.value)} list="pitm-modais-sugeridos"
          placeholder="Ex.: CARRO, MOTO" className="w-full h-11 px-3 mb-4 rounded-lg border border-border bg-surface text-sm" />
        <datalist id="pitm-modais-sugeridos">
          {modais.map((m) => <option key={m} value={m} />)}
        </datalist>

        <label className="block text-sm font-semibold mb-1.5">Provedor</label>
        <input value={provedor} onChange={(e) => setProvedor(e.target.value)} list="pitm-provedores-sugeridos"
          placeholder="Nome do transportador" className="w-full h-11 px-3 mb-4 rounded-lg border border-border bg-surface text-sm" />
        <datalist id="pitm-provedores-sugeridos">
          {provedores.map((p) => <option key={p} value={p} />)}
        </datalist>

        <label className="block text-sm font-semibold mb-1.5">Praça</label>
        <input value={praca} onChange={(e) => setPraca(e.target.value)} list="pitm-pracas-sugeridas"
          className="w-full h-11 px-3 mb-4 rounded-lg border border-border bg-surface text-sm" />
        <datalist id="pitm-pracas-sugeridas">
          {pracas.map((p) => <option key={p} value={p} />)}
        </datalist>

        <label className="block text-sm font-semibold mb-1.5">Valor (R$)</label>
        <input type="number" step="0.01" value={valor} onChange={(e) => setValor(e.target.value)}
          className="w-full h-11 px-3 mb-4 rounded-lg border border-border bg-surface text-sm" />

        <label className="block text-sm font-semibold mb-1.5">Vigência início</label>
        <div className="mb-4">
          <DatePicker valor={vigenciaInicio} onChange={setVigenciaInicio} />
        </div>

        <label className="block text-sm font-semibold mb-1.5">Vigência fim</label>
        <div className="mb-4">
          <DatePicker valor={vigenciaFim} onChange={setVigenciaFim} opcional placeholder="Vigente (sem data fim)" />
        </div>

        {erro && <div className="mb-4 px-3 py-2 rounded-lg bg-danger-tint text-danger text-sm">{erro}</div>}

        <div className="flex justify-end gap-2.5">
          <button onClick={onFechar} className="h-10 px-4 rounded-lg border border-border text-sm font-semibold">Cancelar</button>
          <button onClick={salvar} disabled={enviando} className="h-10 px-4 rounded-lg bg-primary text-white text-sm font-bold disabled:opacity-60">
            {enviando ? 'Salvando...' : 'Salvar'}
          </button>
        </div>
      </div>
    </div>
  );
}
