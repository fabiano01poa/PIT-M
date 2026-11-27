---
name: refactor
description: Refatorar código do PIT-M preservando o comportamento existente, sem misturar com funcionalidade nova.
---

# /refactor

1. Confirme o escopo exato da refatoração — se o pedido misturar refatoração com funcionalidade nova, separe as duas coisas (ou pergunte ao usuário qual fazer primeiro).
2. Antes de mexer, rode o teste relacionado para ter uma linha de base (`npx tsx --test tests/<arquivo>.test.ts`).
3. Use `implementer`/`frontend`/`backend`/`database` conforme a área, com a restrição explícita de **preservar o comportamento observável** — sem mudar contrato de API, formato de dado ou UI, a menos que seja o próprio objetivo da tarefa.
4. Rode o mesmo teste de novo (mais o `npm run lint`) para confirmar que nada mudou de comportamento.

Não adicione feature, não corrija bug "de passagem" e não introduza abstração não pedida durante uma refatoração — abra isso como tarefa separada.
