import { Moon, Sun } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { useTheme } from '../theme/ThemeContext';
import { Notificacoes } from './Notificacoes';

interface Props {
  titulo: string;
  subtitulo: string;
  acoes?: React.ReactNode;
}

export function Header({ titulo, subtitulo, acoes }: Props) {
  const { escuro, alternar } = useTheme();
  const { sessao, abrirPerfil } = useAuth();

  return (
    <div className="min-h-[72px] flex-shrink-0 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 md:px-8 md:py-0 md:h-[72px] border-b border-border">
      <div className="min-w-0">
        <h1 className="text-[19px] font-bold font-display truncate">{titulo}</h1>
        <span className="hidden sm:block text-[12.5px] text-text-muted">{subtitulo}</span>
      </div>
      <div className="flex items-center gap-2.5 md:gap-3.5 flex-wrap">
        {acoes}
        <button
          onClick={alternar}
          title={escuro ? 'Modo claro' : 'Modo escuro'}
          className="hidden md:flex w-[38px] h-[38px] rounded-[10px] bg-surface-alt border border-border flex items-center justify-center text-text-muted hover:text-text"
        >
          {escuro ? <Sun className="w-[17px] h-[17px]" /> : <Moon className="w-[17px] h-[17px]" />}
        </button>
        <Notificacoes />
        <button onClick={abrirPerfil} title="Meu perfil"
          className="hidden md:flex w-[38px] h-[38px] rounded-full bg-primary text-white flex items-center justify-center text-[13px] font-bold hover:opacity-90">
          {(sessao?.nome || '?').split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase()}
        </button>
      </div>
    </div>
  );
}
