-- ============================================================================
-- PIT-M — schema Postgres/Supabase equivalente ao banco atual (Google Sheets)
-- ============================================================================
--
-- Gerado a partir de server/schema.ts (fonte única de verdade das abas/colunas
-- hoje). Isso é só o DDL — criar essas tabelas no Supabase NÃO faz o app usar
-- Supabase sozinho: server/db.ts (e todo mundo que chama lerAba/atualizarLinha/
-- anexar/proximoId em server/service.ts) ainda fala com o Google Sheets. Ver
-- nota "PRÓXIMOS PASSOS" no fim do arquivo.
--
-- CONVENÇÕES ADOTADAS (decisões, não fatos da planilha — revise antes de rodar):
--
-- 1. IDs continuam TEXT com o prefixo sequencial de sempre ('QRT000001',
--    'USR00001'...), gerados pelo app (ver PREFIXOS em schema.ts), não por
--    identity/serial/uuid do Postgres. Não é só compatibilidade de código: são
--    os códigos que o time escreve À MÃO na peça física (ver comentário
--    "escreva na peça física — ticket · código do motivo" no drawer de
--    Quarentena) — trocar o formato quebraria esse processo físico, não só o
--    sistema.
-- 2. Nomeação de coluna: `*_em` (aberto_em, criado_em, aceito_em...) é sempre
--    timestamptz — vem de `agora()` = `new Date().toISOString()` no código
--    atual, hora exata. `data_*` (data_rota, data_solicitacao, data_acionamento,
--    data_roteirizacao, vigencia_inicio/fim) é sempre date — vem de campo de
--    calendário no formulário, sem hora. `hora_*` é time. Confira contra os
--    dados reais antes de migrar: é inferência pelo nome, não certeza.
-- 3. Enum vira `text` + `check`, não `create type ... as enum`: o app já
--    adicionou status novo várias vezes nesta mesma planilha (AGUARDANDO_IMPORT,
--    TIME_OUT, CLIENTE_COMUNICADO chegaram depois) — alterar um enum nativo do
--    Postgres pra adicionar valor é mais cerimônia que soltar um novo CHECK.
-- 4. 'SIM'/vazio da planilha vira `boolean` de verdade aqui (ativo,
--    precisa_redefinir_senha, confirmada, origem_historico).
-- 5. Foreign key só onde a relação é real E eu tenho confiança nela pelos
--    comentários de schema.ts; fica NULLABLE sempre que o próprio app já trata
--    o caso como "pode não ter" (card avulso de Quarentena sem item_id válido,
--    ponto de retorno_rota sem item casado, etc.) — não é opcional por
--    preguiça, é porque forçar NOT NULL quebraria caso que o app já suporta.
-- 6. RLS: deixado DESLIGADO de propósito. Hoje o Sheets só é acessado pela
--    Service Account do backend, nunca do browser — o equivalente aqui é o
--    Express falar com o Supabase pela service role key, também só no
--    servidor. Se um dia o Supabase client for exposto direto pro navegador,
--    isso muda e passa a precisar de policy por tabela.
-- 7. `entrada_rota`/`entrada_rota_fornecedor` são staging de import (as
--    colunas originais na planilha nem seguem snake_case — são o cabeçalho cru
--    do CSV: "Item ID", "Código de Fábrica"...). Normalizei o nome de coluna
--    pra snake_case aqui porque são só área de trabalho do import, sem o
--    problema do "escrito na peça física" do item 1 — mas se preferir manter
--    peculiaridade nenhuma sacrificada, ver nota antes da tabela.
--
-- ============================================================================


-- ────────────────────────────────────────────────────────────── usuarios ──
create table usuarios (
  usuario_id text primary key,                    -- 'USR00001' (prefixo USR, 5 dígitos)
  nome text not null,
  email text not null unique,
  senha_hash text not null,
  perfil text not null check (perfil in ('ADMIN','CX','OPERACAO','LEITURA')),
  ativo boolean not null default true,             -- Sheets: 'SIM'/'NAO'
  precisa_redefinir_senha boolean not null default false, -- Sheets: 'SIM'/vazio
  ultimo_acesso timestamptz,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
comment on table usuarios is 'Login e permissão — perfil decide o menu (ver PERMISSOES em schema.ts, fica só no código, não no banco).';


-- ─────────────────────────────────────────────────────────── fornecedores ──
create table fornecedores (
  fornecedor_id text primary key,                  -- 'FORN000001'
  nome text not null,
  endereco text,
  numero text,
  bairro text,
  cidade text,
  uf text,
  cep text,
  ativo boolean not null default true,             -- Sheets: 'SIM'/'NAO'
  criado_em timestamptz not null default now()
);


-- ────────────────────────────────────────────────────────────── clientes ──
create table clientes (
  cliente_id text primary key,                     -- 'CLI000001'
  nome text not null,
  endereco text,
  numero text,
  bairro text,
  cidade text,
  uf text,
  cep text,
  email text,
  cod_seguranca text,
  nivel text,                                       -- confirmar se é numérico nos dados reais
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index idx_clientes_nome on clientes (lower(nome));


-- ──────────────────────────────────────────────────────────────  pedidos ──
create table pedidos (
  pedido_id text primary key,
  cliente_id text references clientes (cliente_id),
  criado_em timestamptz not null default now()
);
create index idx_pedidos_cliente on pedidos (cliente_id);


-- ────────────────────────────────────────────────────────────────  lotes ──
create table lotes (
  lote_id text primary key,                        -- 'LOTE000001'
  data_rota date not null,                          -- data da OPERAÇÃO (coleta em si)
  tipo_rota text not null check (tipo_rota in ('CLIENTE','FORNECEDOR')),
  praca text not null check (praca in ('SP','MG')),
  provedor text check (provedor in ('EPJ','LALAMOVE')),
  status_lote text not null check (status_lote in ('ABERTO','FECHADO','CANCELADO')),
  motoristas text,
  km_total numeric(10,2),
  observacao text,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  atualizado_por text references usuarios (usuario_id),
  -- data em que o lote foi PLANEJADO/importado — pode ser diferente de data_rota
  -- (coluna acrescentada depois na planilha original, ver comentário em schema.ts)
  data_roteirizacao date
);
create index idx_lotes_data_rota on lotes (data_rota);
create index idx_lotes_status on lotes (status_lote);


-- ─────────────────────────────────────────────────────────  retorno_rota ──
create table retorno_rota (
  retorno_id text primary key,                     -- 'RET000001'
  provedor text,
  os text,                                          -- número da O.S. da transportadora
  ponto integer,                                    -- posição do ponto na rota (1 = saída da base)
  data_rota date,
  hora_chegada time,
  hora_finalizado time,
  item_ids text,                                    -- IDs do ponto, separados (pode ter vários)
  cliente_nome text,
  endereco text,
  status_transportadora text,                        -- cru, sem enum nosso (ver nota da convenção 3)
  ocorrencia text,                                    -- cru: "Sucesso"/"Erro"/o que a transportadora mandar
  observacao text,
  recebido_por text,
  entregador text,
  arquivo_origem text,
  importado_em timestamptz not null default now(),
  importado_por text references usuarios (usuario_id)
);
create index idx_retorno_rota_data on retorno_rota (data_rota);
comment on table retorno_rota is
  'O que a transportadora devolveu sobre a rota, 1 linha por PONTO do relatório dela (não por item). '
  'NUNCA decide sozinha se uma tentativa falhou — quem decide é a extração de estoque (ver itens.status_item). '
  'Só explica o PORQUÊ do item que já caiu na Auditoria.';


-- ─────────────────────────────────────────────────────────────────  itens ──
create table itens (
  item_id text primary key,
  origem text,
  protocolo text,
  pedido text,                                      -- número do pedido como veio da extração (texto livre)
  cliente_id text references clientes (cliente_id),
  pedido_id text references pedidos (pedido_id),
  oficina text,
  nivel text,
  peca text,
  marca text,
  codigo_fabrica text,
  motivo text,
  descricao_motivo text,
  status_solicitacao text,
  metodo_estorno text,
  valor_solicitado numeric(12,2),
  valor_estornado numeric(12,2),
  data_solicitacao date,
  endereco_coleta text,
  bairro text,
  cidade text,
  uf text,
  cep text,
  praca text check (praca in ('SP','MG')),
  modal text check (modal in ('CARRO','MOTO')),
  status_item text not null check (status_item in (
    'AGUARDANDO_IMPORT','AGUARDANDO_AUDITORIA','PENDENTE','EM_ROTA','COLETADO',
    'QUARENTENA','BAIXADO','CANCELADO','LEMBRETE_LALAMOVE','VALIDACAO_ESTOQUE'
  )),
  lote_id_atual text references lotes (lote_id),
  qtd_tentativas integer not null default 0,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  atualizado_por text references usuarios (usuario_id)
);
create index idx_itens_status on itens (status_item);
create index idx_itens_praca on itens (praca);
create index idx_itens_cliente on itens (cliente_id);
create index idx_itens_pedido on itens (pedido_id);
create index idx_itens_lote_atual on itens (lote_id_atual);
comment on table itens is
  'Estado atual de cada peça no fluxo. status_item é a máquina de estados central do sistema — ver o comentário '
  'completo de cada valor em server/schema.ts (STATUS_ITEM), não repetido aqui por ser longo.';


-- ───────────────────────────────────────────────────────────────  paradas ──
create table paradas (
  parada_id text primary key,                      -- 'PAR000001'
  lote_id text references lotes (lote_id),
  item_ids text,                                     -- Item IDs do ponto, delimitados (1 parada pode ter vários)
  endereco text,
  bairro text,
  cidade text,
  uf text,
  cep text,
  nome_cliente text,
  cod_seguranca text,
  email text,
  numero_nota text,                                  -- = item_ids.join(' - '), enviado como "Nº Nota" pra transportadora
  descricao_itens text,
  modal text check (modal in ('CARRO','MOTO')),
  valor_corrida_total numeric(12,2),
  data_finalizado date,
  origem_historico boolean not null default false,   -- Sheets: 'SIM'/vazio — linha importada do sistema antigo
  criado_em timestamptz not null default now(),
  codigo_lalamove text,                               -- vazio = despacho Lalamove ainda não registrado
  valor_estimado_tarifa numeric(12,2)                 -- estimativa original, gravada no "Salvar Rota"; nunca sobrescrita
);
create index idx_paradas_lote on paradas (lote_id);


-- ───────────────────────────────────────────────────────  lalamove_avulso ──
create table lalamove_avulso (
  corrida_id text primary key,                     -- 'LLA000001'
  data_acionamento date,
  solicitante text,
  tipo_logistica text check (tipo_logistica in (
    'Retirada no Cliente','Envio Para o Fornecedor','Envio para o Cliente',
    'Coleta no Fornecedor','Outro'
  )),
  descricao_outro text,
  destinatario text,
  -- domínio PRÓPRIO do Lalamove avulso (categoria de veículo), diferente do
  -- `modal` CARRO/MOTO usado em itens/paradas/tarifas — não confundir as duas colunas.
  modal text check (modal in ('Lalago','LalaPro','Carro','Utilitario','Van','Caminhão')),
  ids text,                                          -- Item IDs da corrida, delimitados
  quantidade_id integer,
  codigo_logistica text,
  valor_corrida numeric(12,2),
  valor_por_id numeric(12,2),
  praca text check (praca is null or praca in ('SP','MG')),         -- vazio nas linhas de histórico importado
  tipo_rota text check (tipo_rota is null or tipo_rota in ('CLIENTE','FORNECEDOR')),
  origem text check (origem in ('MANUAL','HISTORICO_IMPORTADO')),
  criado_em timestamptz not null default now(),
  -- 'SIM' = virou acionamento de verdade e entra no Dashboard; false = rascunho
  -- de "Gerar rota" (código já existe, itens ainda pendentes)
  confirmada boolean not null default false
);


-- ────────────────────────────────────────────────────────  acionamentos ──
create table acionamentos (
  acionamento_id text primary key,                 -- 'ACI000001'
  item_id text references itens (item_id),
  lote_id text references lotes (lote_id),
  parada_id text references paradas (parada_id),
  tentativa_numero integer,
  modal text check (modal in ('CARRO','MOTO')),
  data_acionamento date,
  data_finalizado date,
  valor_corrida numeric(12,2),
  conciliacao_estoque text,                          -- confirmar domínio exato contra os dados reais
  id_externo_provedor text,
  origem_historico boolean not null default false,   -- Sheets: 'SIM'/vazio
  criado_em timestamptz not null default now(),
  -- veredito da transportadora sobre ESTA tentativa, copiado de retorno_rota no
  -- import do relatório dela (cópia de propósito — ver comentário na tabela
  -- retorno_rota). Cru, sem enum: retorno_status/retorno_ocorrencia espelham
  -- exatamente o que a transportadora mandou.
  retorno_status text,
  retorno_ocorrencia text,
  retorno_observacao text,
  retorno_id text references retorno_rota (retorno_id)   -- vazio = nenhum relatório cobrindo esta tentativa
);
create index idx_acionamentos_item on acionamentos (item_id);
create index idx_acionamentos_lote on acionamentos (lote_id);
create index idx_acionamentos_parada on acionamentos (parada_id);
create index idx_acionamentos_retorno on acionamentos (retorno_id);


-- ─────────────────────────────────────────────────────────────  quarentena ──
create table quarentena (
  quarentena_id text primary key,                  -- 'QRT000001' — escrito à mão na peça física
  -- nullable: card "avulso" (identificado no recebimento, sem passar pela
  -- rota) pode ter item_id que nunca chega a bater com nenhuma linha de itens.
  item_id text references itens (item_id),
  tipo_abertura text not null check (tipo_abertura in ('AUDITORIA_PRE_ROTA','POS_COLETA_AVULSO')),
  motivo_principal text not null,
  primeira_observacao text not null,
  cliente_nome text,
  endereco text,
  status text not null check (status in ('NOVO','EM_TRATATIVA','TIME_OUT','FINALIZADO')),
  aberto_em timestamptz not null default now(),
  aberto_por text references usuarios (usuario_id),
  aceito_em timestamptz,
  aceito_por text references usuarios (usuario_id),
  finalizado_em timestamptz,
  resolucao_tipo text check (resolucao_tipo is null or resolucao_tipo in ('RESOLVIDO','REACIONAR','CLIENTE_COMUNICADO')),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  identificado_em date,                              -- desde quando o problema existe de verdade (pode ser retroativo)
  -- TIME_OUT: card EM_TRATATIVA sem resposta em 15 dias entra sozinho (regra
  -- roda no app, não no banco — ver precisaTimeout em service.ts); só sai com
  -- "Cliente Comunicado".
  timeout_em timestamptz,
  comunicado_final_em timestamptz
);
create index idx_quarentena_status on quarentena (status);
create index idx_quarentena_item on quarentena (item_id);


-- ──────────────────────────────────────────────────────  quarentena_eventos ──
create table quarentena_eventos (
  evento_id text primary key,                      -- 'EVT000001'
  quarentena_id text not null references quarentena (quarentena_id),
  autor text,
  texto text not null,
  criado_em timestamptz not null default now()
);
create index idx_quarentena_eventos_card on quarentena_eventos (quarentena_id);


-- ──────────────────────────────────────────────────────  validacao_estoque ──
create table validacao_estoque (
  validacao_id text primary key,                   -- 'VAL000001'
  item_id text references itens (item_id),
  cliente_nome text,
  endereco text,
  praca text check (praca is null or praca in ('SP','MG')),
  peca text,
  observacao text,
  status text not null check (status in ('PENDENTE','ENCONTRADO','NAO_ENCONTRADO','CANCELADO')),
  aberto_em timestamptz not null default now(),
  aberto_por text references usuarios (usuario_id),
  resolvido_em timestamptz,
  resolvido_por text references usuarios (usuario_id),
  resultado_observacao text,
  quarentena_id text references quarentena (quarentena_id),  -- preenchido se virou card de quarentena
  criado_em timestamptz not null default now()
);
create index idx_validacao_estoque_item on validacao_estoque (item_id);
create index idx_validacao_estoque_quarentena on validacao_estoque (quarentena_id);


-- ────────────────────────────────────────────────────  devolucoes_fornecedor ──
create table devolucoes_fornecedor (
  devolucao_id text primary key,                   -- 'DEVF000001'
  fornecedor_id text references fornecedores (fornecedor_id),
  ordens_internas text,
  notas text,
  status_devolucao text not null check (status_devolucao in ('PENDENTE','ROTEIRIZADA','CANCELADA')),
  lote_id text references lotes (lote_id),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  modal text check (modal in ('CARRO','MOTO'))
);


-- ─────────────────────────────────────────────────────────────  tarifas ──
create table tarifas (
  tarifa_id text primary key,                      -- 'TAR000001'
  modal text check (modal in ('CARRO','MOTO')),
  provedor text check (provedor in ('EPJ','LALAMOVE')),
  praca text check (praca in ('SP','MG')),
  valor numeric(12,2) not null,
  vigencia_inicio date,
  vigencia_fim date,
  criado_em timestamptz not null default now()
);


-- ───────────────────────────────────────────────────────────  modal_excecoes ──
create table modal_excecoes (
  -- sem ID próprio na planilha original: peca_chave (normalizado) já é único.
  peca_chave text primary key,
  peca_exemplo text not null,                        -- nome como veio, só pra leitura humana
  modal text not null check (modal in ('CARRO','MOTO')),
  definido_por text references usuarios (usuario_id),
  definido_em timestamptz not null default now()
);
comment on table modal_excecoes is
  'Correção manual de classificação de modal feita na tela — passa na frente de classificarModal() no código.';


-- ─────────────────────────────────────────────────────  solicitacoes_acesso ──
create table solicitacoes_acesso (
  solicitacao_id text primary key,                 -- 'SOL000001'
  nome text not null,
  email text not null,
  justificativa text,
  perfil_sugerido text,                              -- sugestão de quem pediu, não necessariamente um PERFIL válido
  status text not null check (status in ('PENDENTE','APROVADA','RECUSADA')),
  criado_em timestamptz not null default now(),
  decidido_em timestamptz,
  decidido_por text references usuarios (usuario_id)
);


-- ──────────────────────────────────────────────────────  lembretes_lalamove ──
create table lembretes_lalamove (
  lembrete_id text primary key,                    -- 'LEM000001'
  item_id text references itens (item_id),
  cliente_nome text,
  endereco text,
  praca text check (praca in ('SP','MG')),
  tipo_rota text check (tipo_rota in ('CLIENTE','FORNECEDOR')),
  peca text,
  observacao text,
  origem text not null check (origem in ('AUDITORIA','AVULSO','QUARENTENA')),
  status text not null check (status in ('ABERTO','ACIONADO','CANCELADO')),
  aberto_em timestamptz not null default now(),
  aberto_por text references usuarios (usuario_id),
  acionado_em timestamptz,
  acionado_por text references usuarios (usuario_id),
  corrida_id text references lalamove_avulso (corrida_id),   -- preenchido quando "Acionar" gera a corrida
  criado_em timestamptz not null default now()
);
create index idx_lembretes_lalamove_status on lembretes_lalamove (status);
create index idx_lembretes_lalamove_item on lembretes_lalamove (item_id);


-- ───────────────────────────────────────────────────────────  entrada_rota ──
-- Staging do import do CSV de rota cliente. Cabeçalho ORIGINAL na planilha é
-- literalmente o texto do CSV ("Item ID", "Código de Fábrica"...), sem
-- snake_case — normalizado aqui porque é só área de trabalho, some/recria a
-- cada import, e não tem o problema do "escrito na peça física" (nota 1 do
-- topo do arquivo). Se preferir preservar o cabeçalho exato da planilha,
-- troque os nomes de coluna abaixo pelos originais entre aspas duplas.
create table entrada_rota (
  protocolo text,
  pedido text,
  item_id text,
  oficina text,
  nivel text,
  peca text,
  marca text,
  codigo_fabrica text,
  motivo text,
  descricao_motivo text,
  status text,
  metodo_estorno text,
  valor_solicitado numeric(12,2),
  valor_estornado numeric(12,2),
  data_solicitacao date,
  endereco_coleta text,
  bairro text,
  cidade text,
  uf text,
  cep text
);


-- ──────────────────────────────────────────────────  entrada_rota_fornecedor ──
create table entrada_rota_fornecedor (
  fornecedor text,
  oi text,                                          -- "O.I" na planilha original
  notas text
);


-- ============================================================================
-- PRÓXIMOS PASSOS (fora do escopo deste arquivo — não fiz nada disso ainda)
-- ============================================================================
--
-- Este arquivo só cria a estrutura vazia. Faltam, cada um sendo uma decisão
-- própria antes de eu mexer em qualquer coisa:
--
-- 1. Migrar os DADOS de cada aba do Sheets pra essas tabelas (script de
--    extração + INSERT, ou o importador de CSV/planilha do próprio Supabase).
-- 2. Reescrever server/db.ts pra falar com o Postgres/Supabase (via `pg` ou
--    o client `@supabase/supabase-js`) no lugar do googleapis — é o único
--    lugar que sabe ler/escrever "linha de aba" hoje, então em teoria o resto
--    de server/service.ts nem precisaria mudar MUITO, mas são ~2500 linhas
--    chamando lerAba/atualizarLinha/anexar/proximoId e cada chamada merece
--    ser revisitada, não só recompilada.
-- 3. proximoId() hoje escaneia a aba inteira procurando o maior ID com aquele
--    prefixo (ver server/db.ts) — em SQL isso vira ou uma sequence por
--    prefixo, ou um `select max(...)` com lock, e precisa de decisão sobre
--    concorrência (dois usuários criando quarentena ao mesmo tempo).
-- 4. Decidir se a virada é big-bang (para tudo, migra, troca) ou com um
--    período de escrita dupla (Sheets + Supabase) pra validar sem risco antes
--    de desligar o Sheets de vez.
-- 5. .env ganha as credenciais do Supabase (connection string ou
--    SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY) — nunca comitar isso, mesma
--    regra que já vale pra GOOGLE_CLIENT_EMAIL/GOOGLE_PRIVATE_KEY hoje.
-- ============================================================================
