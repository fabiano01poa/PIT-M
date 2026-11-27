import { ShieldAlert } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { FormTrocarSenha } from './ModalPerfilUsuario';

/**
 * Tela cheia, sem botão de fechar — bloqueia o app até a pessoa trocar a
 * senha inicial/padrão (ver `precisaRedefinirSenha` em AuthContext). Renderizada
 * no lugar do app em App.tsx, antes de qualquer Tab, pra nenhuma tela ficar
 * acessível com senha padrão conhecida (ex. "Mudar@123") ainda valendo.
 */
export function TrocarSenhaObrigatoria() {
  const { confirmarSenhaRedefinida, logout } = useAuth();

  return (
    <div className="min-h-screen flex items-center justify-center bg-bg text-text px-6">
      <div className="w-full max-w-[380px]">
        <div className="flex flex-col items-center text-center mb-6">
          <div className="w-12 h-12 rounded-full bg-warning-tint text-warning flex items-center justify-center mb-3">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <h2 className="font-display text-xl font-bold mb-1">Troque sua senha pra continuar</h2>
          <p className="text-sm text-text-muted">
            Sua conta ainda está com a senha inicial. Por segurança, defina uma senha só sua antes de acessar o sistema.
          </p>
        </div>
        <FormTrocarSenha onConcluido={confirmarSenhaRedefinida} />
        <button onClick={() => logout()} className="w-full text-center text-[13px] text-text-muted hover:text-text mt-4">
          Entrou na conta errada? Sair
        </button>
      </div>
    </div>
  );
}
