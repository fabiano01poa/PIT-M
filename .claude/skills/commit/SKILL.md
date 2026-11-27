---
name: commit
description: Analisar as alterações pendentes do PIT-M e preparar uma mensagem de commit pequena e coerente, sem commitar automaticamente.
---

# /commit

Aciona o agent `contributor`.

1. Confirme que a mudança já foi testada no localhost (`npm run dev`) e **aprovada explicitamente pelo usuário** — esse é o gate antes de qualquer commit/push neste projeto (ver `CLAUDE.md`). Sem essa aprovação, pare aqui e peça.
2. Rode `git status`/`git diff --stat` (atenção: `core.autocrlf` já está ajustado neste repo — se `git status` listar arquivo que você não tocou como "modified", confira com `git diff` se é conteúdo real antes de assumir) e agrupe as mudanças em um commit pequeno e coerente (separe em mais de um commit se misturar assuntos diferentes, ex.: infraestrutura `.claude/` separada de mudança de feature).
3. Proponha a mensagem de commit em PT-BR, curta e descritiva.
4. **Não crie o commit nem dê push** a menos que o usuário peça explicitamente essa ação — repositório é `lucaskbca/PIT-M-V1.0`, branch `main`, mesmo repo conectado ao Google AI Studio.
