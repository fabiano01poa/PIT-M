# Histórico do projeto PIT-M

Resumo de tudo que foi decidido e construído na conversa que deu origem a
este projeto — não é o log bruto do chat (não há como exportar isso), é um
registro do raciocínio e das decisões, pra qualquer sessão futura (sua ou de
uma IA) entender o "porquê" sem precisar reconstruir do zero.

## Contexto e decisão de partida

O sistema antigo (pasta `Mecaniroute new model claude_beta1.0`) tinha
problemas estruturais no banco ("o ER do banco de dados"). Decisão: **rebuild
completo do zero** — banco novo e sistema novo — em vez de mais um remendo.

## 1. Banco de dados novo

Fonte: `Sources Extração BD - Lucas.xlsx` (extração do banco antigo,
reformulada por você pra conter só o necessário). Abas de origem confirmadas
com você: `ENTRADA_ROTA`, `TEMPLATE_EPJ`, `TEMPLATE_CLIENTE_AGRUPADO_SP`,
`ENTRADA_ROTA_FORNCEDOR`, `TEMPLATE_FORNECEDOR_AGRUPADO_SP`,
`HISTORICO_AGRUPADO_SP`, `HISTORICO_SEPARADO_SP`, `HISTORICO_MG`,
`TEMPLATE_LALAMOVE`.

**Regra de entidade que você corrigiu**: um Item ID pertence a exatamente 1
cliente; 1 cliente pode ter vários Pedidos, cada Pedido com vários Item IDs —
validei contra os dados reais (zero conflitos) antes de normalizar.

**Schema final** (`Banco de Dados - Nova Versão.xlsx`, depois replicado em
`server/schema.ts`): `usuarios`, `clientes`, `pedidos`, `itens`, `lotes`,
`paradas`, `acionamentos`, `quarentena`, `quarentena_eventos`, `fornecedores`,
`devolucoes_fornecedor`, `tarifas`, `estoque_ids`, `entrada_rota`,
`entrada_rota_fornecedor`, `solicitacoes_acesso` (adicionada depois, rodada
de correções). Convenção: linha 1 = nome da aba, linha 2 = descrição, linha 3
em branco, linha 4 = cabeçalho, dados a partir da linha 5 — mesma do sistema
antigo, não inventei nova.

**Migração dos dados**: 2.024 itens, 974 paradas, 2.106 acionamentos, 11
lotes sintéticos, 544 clientes, 196 pedidos, 66.388 IDs de estoque. Fornecedor
e MG entraram como abas de fluxo, mas sem histórico de execução real (só a
estrutura, prontas pra receber dado). Tarifa: Moto R$14 fixo; Carro R$48 até
20/08/2026, R$38 a partir de 21/08/2026 (por vigência, nunca hardcoded no
código).

**Regras de negócio decididas**:
- Classificação de modal (Carro/Moto) é por **prefixo** da peça normalizada
  (sem acento/espaço/hífen), contra uma lista fechada — não é "contém em
  qualquer posição". Isso resolve o caso "kit de amortecedor" e "bucha da
  bandeja" não virarem Carro por engano.
- Quarentena tem 2 origens (`AUDITORIA_PRE_ROTA` na roteirização,
  `POS_COLETA_AVULSO` no recebimento) e resolução final `RESOLVIDO` (item
  fecha) ou `REACIONAR` (item volta pra PENDENTE, item de CX aprovando nova
  tentativa).
- Perfis de acesso: **ADMIN** (tudo), **CX** (só Quarentena), **OPERACAO**
  (Importar + Rota do dia) — mais simples que o antigo (ADMIN/OPERACAO/
  FINANCEIRO/ATENDIMENTO/LEITURA), decisão sua pra reduzir a granularidade.

## 2. Design

Canvas publicado (mockups estáticos, 4 telas + toggle claro/escuro):
https://claude.ai/code/artifact/37237908-078e-4f6b-89a5-6ccb7027b9c8

Decisões de marca: azul `#2A5CFA` (claro) / `#5B8CFF` (escuro), fontes Sora
(títulos) + Plus Jakarta Sans (corpo), sidebar fixa, sem cards com borda
lateral colorida (evitar "cara de IA genérica"), ícones sempre SVG (nunca
emoji). Você aprovou esse direcionamento e pediu pra manter, só reforçando
que o modo escuro tinha que existir de verdade — os tokens de cor viraram
variáveis CSS reais em `src/index.css`, trocando com a classe `.dark`.

## 3. Sistema (este projeto, `pit-m`)

Stack: React 19 + TypeScript + Tailwind v4 (front), Express + googleapis
(back), mesmo padrão de I/O do sistema antigo (`lerAba`/`anexar`/
`atualizarLinha` sempre confirmando `updatedCells > 0`, nunca fingindo
sucesso). JWT + cookie pra sessão, bcrypt pra senha.

Fluxo: Importar → Rota do dia (Revisar → Baixar → Salvar) → Quarentena
(Novos → Em tratativa → Finalizado) → Dashboard financeiro.

## 4. Rodada de correções (pós-primeira entrega)

Bugs reais encontrados e corrigidos:
- **MG baixando dado de SP**: "Baixar rota" reaproveitava a prévia da praça
  anterior em vez de buscar de novo — corrigido, sempre busca fresco.
- **Troca Fornecedor↔Cliente bagunçando a tela**: condição de corrida (sem
  trava contra resposta antiga chegando depois da nova) + a aba Fornecedor
  nunca esteve realmente ligada aos dados de `devolucoes_fornecedor` — os
  dois foram corrigidos.
- **Dashboard quebrando** (`Cannot read properties of undefined`): faltava
  blindagem contra campo numérico ausente na resposta da API (causa mais
  provável: servidor rodando com código antigo, sem reiniciar).

Features adicionadas: aba `solicitacoes_acesso` + fluxo de "solicitar
cadastro" na tela de login com aprovação pelo admin; autocomplete de
cliente→endereço na Quarentena; motivo "Outro" nos formulários; data por
status nos cards de Quarentena; KPIs de Valor total das peças e Margem
operacional no Dashboard; indicador de "pontos que não compensaram"; clique
numa barra do gráfico abre a relação do dia com exportação; filtros de
período (Semanal/Quinzenal/Mensal/Trimestral/Todos/manual) + tipo de rota +
praça refletindo em tudo; botão "Descartar lote pendente" na Rota do dia.

Scripts de migração pontual (`scripts/`, rodar com `npx tsx scripts/<nome>.ts`,
idempotentes): `atualizar-admin.ts` (trocou o e-mail do admin inicial pro seu
e-mail real) e `aplicar-schema-novo.ts` (criou a aba `solicitacoes_acesso` e
a coluna `modal` em `devolucoes_fornecedor` na planilha viva).

## Pendências conhecidas (não escondidas, documentadas também no README)

- Editar endereço / excluir item da rota do dia: botão existe, ação ainda
  não ligada ao backend.
- Cadastro de endereço de fornecedor pela tela: hoje só via planilha.
- Deploy de produção (`npm run build && npm start`): não testado neste
  ambiente, só o `tsc --noEmit` (limpo).
- **`SPREADSHEET_ESTOQUE_ID` ausente no ambiente do Google AI Studio**
  (2026-11-06): a leitura da planilha de estoque externa (setor Genericos da
  Quarentena) funciona em localhost (`.env.local` configurado aqui, 69.542
  linhas lidas certo) mas falha no AI Studio porque lá o ambiente tem config
  de variáveis/segredos própria, separada do `.env.local` local (que nunca é
  commitado — está no `.gitignore`, então o push não leva essa variável).
  **Ação pendente**: entrar nas configurações de ambiente/secrets do projeto
  no Google AI Studio e adicionar `SPREADSHEET_ESTOQUE_ID` lá, com o mesmo
  valor já usado no `.env.local` local. Não precisa de `ESTOQUE_GID_ABA`
  (tem default no código) a menos que a aba de destino tenha mudado de gid.

## Onde estão as coisas

- Banco: `Nova Versão Reestruturada/Banco de Dados - Nova Versão.xlsx`
  (referência local — a fonte real é a planilha do Google Sheets já subida).
- Sources originais: `Nova Versão Reestruturada/Sources Extração BD - Lucas.xlsx`.
- Sistema: `Nova Versão Reestruturada/pit-m/` (este projeto).
- Design: link do canvas acima (`claude.ai/code/artifact/...`).
