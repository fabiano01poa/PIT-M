---
name: test
description: Criar e/ou rodar os testes relevantes do PIT-M (node:test via tsx), começando pelo mais específico.
---

# /test

Aciona o agent `tester`.

Sempre roda o teste mais específico primeiro:

```
npx tsx --test tests/<arquivo>.test.ts
```

Só roda a suíte inteira (`npm run test`) quando a mudança afeta múltiplos módulos ou o usuário pedir explicitamente — nunca por padrão.
