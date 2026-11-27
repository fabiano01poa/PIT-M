/**
 * Estrutura do banco (Google Sheets) do PIT-M.
 *
 * Fonte: "Banco de Dados - Nova Versão.xlsx". Cabeçalho na LINHA 4, dados a
 * partir da LINHA 5 (linha 1 = nome da aba, linha 2 = descrição, linha 3 em
 * branco) — mesma convenção do banco antigo. Nada aqui cria aba ou coluna: é
 * o mapa do que já existe na planilha.
 */

export const HEADER_ROW = 4;
export const PRIMEIRA_LINHA_DADOS = 5;

export const ABAS = {
  USUARIOS: 'usuarios',
  CLIENTES: 'clientes',
  PEDIDOS: 'pedidos',
  ITENS: 'itens',
  LOTES: 'lotes',
  PARADAS: 'paradas',
  ACIONAMENTOS: 'acionamentos',
  QUARENTENA: 'quarentena',
  QUARENTENA_EVENTOS: 'quarentena_eventos',
  QUARENTENA_FORNECEDOR: 'quarentena_fornecedor',
  FORNECEDORES: 'fornecedores',
  DEVOLUCOES_FORNECEDOR: 'devolucoes_fornecedor',
  TARIFAS: 'tarifas',
  MODAL_EXCECOES: 'modal_excecoes',
  ENTRADA_ROTA: 'entrada_rota',
  ENTRADA_ROTA_FORNECEDOR: 'entrada_rota_fornecedor',
  SOLICITACOES_ACESSO: 'solicitacoes_acesso',
  LALAMOVE_AVULSO: 'lalamove_avulso',
  LEMBRETES_LALAMOVE: 'lembretes_lalamove',
  VALIDACAO_ESTOQUE: 'validacao_estoque',
  RETORNO_ROTA: 'retorno_rota',
  MECANILOG: 'mecanilog',
  MECANILOG_CHEGADAS: 'mecanilog_chegadas',
  ESTOQUE_GENERICO: 'estoque_generico',
} as const;

export type Aba = (typeof ABAS)[keyof typeof ABAS];

/** Colunas exatas, na ordem em que estão na planilha. */
export const COLUNAS: Record<string, string[]> = {
  // "permissoes_customizadas" no fim de propósito: coluna nova, acrescentada
  // depois que a aba já tinha dados — nunca reordenar colunas existentes de
  // uma aba que já foi populada, ou os dados antigos desalinham. Guarda
  // permissões granulares por usuário, além do perfil fixo (catálogo/formato
  // e leitura ficam em server/auth.ts, não aqui).
  usuarios: ['usuario_id', 'nome', 'email', 'senha_hash', 'perfil', 'ativo',
    'precisa_redefinir_senha', 'ultimo_acesso', 'criado_em', 'atualizado_em',
    'permissoes_customizadas'],

  clientes: ['cliente_id', 'nome', 'endereco', 'numero', 'bairro', 'cidade', 'uf', 'cep',
    'email', 'cod_seguranca', 'nivel', 'criado_em', 'atualizado_em'],

  pedidos: ['pedido_id', 'cliente_id', 'criado_em'],

  itens: ['item_id', 'origem', 'protocolo', 'pedido', 'cliente_id', 'pedido_id', 'oficina', 'nivel',
    'peca', 'marca', 'codigo_fabrica', 'motivo', 'descricao_motivo', 'status_solicitacao',
    'metodo_estorno', 'valor_solicitado', 'valor_estornado', 'data_solicitacao', 'endereco_coleta',
    'bairro', 'cidade', 'uf', 'cep', 'praca', 'modal', 'status_item', 'lote_id_atual',
    'qtd_tentativas', 'criado_em', 'atualizado_em', 'atualizado_por'],

  // "data_roteirizacao" no fim de propósito: coluna nova, acrescentada depois
  // que a aba já tinha dados — nunca reordenar colunas existentes de uma aba
  // que já foi populada, ou os dados antigos desalinham. `data_rota` continua
  // sendo a data da OPERAÇÃO (coleta em si); `data_roteirizacao` é a data em
  // que o lote foi planejado/importado — podem ser dias diferentes.
  lotes: ['lote_id', 'data_rota', 'tipo_rota', 'praca', 'provedor', 'status_lote', 'motoristas',
    'km_total', 'observacao', 'criado_em', 'atualizado_em', 'atualizado_por', 'data_roteirizacao'],

  // "codigo_lalamove" e "valor_estimado_tarifa" no fim (não no meio) de propósito:
  // colunas novas, acrescentadas depois que a aba já tinha dados — nunca reordenar
  // colunas existentes de uma aba que já foi populada, ou os dados antigos
  // desalinham. codigo_lalamove vazio = despacho Lalamove ainda não registrado
  // (ver registrarDespachoLalamove em service.ts), e nesse caso valor_corrida_total
  // é só a estimativa da tarifa. valor_estimado_tarifa grava essa estimativa
  // original pra sempre, no momento de "Salvar Rota" — mesmo depois que
  // valor_corrida_total for sobrescrito com o valor real do despacho, ainda dá
  // pra comparar quanto a tarifa errou pra mais ou pra menos.
  paradas: ['parada_id', 'lote_id', 'item_ids', 'endereco', 'bairro', 'cidade', 'uf', 'cep',
    'nome_cliente', 'cod_seguranca', 'email', 'numero_nota', 'descricao_itens', 'modal',
    'valor_corrida_total', 'data_finalizado', 'origem_historico', 'criado_em', 'codigo_lalamove',
    'valor_estimado_tarifa'],

  // "retorno_status"/"retorno_observacao"/"retorno_id" no fim de propósito:
  // colunas novas, acrescentadas depois que a aba já tinha dados — nunca
  // reordenar colunas existentes de uma aba que já foi populada, ou os dados
  // antigos desalinham.
  //
  // São o veredito da transportadora sobre ESTA tentativa, copiado da aba
  // `retorno_rota` no import do relatório dela. A cópia é de propósito: a
  // Auditoria já lê `acionamentos` pra montar o histórico do item, e ler
  // `retorno_rota` inteira (147 linhas por dia de rota) a cada abertura de tela
  // sairia caro por nada. `retorno_id` aponta pro ponto completo na outra aba,
  // pra quem precisar do resto (endereço, quem recebeu, horários).
  // Vazio = nenhum relatório de rota importado cobrindo essa tentativa.
  acionamentos: ['acionamento_id', 'item_id', 'lote_id', 'parada_id', 'tentativa_numero', 'modal',
    'data_acionamento', 'data_finalizado', 'valor_corrida', 'conciliacao_estoque',
    'id_externo_provedor', 'origem_historico', 'criado_em',
    'retorno_status', 'retorno_ocorrencia', 'retorno_observacao', 'retorno_id'],

  // "identificado_em" no fim (não no meio) de propósito: coluna nova,
  // acrescentada depois que a aba já tinha dados — nunca reordenar colunas
  // existentes de uma aba que já foi populada, ou os dados antigos desalinham.
  // "timeout_em"/"comunicado_final_em" pela mesma razão: colunas do status
  // TIME_OUT (ver STATUS_QUARENTENA), acrescentadas depois. "atualizado_por_perfil"
  // idem: guarda o perfil (ADMIN/CX) de quem gravou a última observação — é o
  // que permite notificar CX quando quem atualizou foi ADMIN e vice-versa (ver
  // adicionarEventoQuarentena em service.ts), sem precisar resolver o autor do
  // evento pra um perfil toda vez que a lista de cards é lida. "dono_perfil"
  // idem: enquanto o card está EM_TRATATIVA, guarda de qual perfil (ADMIN/CX)
  // é a vez de agir — card só aparece na tela desse perfil (ver
  // podeVerCardQuarentena em service.ts); "enviar" uma observação pro outro
  // perfil troca esse dono, fazendo o card sumir de uma tela e aparecer na
  // outra. Vazio = card antigo, de antes dessa regra existir — continua
  // visível pros dois até a primeira vez que alguém enviar. "numero_pedido"
  // e "prioridade" no fim pela mesma razão (colunas novas, depois que a aba
  // já tinha dados): "numero_pedido" só é preenchida em card avulso (sem
  // item_id) — card ligado a item usa o "pedido" já gravado em `itens` (ver
  // getQuarentenas em service.ts). "prioridade" = 'SIM' marca o card aberto
  // já direto pro CX pelo Admin (ver criarCardQuarentena em service.ts).
  quarentena: ['quarentena_id', 'item_id', 'tipo_abertura', 'motivo_principal', 'primeira_observacao',
    'cliente_nome', 'endereco', 'status', 'aberto_em', 'aberto_por', 'aceito_em', 'aceito_por',
    'finalizado_em', 'resolucao_tipo', 'criado_em', 'atualizado_em', 'identificado_em',
    'timeout_em', 'comunicado_final_em', 'atualizado_por_perfil', 'dono_perfil',
    'numero_pedido', 'prioridade'],

  quarentena_eventos: ['evento_id', 'quarentena_id', 'autor', 'texto', 'criado_em'],

  // Fluxo separado da quarentena de cliente acima — item que volta pro
  // estoque porque o FORNECEDOR recusou a devolução (ver ABAS.DEVOLUCOES_FORNECEDOR),
  // não porque o cliente tem um problema. Responsável é outra pessoa e o
  // ciclo é bem mais simples: sem dono por perfil, sem time-out, sem CX — o
  // card nasce já atribuído a um usuário específico (`atribuido_para`,
  // qualquer perfil) e esse usuário resolve com "Finalizar" (ver
  // criarCardQuarentenaFornecedor/finalizarCardQuarentenaFornecedor em
  // service.ts). "numero_nota" é o número da nota fiscal, free-text.
  quarentena_fornecedor: ['quarentena_fornecedor_id', 'item_id', 'numero_nota', 'observacao',
    'status', 'atribuido_para', 'aberto_em', 'aberto_por', 'finalizado_em', 'finalizado_por',
    'resolucao_observacao', 'criado_em', 'atualizado_em'],

  fornecedores: ['fornecedor_id', 'nome', 'endereco', 'numero', 'bairro', 'cidade', 'uf', 'cep',
    'ativo', 'criado_em'],

  // "modal" no fim (não no meio) de propósito: coluna nova, acrescentada depois
  // que a aba já tinha dados — nunca reordenar colunas existentes de uma aba
  // que já foi populada, ou os dados antigos desalinham.
  devolucoes_fornecedor: ['devolucao_id', 'fornecedor_id', 'ordens_internas', 'notas',
    'status_devolucao', 'lote_id', 'criado_em', 'atualizado_em', 'modal'],

  tarifas: ['tarifa_id', 'modal', 'provedor', 'praca', 'valor', 'vigencia_inicio', 'vigencia_fim',
    'criado_em'],

  // Correção manual de modal feita na tela: a peça que uma pessoa já decidiu
  // passa na frente da lista de palavras em classificarModal(). "peca_chave" é
  // o nome normalizado (minúscula, sem acento) usado na busca; "peca_exemplo"
  // guarda o nome como veio, só pra dar pra ler a linha na planilha.
  modal_excecoes: ['peca_chave', 'peca_exemplo', 'modal', 'definido_por', 'definido_em'],

  entrada_rota: ['Protocolo', 'Pedido', 'Item ID', 'Oficina', 'Nível', 'Peça', 'Marca',
    'Código de Fábrica', 'Motivo', 'Descrição do Motivo', 'Status', 'Método de Estorno',
    'Valor Solicitado', 'Valor Estornado', 'Data Solicitação', 'Endereço de Coleta', 'Bairro',
    'Cidade', 'UF', 'CEP'],

  entrada_rota_fornecedor: ['Fornecedor', 'O.I', 'Notas'],

  solicitacoes_acesso: ['solicitacao_id', 'nome', 'email', 'justificativa', 'perfil_sugerido',
    'status', 'criado_em', 'decidido_em', 'decidido_por'],

  // Corridas avulsas do Lalamove: erranças que não passam pelo fluxo de
  // import/itens (retirada no cliente, envio/coleta no fornecedor) — lançamento
  // manual, tipo o card avulso da Quarentena. "praca" e "tipo_rota" ficam em
  // branco nas linhas importadas do histórico antigo (a planilha de origem não
  // tinha essa informação); nas linhas lançadas pelo formulário novo, vêm
  // preenchidas automaticamente com o contexto da tela.
  // "confirmada" no fim de propósito: coluna nova, acrescentada depois que a
  // aba já tinha dados — nunca reordenar colunas existentes de uma aba que já
  // foi populada. 'SIM' = já virou acionamento de verdade e entra no
  // Dashboard; vazio = rascunho de "Gerar rota" (código já existe, mas os
  // itens ainda estão pendentes — só "Salvar rota" confirma de vez).
  lalamove_avulso: ['corrida_id', 'data_acionamento', 'solicitante', 'tipo_logistica',
    'descricao_outro', 'destinatario', 'modal', 'ids', 'quantidade_id', 'codigo_logistica',
    'valor_corrida', 'valor_por_id', 'praca', 'tipo_rota', 'origem', 'criado_em', 'confirmada'],

  // Lembrete de acionamento Lalamove: ponto tirado de uma rota (ou anotado à
  // mão) que precisa sair por Lalamove. Vira card na tela Operação > Lembretes
  // e, ao "Acionar", gera a corrida avulsa — `corrida_id` aponta pra ela.
  lembretes_lalamove: ['lembrete_id', 'item_id', 'cliente_nome', 'endereco', 'praca', 'tipo_rota',
    'peca', 'observacao', 'origem', 'status', 'aberto_em', 'aberto_por', 'acionado_em',
    'acionado_por', 'corrida_id', 'criado_em'],

  // Item tirado da auditoria pra conferir no estoque físico antes de decidir.
  // Não é quarentena: é a etapa ANTES dela — se a peça for achada, o caso
  // morre aqui; se não for, `quarentena_id` guarda o card que foi aberto.
  validacao_estoque: ['validacao_id', 'item_id', 'cliente_nome', 'endereco', 'praca', 'peca',
    'observacao', 'status', 'aberto_em', 'aberto_por', 'resolvido_em', 'resolvido_por',
    'resultado_observacao', 'quarentena_id', 'criado_em'],

  // O que a transportadora devolveu sobre a rota: 1 linha por PONTO do
  // relatório dela, não por item — um ponto pode carregar vários Item IDs
  // (`item_ids`, mesma convenção de `paradas`), e é justamente isso que não
  // caberia em `acionamentos`. Guarda o ponto inteiro, inclusive o que não
  // casou com nenhum item do sistema: ponto sem `item_ids` é informação (nota
  // que não parseou, ou endereço que a transportadora visitou e o PIT-M não
  // conhece), não lixo.
  //
  // Esta aba NUNCA decide se uma tentativa falhou. Quem decide continua sendo
  // a extração do estoque: item que volta na extração cai na Auditoria, item
  // que sai dela foi coletado. O que está aqui só explica o PORQUÊ do item que
  // já caiu na Auditoria — regra confirmada pelo usuário, e é o que torna a
  // conciliação imune a entregador que preenche o app errado.
  //
  // `status_transportadora` e `ocorrencia` são gravados crus, como vieram
  // ("Local fechado", "Sucesso"), sem enum nosso: a lista é da transportadora e
  // um valor novo do lado dela não pode quebrar o import.
  retorno_rota: ['retorno_id', 'provedor', 'os', 'ponto', 'data_rota', 'hora_chegada',
    'hora_finalizado', 'item_ids', 'cliente_nome', 'endereco', 'status_transportadora',
    'ocorrencia', 'observacao', 'recebido_por', 'entregador', 'arquivo_origem',
    'importado_em', 'importado_por'],

  // Pedido MECANILOG: 1 card por pedido, split em card (aqui) + sub-tabela
  // (`mecanilog_chegadas` abaixo) — mesmo espírito do split
  // `quarentena`/`quarentena_eventos`. `tipo` é 'COMUM_LOG' ou 'INTERIOR_LOG'
  // (ver TIPO_MECANILOG abaixo). Linha COMUM_LOG preenche
  // `nome_motorista`/`id_informado`/`peca`/`link_corrida`/`observacao` já na
  // criação; linha INTERIOR_LOG deixa essas colunas em branco, porque
  // motorista e link de cada chegada parcial vivem em `mecanilog_chegadas`
  // (um pedido Interior Log pode ter vários motoristas entregando aos
  // poucos) — a observação de cada chegada também fica lá, não aqui.
  // `etiqueta_loggi_codigo` e `qtd_volumes_texto` só são preenchidas na ação
  // "Imprimir Etiqueta" (fase final do Interior Log). `observacao` é coluna
  // adicionada depois da criação da aba — ver
  // scripts/adicionar-coluna-observacao-mecanilog.ts.
  //
  // `volumes_conferidos_em`/`volumes_conferidos_por`: Estoque conferiu os
  // volumes recebidos (depois que TODA chegada já foi conferida
  // individualmente, ver `mecanilog_chegadas.conferido_em` abaixo) — libera
  // `recebido_em`/`recebido_por` (Estoque indica pra Logística que está
  // conferido). `liberado_acionamento_em`/`liberado_acionamento_por`:
  // Estoque libera o pedido pro acionamento (depois da etiqueta já impressa
  // pelo menos 1 vez, ver liberarAcionamentoMecanilog) — só DEPOIS disso a
  // Logística pode confirmar que acionou
  // (`pronto_envio_em`/`pronto_envio_por`, ver marcarProntoEnvioMecanilog).
  // `despachado_em`/`despachado_por`: Estoque despachou o pedido quando o
  // carro chegou — fim do fluxo. Colunas adicionadas depois da criação da
  // aba — ver scripts/adicionar-colunas-conferencia-mecanilog.ts e
  // scripts/adicionar-colunas-liberacao-mecanilog.ts.
  mecanilog: [
    'mecanilog_id', 'tipo', 'pedido', 'status',
    'nome_motorista', 'id_informado', 'peca', 'link_corrida',
    'etiqueta_loggi_codigo', 'qtd_volumes_texto',
    'criado_em', 'criado_por', 'atualizado_em',
    'indicado_estoque_em', 'indicado_estoque_por',
    'recebido_em', 'recebido_por',
    'etiqueta_impressa_em', 'etiqueta_impressa_por',
    'pronto_envio_em', 'pronto_envio_por',
    'observacao',
    'volumes_conferidos_em', 'volumes_conferidos_por',
    'despachado_em', 'despachado_por',
    'liberado_acionamento_em', 'liberado_acionamento_por',
  ],

  // Chegada parcial de um pedido INTERIOR_LOG (`mecanilog_id` aponta pro card
  // em `mecanilog` acima) — um pedido pode ter várias linhas aqui, uma por
  // motorista/entrega parcial. `ids_volumes` é uma string compacta
  // "ID1:2;ID2:1" (mesmo espírito do `item_ids` separado por ";" que
  // `paradas`/`retorno_rota` já usam, só que cada ID carrega sua quantidade de
  // volumes depois de ":"). A contagem automática de volumes por ID do pedido
  // é a soma dessas entradas em TODAS as chegadas do mesmo `mecanilog_id` (um
  // ID pode chegar parcial em mais de uma chegada). `ids_volumes` pode vir
  // vazia — ID é opcional no registro da chegada (ex.: motorista chegou mas o
  // manifesto exato ainda não foi conferido), `peca`/`observacao` cobrem esse
  // caso em texto livre.
  //
  // `peca`: o que a Logística digitou como vindo nessa chegada (texto livre,
  // opcional) — diferente da peça resolvida automaticamente por ID em
  // getChegadasMecanilog (busca em `itens`, não gravada aqui), serve pra
  // quando o ID ainda não existe no sistema ou nem foi informado.
  // `observacao`: nota livre da Logística sobre essa chegada específica.
  //
  // `conferido_em`/`conferido_por`: confirmação do Estoque de QUE CHEGADA
  // específica ele já recebeu fisicamente (gesto de "arrastar pra confirmar"
  // no detalhe do card, ver ChegadaConferir em PainelMecanilog.tsx) — card
  // Interior Log pode ter vários motoristas chegando em momentos diferentes,
  // então confirmar o pedido inteiro de uma vez ("Recebido", ver
  // confirmarRecebidoMecanilog em service.ts) só é liberado depois que TODA
  // chegada estiver conferida, senão um motorista que ainda não chegou passa
  // batido. Colunas adicionadas depois da criação da aba — ver
  // scripts/adicionar-colunas-chegadas-mecanilog.ts.
  mecanilog_chegadas: [
    'chegada_id', 'mecanilog_id', 'nome_motorista', 'ids_volumes',
    'nf_anexo_url', 'nf_anexo_nome', 'csv_anexo_url', 'csv_anexo_nome',
    'link_corrida', 'registrado_por', 'criado_em',
    'conferido_em', 'conferido_por', 'peca', 'observacao',
  ],

  // Histórico LOCAL do PIT-M do setor "Genéricos" dentro de Quarentena: 1
  // linha por item que vira entrada de estoque genérico. Não é o estoque em
  // si — isso continua sendo a planilha de estoque EXTERNA, fora do Sheets do
  // PIT-M (ver server/estoqueExterno.ts); esta aba só guarda o que o PIT-M
  // decidiu/enviou, pra auditoria e reenvio em caso de falha. `origem` marca
  // de onde o item veio (QUARENTENA = card resolvido como ESTOQUE_GENERICO,
  // ver RESOLUCAO_QUARENTENA; LOGISTICA = lançado por quem recebe fisicamente;
  // AVULSO = sem card de origem). `quarentena_id`/`item_id` ficam vazios
  // quando `origem` é AVULSO. `id_stock` é o ID gerado na planilha EXTERNA
  // (ver META_ID_STOCK_GENERICO) — vazio até o envio dar certo. Os campos de
  // `cliente` até `condicao_peca` espelham, 1 a 1, as colunas da planilha
  // externa que vamos preencher (ver CABECALHO_ESTOQUE_EXTERNO); os campos de
  // controle do envio (`status_envio` em diante) existem porque a planilha
  // externa é outro sistema, fora do nosso controle — pode falhar, e aí
  // alguém precisa saber o quê, quantas vezes e quando tentar de novo.
  estoque_generico: [
    'generico_id', 'origem', 'quarentena_id', 'item_id', 'id_stock', 'descricao', 'codigo', 'marca',
    'quant_original', 'nova_qtd', 'quant_estoque', 'cliente', 'fornecedor', 'novo_fornecedor_filial',
    'preco_unit_compra', 'preco_total_compra', 'data_compra', 'data_incidencia',
    'responsavel_abertura', 'recebedor', 'data_recebimento', 'observacoes', 'embalagem', 'condicao_peca',
    'status_envio', 'erro_envio', 'tentativas_envio', 'ultima_tentativa_em', 'enviado_em', 'faixa_externa',
    'criado_por', 'criado_em', 'atualizado_em',
  ],
};

/** Prefixo e largura do contador de cada aba que gera ID sequencial. */
export const PREFIXOS: Record<string, { coluna: string; prefixo: string; largura: number }> = {
  usuarios: { coluna: 'usuario_id', prefixo: 'USR', largura: 5 },
  clientes: { coluna: 'cliente_id', prefixo: 'CLI', largura: 6 },
  lotes: { coluna: 'lote_id', prefixo: 'LOTE', largura: 6 },
  paradas: { coluna: 'parada_id', prefixo: 'PAR', largura: 6 },
  acionamentos: { coluna: 'acionamento_id', prefixo: 'ACI', largura: 6 },
  quarentena: { coluna: 'quarentena_id', prefixo: 'QRT', largura: 6 },
  quarentena_eventos: { coluna: 'evento_id', prefixo: 'EVT', largura: 6 },
  quarentena_fornecedor: { coluna: 'quarentena_fornecedor_id', prefixo: 'QRF', largura: 6 },
  fornecedores: { coluna: 'fornecedor_id', prefixo: 'FORN', largura: 6 },
  devolucoes_fornecedor: { coluna: 'devolucao_id', prefixo: 'DEVF', largura: 6 },
  tarifas: { coluna: 'tarifa_id', prefixo: 'TAR', largura: 6 },
  solicitacoes_acesso: { coluna: 'solicitacao_id', prefixo: 'SOL', largura: 6 },
  lalamove_avulso: { coluna: 'corrida_id', prefixo: 'LLA', largura: 6 },
  lembretes_lalamove: { coluna: 'lembrete_id', prefixo: 'LEM', largura: 6 },
  validacao_estoque: { coluna: 'validacao_id', prefixo: 'VAL', largura: 6 },
  retorno_rota: { coluna: 'retorno_id', prefixo: 'RET', largura: 6 },
  mecanilog: { coluna: 'mecanilog_id', prefixo: 'MLG', largura: 6 },
  mecanilog_chegadas: { coluna: 'chegada_id', prefixo: 'MLC', largura: 6 },
  estoque_generico: { coluna: 'generico_id', prefixo: 'GEN', largura: 6 },
};

// ─────────────────────────────────────────────────────────── domínios usados

/**
 * AGUARDANDO_IMPORT: veio no arquivo, mas é de uma praça DIFERENTE da que
 * estava na tela quando o import foi confirmado. Uma extração quase sempre
 * mistura SP e MG, e cada praça é uma operação com dia e decisão próprios —
 * despejar as duas na auditoria de uma vez obriga a revisar MG no dia em que
 * só se ia mexer com SP. Então a outra praça fica parada aqui, visível na
 * etapa de Import dela, até alguém confirmar. Só então vira
 * AGUARDANDO_AUDITORIA. Não aparece na auditoria, não aparece na rota, e não
 * é contado em lugar nenhum do fluxo até ser confirmado.
 *
 * AGUARDANDO_AUDITORIA: acabou de entrar no import, ainda dentro do lote
 * aberto — não aparece na Rota do dia até a auditoria ser aprovada. Vira
 * PENDENTE (e só aí fica roteável) quando o usuário aprova a auditoria do
 * lote; pode virar QUARENTENA antes disso, se decidido durante a auditoria.
 *
 * EM_ROTA: "Salvar rota" (ou confirmar rota Lalamove) acionou o item. Só isso —
 * ninguém confirmou coleta. O sistema não tem integração com o estoque.
 * COLETADO: o item saiu da extração no import seguinte. A extração só traz
 * "Solicitação Aprovada"; quando o estoque registra o ID esse status muda e ele
 * some. É a única confirmação de coleta que existe. Se ele CONTINUA na extração,
 * a tentativa falhou e ele volta pra Auditoria.
 * BAIXADO: caso de Quarentena encerrado com "Resolver caso".
 * CLIENTE_MANTEVE_PECA: excluído direto da auditoria/rota porque o cliente
 * decidiu ficar com a peça em vez de devolver. Diferente de CANCELADO (que é
 * erro de dado — ID duplicado, extração errada): aqui o pedido é válido, só
 * não vai ser coletado por decisão do cliente. Mesmo efeito prático de
 * CANCELADO (some da lista, não conta como coletado, não entra no
 * financeiro, não abre quarentena), só separado pra não misturar "erro de
 * import" com "o cliente desistiu da devolução" em relatório futuro.
 * LEMBRETE_LALAMOVE: tirado da auditoria com "Acionar como Lalamove" — está
 * esperando num card de Lembrete. Não é PENDENTE de propósito: pendente entra
 * na rota do provedor padrão, e foi assim que itens marcados pra Lalamove
 * acabaram na rota da É Pra Já. Vira EM_ROTA quando o card é acionado.
 * VALIDACAO_ESTOQUE: tirado da auditoria pra conferir se a peça já está no
 * estoque físico. Mesma ideia do lembrete — fica fora de rota enquanto a
 * conferência não acontece, pra não acionar uma coleta de peça que já chegou.
 * Achada, vira COLETADO; não achada, vira QUARENTENA.
 *
 * Nenhum desses status mexe no custo: o provedor cobra por ponto, dando certo
 * ou não, e o dashboard conta toda parada registrada.
 */
export const STATUS_ITEM = {
  AGUARDANDO_IMPORT: 'AGUARDANDO_IMPORT',
  AGUARDANDO_AUDITORIA: 'AGUARDANDO_AUDITORIA',
  PENDENTE: 'PENDENTE',
  EM_ROTA: 'EM_ROTA',
  COLETADO: 'COLETADO',
  QUARENTENA: 'QUARENTENA',
  BAIXADO: 'BAIXADO',
  CANCELADO: 'CANCELADO',
  CLIENTE_MANTEVE_PECA: 'CLIENTE_MANTEVE_PECA',
  LEMBRETE_LALAMOVE: 'LEMBRETE_LALAMOVE',
  VALIDACAO_ESTOQUE: 'VALIDACAO_ESTOQUE',
} as const;

export const PROVEDOR = { EPJ: 'EPJ', LALAMOVE: 'LALAMOVE' } as const;
export const MODAL = { CARRO: 'CARRO', MOTO: 'MOTO' } as const;

/** Tipo de logística de uma corrida avulsa do Lalamove (não confundir com STATUS_ITEM). */
export const TIPO_LOGISTICA_LALAMOVE = {
  RETIRADA_CLIENTE: 'Retirada no Cliente',
  ENVIO_FORNECEDOR: 'Envio Para o Fornecedor',
  ENVIO_CLIENTE: 'Envio para o Cliente',
  COLETA_FORNECEDOR: 'Coleta no Fornecedor',
  OUTRO: 'Outro',
} as const;

/**
 * Categoria de veículo do Lalamove numa corrida avulsa — proposital separado
 * de MODAL (que é classe de peso do item: CARRO/MOTO). Lalago e LalaPro são
 * os 2 níveis de moto do Lalamove.
 */
export const MODAL_LALAMOVE = {
  LALAGO: 'Lalago',
  LALAPRO: 'LalaPro',
  CARRO: 'Carro',
  UTILITARIO: 'Utilitario',
  VAN: 'Van',
  CAMINHAO: 'Caminhão',
} as const;

export const ORIGEM_LALAMOVE_AVULSO = { MANUAL: 'MANUAL', HISTORICO_IMPORTADO: 'HISTORICO_IMPORTADO' } as const;

/**
 * ABERTO: lote nasceu no import, com as 2 datas, ainda não foi salvo/roteirizado.
 * FECHADO: "Salvar Rota" fechou o lote — virou histórico de verdade.
 * CANCELADO: lote aberto foi descartado (import demais, decidiu recomeçar) — nunca chegou a ser rota.
 */
export const STATUS_LOTE = { ABERTO: 'ABERTO', FECHADO: 'FECHADO', CANCELADO: 'CANCELADO' } as const;

export const STATUS_DEVOLUCAO_FORNECEDOR = {
  PENDENTE: 'PENDENTE',
  ROTEIRIZADA: 'ROTEIRIZADA',
  CANCELADA: 'CANCELADA',
} as const;

/**
 * Cards de Quarentena: 4 colunas visuais (NOVO / EM_TRATATIVA / TIME_OUT /
 * FINALIZADO). TIME_OUT é automático: um card EM_TRATATIVA passa pra lá
 * sozinho depois de 15 dias sem resposta do cliente, qualquer motivo (ver
 * precisaTimeout em service.ts), e só sai de lá com a ação "Cliente
 * Comunicado" (finaliza com RESOLUCAO_QUARENTENA.CLIENTE_COMUNICADO). A
 * mensagem de encerramento muda pro motivo "Mais de 2 tentativas de coleta"
 * (ver gerarMensagemEncerramento em TabQuarentena.tsx), mas a regra de
 * quando entra em TIME_OUT é a mesma pra todo mundo.
 */
export const STATUS_QUARENTENA = {
  NOVO: 'NOVO',
  EM_TRATATIVA: 'EM_TRATATIVA',
  TIME_OUT: 'TIME_OUT',
  // "Cliente Comunicado" não finaliza mais na hora — fica aqui esperando o
  // Admin cancelar a devolução no pedido antes de fechar de vez (ver
  // comunicarClienteQuarentena/cancelarDevolucaoComunicada em service.ts).
  // Coluna só aparece pra Admin (TabQuarentena.tsx).
  COMUNICADO: 'COMUNICADO',
  FINALIZADO: 'FINALIZADO',
} as const;

/**
 * Card de Quarentena de Fornecedor: só 2 estados, de propósito — NOVO
 * (atribuído a alguém, esperando ação) e FINALIZADO (resolvido por quem foi
 * atribuído). Sem EM_TRATATIVA/TIME_OUT: esse fluxo não tem handoff entre
 * perfis nem prazo automático, é o próprio responsável que resolve e fecha.
 */
export const STATUS_QUARENTENA_FORNECEDOR = {
  NOVO: 'NOVO',
  FINALIZADO: 'FINALIZADO',
} as const;

/**
 * Motivos fixos dos 2 formulários de Quarentena (ModalEnviarQuarentena e o
 * card avulso em TabQuarentena.tsx) — os únicos valores de `motivo_principal`
 * que não vieram do campo livre "Outro (especifique)". Usado pra agrupar o
 * gráfico "Quarentena por motivo" do Dashboard: motivo digitado à mão vira
 * "Outro" lá (cada texto livre é único, e sem isso o gráfico ganha 1 barra
 * por card em vez de 1 por causa real).
 */
export const MOTIVOS_QUARENTENA_PRONTOS = [
  'Peça não localizada no estoque físico',
  'Mais de 2 tentativas de coleta',
  'Endereço não localizado',
  'Item sem solicitação de devolução',
  'Item sem histórico de compra',
  'Devolvido com Solicitação Negada',
  'Fora da politica -Sem Embalagem ou Danificada',
  'Fora da politica - Marcas de uso/aplicação',
  'Enviado outro Item',
] as const;

/** Card de Lembrete Lalamove: ABERTO espera acionamento; ACIONADO já gerou a corrida. */
export const STATUS_LEMBRETE = {
  ABERTO: 'ABERTO',
  ACIONADO: 'ACIONADO',
  CANCELADO: 'CANCELADO',
} as const;

export const ORIGEM_LEMBRETE = {
  AUDITORIA: 'AUDITORIA',
  AVULSO: 'AVULSO',
  QUARENTENA: 'QUARENTENA',
} as const;

/**
 * Card de Validação de estoque: PENDENTE espera alguém conferir a prateleira.
 * ENCONTRADO e NAO_ENCONTRADO são os 2 desfechos reais; CANCELADO é o desfaz
 * de um clique errado, que devolve o item pra auditoria.
 */
export const STATUS_VALIDACAO = {
  PENDENTE: 'PENDENTE',
  ENCONTRADO: 'ENCONTRADO',
  NAO_ENCONTRADO: 'NAO_ENCONTRADO',
  CANCELADO: 'CANCELADO',
} as const;

export const TIPO_ABERTURA_QUARENTENA = {
  AUDITORIA_PRE_ROTA: 'AUDITORIA_PRE_ROTA',
  POS_COLETA_AVULSO: 'POS_COLETA_AVULSO',
} as const;

/**
 * Resolução final de um card de Quarentena: RESOLVIDO fecha o caso sem o item
 * voltar a ser acionado; REACIONAR é quando o time de CX aprovou uma nova
 * tentativa — o item volta a PENDENTE e reaparece nas próximas rotas;
 * CLIENTE_COMUNICADO é o fechamento de um card TIME_OUT (mensagem de
 * encerramento por falta de retorno do cliente, ver comunicarClienteQuarentena);
 * ESTOQUE_GENERICO é quando o item não volta pro fluxo nem pro cliente — vira
 * uma entrada em `estoque_generico` (setor "Genéricos" da Quarentena) a ser
 * enviada pra planilha de estoque EXTERNA (ver CABECALHO_ESTOQUE_EXTERNO).
 */
export const RESOLUCAO_QUARENTENA = {
  RESOLVIDO: 'RESOLVIDO',
  REACIONAR: 'REACIONAR',
  CLIENTE_COMUNICADO: 'CLIENTE_COMUNICADO',
  ESTOQUE_GENERICO: 'ESTOQUE_GENERICO',
} as const;

export const STATUS_SOLICITACAO_ACESSO = {
  PENDENTE: 'PENDENTE',
  APROVADA: 'APROVADA',
  RECUSADA: 'RECUSADA',
} as const;

// "INTERIOR_LOG" é só a chave interna (nunca muda — já tem linha real na
// planilha com esse valor) — rótulo pra operação é "Expansão Log" (ver
// TIPO_ROTULO em PainelMecanilog.tsx). Prefixo de ID por tipo (ver
// PREFIXOS_MECANILOG_POR_TIPO abaixo) deixou de usar o prefixo único
// PREFIXOS.mecanilog ('MLG') pra diferenciar COM.../EXP... nos registros
// novos — cards antigos com ID "MLG..." continuam valendo, não são
// renomeados.
export const TIPO_MECANILOG = { COMUM_LOG: 'COMUM_LOG', INTERIOR_LOG: 'INTERIOR_LOG' } as const;

/** Prefixo de ID por tipo do Mecanilog — ver proximoIdComPrefixo em db.ts. */
export const PREFIXOS_MECANILOG_POR_TIPO: Record<string, string> = {
  COMUM_LOG: 'COM',
  INTERIOR_LOG: 'EXP',
};

/**
 * REGISTRADO: só COMUM_LOG — nasce assim e nunca transiciona (é um registro
 * simples, sem fluxo de aprovação).
 *
 * EM_RECEBIMENTO: só INTERIOR_LOG (Expansão Log), só por compatibilidade com
 * cards abertos ANTES dessa etapa deixar de existir pra registro novo — ver
 * criarMecanilogInteriorLog em server/service.ts, que agora já cria o card
 * direto em AGUARDANDO_ESTOQUE (motorista/IDs/peça da 1ª chegada vêm junto
 * na criação, sem precisar reabrir o card). Um card em EM_RECEBIMENTO ainda
 * usa "Indicar Estoque" pra avançar pra AGUARDANDO_ESTOQUE.
 *
 * Fluxo de AGUARDANDO_ESTOQUE em diante (Expansão Log):
 *  1. AGUARDANDO_ESTOQUE: Estoque vai conferindo chegada por chegada
 *     (arrastar, ver ChegadaConferir) conforme cada motorista entrega;
 *     Logística pode lançar motorista extra nesse status (ver
 *     registrarChegadaMecanilog). Depois de TODA chegada conferida, Estoque
 *     confere os volumes (`volumes_conferidos_em`/`_por`, ver
 *     conferirVolumesMecanilog) e só então indica pra Logística que está
 *     conferido (`recebido_em`/`recebido_por`, ver confirmarRecebidoMecanilog)
 *     — isso transiciona pra PRONTO_EMBALAGEM.
 *  2. PRONTO_EMBALAGEM ("Conferido" pra Logística): Logística imprime a
 *     etiqueta Loggi (pode reimprimir, não muda status) e reúne as NFs de
 *     cada chegada pra embalar/separar o pedido. Só o ESTOQUE libera o
 *     próximo passo — depois que a etiqueta já foi impressa pelo menos 1 vez,
 *     ver liberarAcionamentoMecanilog, que grava
 *     `liberado_acionamento_em`/`liberado_acionamento_por` — transiciona pra
 *     LIBERADO_ACIONAMENTO.
 *  3. LIBERADO_ACIONAMENTO ("Acionado", ainda em andamento pra Logística):
 *     o Estoque já liberou — agora é a LOGÍSTICA que aciona o pedido no
 *     fluxo normal de rota (fora do Mecanilog) e confirma aqui que acionou
 *     (`pronto_envio_em`/`pronto_envio_por`, ver marcarProntoEnvioMecanilog)
 *     — isso é o que COMPLETA a etapa "Acionado" — transiciona pra
 *     PRONTO_ENVIO.
 *  4. PRONTO_ENVIO ("Acionado" completo — aguardando despacho): Estoque
 *     despacha quando o carro chega (`despachado_em`/`despachado_por`, ver
 *     despacharMecanilog) — transiciona pra DESPACHADO.
 *  5. DESPACHADO: fim do fluxo.
 */
export const STATUS_MECANILOG = {
  REGISTRADO: 'REGISTRADO',
  EM_RECEBIMENTO: 'EM_RECEBIMENTO',
  AGUARDANDO_ESTOQUE: 'AGUARDANDO_ESTOQUE',
  PRONTO_EMBALAGEM: 'PRONTO_EMBALAGEM',
  LIBERADO_ACIONAMENTO: 'LIBERADO_ACIONAMENTO',
  PRONTO_ENVIO: 'PRONTO_ENVIO',
  DESPACHADO: 'DESPACHADO',
} as const;

/** De onde nasceu uma linha de `estoque_generico` (ver comentário da aba acima). */
export const ORIGEM_GENERICO = { QUARENTENA: 'QUARENTENA', LOGISTICA: 'LOGISTICA', AVULSO: 'AVULSO' } as const;

/**
 * Situação do envio de uma linha de `estoque_generico` pra planilha de
 * estoque EXTERNA (ver CABECALHO_ESTOQUE_EXTERNO/estoqueExterno.ts):
 * PENDENTE ainda não tentou ou vai tentar de novo; ENVIADO já virou linha lá
 * (ver `enviado_em`); ERRO tentou e falhou (ver `erro_envio`/`tentativas_envio`
 * pra decidir se tenta de novo ou escala pra alguém olhar).
 */
export const STATUS_ENVIO_GENERICO = { PENDENTE: 'PENDENTE', ENVIADO: 'ENVIADO', ERRO: 'ERRO' } as const;

/**
 * As mesmas 3 opções fixas pros 2 seletores de `estoque_generico`:
 * "embalagem" (estado da caixa/embalagem) e "condicao_peca" (estado da peça
 * em si) — são perguntas independentes, mas compartilham a mesma escala.
 * Com o prefixo numérico ("1. "/"2. "/"3. ") de propósito — é o formato
 * literal já usado nessas 2 colunas na planilha de estoque externa.
 */
export const ESTADOS_PECA_GENERICO = ['1. Ok', '2. Pequeno Dano', '3. Danificado'] as const;

/**
 * Mapa de cada campo de negócio de `estoque_generico` (chave = nome da
 * coluna interna; não inclui os campos de controle do envio, que não existem
 * na planilha externa) pro nome LITERAL EXATO do cabeçalho da planilha de
 * estoque EXTERNA. Vem de uma leitura real da linha 1 dessa planilha, aba
 * "Estoque" (gid configurável via ESTOQUE_GID_ABA, ver server/estoqueExterno.ts)
 * — o append tem que casar por esse texto EXATO. Nunca "corrigir" a grafia
 * (acentuação/capitalização estranha): é o nome real da coluna lá, não um
 * erro de digitação nosso.
 */
export const CABECALHO_ESTOQUE_EXTERNO: Record<string, string> = {
  id_stock: 'ID STOCK',
  descricao: 'Descrição',
  codigo: 'Código',
  marca: 'Marca',
  quant_original: 'Quant. Original',
  nova_qtd: 'Nova (QTD) Embalagem',
  quant_estoque: 'Quant. em Estoque',
  cliente: 'Cliente',
  fornecedor: 'Fornecedor',
  novo_fornecedor_filial: 'Novo Fornecedor/Filial',
  preco_unit_compra: 'Preço Unit. compra',
  preco_total_compra: 'Preço Total compra',
  data_compra: 'Data compra',
  data_incidencia: 'Data de incidencia',
  responsavel_abertura: 'Responsável pela abertura incidência',
  recebedor: 'Recebedor',
  data_recebimento: 'Data_Recebimento',
  observacoes: 'Observações gerais do item',
  embalagem: 'Embalagem',
  condicao_peca: 'Condição da peça',
};

/**
 * Meta no mesmo formato de PREFIXOS (coluna/prefixo/largura), mas pra gerar o
 * próximo "ID STOCK" (tipo "GENERICO377") com `calcularProximoId` (server/db.ts)
 * varrendo a planilha EXTERNA — não uma aba do PIT-M. `coluna: 'idStock'` é o
 * campo de `LinhaEstoque` (ver lerPlanilhaEstoque em server/estoqueExterno.ts),
 * não uma coluna de `estoque_generico`.
 */
export const META_ID_STOCK_GENERICO = { coluna: 'idStock', prefixo: 'GENERICO', largura: 3 };

// ─────────────────────────────────────────────────────────── perfis e acesso

export const PERFIL = {
  ADMIN: 'ADMIN',
  CX: 'CX',
  OPERACAO: 'OPERACAO',
  LEITURA: 'LEITURA',
  ESTOQUE: 'ESTOQUE',
  LOGISTICA: 'LOGISTICA',
} as const;

export type Perfil = (typeof PERFIL)[keyof typeof PERFIL];

/**
 * Catálogo central de TODA chave de tela/permissão que existe no sistema —
 * fonte única de verdade, tanto pra `PERMISSOES` (mapa por perfil, abaixo)
 * quanto pra permissões granulares por usuário (`permissoes_customizadas` na
 * aba `usuarios`, ver server/auth.ts). `sensivel` marca permissão que libera
 * ação administrativa/destrutiva (gerenciar usuários, ações de admin) — não é
 * só "mais uma tela", por isso tem tratamento especial (ver bloqueio de
 * autoedição em atualizarUsuario, server/auth.ts).
 */
export const PERMISSOES_DISPONIVEIS: { chave: string; rotulo: string; sensivel?: boolean }[] = [
  { chave: 'importar', rotulo: 'Importar' },
  { chave: 'rota', rotulo: 'Rota do dia' },
  { chave: 'quarentena', rotulo: 'Quarentena' },
  { chave: 'quarentena_genericos', rotulo: 'Quarentena — Genéricos' },
  { chave: 'quarentena_fornecedor', rotulo: 'Quarentena de Fornecedor' },
  { chave: 'financeiro', rotulo: 'Dashboard financeiro' },
  { chave: 'cadastros', rotulo: 'Cadastros' },
  { chave: 'usuarios', rotulo: 'Usuários', sensivel: true },
  { chave: 'admin', rotulo: 'Administração', sensivel: true },
  { chave: 'manual', rotulo: 'Manual' },
  { chave: 'etiquetas', rotulo: 'Etiquetas' },
  { chave: 'mecanilog', rotulo: 'Mecanilog' },
];

const CHAVES_PERMISSAO_VALIDAS = new Set(PERMISSOES_DISPONIVEIS.map((p) => p.chave));

export const PERMISSOES: Record<string, string[]> = {
  ADMIN: ['importar', 'rota', 'quarentena', 'quarentena_genericos', 'quarentena_fornecedor', 'financeiro', 'cadastros', 'usuarios', 'admin', 'manual', 'etiquetas', 'mecanilog'],
  CX: ['quarentena', 'quarentena_genericos', 'manual', 'etiquetas'],
  OPERACAO: ['importar', 'rota', 'manual', 'etiquetas'],
  LEITURA: ['manual', 'etiquetas'],
  ESTOQUE: ['importar', 'rota', 'quarentena', 'quarentena_genericos', 'mecanilog', 'manual', 'etiquetas'],
  LOGISTICA: ['quarentena_genericos', 'mecanilog', 'manual', 'etiquetas'],
};

// Garante que todo perfil só usa chave que existe em PERMISSOES_DISPONIVEIS —
// nunca uma chave usada num lugar (PERMISSOES) e não no outro (o catálogo).
// Falha rápido, na carga do módulo, em vez de deixar passar silenciosamente.
for (const [perfil, chaves] of Object.entries(PERMISSOES)) {
  for (const chave of chaves) {
    if (!CHAVES_PERMISSAO_VALIDAS.has(chave)) {
      throw new Error(
        `[schema] PERMISSOES.${perfil} usa a chave "${chave}", que não existe em PERMISSOES_DISPONIVEIS`,
      );
    }
  }
}

/**
 * Perfil desconhecido não pode derrubar o login. Cai em LEITURA e registra —
 * nunca assume ADMIN por omissão.
 */
export function permissoesDe(perfil: string | undefined): string[] {
  const p = String(perfil || '').toUpperCase().trim();
  if (PERMISSOES[p]) return PERMISSOES[p];
  console.warn(`[schema] perfil desconhecido "${perfil}" — tratando como LEITURA`);
  return PERMISSOES.LEITURA;
}

/**
 * Chaves de `chaves` que NÃO existem em PERMISSOES_DISPONIVEIS (lista vazia =
 * tudo válido). Usada por atualizarUsuario (server/auth.ts) pra rejeitar com
 * erro claro em vez de gravar lixo na coluna `permissoes_customizadas`.
 */
export function chavesPermissaoInvalidas(chaves: string[]): string[] {
  return [...new Set(chaves)].filter((c) => !CHAVES_PERMISSAO_VALIDAS.has(c));
}

/** true se todas as chaves existem no catálogo (lista vazia conta como válida). */
export function chavesPermissaoValidas(chaves: string[]): boolean {
  return chavesPermissaoInvalidas(chaves).length === 0;
}

/**
 * Permissões efetivas de um usuário: permissões customizadas SUBSTITUEM o
 * perfil inteiro (não somam) quando existe uma lista não-vazia; senão caem no
 * perfil (`permissoesDe`). Decisão de design: chave desconhecida dentro de
 * `permissoesCustomizadas` é descartada SILENCIOSAMENTE aqui (não lança) —
 * quem GRAVA a coluna (atualizarUsuario) já valida com `chavesPermissaoInvalidas`
 * e rejeita chave ruim antes de salvar, então o único jeito de uma chave
 * inválida chegar até aqui é dado legado ou edição manual da planilha; nesse
 * caso é melhor a sessão continuar funcionando (ignorando o lixo) do que
 * derrubar o login de alguém. Se, depois de descartar duplicata e chave
 * inválida, não sobrar nada, também cai no perfil.
 */
export function permissoesEfetivasDe(
  perfil: string | undefined,
  permissoesCustomizadas?: string[] | null,
): string[] {
  if (permissoesCustomizadas && permissoesCustomizadas.length) {
    const normalizadas = [...new Set(permissoesCustomizadas)].filter((c) => CHAVES_PERMISSAO_VALIDAS.has(c));
    if (normalizadas.length) return normalizadas;
  }
  return permissoesDe(perfil);
}

/**
 * Parse da coluna `permissoes_customizadas` (CSV simples, sem espaço extra,
 * separador vírgula): string vazia/undefined vira null (= "sem customização,
 * herda do perfil"), senão vira a lista de chaves cruas (ainda não validadas
 * contra o catálogo — isso é papel de quem grava/usa, não do parser).
 */
export function parsePermissoesCustomizadas(valorCelula: string | undefined): string[] | null {
  const bruto = String(valorCelula ?? '').trim();
  if (!bruto) return null;
  const chaves = bruto.split(',').map((c) => c.trim()).filter(Boolean);
  return chaves.length ? chaves : null;
}

/** Serializa pra CSV simples (vírgula, sem espaço). null/vazio vira string vazia. */
export function serializarPermissoesCustomizadas(chaves: string[] | null | undefined): string {
  if (!chaves || !chaves.length) return '';
  return chaves.join(',');
}
