import React, { createContext, useContext } from 'react';
import { AbaChave } from './Sidebar';

/**
 * O Header é renderizado dentro de cada tela, não no App — então quem está
 * no cabeçalho (as notificações, por exemplo) não tem como trocar de aba
 * sozinho. Passar `onNavegar` por dentro das 5 telas só pra isso encheria
 * todas elas de uma prop que não usam; esse contexto entrega direto.
 */
const Ctx = createContext<((aba: AbaChave) => void) | null>(null);

export function NavegacaoProvider({ irPara, children }: {
  irPara: (aba: AbaChave) => void; children: React.ReactNode;
}) {
  return <Ctx.Provider value={irPara}>{children}</Ctx.Provider>;
}

/** Devolve null quando não há provider — quem usa decide se some ou fica inerte. */
export function useNavegacao() {
  return useContext(Ctx);
}
