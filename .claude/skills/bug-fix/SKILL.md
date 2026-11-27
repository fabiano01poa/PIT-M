---
name: bug-fix
description: Corrigir um bug no PIT-M — reproduzir, achar causa raiz, cobrir com teste e corrigir, sem precisar reexplicar o fluxo a cada pedido.
---

# /bug-fix

Fluxo:

1. **Reproduzir** — confirme o cenário exato que falha (input, perfil de usuário, estado esperado vs. real).
2. **Causa raiz** — se não for óbvia, use o agent `researcher` para localizar onde o comportamento é definido antes de mexer em qualquer arquivo.
3. **Teste que reproduz** — use o agent `tester` para escrever/atualizar um teste que falha por causa do bug, antes de corrigir.
4. **Corrigir** — use `backend`/`frontend`/`database`/`implementer` conforme a área; corrija a causa raiz, não o sintoma.
5. **Validar** — rode o teste específico (deve passar agora) e confirme que nada mais quebrou (`npm run lint` + teste relacionado).

Não pule a etapa 3: sem teste que reproduza, não há como confirmar que o bug foi realmente corrigido.
