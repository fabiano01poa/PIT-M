import {
  BarChart3, BookOpen, ChevronDown, LogOut, PackageCheck, Route, ShieldAlert, Tag, Users,
} from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '../auth/AuthContext';

export type AbaChave =
  | 'operacao' | 'mecanilog' | 'quarentena' | 'quarentena-genericos' | 'etiquetagem' | 'cadastros' | 'manual'
  | 'centro-custos-rota' | 'centro-custos-quarentena' | 'centro-custos-pagamentos';

interface ItemFolha {
  chave: AbaChave;
  rotulo: string;
  /** Permissão própria do subitem — sem isso, herda a permissão do grupo (comportamento de antes). */
  permissao?: string;
}

interface ItemNav {
  /** Chave de navegação real (AbaChave) pra item sem subitens; grupo puro (não navega sozinho) quando tem `subitens`. */
  chave: AbaChave | 'centro-custos' | 'quarentena-grupo';
  rotulo: string;
  icone: React.ReactNode;
  permissao: string;
  grupo: string;
  subitens?: ItemFolha[];
}

export const ITENS_NAV: ItemNav[] = [
  // Importar e Rota do dia viraram uma tela só — os 3 passos (importar,
  // auditar, rotear) na mesma praça, sem trocar de aba no meio do fluxo.
  { chave: 'operacao', rotulo: 'Operação', icone: <Route className="w-[18px] h-[18px]" />, permissao: 'rota', grupo: 'Operação' },
  // Mecanilog é aba própria no menu (não uma vista dentro de Operação) —
  // perfil Logística só tem a permissão 'mecanilog', sem 'rota', e precisa
  // enxergar essa aba sozinha pra chegar nela.
  { chave: 'mecanilog', rotulo: 'Mecanilog', icone: <PackageCheck className="w-[18px] h-[18px]" />, permissao: 'mecanilog', grupo: 'Operação' },
  { chave: 'etiquetagem', rotulo: 'Etiquetagem', icone: <Tag className="w-[18px] h-[18px]" />, permissao: 'etiquetas', grupo: 'Operação' },
  // Quarentena virou grupo expansível (igual Centro de Custos): o kanban de
  // sempre + o setor novo "Genéricos" (lançamento em estoque_generico), ver
  // ModalGenerico/TabGenericos. qtdQuarentenaAberta continua aparecendo no
  // cabeçalho do grupo mesmo colapsado (ver checagem de item.chave abaixo).
  {
    chave: 'quarentena-grupo', rotulo: 'Quarentena', icone: <ShieldAlert className="w-[18px] h-[18px]" />,
    permissao: 'quarentena', grupo: 'Pós-venda',
    subitens: [
      { chave: 'quarentena', rotulo: 'Quarentena' },
      // Permissão própria (não herda 'quarentena' do grupo): perfil Logística
      // tem só 'quarentena_genericos', nunca 'quarentena' — precisa ver esse
      // subitem sem ver o kanban principal.
      { chave: 'quarentena-genericos', rotulo: 'Genéricos', permissao: 'quarentena_genericos' },
    ],
  },
  {
    chave: 'centro-custos', rotulo: 'Centro de Custos', icone: <BarChart3 className="w-[18px] h-[18px]" />,
    permissao: 'financeiro', grupo: 'Gestão',
    subitens: [
      { chave: 'centro-custos-rota', rotulo: 'Custos de Rotas' },
      { chave: 'centro-custos-quarentena', rotulo: 'Quarentenas' },
      { chave: 'centro-custos-pagamentos', rotulo: 'Pagamentos' },
    ],
  },
  { chave: 'cadastros', rotulo: 'Cadastros & usuários', icone: <Users className="w-[18px] h-[18px]" />, permissao: 'cadastros', grupo: 'Gestão' },
  { chave: 'manual', rotulo: 'Manual do sistema', icone: <BookOpen className="w-[18px] h-[18px]" />, permissao: 'manual', grupo: 'Ajuda' },
];

export const NOMES_PERFIL: Record<string, string> = {
  ADMIN: 'Administrador', CX: 'CX', OPERACAO: 'Operação', LEITURA: 'Leitura',
  ESTOQUE: 'Estoque', LOGISTICA: 'Logística',
};

interface Props {
  abaAtiva: AbaChave;
  onNavegar: (aba: AbaChave) => void;
  qtdQuarentenaAberta?: number;
}

export function Sidebar({ abaAtiva, onNavegar, qtdQuarentenaAberta }: Props) {
  const { sessao, permissoes, logout, abrirPerfil } = useAuth();
  // Grupo (ex: "Centro de Custos") expandido manualmente — além disso, um
  // grupo com uma subaba ativa sempre aparece expandido, mesmo que a pessoa
  // não tenha clicado nele (senão dava pra "perder de vista" a página em que
  // já está, colapsando o grupo por engano).
  const [expandidos, setExpandidos] = useState<Set<string>>(new Set());

  let grupoAtual = '';

  return (
    // Só de md pra cima: no celular a navegação é a barra inferior (NavegacaoMobile).
    <div className="hidden md:flex w-[264px] flex-shrink-0 h-screen bg-sidebar border-r border-border flex-col p-4 sticky top-0">
      <div className="flex items-center gap-2.5 px-2 pb-7">
        <img src="/logo.png" alt="Mecanizou" className="w-[30px] h-[30px] object-contain" />
        <span className="font-display text-[17px] font-bold">PIT-M</span>
      </div>

      <nav className="flex-1 overflow-y-auto custom-scrollbar">
        {ITENS_NAV.map((item) => {
          const novoGrupo = item.grupo !== grupoAtual;
          grupoAtual = item.grupo;
          // Subitem sem permissão própria herda a do grupo (ex. Centro de
          // Custos) — com permissão própria (ex. Genéricos), só essa conta,
          // mesmo que o usuário não tenha a do grupo (ex. Logística vê
          // Genéricos sem ver o kanban de Quarentena).
          const subitensVisiveis = item.subitens?.filter((s) => permissoes.includes(s.permissao ?? item.permissao)) ?? [];
          const permitido = permissoes.includes(item.permissao) || subitensVisiveis.length > 0;
          const subitemAtivo = subitensVisiveis.some((s) => s.chave === abaAtiva);
          const ativo = item.chave === abaAtiva;
          const expandido = item.subitens ? (expandidos.has(item.chave) || subitemAtivo) : false;

          return (
            <div key={item.chave}>
              {novoGrupo && (
                <span className="block text-[11px] font-bold tracking-wider uppercase text-text-faint px-2.5 pb-2 mt-4 first:mt-0">
                  {item.grupo}
                </span>
              )}
              <button
                onClick={!permitido ? undefined : item.subitens
                  ? () => setExpandidos((prev) => {
                    const novo = new Set(prev);
                    if (novo.has(item.chave)) novo.delete(item.chave); else novo.add(item.chave);
                    return novo;
                  })
                  : () => onNavegar(item.chave as AbaChave)}
                disabled={!permitido}
                title={permitido ? undefined : 'Sem permissão pra essa área'}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-[10px] mb-0.5 text-sm font-medium transition-colors ${
                  !permitido
                    ? 'text-text-faint opacity-55 cursor-not-allowed'
                    : ativo ? 'bg-primary text-white font-semibold'
                      : subitemAtivo ? 'bg-primary-tint text-primary font-semibold'
                        : 'text-text-muted hover:bg-surface-alt'
                }`}
              >
                {item.icone}
                <span className="flex-1 text-left">{item.rotulo}</span>
                {permitido && item.chave === 'quarentena-grupo' && !!qtdQuarentenaAberta && (
                  // Esse item nunca é `ativo` (é só grupo, nunca navega direto pra ele
                  // mesmo — ver onClick acima), então o badge é sempre o estilo neutro.
                  <span className="min-w-5 h-5 px-1.5 rounded-full text-[11px] font-bold flex items-center justify-center bg-danger-tint text-danger">
                    {qtdQuarentenaAberta}
                  </span>
                )}
                {item.subitens && (
                  <ChevronDown className={`w-3.5 h-3.5 flex-shrink-0 transition-transform ${expandido ? '' : '-rotate-90'}`} />
                )}
              </button>

              {item.subitens && permitido && expandido && (
                <div className="flex flex-col gap-0.5 mb-0.5 pl-[30px]">
                  {subitensVisiveis.map((sub) => {
                    const subAtivo = sub.chave === abaAtiva;
                    return (
                      <button key={sub.chave} onClick={() => onNavegar(sub.chave)}
                        className={`w-full text-left px-3 py-2 rounded-[10px] text-[13px] font-medium transition-colors ${
                          subAtivo ? 'bg-primary text-white font-semibold' : 'text-text-muted hover:bg-surface-alt'
                        }`}>
                        {sub.rotulo}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </nav>

      <div className="flex items-center gap-2.5 p-3 rounded-xl bg-surface-alt border border-border mt-4">
        <button onClick={abrirPerfil} className="flex items-center gap-2.5 min-w-0 flex-1 text-left">
          <div className="w-[34px] h-[34px] rounded-full bg-primary text-white flex items-center justify-center text-[13px] font-bold flex-shrink-0">
            {(sessao?.nome || '?').split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase()}
          </div>
          <div className="min-w-0">
            <div className="text-[13px] font-semibold truncate">{sessao?.nome}</div>
            <div className="text-[11.5px] text-text-muted">{NOMES_PERFIL[sessao?.perfil || ''] || sessao?.perfil}</div>
          </div>
        </button>
        <button onClick={() => logout()} title="Sair" className="ml-auto flex-shrink-0 text-text-muted hover:text-danger">
          <LogOut className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
