---
name: review
description: Revisar as mudanças pendentes do PIT-M (bugs, regressão, segurança, performance, arquitetura, testes ausentes) sem alterar nenhum arquivo.
---

# /review

Aciona o agent `reviewer` sobre a mudança atual (diff pendente, ou os arquivos indicados pelo usuário).

Não modifica nenhum arquivo — só relata, no formato `[P0/P1/P2/P3] arquivo:linha — problema → correção recomendada`, ou `No blocking findings.` se não houver achado relevante.

Se a mudança envolver segredo, autenticação ou input externo, considere também acionar o agent `security` em paralelo.
