-- Schema Postgres do PIT-M (Supabase) — substitui o "banco" em Google Sheets.
-- Gerado a partir de server/schema.ts (ABAS/COLUNAS/enums). Ver plano da
-- migração: scripts/migrar-dados-sheets-para-supabase.ts faz a carga de dados.
--
-- DECISÃO DE TIPAGEM: toda coluna que não é chave primária/estrangeira nem um
-- domínio de status fechado fica TEXT — exatamente como já era no Sheets (lá
-- nunca existiu tipo real; todo valor que o app lê/escreve já é string, e
-- `regras.ts` já faz seu próprio parse de número/data a partir de texto). Isso
-- evita inventar uma camada de conversão de formato que não existe hoje e que
-- só adicionaria risco sem necessidade: datas em formato ISO (`aaaa-mm-dd`)
-- continuam comparáveis como texto (ordem lexicográfica = ordem cronológica).
-- Só usamos tipo nativo onde isso compra proteção real: TEXT PRIMARY KEY/
-- REFERENCES para integridade referencial (os próprios IDs de negócio, ex.
-- "LOTE000046" — sem surrogate key separado) e ENUM nativo para os domínios
-- fechados de status/perfil (que já são strings fixas — o driver devolve
-- enum como texto puro, não muda o contrato de tipo nenhum).
--
-- NORMALIZAÇÃO: colunas que hoje guardam lista de IDs numa célula só
-- (1FN) viram tabela de junção; a cópia de `acionamentos.retorno_*`
-- (duplicação, mesmo risco de anomalia de atualização) vira VIEW com JOIN,
-- pra nenhum dado redundante ficar de fato gravado. (Auditados com os dados
-- reais: `itens.cliente_id` NÃO é derivável de pedidos — ver comentário em itens.) As VIEWs abaixo reconstroem o
-- formato exato que o código em server/service.ts já espera (coluna
-- "achatada", incluindo a lista separada por ";") — ver comentário em cada
-- uma. RLS habilitada sem política (default-deny) em toda tabela real: o
-- backend conecta direto com role privilegiada (nunca via PostgREST/anon
-- key), então isso não afeta o app, só fecha a exposição automática que o
-- Supabase dá por padrão a tabela pública sem RLS.

-- ───────────────────────────────────────────────────────────── enums

create type perfil_enum as enum ('ADMIN','CX','OPERACAO','LEITURA','ESTOQUE','LOGISTICA');
create type status_item_enum as enum (
  'AGUARDANDO_IMPORT','AGUARDANDO_AUDITORIA','PENDENTE','EM_ROTA','COLETADO',
  'QUARENTENA','BAIXADO','CANCELADO','CLIENTE_MANTEVE_PECA','LEMBRETE_LALAMOVE','VALIDACAO_ESTOQUE'
);
create type status_lote_enum as enum ('ABERTO','FECHADO','CANCELADO');
create type status_devolucao_fornecedor_enum as enum ('PENDENTE','ROTEIRIZADA','CANCELADA');
create type status_quarentena_enum as enum ('NOVO','EM_TRATATIVA','TIME_OUT','COMUNICADO','FINALIZADO');
create type status_quarentena_fornecedor_enum as enum ('NOVO','FINALIZADO');
create type status_lembrete_enum as enum ('ABERTO','ACIONADO','CANCELADO');
create type origem_lembrete_enum as enum ('AUDITORIA','AVULSO','QUARENTENA');
create type status_validacao_enum as enum ('PENDENTE','ENCONTRADO','NAO_ENCONTRADO','CANCELADO');
create type tipo_abertura_quarentena_enum as enum ('AUDITORIA_PRE_ROTA','POS_COLETA_AVULSO');
create type resolucao_quarentena_enum as enum ('RESOLVIDO','REACIONAR','CLIENTE_COMUNICADO','ESTOQUE_GENERICO');
create type status_solicitacao_acesso_enum as enum ('PENDENTE','APROVADA','RECUSADA');
create type tipo_mecanilog_enum as enum ('COMUM_LOG','INTERIOR_LOG');
create type status_mecanilog_enum as enum (
  'REGISTRADO','EM_RECEBIMENTO','AGUARDANDO_ESTOQUE','PRONTO_EMBALAGEM',
  'LIBERADO_ACIONAMENTO','PRONTO_ENVIO','DESPACHADO'
);
create type origem_generico_enum as enum ('QUARENTENA','LOGISTICA','AVULSO');
create type status_envio_generico_enum as enum ('PENDENTE','ENVIADO','ERRO');
create type origem_lalamove_avulso_enum as enum ('MANUAL','HISTORICO_IMPORTADO');
-- Status/ocorrência da transportadora e tipo_logistica/modal do Lalamove
-- avulso ficam TEXT de propósito (não enum): são vocabulário livre/externo
-- (ver comentário em server/schema.ts — "sem enum nosso: a lista é da
-- transportadora e um valor novo do lado dela não pode quebrar o import").

-- ───────────────────────────────────────────────────────────── raiz

create table clientes (
  _ordem bigint generated always as identity,
  cliente_id text primary key,
  nome text, endereco text, numero text, bairro text, cidade text, uf text, cep text,
  email text, cod_seguranca text, nivel text,
  criado_em text, atualizado_em text
);

create table fornecedores (
  _ordem bigint generated always as identity,
  fornecedor_id text primary key,
  nome text, endereco text, numero text, bairro text, cidade text, uf text, cep text,
  ativo text, criado_em text
);

create table usuarios_base (
  _ordem bigint generated always as identity,
  usuario_id text primary key,
  nome text, email text, senha_hash text, perfil perfil_enum,
  ativo text, precisa_redefinir_senha text, ultimo_acesso text,
  criado_em text, atualizado_em text
);
alter table usuarios_base enable row level security;

create table permissoes_catalogo (
  chave text primary key,
  rotulo text not null,
  sensivel boolean not null default false
);
-- Seed feito pelo script de criação a partir de PERMISSOES_DISPONIVEIS (server/schema.ts).

create table usuario_permissoes (
  usuario_id text not null references usuarios_base(usuario_id) on delete cascade,
  permissao_chave text not null references permissoes_catalogo(chave),
  primary key (usuario_id, permissao_chave)
);
alter table usuario_permissoes enable row level security;

-- VIEW de compatibilidade: expõe `permissoes_customizadas` como a mesma
-- string CSV que auth.ts já lê via parsePermissoesCustomizadas (server/schema.ts)
-- — zero mudança em auth.ts. Lista vazia = null/''  (sem customização).
create view usuarios with (security_invoker = true) as
  select
    u.*,
    coalesce((
      select string_agg(up.permissao_chave, ',' order by up.permissao_chave)
      from usuario_permissoes up where up.usuario_id = u.usuario_id
    ), '') as permissoes_customizadas
  from usuarios_base u;

-- ───────────────────────────────────────────────────────────── pedidos / itens

create table pedidos (
  _ordem bigint generated always as identity,
  pedido_id text primary key,
  cliente_id text references clientes(cliente_id),
  criado_em text
);

-- cliente_id continua gravado em itens: a auditoria dos dados reais mostrou que
-- pedido -> cliente NÃO é dependência funcional aqui (42 itens discordam do
-- cliente do seu pedido e 178 não têm pedido nenhum); o cliente do item é um
-- fato do próprio item, e service.ts usa item.cliente_id em dezenas de lugares.
create table itens (
  _ordem bigint generated always as identity,
  item_id text primary key,
  origem text, protocolo text, pedido text,
  pedido_id text, -- FK 'not valid' no fim do arquivo (histórico tem item sem pedido cadastrado)
  cliente_id text references clientes(cliente_id),
  oficina text, nivel text, peca text, marca text, codigo_fabrica text,
  motivo text, descricao_motivo text, status_solicitacao text,
  metodo_estorno text, valor_solicitado text, valor_estornado text, data_solicitacao text,
  endereco_coleta text, bairro text, cidade text, uf text, cep text,
  praca text, modal text, status_item status_item_enum,
  lote_id_atual text, qtd_tentativas text,
  criado_em text, atualizado_em text, atualizado_por text
);
alter table itens enable row level security;
create index idx_itens_pedido_id on itens(pedido_id);
create index idx_itens_cliente_id on itens(cliente_id);
create index idx_itens_status_item on itens(status_item);

-- ───────────────────────────────────────────────────────────── rota

create table lotes (
  _ordem bigint generated always as identity,
  lote_id text primary key,
  data_rota text, tipo_rota text, praca text, provedor text, status_lote status_lote_enum,
  motoristas text, -- confirmado morto (sempre '', nunca lido) — migra como está, fora de escopo remover agora
  km_total text, observacao text,
  criado_em text, atualizado_em text, atualizado_por text, data_roteirizacao text
);
alter table lotes enable row level security;
create index idx_lotes_status_lote on lotes(status_lote);

-- Base SEM item_ids (1FN): lista de IDs numa célula -> tabela de junção parada_itens.
create table paradas_base (
  _ordem bigint generated always as identity,
  parada_id text primary key,
  lote_id text references lotes(lote_id),
  endereco text, bairro text, cidade text, uf text, cep text,
  nome_cliente text, cod_seguranca text, email text, numero_nota text, descricao_itens text,
  modal text, valor_corrida_total text, data_finalizado text, origem_historico text,
  criado_em text, codigo_lalamove text, valor_estimado_tarifa text
);
alter table paradas_base enable row level security;
create index idx_paradas_base_lote_id on paradas_base(lote_id);

create table parada_itens (
  parada_id text not null references paradas_base(parada_id) on delete cascade,
  item_id text not null, -- sem FK: histórico cita item que já não existe em itens
  primary key (parada_id, item_id)
);
alter table parada_itens enable row level security;

-- VIEW de compatibilidade: `item_ids` reconstruído como string ";"-separada,
-- igual ao que paradas.item_ids já era no Sheets (ver dividirIds/contarIds
-- em server/service.ts, que continuam fazendo split(';') sem mudança).
create view paradas with (security_invoker = true) as
  select
    pb.*,
    coalesce((
      select string_agg(pi.item_id, ';' order by pi.item_id)
      from parada_itens pi where pi.parada_id = pb.parada_id
    ), '') as item_ids
  from paradas_base pb;

-- ───────────────────────────────────────────────────────────── retorno da rota

-- Base SEM item_ids (1FN) — mesma lógica de paradas.
create table retorno_rota_base (
  _ordem bigint generated always as identity,
  retorno_id text primary key,
  provedor text, os text, ponto text, data_rota text, hora_chegada text, hora_finalizado text,
  cliente_nome text, endereco text, status_transportadora text, ocorrencia text, observacao text,
  recebido_por text, entregador text, arquivo_origem text,
  importado_em text, importado_por text
);
alter table retorno_rota_base enable row level security;

create table retorno_rota_itens (
  retorno_id text not null references retorno_rota_base(retorno_id) on delete cascade,
  item_id text not null, -- sem FK: vem do relatório da transportadora (texto livre, histórico)
  primary key (retorno_id, item_id)
);
alter table retorno_rota_itens enable row level security;

create view retorno_rota with (security_invoker = true) as
  select
    rb.*,
    coalesce((
      select string_agg(ri.item_id, ';' order by ri.item_id)
      from retorno_rota_itens ri where ri.retorno_id = rb.retorno_id
    ), '') as item_ids
  from retorno_rota_base rb;

-- Base SEM retorno_status/retorno_ocorrencia/retorno_observacao: hoje eram
-- cópia deliberada de retorno_rota (só por custo de releitura no Sheets).
-- Mantém só retorno_id (FK nullable) — correção de duplicação.
create table acionamentos_base (
  _ordem bigint generated always as identity,
  acionamento_id text primary key,
  item_id text, -- FK 'not valid' no fim do arquivo
  lote_id text references lotes(lote_id),
  parada_id text references paradas_base(parada_id),
  tentativa_numero text, modal text, data_acionamento text, data_finalizado text,
  valor_corrida text, conciliacao_estoque text, id_externo_provedor text, origem_historico text,
  criado_em text,
  retorno_id text references retorno_rota_base(retorno_id)
);
alter table acionamentos_base enable row level security;
create index idx_acionamentos_base_item_id on acionamentos_base(item_id);
create index idx_acionamentos_base_lote_id on acionamentos_base(lote_id);
create index idx_acionamentos_base_retorno_id on acionamentos_base(retorno_id);

-- VIEW de compatibilidade: retorno_status/retorno_ocorrencia/retorno_observacao
-- vêm do JOIN com retorno_rota — sempre consistente (nunca desincroniza),
-- barato (FK indexada). server/service.ts continua lendo os 3 campos direto.
create view acionamentos with (security_invoker = true) as
  select
    ab.*,
    r.status_transportadora as retorno_status,
    r.ocorrencia as retorno_ocorrencia,
    r.observacao as retorno_observacao
  from acionamentos_base ab
  left join retorno_rota_base r on r.retorno_id = ab.retorno_id;

-- ───────────────────────────────────────────────────────────── quarentena

create table quarentena (
  _ordem bigint generated always as identity,
  quarentena_id text primary key,
  item_id text, -- FK 'not valid' no fim do arquivo
  tipo_abertura tipo_abertura_quarentena_enum, motivo_principal text, primeira_observacao text,
  cliente_nome text, endereco text, status status_quarentena_enum,
  aberto_em text, aberto_por text, aceito_em text, aceito_por text,
  finalizado_em text, resolucao_tipo resolucao_quarentena_enum,
  criado_em text, atualizado_em text, identificado_em text,
  timeout_em text, comunicado_final_em text, atualizado_por_perfil text, dono_perfil text,
  numero_pedido text, prioridade text
);
alter table quarentena enable row level security;
create index idx_quarentena_item_id on quarentena(item_id);
create index idx_quarentena_status on quarentena(status);

create table quarentena_eventos (
  _ordem bigint generated always as identity,
  evento_id text primary key,
  quarentena_id text references quarentena(quarentena_id) on delete cascade,
  autor text, texto text, criado_em text
);
alter table quarentena_eventos enable row level security;
create index idx_quarentena_eventos_quarentena_id on quarentena_eventos(quarentena_id);

create table quarentena_fornecedor (
  _ordem bigint generated always as identity,
  quarentena_fornecedor_id text primary key,
  item_id text, -- sem FK: aceita ID livre (ex.: '413959043-540807' no histórico)
  numero_nota text, observacao text, status status_quarentena_fornecedor_enum,
  atribuido_para text, aberto_em text, aberto_por text,
  finalizado_em text, finalizado_por text, resolucao_observacao text,
  criado_em text, atualizado_em text
);
alter table quarentena_fornecedor enable row level security;

-- ───────────────────────────────────────────────────────────── fornecedor / tarifa / cadastro

create table devolucoes_fornecedor (
  _ordem bigint generated always as identity,
  devolucao_id text primary key,
  fornecedor_id text references fornecedores(fornecedor_id),
  ordens_internas text, notas text, status_devolucao status_devolucao_fornecedor_enum,
  lote_id text references lotes(lote_id),
  criado_em text, atualizado_em text, modal text
);
alter table devolucoes_fornecedor enable row level security;

create table tarifas (
  _ordem bigint generated always as identity,
  tarifa_id text primary key,
  modal text, provedor text, praca text, valor text,
  vigencia_inicio text, vigencia_fim text, criado_em text
);
alter table tarifas enable row level security;

create table modal_excecoes (
  _ordem bigint generated always as identity,
  peca_chave text primary key,
  peca_exemplo text, modal text, definido_por text, definido_em text
);
alter table modal_excecoes enable row level security;

create table solicitacoes_acesso (
  _ordem bigint generated always as identity,
  solicitacao_id text primary key,
  nome text, email text, justificativa text, perfil_sugerido text,
  status status_solicitacao_acesso_enum, criado_em text, decidido_em text, decidido_por text
);
alter table solicitacoes_acesso enable row level security;

-- ───────────────────────────────────────────────────────────── staging de import

-- Buffer transitório do upload (confirmado em server/service.ts:
-- importarRotaCSV limpa+anexa, importarEntradaRota consome e esvazia) — sem
-- FK, sem normalização, não é entidade persistente. Nomes de coluna viram
-- snake_case sãos aqui; a nova camada de db.ts mantém o alias de volta pras
-- strings literais de COLUNAS.entrada_rota ('Item ID', etc.), então
-- server/service.ts não muda.
create table entrada_rota (
  row_id bigint generated always as identity primary key,
  protocolo text, pedido text, item_id text, oficina text, nivel text, peca text, marca text,
  codigo_fabrica text, motivo text, descricao_motivo text, status text, metodo_estorno text,
  valor_solicitado text, valor_estornado text, data_solicitacao text, endereco_coleta text,
  bairro text, cidade text, uf text, cep text
);

create table entrada_rota_fornecedor (
  row_id bigint generated always as identity primary key,
  fornecedor text, oi text, notas text
);

-- ───────────────────────────────────────────────────────────── lalamove avulso / lembretes

-- Base SEM ids (1FN) — quantidade_id continua stored (não é só a contagem do
-- join: pode ter sido calculado num momento diferente do estado atual da
-- lista, então não é 100% derivável sem risco — mantido como no Sheets).
create table lalamove_avulso (
  _ordem bigint generated always as identity,
  corrida_id text primary key,
  data_acionamento text, solicitante text, tipo_logistica text, descricao_outro text,
  destinatario text, modal text, quantidade_id text, codigo_logistica text,
  valor_corrida text, valor_por_id text, praca text, tipo_rota text,
  origem origem_lalamove_avulso_enum, criado_em text, confirmada text
);
alter table lalamove_avulso enable row level security;

create table lalamove_avulso_itens (
  corrida_id text not null references lalamove_avulso(corrida_id) on delete cascade,
  item_id text not null, -- sem FK: IDs digitados à mão na corrida avulsa
  primary key (corrida_id, item_id)
);
alter table lalamove_avulso_itens enable row level security;

-- VIEW só pra reconstruir "ids" (string ";"-separada) que dividirIds/contarIds
-- em server/service.ts já leem — quantidade_id fica na tabela base mesmo
-- (ver comentário acima), não duplicado aqui.
create view lalamove_avulso_com_ids with (security_invoker = true) as
  select
    l.*,
    coalesce((
      select string_agg(li.item_id, ';' order by li.item_id)
      from lalamove_avulso_itens li where li.corrida_id = l.corrida_id
    ), '') as ids
  from lalamove_avulso l;
-- NOTA: a tabela base já se chama "lalamove_avulso" (aba original); a VIEW
-- com "ids" tem nome próprio porque não dá pra ter tabela e view com o mesmo
-- nome — server/db.ts lê da VIEW (lalamove_avulso_com_ids) quando a aba
-- pedida for 'lalamove_avulso' e grava na tabela base + lalamove_avulso_itens.

create table lembretes_lalamove (
  _ordem bigint generated always as identity,
  lembrete_id text primary key,
  item_id text, -- sem FK: pode trazer mais de um ID ('596071,596486' em 1 linha do histórico)
  cliente_nome text, endereco text, praca text, tipo_rota text, peca text, observacao text,
  origem origem_lembrete_enum, status status_lembrete_enum,
  aberto_em text, aberto_por text, acionado_em text, acionado_por text,
  corrida_id text references lalamove_avulso(corrida_id),
  criado_em text
);
alter table lembretes_lalamove enable row level security;

create table validacao_estoque (
  _ordem bigint generated always as identity,
  validacao_id text primary key,
  item_id text references itens(item_id),
  cliente_nome text, endereco text, praca text, peca text, observacao text,
  status status_validacao_enum,
  aberto_em text, aberto_por text, resolvido_em text, resolvido_por text,
  resultado_observacao text,
  quarentena_id text references quarentena(quarentena_id),
  criado_em text
);
alter table validacao_estoque enable row level security;

-- ───────────────────────────────────────────────────────────── mecanilog

create table mecanilog (
  _ordem bigint generated always as identity,
  mecanilog_id text primary key,
  tipo tipo_mecanilog_enum, pedido text, status status_mecanilog_enum,
  nome_motorista text, id_informado text, peca text, link_corrida text,
  etiqueta_loggi_codigo text, qtd_volumes_texto text,
  criado_em text, criado_por text, atualizado_em text,
  indicado_estoque_em text, indicado_estoque_por text,
  recebido_em text, recebido_por text,
  etiqueta_impressa_em text, etiqueta_impressa_por text,
  pronto_envio_em text, pronto_envio_por text,
  observacao text,
  volumes_conferidos_em text, volumes_conferidos_por text,
  despachado_em text, despachado_por text,
  liberado_acionamento_em text, liberado_acionamento_por text
);
alter table mecanilog enable row level security;

-- Base SEM ids_volumes (1FN: "ID1:2;ID2:1" numa célula).
create table mecanilog_chegadas_base (
  _ordem bigint generated always as identity,
  chegada_id text primary key,
  mecanilog_id text references mecanilog(mecanilog_id) on delete cascade,
  nome_motorista text,
  nf_anexo_url text, nf_anexo_nome text, csv_anexo_url text, csv_anexo_nome text,
  link_corrida text, registrado_por text, criado_em text,
  conferido_em text, conferido_por text, peca text, observacao text
);
alter table mecanilog_chegadas_base enable row level security;

create table mecanilog_chegada_volumes (
  chegada_id text not null references mecanilog_chegadas_base(chegada_id) on delete cascade,
  item_id text not null,
  qtd integer not null default 0,
  primary key (chegada_id, item_id)
);
alter table mecanilog_chegada_volumes enable row level security;

-- VIEW: reconstrói "ID1:2;ID2:1" exatamente no formato que
-- server/schema.ts já documenta (ver comentário de mecanilog_chegadas lá).
create view mecanilog_chegadas with (security_invoker = true) as
  select
    cb.*,
    coalesce((
      select string_agg(v.item_id || ':' || v.qtd, ';' order by v.item_id)
      from mecanilog_chegada_volumes v where v.chegada_id = cb.chegada_id
    ), '') as ids_volumes
  from mecanilog_chegadas_base cb;

-- ───────────────────────────────────────────────────────────── estoque genérico (local)

create table estoque_generico (
  _ordem bigint generated always as identity,
  generico_id text primary key,
  origem origem_generico_enum,
  quarentena_id text references quarentena(quarentena_id),
  item_id text, -- sem FK: genérico aberto a partir de card avulso da Quarentena traz um ID que não está em `itens`
  id_stock text, descricao text, codigo text, marca text,
  quant_original text, nova_qtd text, quant_estoque text,
  cliente text, fornecedor text, novo_fornecedor_filial text,
  preco_unit_compra text, preco_total_compra text, data_compra text, data_incidencia text,
  responsavel_abertura text, recebedor text, data_recebimento text, observacoes text,
  embalagem text, condicao_peca text,
  status_envio status_envio_generico_enum, erro_envio text, tentativas_envio text,
  ultima_tentativa_em text, enviado_em text, faixa_externa text,
  criado_por text, criado_em text, atualizado_em text
);
alter table estoque_generico enable row level security;

-- ───────────────────────────────────────────────────────────── fim

-- ───────────────────────────────────────────────────────────── FKs 'not valid' + índices
-- 'not valid' = o Postgres NÃO revalida as linhas antigas (o histórico do Sheets tem
-- referência pra item/pedido que não existe mais na aba), mas toda linha NOVA ou
-- com a coluna alterada é checada — o app sempre cria essas linhas a partir de um
-- item/pedido existente, então qualquer violação daqui pra frente é bug de verdade.
alter table itens add constraint itens_pedido_id_fkey
  foreign key (pedido_id) references pedidos(pedido_id) not valid;
alter table acionamentos_base add constraint acionamentos_base_item_id_fkey
  foreign key (item_id) references itens(item_id) not valid;
-- quarentena.item_id NÃO tem FK de propósito: o card avulso da Quarentena nasce com um ID
-- que ainda não existe em `itens` (identificado no recebimento, sem passar pela rota).
-- O item_id aqui é só um índice de busca (idx_quarentena_item_id), não uma referência obrigatória.

create index idx_parada_itens_item_id on parada_itens(item_id);
create index idx_retorno_rota_itens_item_id on retorno_rota_itens(item_id);
create index idx_lalamove_avulso_itens_item_id on lalamove_avulso_itens(item_id);
create index idx_quarentena_fornecedor_item_id on quarentena_fornecedor(item_id);
create index idx_lembretes_lalamove_item_id on lembretes_lalamove(item_id);

-- ───────────────────────────────────────────────────────────── RLS faltante + fechamento da API pública
-- (as tabelas abaixo não tinham RLS ativada junto da definição)
alter table clientes enable row level security;
alter table fornecedores enable row level security;
alter table permissoes_catalogo enable row level security;
alter table entrada_rota enable row level security;
alter table entrada_rota_fornecedor enable row level security;

-- Views rodam com as permissões de quem consulta (security_invoker) e anon/authenticated
-- não têm acesso a nada: só o backend (role postgres, que ignora RLS) lê e escreve.
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
