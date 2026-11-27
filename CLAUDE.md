# PIT-M

Sistema de logística reversa da Mecanizou — roteirização, quarentena e dashboard financeiro.

## Stack

- Frontend: React 19 + TypeScript + Vite 6 + Tailwind CSS v4 (`@tailwindcss/vite`), recharts, lucide-react, react-day-picker, xlsx.
- Backend: Express 4 num único processo (`server/server.ts`), roda via `tsx` em dev (monta o Vite em middleware mode) e é bundlado com `esbuild` em prod. Um único processo/porta serve API + frontend.
- "Banco de dados": Google Sheets via Service Account (`googleapis`) — não é SQL.
- Auth: JWT + cookie httpOnly + bcryptjs. Perfis `ADMIN` / `CX` / `OPERACAO`.
- Testes: `node:test` nativo (não é Jest/Vitest).
- Sem ESLint/Prettier — `npm run lint` é `tsc --noEmit`. Lint = typecheck.
- Alias `@/*` → raiz do projeto.

## Comandos

| Comando | O que faz |
|---|---|
| `npm run dev` | API + frontend em `http://localhost:3000` |
| `npm run lint` | `tsc --noEmit` (único lint do projeto) |
| `npm run test` | Roda todos os testes (`tests/**/*.test.ts`) |
| `npx tsx --test tests/<arquivo>.test.ts` | Roda **um** arquivo de teste — prefira isso antes da suíte inteira |
| `npm run build` | `vite build` + bundle do server com esbuild |
| `npm run start` | Roda o build de produção (`dist/server.cjs`) |
| `npx tsx scripts/<nome>.ts` | Script pontual de migração (ver `database` agent) |

Repositório: `github.com/lucaskbca/PIT-M-V1.0` (privado, branch `main`, sem PR — commit direto). É o mesmo repo conectado ao Google AI Studio, então um push daqui é o jeito de atualizar lá.

**Fluxo obrigatório de mudança**: implementar → `npm run dev` no localhost pro usuário testar → aprovação explícita do usuário → só então commit + push. Nunca commitar/dar push sem esse "aprovado" — typecheck e teste automatizado passando não substituem o teste no localhost.

## Arquitetura essencial

Backend em camadas: `server/server.ts` (rotas Express, todas envolvidas no helper `rota()` que nunca deixa um erro virar tela em branco) → `server/service.ts` (orquestração) → `server/regras.ts` (regras de negócio) + `server/db.ts` (I/O com Google Sheets, com cache e erro `SheetsIndisponivel`) → `server/schema.ts` (fonte única de verdade: abas `ABAS`, colunas `COLUNAS`, enums de status/perfil/permissão).

Frontend: `src/App.tsx` + um componente `Tab*.tsx` por módulo (Importar, Rota do dia, Quarentena, Dashboard, Cadastros, Manual) em `src/components/`. Contextos em `src/auth/AuthContext.tsx`, `src/theme/ThemeContext.tsx`, `src/components/NavegacaoContext.tsx`.

Fluxo do sistema: Importar → Rota do dia (Revisar/Baixar/Salvar) → Quarentena (Novos/Em tratativa/Finalizado) → Dashboard financeiro.

## Regras críticas

- **Nunca** commitar ou imprimir `.env` / `.env.local` (segredos: `SPREADSHEET_ID`, `GOOGLE_CLIENT_EMAIL`, `GOOGLE_PRIVATE_KEY`, `JWT_SECRET`).
- Escrita na planilha só funciona com Service Account configurada — nunca finja sucesso quando o Sheets está indisponível (já é a convenção do `rota()`/`SheetsIndisponivel`, mantenha-a).
- `server/schema.ts` é a fonte única de verdade para nomes de aba/coluna — nunca hardcode string de aba/coluna em outro lugar.
- Scripts em `scripts/*.ts` escrevem na planilha real — nunca rodar sem confirmação explícita do usuário, e sempre manter idempotentes.
- `.claude/` é infraestrutura interna de desenvolvimento: nunca é importada pelo frontend nem servida pelo backend (build de produção só serve `dist/`; ver `.claude/README.md`). Não referencie `.claude/` a partir de código de `src/` ou `server/`.

## Convenções

- Nomes de variáveis, rotas e UI em PT-BR, seguindo o restante do código.
- Tokens de cor (claro/escuro) ficam só em `src/index.css` — mude a paleta inteira ali, não componente por componente.
- Reutilize componentes/contexts existentes antes de criar novos (ver `frontend` agent).

## Estratégia de agents

Use o mínimo de agents necessário — nem toda tarefa passa por todos.

| Preciso de... | Agent |
|---|---|
| Localizar código/entender padrão antes de mexer | `researcher` |
| Decisão que toca `schema.ts` ou várias camadas do server | `architect` |
| Implementar em `server/` | `backend` |
| Implementar em `src/` | `frontend` |
| Mudar aba/coluna do Sheets ou script de migração | `database` |
| Escrever/rodar testes | `tester` |
| Revisar mudança antes de finalizar | `reviewer` |
| Checar segredo/auth/input | `security` |
| Preparar commit/PR | `contributor` |
| Implementação genérica sem especialista claro | `implementer` |

Prefira `/feature`, `/bug-fix`, `/review`, `/test`, `/refactor`, `/commit` (em `.claude/skills/`) em vez de reescrever o fluxo a cada pedido.

## Economia de tokens

- Pesquise pelo símbolo/arquivo relevante antes de ler — nunca leia o repositório inteiro sem necessidade.
- Nunca cole arquivo inteiro ou log gigante na resposta — resuma.
- Use `researcher` para exploração pesada; ele é mais barato e não despeja código.
- Não repita aqui o que já está em `.claude/agents/*.md` — informação de área fica no agent correspondente.
- Prefira a menor alteração capaz de resolver o problema; não refatore além do pedido.

## Definição de pronto

`npm run lint` limpo + teste relevante passando (arquivo específico antes da suíte completa) + sem regressão visível no fluxo afetado.
