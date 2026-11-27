import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { useState } from 'react';
import { Api } from '../api';
import { useAuth } from '../auth/AuthContext';

export function Login() {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [solicitando, setSolicitando] = useState(false);

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    setErro('');
    setEnviando(true);
    try {
      await login(email, senha);
    } catch (err: any) {
      setErro(err?.message || 'Não foi possível entrar.');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="min-h-screen flex bg-bg text-text">
      {/* Painel de marca */}
      <div className="hidden lg:flex w-[480px] flex-shrink-0 flex-col justify-between p-14 relative overflow-hidden bg-brand-panel">
        <div className="absolute -right-32 -top-32 w-96 h-96 rounded-full bg-white/8" />
        <div className="absolute -left-40 -bottom-40 w-80 h-80 rounded-full bg-white/5" />

        <div className="relative flex items-center gap-3">
          <img src="/logo.png" alt="Mecanizou" className="w-9 h-9 object-contain" />
          <span className="font-display text-xl font-bold text-white tracking-wide">PIT-M</span>
        </div>

        <div className="relative">
          <h1 className="font-display text-3xl font-bold text-white leading-tight max-w-sm">
            Logística reversa, sob controle.
          </h1>
        </div>

        <span className="relative text-xs text-white/45">© 2026 Mecanizou</span>
      </div>

      {/* Formulário */}
      <div className="flex-1 flex items-center justify-center px-6">
        <form onSubmit={enviar} className="w-full max-w-[360px]">
          <img src="/logo.png" alt="Mecanizou" className="w-24 h-24 object-contain mx-auto mb-6" />
          <h2 className="font-display text-2xl font-bold mb-1 text-center">Entrar</h2>
          <p className="text-sm text-text-muted mb-8 text-center">Acesse sua conta do PIT-M.</p>

          <label className="block text-sm font-semibold mb-2">E-mail</label>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            className="w-full h-[46px] px-3.5 mb-4 rounded-[10px] border border-border bg-surface text-text text-sm outline-none focus:border-primary"
          />

          <label className="block text-sm font-semibold mb-2">Senha</label>
          <input
            type="password"
            value={senha}
            onChange={(e) => setSenha(e.target.value)}
            required
            className="w-full h-[46px] px-3.5 mb-6 rounded-[10px] border border-border bg-surface text-text text-sm outline-none focus:border-primary"
          />

          {erro && (
            <div className="flex items-center gap-2 mb-5 px-3 py-2.5 rounded-lg bg-danger-tint text-danger text-sm">
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
              {erro}
            </div>
          )}

          <button
            type="submit"
            disabled={enviando}
            className="w-full h-12 rounded-[10px] bg-primary hover:bg-primary-hover disabled:opacity-60 text-white text-[15px] font-bold transition-colors"
          >
            {enviando ? 'Entrando...' : 'Entrar'}
          </button>

          <button
            type="button"
            onClick={() => setSolicitando(true)}
            className="w-full mt-4 text-center text-[13px] text-text-muted hover:text-primary"
          >
            Ainda não tenho acesso — solicitar cadastro
          </button>
        </form>
      </div>

      {solicitando && <ModalSolicitarAcesso onFechar={() => setSolicitando(false)} />}
    </div>
  );
}

function ModalSolicitarAcesso({ onFechar }: { onFechar: () => void }) {
  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  const [perfilSugerido, setPerfilSugerido] = useState('OPERACAO');
  const [justificativa, setJustificativa] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [enviado, setEnviado] = useState(false);
  const [erro, setErro] = useState('');

  const enviar = async () => {
    if (!nome.trim() || !email.trim()) { setErro('Nome e e-mail são obrigatórios.'); return; }
    setEnviando(true);
    setErro('');
    try {
      await Api.solicitarAcesso({ nome, email, justificativa, perfilSugerido });
      setEnviado(true);
    } catch (err: any) {
      setErro(err?.message || 'Não foi possível enviar a solicitação.');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-6">
      <div className="bg-surface rounded-2xl w-full max-w-md border border-border p-6">
        {enviado ? (
          <div className="text-center py-4">
            <CheckCircle2 className="w-10 h-10 text-success mx-auto mb-3" />
            <h2 className="font-display text-lg font-bold mb-1">Solicitação enviada</h2>
            <p className="text-sm text-text-muted mb-5">Um administrador vai revisar e criar seu acesso.</p>
            <button onClick={onFechar} className="h-10 px-5 rounded-lg bg-primary text-white text-sm font-bold">Fechar</button>
          </div>
        ) : (
          <>
            <h2 className="font-display text-lg font-bold mb-4">Solicitar cadastro</h2>

            <label className="block text-sm font-semibold mb-1.5">Nome</label>
            <input value={nome} onChange={(e) => setNome(e.target.value)}
              className="w-full h-11 px-3 mb-4 rounded-lg border border-border bg-surface text-sm" />

            <label className="block text-sm font-semibold mb-1.5">E-mail</label>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)}
              className="w-full h-11 px-3 mb-4 rounded-lg border border-border bg-surface text-sm" />

            <label className="block text-sm font-semibold mb-1.5">Área que você vai usar</label>
            <select value={perfilSugerido} onChange={(e) => setPerfilSugerido(e.target.value)}
              className="w-full h-11 px-3 mb-4 rounded-lg border border-border bg-surface text-sm">
              <option value="OPERACAO">Operação (Importar e Rota do dia)</option>
              <option value="CX">CX (Quarentena)</option>
              <option value="ADMIN">Administrador</option>
            </select>

            <label className="block text-sm font-semibold mb-1.5">Justificativa (opcional)</label>
            <textarea value={justificativa} onChange={(e) => setJustificativa(e.target.value)} rows={2}
              className="w-full px-3 py-2 mb-4 rounded-lg border border-border bg-surface text-sm resize-none" />

            {erro && <div className="mb-4 px-3 py-2 rounded-lg bg-danger-tint text-danger text-sm">{erro}</div>}

            <div className="flex justify-end gap-2.5">
              <button onClick={onFechar} className="h-10 px-4 rounded-lg border border-border text-sm font-semibold">Cancelar</button>
              <button onClick={enviar} disabled={enviando} className="h-10 px-4 rounded-lg bg-primary text-white text-sm font-bold disabled:opacity-60">
                {enviando ? 'Enviando...' : 'Enviar solicitação'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
