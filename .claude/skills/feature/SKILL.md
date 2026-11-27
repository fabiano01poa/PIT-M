---
name: feature
description: Desenvolver uma nova funcionalidade no PIT-M do requisito até a revisão, sem precisar reexplicar o fluxo a cada pedido.
---

# /feature

Fluxo (pule etapas que não fizerem sentido para a tarefa):

1. **Entender requisito** — confirme com o usuário o que "pronto" significa aqui, se não estiver claro.
2. **Pesquisa direcionada** — se não souber onde/como algo já é feito, use o agent `researcher` antes de implementar.
3. **Arquitetura** — só se a mudança tocar `server/schema.ts` ou mais de uma camada do backend: use o agent `architect` para um plano curto antes de implementar.
4. **Implementação** — use `frontend` (para `src/`), `backend` (para `server/`), `database` (para aba/coluna do Sheets) ou `implementer` (caso genérico).
5. **Testes** — use o agent `tester`; rode o teste específico antes da suíte inteira.
6. **Review** — para mudança relevante (mais de um arquivo ou toca fluxo crítico), use o agent `reviewer` antes de considerar concluído.

Não use todos os agents em toda feature — pule o que a tarefa não exigir. Ver `CLAUDE.md` para comandos e regras críticas do projeto.
