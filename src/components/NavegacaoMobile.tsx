import { LogOut, Menu, Moon, Sun, X } from 'lucide-react';
import { cloneElement, useMemo, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { useTheme } from '../theme/ThemeContext';
import { AbaChave, ITENS_NAV, NOMES_PERFIL } from './Sidebar';

/**
 * Navegação do celular (versão "A — Barra inferior" do canvas mobile): até 4
 * abas fixas embaixo + "Mais", que abre uma folha com todas as telas liberadas
 * e as ações de conta (perfil, tema, sair). Só aparece abaixo de `md` (768px);
 * de `md` pra cima continua a Sidebar de sempre. As permissões são as mesmas
 * da Sidebar — o menu vem de ITENS_NAV, então telas novas entram nos dois.
 */

/** Ordem de preferência das 4 abas fixas — o resto cai em "Mais". */
const PRIORIDADE = [
  'operacao', 'quarentena', 'mecanilog', 'quarentena-genericos', 'etiquetagem',
  'centro-custos-rota', 'cadastros', 'manual',
] as const;

interface Folha {
  chave: AbaChave;
  rotulo: string;
  icone: React.ReactElement<{ className?: string }>;
}

interface Props {
  abaAtiva: AbaChave;
  onNavegar: (aba: AbaChave) => void;
  qtdQuarentenaAberta?: number;
}

export function NavegacaoMobile({ abaAtiva, onNavegar, qtdQuarentenaAberta }: Props) {
  const { sessao, permissoes, logout, abrirPerfil } = useAuth();
  const { escuro, alternar } = useTheme();
  const [maisAberto, setMaisAberto] = useState(false);

  // Todas as telas que a pessoa pode abrir, já "achatadas" (subitem vira tela própria).
  const folhas = useMemo<Folha[]>(() => {
    const lista: Folha[] = [];
    for (const item of ITENS_NAV) {
      if (item.subitens) {
        for (const sub of item.subitens) {
          if (permissoes.includes(sub.permissao ?? item.permissao)) {
            lista.push({ chave: sub.chave, rotulo: item.chave === 'centro-custos' ? `Custos · ${sub.rotulo}` : sub.rotulo, icone: item.icone as Folha['icone'] });
          }
        }
      } else if (permissoes.includes(item.permissao)) {
        lista.push({ chave: item.chave as AbaChave, rotulo: item.rotulo, icone: item.icone as Folha['icone'] });
      }
    }
    return lista;
  }, [permissoes]);

  const ordenadas = useMemo(() => {
    const peso = (c: string) => { const i = (PRIORIDADE as readonly string[]).indexOf(c); return i < 0 ? 99 : i; };
    return [...folhas].sort((a, b) => peso(a.chave) - peso(b.chave));
  }, [folhas]);

  const fixas = ordenadas.slice(0, 4);
  const ativaEmMais = !fixas.some((f) => f.chave === abaAtiva);

  const ir = (chave: AbaChave) => { setMaisAberto(false); onNavegar(chave); };
  const badge = (chave: AbaChave) => (chave === 'quarentena' && qtdQuarentenaAberta ? qtdQuarentenaAberta : 0);

  return (
    <>
      <nav aria-label="Navegação principal"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-sidebar border-t border-border flex px-1 pt-1.5"
        style={{ paddingBottom: 'max(6px, env(safe-area-inset-bottom))' }}>
        {fixas.map((f) => {
          const ativo = f.chave === abaAtiva;
          const n = badge(f.chave);
          return (
            <button key={f.chave} onClick={() => ir(f.chave)} aria-current={ativo ? 'page' : undefined}
              className={`relative flex-1 min-w-0 h-[52px] flex flex-col items-center justify-center gap-0.5 rounded-lg text-[11px] ${
                ativo ? 'text-primary font-bold' : 'text-text-muted font-semibold'}`}>
              {cloneElement(f.icone, { className: 'w-[22px] h-[22px]' })}
              <span className="truncate max-w-full px-1">{f.rotulo}</span>
              {n > 0 && (
                <span className="absolute top-0.5 left-1/2 ml-2 min-w-[18px] h-[18px] px-1 rounded-full bg-danger text-white text-[10px] font-bold flex items-center justify-center">
                  {n}
                </span>
              )}
            </button>
          );
        })}
        <button onClick={() => setMaisAberto(true)} aria-haspopup="dialog"
          className={`flex-1 min-w-0 h-[52px] flex flex-col items-center justify-center gap-0.5 rounded-lg text-[11px] ${
            ativaEmMais ? 'text-primary font-bold' : 'text-text-muted font-semibold'}`}>
          <Menu className="w-[22px] h-[22px]" />
          Mais
        </button>
      </nav>

      {maisAberto && (
        <div className="md:hidden fixed inset-0 z-[60] flex flex-col justify-end">
          <button aria-label="Fechar menu" onClick={() => setMaisAberto(false)} className="absolute inset-0 bg-black/50" />
          <div role="dialog" aria-modal="true" aria-label="Todas as telas"
            className="relative bg-surface rounded-t-3xl border-t border-border max-h-[85dvh] flex flex-col"
            style={{ paddingBottom: 'max(16px, env(safe-area-inset-bottom))' }}>
            <div className="flex justify-center pt-2.5"><span className="w-11 h-1.5 rounded-full bg-border" /></div>
            <div className="flex items-center gap-3 px-5 pt-3 pb-3 border-b border-border">
              <div className="w-11 h-11 rounded-full bg-primary text-white flex items-center justify-center text-sm font-bold flex-shrink-0">
                {(sessao?.nome || '?').split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[15px] font-semibold truncate">{sessao?.nome}</div>
                <div className="text-[12.5px] text-text-muted">{NOMES_PERFIL[sessao?.perfil || ''] || sessao?.perfil}</div>
              </div>
              <button onClick={() => setMaisAberto(false)} aria-label="Fechar"
                className="w-11 h-11 rounded-xl bg-surface-alt flex items-center justify-center text-text-muted">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="overflow-y-auto px-3 py-2">
              {ordenadas.map((f) => {
                const ativo = f.chave === abaAtiva;
                const n = badge(f.chave);
                return (
                  <button key={f.chave} onClick={() => ir(f.chave)}
                    className={`w-full h-[52px] px-3 rounded-xl flex items-center gap-3 text-[15px] ${
                      ativo ? 'bg-primary-tint text-primary font-bold' : 'text-text font-semibold'}`}>
                    {cloneElement(f.icone, { className: 'w-[22px] h-[22px]' })}
                    <span className="flex-1 text-left">{f.rotulo}</span>
                    {n > 0 && <span className="min-w-6 h-6 px-1.5 rounded-full bg-danger-tint text-danger text-xs font-bold flex items-center justify-center">{n}</span>}
                  </button>
                );
              })}
            </div>

            <div className="flex gap-2 px-5 pt-3 border-t border-border">
              <button onClick={() => { setMaisAberto(false); abrirPerfil(); }}
                className="flex-1 h-12 rounded-xl border border-border bg-surface-alt text-sm font-semibold">
                Meu perfil
              </button>
              <button onClick={alternar} aria-label={escuro ? 'Modo claro' : 'Modo escuro'}
                className="w-12 h-12 rounded-xl border border-border bg-surface-alt flex items-center justify-center text-text-muted">
                {escuro ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
              </button>
              <button onClick={() => logout()} aria-label="Sair"
                className="w-12 h-12 rounded-xl border border-border bg-surface-alt flex items-center justify-center text-danger">
                <LogOut className="w-5 h-5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
