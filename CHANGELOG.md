# Changelog do sistema `.claude/`

Este changelog documenta a evolução da infraestrutura de desenvolvimento assistido por IA (`CLAUDE.md`, `.claude/agents/`, `.claude/skills/`, `.claude/settings.json`) — **não** é o changelog da aplicação PIT-M.

Versionamento: bump só em mudança significativa (novo/removido agent ou skill, mudança de fluxo, de segurança ou de estratégia de token). Correção de texto não gera bump.

## [1.0.0] - 2026-09-09

Criação inicial do sistema:

- `CLAUDE.md` enxuto com stack, comandos, arquitetura essencial, regras críticas e estratégia de agents/tokens.
- 10 agents especializados (`architect`, `researcher`, `implementer`, `reviewer`, `tester`, `security`, `frontend`, `backend`, `database`, `contributor`), adaptados à stack real (React+Vite / Express / Google Sheets via googleapis).
- 6 skills (`/feature`, `/bug-fix`, `/review`, `/test`, `/refactor`, `/commit`) orquestrando os agents acima.
- `.claude/settings.json` negando leitura/edição de `.env`, `.env.*`, `secrets/**`, `credentials/**`, `private/**`.
- `.claude/README.md` documentando a infraestrutura, incluindo a verificação de que `.claude/` nunca é servido pelo build/runtime da aplicação.
