import { ArrowLeft, CheckCircle2, KeyRound, Send, X } from 'lucide-react';
import { useState } from 'react';
import { Api, definirToken } from '../api';
import { useAuth } from '../auth/AuthContext';
import { ITENS_NAV, NOMES_PERFIL } from './Sidebar';

type Vista = 'perfil' | 'senha' | 'acesso';

/**
 * Janela única de "Meu perfil" — aberta pelo nome/avatar na Sidebar ou pelo
 * ícone no canto superior direito do Header (useAuth().abrirPerfil, pra
 * funcionar dos 2 lugares sem duplicar estado). Trocar senha e solicitar
 * acesso trocam a vista da mesma janela em vez de abrir modal empilhado.
 */
export function ModalPerfilUsuario({ onFechar }: { onFechar: () => void }) {
  const { sessao, permissoes } = useAuth();
  const [vista, setVista] = useState<Vista>('perfil');

  // Só oferece "solicitar acesso" pra tela que o usuário ainda não tem —
  // pedir acesso ao que já se tem não faz sentido.
  const telasSemPermissao = ITENS_NAV.filter((i) => !permissoes.includes(i.permissao));

  const titulo = vista === 'perfil' ? 'Meu perfil' : vista === 'senha' ? 'Trocar senha' : 'Solicitar acesso a uma tela';

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-6">
      <div className="bg-surface rounded-2xl w-full max-w-sm border border-border">
        <div className="px-6 py-4 border-b border-border flex items-center gap-2.5">
          {vista !== 'perfil' && (
            <button onClick={() => setVista('perfil')} className="text-text-muted hover:text-text flex-shrink-0">
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          <h2 className="font-display text-lg font-bold flex-1 truncate">{titulo}</h2>
          <button onClick={onFechar} className="text-text-muted flex-shrink-0"><X className="w-5 h-5" /></button>
        </div>

        <div className="p-6">
          {vista === 'perfil' && (
            <VistaPerfil sessao={sessao} podeSolicitar={telasSemPermissao.length > 0}
              onTrocarSenha={() => setVista('senha')} onSolicitarAcesso={() => setVista('acesso')} />
          )}
          {vista === 'senha' && <FormTrocarSenha onConcluido={onFechar} />}
          {vista === 'acesso' && (
            <FormSolicitarAcesso nome={sessao?.nome || ''} email={sessao?.email || ''} telas={telasSemPermissao} onConcluido={onFechar} />
          )}
        </div>
      </div>
    </div>
  );
}

function VistaPerfil({ sessao, podeSolicitar, onTrocarSenha, onSolicitarAcesso }: {
  sessao: { nome: string; email: string; perfil: string } | null;
  podeSolicitar: boolean;
  onTrocarSenha: () => void;
  onSolicitarAcesso: () => void;
}) {
  return (
    <div>
      <div className="flex items-center gap-3 mb-5">
        <div className="w-12 h-12 rounded-full bg-primary text-white flex items-center justify-center text-[15px] font-bold flex-shrink-0">
          {(sessao?.nome || '?').split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase()}
        </div>
        <div className="min-w-0">
          <div className="text-[14.5px] font-bold truncate">{sessao?.nome}</div>
          <div className="text-[12.5px] text-text-muted truncate">{sessao?.email}</div>
          <span className="inline-block mt-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-primary-tint text-primary">
            {NOMES_PERFIL[sessao?.perfil || ''] || sessao?.perfil}
          </span>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <button onClick={onTrocarSenha}
          className="w-full flex items-center gap-2.5 px-3.5 py-3 rounded-lg border border-border text-[13.5px] font-semibold text-text hover:bg-surface-alt">
          <KeyRound className="w-4 h-4 flex-shrink-0 text-text-muted" /> Trocar senha
        </button>
        {podeSolicitar && (
          <button onClick={onSolicitarAcesso}
            className="w-full flex items-center gap-2.5 px-3.5 py-3 rounded-lg border border-border text-[13.5px] font-semibold text-text hover:bg-surface-alt">
            <Send className="w-4 h-4 flex-shrink-0 text-text-muted" /> Solicitar acesso a uma tela
          </button>
        )}
      </div>
    </div>
  );
}

/** Exportado também pra TrocarSenhaObrigatoria (troca forçada fora deste modal, ver AuthContext/App). */
export function FormTrocarSenha({ onConcluido }: { onConcluido: () => void }) {
  const { sessao } = useAuth();
  const [senhaAtual, setSenhaAtual] = useState('');
  const [novaSenha, setNovaSenha] = useState('');
  const [confirmarSenha, setConfirmarSenha] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [enviado, setEnviado] = useState(false);
  const [erro, setErro] = useState('');

  const salvar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!senhaAtual) { setErro('Informe a senha atual.'); return; }
    if (novaSenha.length < 8) { setErro('A nova senha precisa de ao menos 8 caracteres.'); return; }
    if (novaSenha !== confirmarSenha) { setErro('As senhas não coincidem.'); return; }
    setEnviando(true);
    setErro('');
    try {
      const r: any = await Api.trocarSenha(senhaAtual, novaSenha);
      // O backend reemite o token sem `precisaRedefinirSenha` — sem atualizar
      // aqui, o token antigo (ainda marcado como pendente) continua sendo
      // usado até expirar, e a pessoa volta pra tela obrigatória no reload.
      if (r?.token) definirToken(r.token);
      setEnviado(true);
    } catch (err: any) {
      setErro(err?.message || 'Não foi possível trocar a senha.');
    } finally {
      setEnviando(false);
    }
  };

  if (enviado) {
    return (
      <div className="text-center py-4">
        <CheckCircle2 className="w-10 h-10 text-success mx-auto mb-3" />
        <h3 className="font-display text-base font-bold mb-1">Senha alterada</h3>
        <p className="text-sm text-text-muted mb-5">Use a nova senha no próximo login.</p>
        <button onClick={onConcluido} className="h-10 px-5 rounded-lg bg-primary text-white text-sm font-bold">Fechar</button>
      </div>
    );
  }

  return (
    // <form> + autocomplete correto em cada campo: sem isso o navegador não
    // acha onde "ancorar" o e-mail salvo (não tem campo de usuário aqui) e
    // sai preenchendo o primeiro campo de texto visível QUALQUER da página —
    // no caso, a busca da tela de Quarentena que fica atrás do modal.
    <form onSubmit={salvar}>
      <input type="text" name="email" autoComplete="username" defaultValue={sessao?.email || ''}
        className="hidden" readOnly tabIndex={-1} aria-hidden="true" />

      <label className="block text-sm font-semibold mb-1.5">Senha atual</label>
      <input type="password" autoComplete="current-password" value={senhaAtual} onChange={(e) => setSenhaAtual(e.target.value)}
        className="w-full h-11 px-3 mb-4 rounded-lg border border-border bg-surface text-sm" />

      <label className="block text-sm font-semibold mb-1.5">Nova senha</label>
      <input type="password" autoComplete="new-password" value={novaSenha} onChange={(e) => setNovaSenha(e.target.value)}
        placeholder="Mínimo 8 caracteres"
        className="w-full h-11 px-3 mb-4 rounded-lg border border-border bg-surface text-sm" />

      <label className="block text-sm font-semibold mb-1.5">Confirmar nova senha</label>
      <input type="password" autoComplete="new-password" value={confirmarSenha} onChange={(e) => setConfirmarSenha(e.target.value)}
        className="w-full h-11 px-3 mb-4 rounded-lg border border-border bg-surface text-sm" />

      {erro && <div className="mb-4 px-3 py-2 rounded-lg bg-danger-tint text-danger text-sm">{erro}</div>}

      <button type="submit" disabled={enviando}
        className="w-full h-10 rounded-lg bg-primary text-white text-sm font-bold disabled:opacity-60">
        {enviando ? 'Salvando...' : 'Salvar nova senha'}
      </button>
    </form>
  );
}

/**
 * Reaproveita a mesma fila de "solicitações de acesso" que hoje só existia
 * pra quem ainda não tinha conta (tela de login) — perfil_sugerido aqui
 * carrega o RÓTULO da tela pedida (não um perfil de fato), só pra aparecer
 * direto na coluna "Área pedida" de Cadastros. O botão "Aprovar" de lá foi
 * feito pra criar usuário novo — pra esse caso (usuário já existe) o admin
 * ainda precisa ajustar o perfil dele manualmente; a solicitação garante que
 * o pedido não se perde.
 */
function FormSolicitarAcesso({ nome, email, telas, onConcluido }: {
  nome: string; email: string;
  telas: { chave: string; rotulo: string }[];
  onConcluido: () => void;
}) {
  const [tela, setTela] = useState(telas[0]?.rotulo || '');
  const [justificativa, setJustificativa] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [enviado, setEnviado] = useState(false);
  const [erro, setErro] = useState('');

  const enviar = async () => {
    if (!justificativa.trim()) { setErro('Descreva por que você precisa dessa tela.'); return; }
    setEnviando(true);
    setErro('');
    try {
      await Api.solicitarAcesso({ nome, email, perfilSugerido: tela, justificativa: justificativa.trim() });
      setEnviado(true);
    } catch (err: any) {
      setErro(err?.message || 'Não foi possível enviar a solicitação.');
    } finally {
      setEnviando(false);
    }
  };

  if (enviado) {
    return (
      <div className="text-center py-4">
        <CheckCircle2 className="w-10 h-10 text-success mx-auto mb-3" />
        <h3 className="font-display text-base font-bold mb-1">Solicitação enviada</h3>
        <p className="text-sm text-text-muted mb-5">Um administrador vai revisar seu pedido.</p>
        <button onClick={onConcluido} className="h-10 px-5 rounded-lg bg-primary text-white text-sm font-bold">Fechar</button>
      </div>
    );
  }

  return (
    <div>
      <label className="block text-sm font-semibold mb-1.5">Tela</label>
      <select value={tela} onChange={(e) => setTela(e.target.value)}
        className="w-full h-11 px-3 mb-4 rounded-lg border border-border bg-surface text-sm">
        {telas.map((t) => <option key={t.chave} value={t.rotulo}>{t.rotulo}</option>)}
      </select>

      <label className="block text-sm font-semibold mb-1.5">Por que você precisa dessa tela</label>
      <textarea value={justificativa} onChange={(e) => setJustificativa(e.target.value)} rows={3}
        className="w-full px-3 py-2 mb-4 rounded-lg border border-border bg-surface text-sm resize-none" />

      {erro && <div className="mb-4 px-3 py-2 rounded-lg bg-danger-tint text-danger text-sm">{erro}</div>}

      <button onClick={enviar} disabled={enviando}
        className="w-full h-10 rounded-lg bg-primary text-white text-sm font-bold disabled:opacity-60">
        {enviando ? 'Enviando...' : 'Enviar solicitação'}
      </button>
    </div>
  );
}
