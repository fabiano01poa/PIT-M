import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Api, definirToken } from '../api';
import { Sessao } from '../types';
import { ModalPerfilUsuario } from '../components/ModalPerfilUsuario';

type AuthCtx = {
  sessao: Sessao | null;
  permissoes: string[];
  carregando: boolean;
  /** Troca de senha obrigatória pendente (senha inicial/padrão nunca usada) — ver TrocarSenhaObrigatoria. */
  precisaRedefinirSenha: boolean;
  login: (email: string, senha: string) => Promise<void>;
  logout: () => Promise<void>;
  /** Abre a janela de "Meu perfil" — chamada tanto da Sidebar quanto do ícone no Header, sem duplicar estado. */
  abrirPerfil: () => void;
  /** Zera `precisaRedefinirSenha` localmente assim que a troca é concluída —
   * o JWT atual fica com o valor antigo até o próximo login (até 12h), então
   * não dá pra confiar em reler a sessão pra isso. */
  confirmarSenhaRedefinida: () => void;
};

const Ctx = createContext<AuthCtx | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [sessao, setSessao] = useState<Sessao | null>(null);
  const [permissoes, setPermissoes] = useState<string[]>([]);
  const [precisaRedefinirSenha, setPrecisaRedefinirSenha] = useState(false);
  const [carregando, setCarregando] = useState(true);
  const [perfilAberto, setPerfilAberto] = useState(false);

  useEffect(() => {
    Api.me()
      .then((r: any) => {
        setSessao(r.usuario);
        setPermissoes(r.permissoes || []);
        setPrecisaRedefinirSenha(!!r.precisaRedefinirSenha);
      })
      .catch(() => { setSessao(null); })
      .finally(() => setCarregando(false));
  }, []);

  const login = useCallback(async (email: string, senha: string) => {
    const r: any = await Api.login(email, senha);
    definirToken(r.token);
    setSessao(r.usuario);
    setPermissoes(r.permissoes || []);
    setPrecisaRedefinirSenha(!!r.precisaRedefinirSenha);
  }, []);

  const logout = useCallback(async () => {
    await Api.logout().catch(() => {});
    definirToken(null);
    setSessao(null);
    setPermissoes([]);
    setPrecisaRedefinirSenha(false);
  }, []);

  return (
    <Ctx.Provider value={{
      sessao, permissoes, carregando, precisaRedefinirSenha, login, logout,
      abrirPerfil: () => setPerfilAberto(true),
      confirmarSenhaRedefinida: () => setPrecisaRedefinirSenha(false),
    }}>
      {children}
      {perfilAberto && sessao && <ModalPerfilUsuario onFechar={() => setPerfilAberto(false)} />}
    </Ctx.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useAuth precisa estar dentro de <AuthProvider>');
  return ctx;
}
