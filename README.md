# PIT-M

Sistema de logística reversa da Mecanizou — roteirização, quarentena e
dashboard financeiro. React + TypeScript + Express, banco de dados no
Google Sheets.

## Como rodar

1. `npm install`
2. Suba `Banco de Dados - Nova Versão.xlsx` (pasta acima) pro Google Sheets
   — **use "Inserir aba" / importar como novo arquivo, nunca "Substituir
   planilha" em cima de algo que já tem dados**.
3. Copie `.env.example` para `.env.local` e preencha:
   - `SPREADSHEET_ID`: o ID da planilha (na URL do Sheets)
   - `GOOGLE_CLIENT_EMAIL` / `GOOGLE_PRIVATE_KEY`: credenciais da Service
     Account (só leitura funciona sem isso — nenhuma gravação funciona sem
     Service Account, e o app avisa disso, nunca finge sucesso)
   - Compartilhe a planilha com o e-mail da Service Account, como Editor
   - `JWT_SECRET`: qualquer string aleatória
4. `npm run dev` — abre em `http://localhost:3000`
5. Primeiro acesso: `lucas.pereira@mecanizou.com` / `Mudar@123`.

## Como rodar as migrações pontuais (`scripts/`)

Scripts de uso único, feitos pra rodar uma vez com `npx tsx scripts/<nome>.ts`
e serem idempotentes (rodar de novo não faz nada se já foi aplicado):
- `atualizar-admin.ts`: troca o e-mail do admin inicial pro e-mail real.
- `aplicar-schema-novo.ts`: cria a aba `solicitacoes_acesso` e acrescenta a
  coluna `modal` no fim de `devolucoes_fornecedor` — sem tocar em dado
  existente. Já rodado nesta planilha; só precisa rodar de novo numa cópia
  nova do banco.

## Fluxo do sistema

Importar (cole a extração em `entrada_rota`/`entrada_rota_fornecedor` e
processe) → Rota do dia (Revisar → Baixar → Salvar) → Quarentena (Novos →
Em tratativa → Finalizado) → Dashboard financeiro. Perfis: **ADMIN** (tudo),
**CX** (só Quarentena), **OPERACAO** (Importar + Rota do dia). Quem não tem
login pode pedir acesso na própria tela de login — o pedido cai em
Cadastros & usuários pro admin aprovar (já criando o usuário) ou recusar.

## Design

O layout segue o canvas aprovado:
https://claude.ai/code/artifact/37237908-078e-4f6b-89a5-6ccb7027b9c8
Os tokens de cor (claro/escuro) estão em `src/index.css` — mude só ali pra
ajustar a paleta em todo o sistema de uma vez.

## O que ainda não está aqui

- Edição de endereço de item / exclusão de item da rota (botões existem na
  tela, ação ainda não está ligada ao backend)
- Cadastro de endereço de fornecedor pela tela (hoje só via planilha)
- Deploy de produção (`npm run build && npm start`) não foi testado neste
  ambiente — só o `tsc --noEmit`, que está limpo
