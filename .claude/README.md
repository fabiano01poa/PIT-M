# `.claude/` — infraestrutura de desenvolvimento do PIT-M

Este diretório configura o Claude Code para trabalhar neste repositório. Ele guia **como desenvolver**, não faz parte do produto.

## Estrutura

```
.claude/
├── settings.json      # nega leitura/edição de arquivos de segredo
├── agents/             # especialistas (10) — só usados por quem desenvolve
└── skills/             # fluxos prontos (/feature, /bug-fix, /review, /test, /refactor, /commit)
```

## Agents — quando usar cada um

| Agent | Uso |
|---|---|
| `researcher` | Localizar código/padrão antes de mexer (rápido, barato) |
| `architect` | Decisão que toca `schema.ts` ou várias camadas do server |
| `frontend` | Implementar em `src/` |
| `backend` | Implementar em `server/` |
| `database` | Aba/coluna do Sheets, script de migração em `scripts/` |
| `tester` | Escrever/rodar teste |
| `reviewer` | Revisar mudança antes de finalizar |
| `security` | Auditar segredo/auth/input |
| `contributor` | Git, commit, PR |
| `implementer` | Implementação genérica, sem especialista claro aplicável |

Não é preciso usar todos em toda tarefa — ver "Estratégia de agents" em `CLAUDE.md`.

## Skills

`/feature`, `/bug-fix`, `/review`, `/test`, `/refactor`, `/commit` — cada um documentado no seu próprio `SKILL.md`. Existem para não precisar reexplicar o mesmo fluxo a cada pedido.

## Privacidade dos agents — importante

Os arquivos de `.claude/agents/` e `.claude/skills/` são **infraestrutura interna de desenvolvimento**, não conteúdo do produto PIT-M. Eles:

- não aparecem na UI do sistema;
- não são enviados ao navegador nem incluídos no bundle;
- não são expostos por nenhuma API da aplicação;
- não devem conter segredo, token ou credencial.

**Isso já foi verificado tecnicamente**, não é só uma convenção: o build de produção (`npm run build`) serve exclusivamente `dist/` (saída do `vite build`), e nada em `.claude/` é importado por `index.html`/`src/` — então nunca entra no bundle. O `esbuild` do backend bundla só o grafo de imports de `server/server.ts`. Em dev, o Vite nega dotfiles/dotfolders por padrão. Ou seja, `.claude/` está isolado do runtime da aplicação sem precisar de nenhuma configuração extra — só não referencie `.claude/` a partir de código de `src/` ou `server/`.

**Repositório privado vs. público**: hoje este diretório ainda não é um repositório git. Se em algum momento o repositório for versionado e tornado **público**, `.claude/agents` deixa de ser segredo por padrão — qualquer um com acesso ao repo lê esses arquivos. Isso não é um problema de segurança por si só (eles não contêm segredo), mas se o time quiser manter a estratégia de agents fora de olhos externos, a estratégia adequada é manter o repositório privado, não tentar "esconder" `.claude/` via `.gitignore` (o que quebraria a infraestrutura para o próprio time).

## Economia de tokens

- Pesquise pelo símbolo/arquivo antes de ler qualquer coisa (`researcher` é otimizado pra isso).
- Nunca cole arquivo inteiro ou log gigante numa resposta — resuma.
- Use o agent certo pra área (evita reprocessar contexto genérico demais).
- Prefira a menor alteração capaz de resolver o problema.

Ver `CLAUDE.md` para a lista completa de regras de economia de tokens do projeto.

## Como evoluir este sistema

`.claude/` é infraestrutura versionada do projeto — trate mudança relevante aqui como trabalho normal de engenharia:

- Ajuste incremental (corrigir instrução, deixar mais claro) → não precisa de versionamento formal.
- Mudança significativa em agent, skill, fluxo, segurança ou estratégia de tokens → dê bump de versão em `VERSION`/`CHANGELOG.md` na raiz (ver seção de versionamento lá). Critério: `1.0.0` → `1.1.0` (aditivo) → `2.0.0` (mudança de fluxo/estrutura).
- Ao adicionar um agent/skill novo, siga o padrão dos existentes: responsabilidade única, formato de resposta curto, proibição explícita do que não fazer.
