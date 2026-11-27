import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';

const CHAVE = 'pitm_tema';

type ThemeCtx = { escuro: boolean; alternar: () => void };
const Ctx = createContext<ThemeCtx | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [escuro, setEscuro] = useState(() => document.documentElement.classList.contains('dark'));

  useEffect(() => {
    document.documentElement.classList.toggle('dark', escuro);
    localStorage.setItem(CHAVE, escuro ? 'dark' : 'light');
  }, [escuro]);

  const alternar = useCallback(() => setEscuro((v) => !v), []);

  return <Ctx.Provider value={{ escuro, alternar }}>{children}</Ctx.Provider>;
}

export function useTheme() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useTheme precisa estar dentro de <ThemeProvider>');
  return ctx;
}
