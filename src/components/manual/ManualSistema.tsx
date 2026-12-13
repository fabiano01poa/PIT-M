import { Aviso, Bloco, Codigo, FluxoBox, Lista, PassoNumerado, Secao, SubSecao, Sumario, Tabela } from './ComponentesManual';
import { DICIONARIO } from './dicionario';

/**
 * Manual do sistema = documentação TÉCNICA: como o PIT-M é feito, onde cada
 * regra mora no código e como mexer sem quebrar. Escrito pra uma pessoa (ou
 * outro Claude) que nunca viu o projeto. O passo a passo de uso por tela fica
 * em ManualUsuario.tsx.
 *
 * Fonte da verdade do que está aqui: CLAUDE.md, server/schema.ts,
 * scripts/sql/supabase-schema.sql e os comentários do próprio código. Se algo
 * divergir, o código ganha — e este arquivo precisa ser atualizado (ver a
 * última seção).
 */

const SUMARIO = [
  { id: 's-visao', titulo: '1. Visão geral e stack' },
  { id: 's-rodar', titulo: '2. Como rodar localmente e variáveis de ambiente' },
  { id: 's-arq', titulo: '3. Arquitetura e mapa de arquivos' },
  { id: 's-regras', titulo: '4. Regras do projeto e fluxo de mudança' },
  { id: 's-perfis', titulo: '5. Perfis, permissões e menu' },
  { id: 's-fluxo', titulo: '6. Fluxo do sistema e máquinas de estado' },
  { id: 's-operacao', titulo: '7. Módulo Operação (importar, auditar, rotear)' },
  { id: 's-lalamove', titulo: '8. Lalamove: rota avulsa, rascunho, lembretes e despacho' },
  { id: 's-mecanilog', titulo: '9. Módulo Mecanilog (Comum Log e Expansão Log)' },
  { id: 's-quarentena', titulo: '10. Módulo Quarentena (cliente, Genéricos, fornecedor)' },
  { id: 's-etiq', titulo: '11. Etiquetagem' },
  { id: 's-custos', titulo: '12. Centro de Custos (dashboard financeiro)' },
  { id: 's-cadastros', titulo: '13. Cadastros, usuários e autenticação' },
  { id: 's-notif', titulo: '14. Notificações' },
  { id: 's-banco', titulo: '15. Banco de dados (Supabase / Postgres)' },
  { id: 's-er', titulo: '16. Modelo de entidades' },
  { id: 's-dic', titulo: '17. Dicionário de dados' },
  { id: 's-integ', titulo: '18. Integrações externas' },
  { id: 's-api', titulo: '19. Mapa da API' },
  { id: 's-scripts', titulo: '20. Scripts, testes e deploy' },
  { id: 's-armadilhas', titulo: '21. Decisões e armadilhas já pagas' },
  { id: 's-claude', titulo: '22. Trabalhando com outro Claude / outra pessoa' },
  { id: 's-manter', titulo: '23. Como manter este manual' },
];

export function ManualSistema() {
  return (
    <>
      <Sumario itens={SUMARIO} />
      <Visao />
      <Rodar />
      <Arquitetura />
      <RegrasProjeto />
      <Perfis />
      <FluxoEstados />
      <Operacao />
      <Lalamove />
      <Mecanilog />
      <Quarentena />
      <Etiquetagem />
      <Custos />
      <Cadastros />
      <Notificacoes />
      <Banco />
      <ModeloER />
      <Dicionario />
      <Integracoes />
      <MapaApi />
      <ScriptsTestesDeploy />
      <Armadilhas />
      <ComClaude />
      <Manter />
    </>
  );
}

/* ───────────────────────────────────────────────────────────── 1 */

function Visao() {
  return (
    <Secao id="s-visao" titulo="1. Visão geral e stack">
      <p>
        O PIT-M é o sistema de <strong>logística reversa da Mecanizou</strong>. Ele recebe a extração diária de
        solicitações de devolução aprovadas, audita o que já foi acionado antes, monta a rota de coleta (provedores
        É Pra Já e Lalamove), trata problemas de pós-coleta na Quarentena, controla o crossdocking do Mecanilog,
        envia etiquetas pra impressão e consolida custo e margem num dashboard financeiro.
      </p>
      <Tabela
        cabecalho={['Camada', 'Tecnologia']}
        linhas={[
          ['Frontend', 'React 19 + TypeScript + Vite 6 + Tailwind CSS v4 (@tailwindcss/vite), recharts, lucide-react, react-day-picker, xlsx'],
          ['Backend', 'Express 4 num único processo (server/server.ts). Em dev roda via tsx e monta o Vite em middleware mode; em produção é bundlado com esbuild (dist/server.cjs). Um processo/porta serve API + frontend'],
          ['Banco de dados', 'Postgres no Supabase, acessado com o pacote postgres (postgres.js) por server/db.ts. Antes da migração era Google Sheets; a planilha antiga ficou congelada como backup'],
          ['Autenticação', 'JWT + cookie httpOnly + bcryptjs. Perfis ADMIN, CX, OPERACAO, LEITURA, ESTOQUE, LOGISTICA, mais permissões granulares por usuário'],
          ['Integrações', 'Google Sheets (só a planilha de ESTOQUE externa), Google Drive (etiquetas e anexos do Mecanilog) — ambos via Service Account'],
          ['Testes', 'node:test nativo (não é Jest/Vitest), rodado com tsx'],
          ['Lint', 'Não há ESLint/Prettier: npm run lint é tsc --noEmit (lint = typecheck)'],
          ['Alias', '@/* aponta pra raiz do projeto'],
        ]}
      />
      <Aviso tipo="atencao">
        Toda a interface, rotas e nomes de variável são em <strong>português do Brasil</strong>. Siga o padrão ao
        acrescentar código.
      </Aviso>
    </Secao>
  );
}

/* ───────────────────────────────────────────────────────────── 2 */

function Rodar() {
  return (
    <Secao id="s-rodar" titulo="2. Como rodar localmente e variáveis de ambiente">
      <FluxoBox passos={[
        <>Clonar o repositório e rodar <Codigo>npm install</Codigo></>,
        <>Criar <Codigo>.env.local</Codigo> na raiz (nunca commitar) com as variáveis da tabela abaixo</>,
        <>Rodar <Codigo>npm run dev</Codigo> — API + frontend em <Codigo>http://localhost:3000</Codigo></>,
        <>Primeiro acesso: se a tabela de usuários estiver vazia, o sistema cria o admin com <Codigo>ADMIN_EMAIL</Codigo>/<Codigo>ADMIN_SENHA</Codigo></>,
      ]} />
      <Tabela
        cabecalho={['Variável', 'Pra que serve', 'Obrigatória']}
        linhas={[
          ['DATABASE_URL', 'String de conexão do Postgres do Supabase (usar o Session Pooler, com SSL). O código força ssl: require', 'Sim'],
          ['JWT_SECRET', 'Qualquer string longa e aleatória — assina a sessão de login', 'Sim'],
          ['ADMIN_EMAIL / ADMIN_SENHA', 'Só usadas se a tabela de usuários estiver vazia, pra criar o 1º admin', 'No 1º acesso'],
          ['GOOGLE_CLIENT_EMAIL / GOOGLE_PRIVATE_KEY', 'Service Account do Google (client_email e private_key do JSON; manter as quebras de linha como \\n). Usada pra planilha de estoque externa e pro Drive', 'Pra Genéricos, conciliação de estoque, Etiquetagem e Mecanilog com anexos'],
          ['SPREADSHEET_ESTOQUE_ID', 'ID da planilha de estoque EXTERNA (mantida por outra equipe) — leitura pra conciliar a auditoria e escrita dos Genéricos', 'Pra Genéricos/conciliação'],
          ['ESTOQUE_GID_ABA', 'gid da aba "Estoque" dessa planilha (tem default no código; só mudar se a aba mudar)', 'Não'],
          ['DRIVE_PASTA_ETIQUETAS_ID', 'Pasta do Drive compartilhada com o computador da impressora Brother (Etiquetagem)', 'Pra Etiquetagem'],
          ['DRIVE_PASTA_MECANILOG_ID', 'Pasta do Drive que recebe NF/CSV anexados nas chegadas do Mecanilog', 'Pra anexos do Mecanilog'],
          ['CORS_ORIGENS', 'Origens extras permitidas (separadas por vírgula) além da allowlist padrão', 'Não'],
          ['PORT', 'Porta do servidor (padrão 3000)', 'Não'],
        ]}
      />
      <Aviso tipo="perigo">
        <strong>Nunca</strong> commitar nem imprimir o <Codigo>.env</Codigo>/<Codigo>.env.local</Codigo>. Quem tem
        <Codigo> DATABASE_URL</Codigo> tem gravação total no banco; quem tem a chave da Service Account escreve nas
        planilhas e no Drive. O ambiente de produção (Google AI Studio) tem as variáveis configuradas à parte — o
        push do Git <em>não</em> leva segredo nenhum pra lá.
      </Aviso>
    </Secao>
  );
}

/* ───────────────────────────────────────────────────────────── 3 */

function Arquitetura() {
  return (
    <Secao id="s-arq" titulo="3. Arquitetura e mapa de arquivos">
      <p>O backend é em camadas — cada uma só chama a de baixo:</p>
      <FluxoBox passos={[
        <><strong>server/server.ts</strong> — rotas Express. Toda rota é envolvida no helper <Codigo>rota()</Codigo>, que nunca deixa um erro virar tela em branco (erro de banco vira 503 com dica; erro de regra vira 400 com a mensagem) e em <Codigo>requirePermissao()</Codigo></>,
        <><strong>server/service.ts</strong> — orquestração (um arquivo grande, ~4.600 linhas, uma função exportada por ação do negócio)</>,
        <><strong>server/regras.ts</strong> — regras de negócio puras (sem I/O): classificar modal, converter número/data, dividir valor entre paradas, comparativo trimestral...</>,
        <><strong>server/db.ts</strong> — única camada que fala com o banco; cache de 90s e erro <Codigo>BancoIndisponivel</Codigo></>,
        <><strong>server/schema.ts</strong> — fonte única de verdade: nomes de aba/coluna (<Codigo>ABAS</Codigo>/<Codigo>COLUNAS</Codigo>), prefixos de ID, enums de status, perfis e permissões</>,
      ]} />
      <Aviso tipo="atencao">
        Regra de ouro: <strong>nunca escreva nome de aba/coluna como string solta fora do schema.ts</strong>. Use
        <Codigo> ABAS.ITENS</Codigo>, <Codigo>STATUS_ITEM.PENDENTE</Codigo> etc.
      </Aviso>

      <SubSecao titulo="Contrato do db.ts (o que service.ts e auth.ts usam)">
        <p>
          Quando o banco era o Sheets, o <Codigo>db.ts</Codigo> foi desenhado como a única camada de I/O. A migração
          pro Postgres reescreveu só o interior dele — por isso as assinaturas continuam as mesmas:
        </p>
        <Lista itens={[
          <><Codigo>lerAba(aba, {'{ semCache }'})</Codigo> / <Codigo>lerAbas([...])</Codigo> → <Codigo>Linha[]</Codigo>. <strong>Todo valor volta como string</strong> (datas ISO, números em texto). Cache de 90s com deduplicação de leitura em voo; <Codigo>semCache: true</Codigo> pra ler antes de escrever.</>,
          <><Codigo>anexar</Codigo>, <Codigo>atualizarLinha</Codigo>, <Codigo>atualizarVarias</Codigo>, <Codigo>excluirLinha</Codigo>, <Codigo>limparDadosDaAba</Codigo> — escrita. Campo que não existe na aba é <strong>erro</strong>, não descuido tolerado (protege contra typo).</>,
          <><Codigo>__linha</Codigo> — handle devolvido em cada linha e usado pra atualizar/excluir. Antes era o número da linha da planilha; <strong>hoje é a chave primária</strong> (ex.: o item_id). O nome ficou pra não renomear dezenas de usos.</>,
          <><Codigo>proximoId</Codigo> / <Codigo>proximoIdComPrefixo</Codigo> — gera ID sequencial com prefixo e zero-padding (<Codigo>LOTE000049</Codigo>). Varre o maior sufixo já usado; <strong>não reserva</strong> o ID: duas criações concorrentes podem calcular o mesmo número e a chave primária barra a segunda.</>,
          <><Codigo>indexarPor</Codigo> / <Codigo>agruparPor</Codigo> — helpers puros pra montar mapas em memória.</>,
          <><Codigo>BancoIndisponivel</Codigo> — lançado em falha de conexão/credencial; o <Codigo>rota()</Codigo> checa <Codigo>err.name</Codigo> pra devolver 503. Violação de constraint continua <Codigo>Error</Codigo> comum.</>,
        ]} />
        <p>Escrita nunca finge sucesso: se o banco não confirmou, o erro sobe até a tela.</p>
      </SubSecao>

      <SubSecao titulo="Mapa de pastas">
        <Tabela
          cabecalho={['Caminho', 'O que tem']}
          linhas={[
            ['server/', 'server.ts (rotas), service.ts, regras.ts, db.ts, schema.ts, auth.ts (login/JWT/usuários/permissões), estoqueExterno.ts (planilha de estoque externa), drive.ts (Google Drive)'],
            ['src/App.tsx', 'Casca do app: login, troca de senha obrigatória, sidebar e a aba ativa'],
            ['src/components/Tab*.tsx', 'Uma tela por módulo: TabOperacao (hospeda TabImportar + TabRotaDoDia + painéis), TabQuarentena, TabGenericos, TabEtiquetagem, TabCadastros, TabManual; PainelMecanilog; Dashboard*.tsx (Centro de Custos)'],
            ['src/components/Modal*.tsx / Painel*.tsx', 'Modais e painéis reutilizados (ModalGenerico, ModalEnviarQuarentena, ModalExcluirItem, ModalRotaAvulsaLalamove, PainelLembretes, PainelValidacaoEstoque, ...)'],
            ['src/auth/AuthContext.tsx, src/theme/ThemeContext.tsx, src/components/NavegacaoContext.tsx', 'Contextos de sessão, tema claro/escuro e navegação entre abas'],
            ['src/api.ts', 'Cliente HTTP do frontend: um método por rota (Api.quarentena(), Api.salvarRota(), ...)'],
            ['src/types.ts', 'Tipos TypeScript das respostas da API'],
            ['src/utils/', 'datas, exporting (CSV/XLSX), roteirizacao (agrupamento e descrição Lalamove), quarentenaVistos, retornoRota'],
            ['src/index.css', 'Tokens de cor claro/escuro — a paleta inteira muda só aqui'],
            ['scripts/', 'Scripts pontuais (npx tsx scripts/<nome>.ts) — escrevem no banco real! Ver seção 20'],
            ['scripts/sql/supabase-schema.sql', 'DDL completo do banco (tabelas, views, enums, FKs, RLS)'],
            ['tests/', 'Testes node:test'],
            ['.claude/', 'Infra de desenvolvimento assistido por IA (agents e skills). Nunca é importada pelo front nem servida pelo back'],
          ]}
        />
      </SubSecao>
    </Secao>
  );
}

/* ───────────────────────────────────────────────────────────── 4 */

function RegrasProjeto() {
  return (
    <Secao id="s-regras" titulo="4. Regras do projeto e fluxo de mudança">
      <SubSecao titulo="Comandos">
        <Tabela
          cabecalho={['Comando', 'O que faz']}
          linhas={[
            [<Codigo>npm run dev</Codigo>, 'API + frontend em http://localhost:3000'],
            [<Codigo>npm run lint</Codigo>, 'tsc --noEmit — o único lint do projeto'],
            [<Codigo>npm run test</Codigo>, 'Roda todos os testes (tests/**/*.test.ts)'],
            [<Codigo>npx tsx --test tests/arquivo.test.ts</Codigo>, 'Roda um arquivo só — prefira antes da suíte inteira'],
            [<Codigo>npm run build</Codigo>, 'vite build + bundle do servidor com esbuild (dist/)'],
            [<Codigo>npm run start</Codigo>, 'Roda o build de produção (dist/server.cjs)'],
          ]}
        />
      </SubSecao>
      <SubSecao titulo="Fluxo obrigatório de mudança">
        <FluxoBox passos={[
          'Implementar a mudança (menor alteração que resolve; sem refatorar além do pedido)',
          'npm run dev e testar no localhost',
          'Aprovação explícita de quem pediu',
          'Só então commit e push direto na main (sem PR). Typecheck e teste automatizado passando NÃO substituem o teste no localhost',
        ]} />
      </SubSecao>
      <SubSecao titulo="Definição de pronto">
        <p>
          <Codigo>npm run lint</Codigo> limpo + teste relevante passando (arquivo específico antes da suíte completa) +
          sem regressão visível no fluxo afetado.
        </p>
      </SubSecao>
      <SubSecao titulo="Regras críticas">
        <Lista itens={[
          <>Nunca commitar/imprimir <Codigo>.env</Codigo>/<Codigo>.env.local</Codigo>.</>,
          <>Nunca fingir sucesso quando o banco está indisponível (convenção do <Codigo>rota()</Codigo> e do <Codigo>BancoIndisponivel</Codigo>).</>,
          <><Codigo>server/schema.ts</Codigo> é a única fonte de nomes de aba/coluna/status.</>,
          <>Scripts em <Codigo>scripts/*.ts</Codigo> escrevem no banco real: nunca rodar sem confirmação explícita e sempre manter idempotentes (modo simulação por padrão, <Codigo>--aplicar</Codigo> pra gravar).</>,
          <>Tokens de cor só em <Codigo>src/index.css</Codigo>. Reutilize componentes/contextos existentes antes de criar novos.</>,
          <>Coluna nova em tabela que já tem dado vai <strong>no fim</strong> da lista de <Codigo>COLUNAS</Codigo>, nunca no meio.</>,
        ]} />
      </SubSecao>
    </Secao>
  );
}

/* ───────────────────────────────────────────────────────────── 5 */

function Perfis() {
  return (
    <Secao id="s-perfis" titulo="5. Perfis, permissões e menu">
      <p>
        O acesso é decidido por <strong>permissões</strong> (chaves). Cada perfil tem uma lista fixa em
        <Codigo> PERMISSOES</Codigo> (server/schema.ts); além disso, um usuário pode ter uma lista customizada que
        <strong> substitui</strong> a do perfil inteiro (não soma). O catálogo de chaves é
        <Codigo> PERMISSOES_DISPONIVEIS</Codigo>.
      </p>
      <Tabela
        cabecalho={['Perfil', 'Permissões', 'Uso típico']}
        linhas={[
          ['ADMIN', 'todas', 'Gestão do sistema, cadastros, usuários, ações destrutivas'],
          ['CX', 'quarentena, quarentena_genericos, manual, etiquetas', 'Atendimento — trata os cards de Quarentena'],
          ['OPERACAO', 'importar, rota, manual, etiquetas', 'Roda a roteirização do dia a dia'],
          ['ESTOQUE', 'importar, rota, quarentena, quarentena_genericos, mecanilog, manual, etiquetas', 'Estoque físico: confere chegadas do Mecanilog, valida peças, trata quarentena'],
          ['LOGISTICA', 'quarentena_genericos, mecanilog, manual, etiquetas', 'Lança Mecanilog e itens genéricos, imprime etiqueta'],
          ['LEITURA', 'manual, etiquetas', 'Acesso mínimo. Perfil desconhecido cai aqui por segurança — nunca vira ADMIN por engano'],
        ]}
      />
      <Tabela
        cabecalho={['Chave', 'Libera']}
        linhas={[
          ['importar', 'Etapas de importação e auditoria'],
          ['rota', 'Rota do dia, Lalamove, Lembretes, Validação estoque, conciliação'],
          ['quarentena', 'Kanban de Quarentena de cliente'],
          ['quarentena_genericos', 'Setor Genéricos (lançar item genérico)'],
          ['quarentena_fornecedor', 'Quarentena de Fornecedor (gestão)'],
          ['financeiro', 'Centro de Custos (Custos de Rotas, Quarentenas, Pagamentos)'],
          ['cadastros', 'Cadastros (fornecedores, tarifas)'],
          ['usuarios (sensível)', 'Gerenciar usuários e solicitações de acesso'],
          ['admin (sensível)', 'Ações administrativas/destrutivas (excluir card, editar valor de corrida confirmada...)'],
          ['manual', 'Manual do sistema / do usuário'],
          ['etiquetas', 'Etiquetagem'],
          ['mecanilog', 'Mecanilog'],
        ]}
      />
      <Lista itens={[
        <>Permissão <strong>sensível</strong> (usuarios/admin) só pode ser dada por quem já tem a permissão <Codigo>admin</Codigo>, e ninguém consegue se trancar fora: há bloqueio de autoedição de permissão sensível em <Codigo>atualizarUsuario</Codigo> (server/auth.ts).</>,
        <>Chave desconhecida na lista customizada é rejeitada ao gravar e descartada em silêncio ao ler (dado legado não derruba o login).</>,
        <>O menu lateral (<Codigo>ITENS_NAV</Codigo> em src/components/Sidebar.tsx) mostra cada item conforme a permissão: Operação=<Codigo>rota</Codigo>, Mecanilog=<Codigo>mecanilog</Codigo>, Etiquetagem=<Codigo>etiquetas</Codigo>, Quarentena (grupo)=<Codigo>quarentena</Codigo> com o subitem Genéricos=<Codigo>quarentena_genericos</Codigo>, Centro de Custos=<Codigo>financeiro</Codigo>, Cadastros=<Codigo>cadastros</Codigo>, Manual=<Codigo>manual</Codigo>.</>,
        <>Rotas da API checam a permissão no servidor (<Codigo>requirePermissao</Codigo>) — esconder o menu não é segurança.</>,
      ]} />
      <Aviso>
        Pra criar um perfil ou permissão nova: acrescentar em <Codigo>PERFIL</Codigo>, <Codigo>PERMISSOES_DISPONIVEIS</Codigo>
        e <Codigo>PERMISSOES</Codigo> (o módulo falha na carga se um perfil usar chave que não existe no catálogo),
        no enum <Codigo>perfil_enum</Codigo> do SQL, em <Codigo>NOMES_PERFIL</Codigo> da Sidebar e no menu.
      </Aviso>
    </Secao>
  );
}

/* ───────────────────────────────────────────────────────────── 6 */

function FluxoEstados() {
  return (
    <Secao id="s-fluxo" titulo="6. Fluxo do sistema e máquinas de estado">
      <FluxoBox passos={[
        'Operação etapa 1 (Importar): extração de solicitações + relatório da transportadora',
        'Operação etapa 2 (Auditar): revisa o que já foi acionado antes; manda pra Quarentena, Validação de estoque, Lembrete Lalamove, exclui ou aprova',
        'Operação etapa 3 (Rotear): Revisar rota → Baixar → Salvar rota (nasce o lote FECHADO)',
        'Próxima importação: o item que SAIU da extração é considerado coletado; o que continua volta pra Auditoria',
        'Quarentena trata problemas; Genéricos manda peça sem destino pro estoque externo',
        'Mecanilog controla crossdocking em paralelo; Centro de Custos consolida custo e margem',
      ]} />

      <SubSecao titulo="Status do item (itens.status_item)">
        <Tabela
          cabecalho={['Status', 'Significado']}
          linhas={[
            ['AGUARDANDO_IMPORT', 'Veio na extração mas é de OUTRA praça da que estava na tela. Fica parado até alguém confirmar o import daquela praça. Não aparece em auditoria nem rota'],
            ['AGUARDANDO_AUDITORIA', 'Importado, esperando a auditoria ser aprovada. Ainda não é roteável'],
            ['PENDENTE', 'Auditoria aprovada — aparece na Rota do dia'],
            ['EM_ROTA', '"Salvar rota" (ou confirmar rota Lalamove) acionou o item. Só isso: ninguém confirmou coleta'],
            ['COLETADO', 'O item SAIU da extração no import seguinte (é a única confirmação de coleta que existe — o sistema não tem integração com o estoque). Também vira COLETADO quando a peça é achada na Validação estoque'],
            ['QUARENTENA', 'Tem card de Quarentena aberto'],
            ['BAIXADO', 'Caso de Quarentena encerrado com "Resolvido"'],
            ['CANCELADO', 'Erro de dado (ID duplicado, extração errada) ou import cancelado. Some sem contar como coletado nem entrar no financeiro'],
            ['CLIENTE_MANTEVE_PECA', 'Pedido válido, mas o cliente ficou com a peça. Mesmo efeito prático de CANCELADO, com status próprio pra relatório'],
            ['LEMBRETE_LALAMOVE', 'Tirado da auditoria com "Acionar como Lalamove"; espera num card de Lembrete. Não é PENDENTE de propósito (pendente cairia na rota do provedor padrão)'],
            ['VALIDACAO_ESTOQUE', 'Tirado da auditoria pra conferir no estoque físico antes de decidir. Achada → COLETADO; não achada → QUARENTENA'],
          ]}
        />
        <p>
          <strong>Regra de custo:</strong> nenhum status mexe no custo — o provedor cobra por ponto, dando certo ou não,
          e o dashboard conta toda parada registrada em lote FECHADO.
        </p>
      </SubSecao>

      <SubSecao titulo="Outros enums">
        <Tabela
          cabecalho={['Enum', 'Valores / observação']}
          linhas={[
            ['STATUS_LOTE', 'ABERTO, FECHADO, CANCELADO. Hoje o lote só nasce no "Salvar rota", já FECHADO. Só FECHADO entra nas contas do dashboard'],
            ['STATUS_QUARENTENA', 'NOVO → EM_TRATATIVA → TIME_OUT → COMUNICADO (só Admin vê/age) → FINALIZADO'],
            ['RESOLUCAO_QUARENTENA', 'RESOLVIDO, REACIONAR, CLIENTE_COMUNICADO, ESTOQUE_GENERICO'],
            ['STATUS_QUARENTENA_FORNECEDOR', 'NOVO, FINALIZADO'],
            ['STATUS_LEMBRETE', 'ABERTO, ACIONADO, CANCELADO'],
            ['STATUS_VALIDACAO', 'PENDENTE, ENCONTRADO, NAO_ENCONTRADO, CANCELADO'],
            ['STATUS_MECANILOG', 'REGISTRADO (Comum Log); Expansão Log: EM_RECEBIMENTO (legado) → AGUARDANDO_ESTOQUE → PRONTO_EMBALAGEM → LIBERADO_ACIONAMENTO → PRONTO_ENVIO → DESPACHADO'],
            ['STATUS_ENVIO_GENERICO', 'PENDENTE, ENVIADO, ERRO'],
            ['STATUS_DEVOLUCAO_FORNECEDOR', 'PENDENTE, ROTEIRIZADA, CANCELADA'],
            ['STATUS_SOLICITACAO_ACESSO', 'PENDENTE, APROVADA, RECUSADA'],
            ['PROVEDOR / MODAL', 'EPJ | LALAMOVE  /  CARRO | MOTO (classe do item). MODAL_LALAMOVE é outra coisa: categoria do veículo (Lalago, LalaPro, Carro, Utilitário, Van, Caminhão)'],
          ]}
        />
      </SubSecao>
    </Secao>
  );
}

/* ───────────────────────────────────────────────────────────── 7 */

function Operacao() {
  return (
    <Secao id="s-operacao" titulo="7. Módulo Operação (importar, auditar, rotear)">
      <p>
        Componente raiz: <Codigo>src/components/TabOperacao.tsx</Codigo>. Praça (SP/MG) e tipo (Cliente/Fornecedor) são
        escolhidos <strong>uma vez no topo</strong> e valem pras três etapas. A etapa inicial é escolhida pelo estado
        real (aguardando auditoria → 2; pendente pra rotear → 3; senão 1). MG não tem operação de fornecedor. O
        provedor segue a praça (SP→É Pra Já, MG→Lalamove) e pode ser trocado manualmente no badge do cabeçalho
        (escolher Lalamove manualmente troca a tela pro modo Lalamove).
      </p>

      <SubSecao titulo="Etapa 1 — Importar (TabImportar.tsx, service.importarRotaCSV)">
        <Lista itens={[
          <>Rota de cliente exige <strong>dois arquivos</strong>: a extração de solicitações (CSV) <em>e</em> o relatório da última rota da transportadora (xlsx). A exigência mora em <Codigo>importarRotaCSV</Codigo> (backend), não só no botão — sem a conciliação a auditoria vira uma lista de repetidos sem explicação.</>,
          <>Ordem importa: a conciliação (<Codigo>importarRetornoRota</Codigo>) roda primeiro; se falhar, nada foi importado.</>,
          <>Devolução pra fornecedor: <Codigo>importarFornecedorCSV</Codigo> substitui o conteúdo de <Codigo>entrada_rota_fornecedor</Codigo> e segue o mesmo caminho do import manual.</>,
          <><strong>Idempotente</strong>: item que já existe não duplica. Exceção: mesmo Item ID com <strong>protocolo diferente</strong> volta pra auditoria como possível nova tentativa (<Codigo>deveIgnorarItemRepetido</Codigo> em regras.ts). Item em QUARENTENA ou ainda no fluxo com o mesmo protocolo é ignorado.</>,
          <>Itens de outra praça entram como <Codigo>AGUARDANDO_IMPORT</Codigo> até alguém confirmar (<Codigo>confirmarImportPraca</Codigo>, tela "Confirmar import de ...").</>,
          <>Cria cliente e pedido automaticamente quando não existem (<Codigo>obterOuCriarCliente/Pedido</Codigo>). Valores da extração vêm em formato "dólar" (ponto decimal) e são lidos com <Codigo>paraNumeroDolar</Codigo>; o genérico <Codigo>paraNumero</Codigo> aceita formato BR e ISO.</>,
          <>O <strong>modal</strong> de cada item é decidido na importação por <Codigo>classificarModal(peca, excecoes)</Codigo> — ver "Regra de modal" abaixo.</>,
          <><Codigo>cancelarImport</Codigo>: desfaz o import — itens aguardando auditoria viram CANCELADO (a reimportação os enxerga como "pode voltar") e a aba de colagem é esvaziada. Não toca em item já aprovado nem em rota salva.</>,
        ]} />
      </SubSecao>

      <SubSecao titulo="Regra de modal (Carro × Moto) — regras.ts">
        <p>
          <Codigo>classificarModal</Codigo> olha a <strong>palavra que ABRE o nome da peça</strong> contra a lista
          <Codigo> PALAVRAS_CARRO</Codigo> (radiador, bandeja, disco, cubo, amortecedor, choque, porta, farol, embreagem,
          semi-eixo, caixa de direção, pneu/roda...). O que não casa vira Moto. Casamento é por palavra inteira com
          plural (<Codigo>comecaComPalavra</Codigo>), nunca por substring.
        </p>
        <Lista itens={[
          <>"Disco de Freio", "Cubo de Roda", "Bandeja ..." → Carro. "Bucha da Bandeja", "Mangueira Radiador", "Retentor do Cubo de Roda" → Moto (a primeira palavra diz o que a peça É).</>,
          <><strong>Não afrouxe o casamento</strong> pra resolver um caso: já foi tentado e trouxe falsos positivos de volta ("band" casando "Banda Larga", "amortecedor" que existe em moto).</>,
          <>Peça com modelo/código na frente ("FIT 18/21 P/CHOQUE", "D17 DISCO...") cai em Moto: o ajuste é uma <strong>exceção</strong>.</>,
          <>Exceções vivem na tabela <Codigo>modal_excecoes</Codigo> (chave = nome normalizado da peça: minúscula, sem acento). Trocar o modal de um item na tela (<Codigo>alterarModalItem</Codigo>) já grava a exceção da peça; ela passa na frente da lista e vale pra sempre.</>,
          <>Atenção: uma exceção errada vira regra errada pra toda importação futura daquela peça. Se um item de peça "sempre Carro" aparecer como Moto, olhe primeiro <Codigo>modal_excecoes</Codigo>, depois a lista.</>,
          <>Mudar a lista só afeta importações <em>novas</em>; itens já gravados com modal errado precisam de correção manual ou de script (ex.: scripts/corrigir-modal-carro.ts).</>,
        ]} />
      </SubSecao>

      <SubSecao titulo="Etapa 2 — Auditar (getAuditoria / aprovarAuditoria)">
        <Lista itens={[
          <>Lista <strong>por praça</strong> tudo que está AGUARDANDO_AUDITORIA (o lote ainda não existe nessa fase). Abre filtrada em "Precisam de atenção": itens já acionados antes, do mais acionado pro menos, com a conciliação da transportadora (<Codigo>retorno_status/ocorrencia/observacao</Codigo> da tentativa).</>,
          <>A tabela <Codigo>retorno_rota</Codigo> <strong>nunca decide</strong> se uma tentativa falhou — quem decide é a extração do estoque (item que volta na extração cai na Auditoria). O relatório só explica o porquê. Isso torna a conciliação imune a entregador que preenche o app errado. O import é idempotente por (provedor, O.S., ponto, data).</>,
          <>Ações por item: <strong>Enviar pra Quarentena</strong> (<Codigo>ModalEnviarQuarentena</Codigo>, monta a observação com as tentativas anteriores); <strong>Validar no estoque</strong>; <strong>Acionar como Lalamove</strong>; <strong>Alterar modal</strong>; <strong>Editar endereço</strong>; <strong>Excluir</strong> (3 desfechos, abaixo); <strong>Conciliar com o estoque</strong> (em lote).</>,
          <><Codigo>aprovarAuditoria</Codigo> vira TODOS os itens AGUARDANDO_AUDITORIA da praça em PENDENTE de uma vez. Quem já saiu pra quarentena/validação/lembrete não é tocado.</>,
        ]} />
        <Tabela
          cabecalho={['Excluir ID — desfecho', 'Efeito']}
          linhas={[
            ['Cancelar (CANCELADO)', 'O ID não devia estar ali (duplicado, extração errada, pedido cancelado). Some sem contar como coletado'],
            ['Cliente manteve a peça (CLIENTE_MANTEVE_PECA)', 'Pedido válido, cliente desistiu da devolução. Mesmo efeito, status próprio'],
            ['Já está no estoque (COLETADO)', 'A peça já chegou. Vira COLETADO com registro resolvido em validacao_estoque'],
          ]}
        />
        <p>
          <strong>Conciliação com o estoque</strong> (<Codigo>sugerirConciliacaoEstoqueAuditoria</Codigo> /
          <Codigo> conciliarEstoqueAuditoria</Codigo>): lê a planilha de estoque externa e sugere itens da auditoria
          que já aparecem lá. O match é <strong>só pelo Item ID</strong>: <strong>exato</strong> quando o ID da peça no ID STOCK (depois do último hífen) é o item_id, com ou sem o mesmo pedido (confirmar = mesmo caminho de "Excluir → já está no estoque", gravando o ID STOCK usado);
          <strong>possível</strong> quando o item_id aparece no ID STOCK em outro formato, recebido de 2 dias antes até
          30 dias depois da solicitação (confirmar = abre card de Validação estoque, nunca baixa direto). No POST o
          backend recalcula as sugestões e decide o desfecho — não confia na tela. Erro num item não derruba os outros.
        </p>
      </SubSecao>

      <SubSecao titulo="Validação estoque (PainelValidacaoEstoque.tsx)">
        <p>
          Existe porque nem todo item duvidoso é caso de quarentena (o mais comum é a peça que já chegou mas não foi
          baixada na origem). O card fica fora de rota. <strong>Achei</strong> (<Codigo>confirmarPecaNoEstoque</Codigo>):
          item COLETADO, nada muda no custo. <strong>Não achei</strong> (<Codigo>enviarValidacaoParaQuarentena</Codigo>):
          abre o card de Quarentena normal. <strong>Cancelar</strong>: devolve o item pra auditoria (desfaz clique errado).
        </p>
      </SubSecao>

      <SubSecao titulo="Etapa 3 — Rotear e salvar (TabRotaDoDia.tsx, service.salvarRota)">
        <Lista itens={[
          <><strong>Revisar rota</strong> (<Codigo>agruparRotaDoDia</Codigo>): prévia agrupada por cliente+endereço, sem gravar. <strong>Baixar rota</strong>: gera o arquivo no formato do provedor (utils/exporting.ts). <strong>Salvar rota</strong>: fecha a rota.</>,
          <><Codigo>salvarRota</Codigo> cria <strong>lote (já FECHADO) + paradas (agrupado) + acionamentos (1 por item)</strong> e põe os itens em EM_ROTA, com <Codigo>lote_id_atual</Codigo> e <Codigo>qtd_tentativas</Codigo>+1. As 2 datas (roteirização e operação) são preenchidas aqui.</>,
          <>Os dois formatos (paradas × acionamentos) existem de propósito: o agrupado é o que o provedor cobra; o segregado permite contar tentativas por ID.</>,
          <>MG/Cliente: cada parada nasce com o valor <em>estimado</em> da tarifa (<Codigo>valor_estimado_tarifa</Codigo>, guardado pra sempre) até o despacho real ser registrado (seção 8).</>,
          <>Tarifas vêm da tabela <Codigo>tarifas</Codigo> por (modal, provedor, praça, data de vigência) via <Codigo>buscarTarifaVigente</Codigo> — nunca hardcode valor.</>,
          <><Codigo>descartarPendentes</Codigo>: vira CANCELADO tudo que está PENDENTE/AGUARDANDO_AUDITORIA daquela praça/tipo (nada some do banco).</>,
          <>Devolução pra fornecedor: o modal é escolhido à mão (<Codigo>alterarModalDevolucao</Codigo>, sem exceção aprendida) e o endereço vive no cadastro do fornecedor (<Codigo>editarEnderecoFornecedor</Codigo>); fornecedor criado pelo import nasce sem endereço.</>,
        ]} />
        <Aviso tipo="atencao">
          Não existe botão pra excluir uma rota <em>depois</em> de salva. Quando acontece, o desfazer é feito por
          <Codigo> scripts/excluir-rota.ts</Codigo> (lote + acionamentos + paradas; itens voltam pra PENDENTE e perdem
          1 tentativa). Ele recusa se algum item já saiu de EM_ROTA. No Postgres a ordem de exclusão importa: acionamentos →
          paradas → lote (FKs).
        </Aviso>
      </SubSecao>
    </Secao>
  );
}

/* ───────────────────────────────────────────────────────────── 8 */

function Lalamove() {
  return (
    <Secao id="s-lalamove" titulo="8. Lalamove: rota avulsa, rascunho, lembretes e despacho">
      <p>
        Lalamove cobra por corrida (não por ponto fixo como o É Pra Já), então tem 4 mecanismos. Todos terminam em
        <Codigo> lalamove_avulso</Codigo> (corridas) ou nas paradas do lote.
      </p>
      <Tabela
        cabecalho={['Mecanismo', 'O que é', 'Código']}
        linhas={[
          ['Rota avulsa', 'Corrida que não passa pelo import (retirada no cliente, envio/coleta no fornecedor, outro). Lançamento manual com destinatário por autocomplete (cliente ou fornecedor), IDs, modal Lalamove e valor. Entra direto no dashboard', 'ModalRotaAvulsaLalamove, criarCorridaLalamoveAvulsa'],
          ['Selecionar pontos → Gerar rota → Salvar rota (MG)', 'Escolhe um subconjunto dos pendentes, define a ordem e gera uma descrição pronta pro site. "Gerar rota" cria um RASCUNHO (confirmada vazia): código LLA-XXXXXX + valor real, sem mexer em item/acionamento e sem entrar no dashboard. "Salvar rota" confirma: divide o valor entre os itens, grava 1 acionamento por item, itens → EM_ROTA (acionar não é coletar), confirmada=SIM e só então entra no Dashboard. Rascunho pode ser descartado', 'gerarRascunhoRotaLalamove, confirmarRotasLalamove, cancelarRascunhoLalamove'],
          ['Lembretes (PainelLembretes)', 'Ponto tirado de uma rota (auditoria, reacionamento da Quarentena ou anotado à mão) que precisa sair por Lalamove. "Acionar" gera UMA corrida avulsa com os IDs de todos os lembretes combinados (só mesma praça e mesmo cliente) e fecha os cards com o mesmo corrida_id. Cancelar devolve o item pra onde veio (auditoria ou PENDENTE)', 'acionarLembretesLalamove, cancelarLembreteLalamove'],
          ['Despacho (Centro de Custos)', 'Em MG, a parada nasce com valor estimado. Depois do pedido no site, marca-se quais paradas saíram juntas, digita-se valor total e código; o sistema divide o valor entre elas (ajusta o centavo na primeira) e troca a estimativa pelo real', 'getParadasLalamoveSemRegistro, registrarDespachoLalamove'],
        ]}
      />
      <Lista itens={[
        <>Só <strong>ADMIN</strong> pode excluir uma corrida confirmada (<Codigo>excluirCorridaLalamoveConfirmada</Codigo>) ou corrigir o valor dela (<Codigo>editarValorCorridaLalamoveConfirmada</Codigo>, recalcula valor_por_id) — pra conciliar com a fatura.</>,
        <>Cada lembrete acionado com item real é registrado como tentativa (acionamento sem lote + item EM_ROTA), pra a próxima extração poder confirmar a coleta ou devolver o item à auditoria. O custo <em>não</em> é somado a partir desse acionamento — só as paradas e <Codigo>lalamove_avulso</Codigo> somam.</>,
        <>"Praça" e "tipo de rota" de uma corrida avulsa vêm do contexto da tela, não do formulário. Linhas importadas do histórico antigo podem ter ambos em branco.</>,
      ]} />
    </Secao>
  );
}

/* ───────────────────────────────────────────────────────────── 9 */

function Mecanilog() {
  return (
    <Secao id="s-mecanilog" titulo="9. Módulo Mecanilog (Comum Log e Expansão Log)">
      <p>
        Crossdocking fora da esteira normal de rota. Tela: <Codigo>PainelMecanilog.tsx</Codigo>; backend:
        <Codigo> getMecanilogCards ... despacharMecanilog</Codigo> em service.ts; tabelas <Codigo>mecanilog</Codigo> e
        <Codigo> mecanilog_chegadas</Codigo> (+ <Codigo>mecanilog_chegada_volumes</Codigo>). Permissão <Codigo>mecanilog</Codigo>.
      </p>
      <Tabela
        cabecalho={['Tipo', 'Chave interna', 'Prefixo de ID', 'Como funciona']}
        linhas={[
          ['Comum Log', 'COMUM_LOG', 'COM', 'Registro simples (motorista, pedido, ID, peça, link da corrida, observação). Nasce REGISTRADO e nunca muda de status — é só histórico. Editável/excluível enquanto não indicado'],
          ['Expansão Log', 'INTERIOR_LOG (a chave interna nunca muda: já existe em linha real)', 'EXP', 'Fluxo completo de 5 estágios abaixo. Cards antigos com prefixo MLG continuam válidos'],
        ]}
      />
      <SubSecao titulo="Fluxo da Expansão Log (quem faz o quê)">
        <Tabela
          cabecalho={['Status (visão)', 'Ação / responsável', 'Função']}
          linhas={[
            ['AGUARDANDO_ESTOQUE (Lançado / Aguardando Recebimento)', 'LOGÍSTICA cria o pedido já com a 1ª chegada embutida (motorista, IDs:volumes, peça, link, observação, anexos NF/CSV). Pode lançar motorista extra depois. ESTOQUE confere chegada por chegada (arrastar pra confirmar), depois confere os volumes e só então "indica conferido" — só libera depois que TODA chegada foi conferida', 'criarMecanilogInteriorLog, registrarChegadaMecanilog, conferirChegadaMecanilog, conferirVolumesMecanilog, confirmarRecebidoMecanilog'],
            ['PRONTO_EMBALAGEM (Conferido)', 'LOGÍSTICA imprime a etiqueta Loggi (1 etiqueta por volume, via CSV no Drive; pode reimprimir sem mudar status) e reúne as NFs. Só o ESTOQUE libera o próximo passo, depois de a etiqueta ter sido impressa pelo menos 1 vez', 'imprimirEtiquetaMecanilog, liberarAcionamentoMecanilog'],
            ['LIBERADO_ACIONAMENTO (Acionado, em andamento)', 'LOGÍSTICA aciona o pedido no fluxo normal de rota (fora do Mecanilog) e confirma aqui', 'marcarProntoEnvioMecanilog'],
            ['PRONTO_ENVIO (Acionado, completo)', 'ESTOQUE despacha quando o carro chega', 'despacharMecanilog'],
            ['DESPACHADO', 'Fim do fluxo', '—'],
          ]}
        />
        <Lista itens={[
          <>Quem vê/age: <Codigo>responsavelAtualMecanilog</Codigo> decide de quem é a vez (em PRONTO_EMBALAGEM o responsável troca no meio da etapa conforme <Codigo>etiqueta_impressa_em</Codigo>). A bolinha "atual" só pulsa pra equipe responsável.</>,
          <>Edição: só LOGÍSTICA (ou admin) e só quem criou; até o Estoque conferir. Expansão Log só edita o número do pedido — motorista/ID/peça vivem em cada chegada. Chegada só é editável por quem registrou e enquanto <Codigo>conferido_em</Codigo> está vazio.</>,
          <><Codigo>ids_volumes</Codigo> é "ID1:2;ID2:1" (qtd ausente/0 vira 1). A contagem de volumes por ID é a soma em todas as chegadas do pedido (<Codigo>somarVolumesPorId</Codigo>). ID é opcional na chegada; peça/observação em texto livre cobrem esse caso. Hoje isso é normalizado em <Codigo>mecanilog_chegada_volumes</Codigo>, com uma view mantendo o formato antigo.</>,
          <>Etiquetas do Mecanilog reaproveitam o pipeline da Etiquetagem (marca fixa "CROSSDOCKING").</>,
          <>Item genérico: o botão "Lançar item genérico" no painel abre o <Codigo>ModalGenerico</Codigo> com origem LOGISTICA (seção 10).</>,
          <>Anexos NF/CSV sobem pro Drive (<Codigo>DRIVE_PASTA_MECANILOG_ID</Codigo>), pasta separada da de etiquetas pra nome de arquivo de terceiro nunca colidir com os arquivos que o <Codigo>watcher.js</Codigo> da impressora procura.</>,
        ]} />
      </SubSecao>
    </Secao>
  );
}

/* ───────────────────────────────────────────────────────────── 10 */

function Quarentena() {
  return (
    <Secao id="s-quarentena" titulo="10. Módulo Quarentena (cliente, Genéricos, fornecedor)">
      <SubSecao titulo="Quarentena de cliente (TabQuarentena.tsx)">
        <Lista itens={[
          <>Kanban: <strong>Novos → Em tratativa → Time-out → Finalizado</strong>, mais a coluna <strong>Comunicado</strong> (só ADMIN). Arrastar é só atalho: o único movimento que o sistema faz sozinho é NOVO→EM_TRATATIVA ("aceitar"); soltar em Finalizado abre o card pra escolher o desfecho. Não existe voltar card pra trás (preserva quem aceitou e quando).</>,
          <>Um card nasce de 2 jeitos (<Codigo>tipo_abertura</Codigo>): <strong>AUDITORIA_PRE_ROTA</strong> (enviado da auditoria, ligado a um item) ou <strong>POS_COLETA_AVULSO</strong> (aberto na própria tela, ex.: item chegou sem solicitação). O avulso pode ter <Codigo>item_id</Codigo> que <strong>não existe</strong> em <Codigo>itens</Codigo> e por isso <Codigo>quarentena.item_id</Codigo> não tem FK (ver seção 21).</>,
          <>Motivos fixos em <Codigo>MOTIVOS_QUARENTENA_PRONTOS</Codigo>; texto livre ("Outro") é agrupado como "Outro" nos gráficos. O código curto de etiqueta (ex. <Codigo>QRT000042 · DNR</Codigo>) vem de <Codigo>CODIGO_MOTIVO</Codigo> em TabQuarentena.</>,
          <><strong>Dono do card</strong> (<Codigo>dono_perfil</Codigo> ADMIN|CX): enquanto EM_TRATATIVA, o card só aparece na tela de quem é a vez (<Codigo>cardEhMeu</Codigo> em utils/quarentenaVistos.ts). "Registrar" só anota; "Enviar" troca o dono pro outro lado (CX↔ADMIN; ESTOQUE conta como ADMIN). A busca ainda encontra card que é do outro (com selo "Com o Admin/CX"). Card aberto pelo Admin direto pro CX tem <Codigo>prioridade=SIM</Codigo> e cor própria.</>,
          <>Cada observação bate <Codigo>atualizado_em</Codigo> e <Codigo>atualizado_por_perfil</Codigo> do card: é o que faz subir pro topo e notificar o <em>outro</em> perfil.</>,
          <>Severidade pelo tempo parado no status: 1 dia OK, 2 atenção, 3+ prioridade. Pop-up no canto avisa card "Novo" parado há 3+ dias.</>,
          <>Finalizado só mostra o que fechou <em>hoje</em>; o resto aparece na busca/filtro. Filtro por motivo e ordenação são independentes por coluna.</>,
        ]} />
        <Tabela
          cabecalho={['Desfecho', 'Efeito no item']}
          linhas={[
            ['RESOLVIDO', 'Item → BAIXADO'],
            ['REACIONAR', 'Cria Lembrete Lalamove (não volta pra PENDENTE genérico: item que já falhou merece acionamento deliberado). Pergunta se quer agrupar com lembrete aberto do mesmo cliente. Item → LEMBRETE_LALAMOVE'],
            ['ESTOQUE_GENERICO', 'Só a partir de TIME_OUT: cria lançamento em estoque_generico e finaliza o card (ver Genéricos)'],
            ['CLIENTE_COMUNICADO', 'Fechamento do TIME_OUT em 2 tempos: CX "Cliente Comunicado" → COMUNICADO; Admin cancela a devolução no pedido (fora do sistema) e confirma → FINALIZADO'],
          ]}
        />
      </SubSecao>

      <SubSecao titulo="Regra do Time-out (precisaTimeout)">
        <p>
          Um card EM_TRATATIVA vira TIME_OUT sozinho <strong>depois de 15 dias</strong> (contados de
          <Codigo> aceito_em</Codigo>, ou <Codigo>aberto_em</Codigo> se faltar) — <strong>e só se a CX já tiver
          registrado algo no card</strong>. Enquanto ninguém do time de CX escreveu no histórico, o card fica em Em
          tratativa mesmo vencido.
        </p>
        <Lista itens={[
          <>Não há scheduler: a transição é "self-healing no read" — toda leitura de quarentena (tela e Dashboard) passa por <Codigo>sincronizarTimeoutsQuarentena</Codigo>, que corrige o status antes de responder. Por isso as duas telas nunca divergem.</>,
          <>"Registrou a CX" = existe evento em <Codigo>quarentena_eventos</Codigo> cujo <Codigo>autor</Codigo> é o nome (ou usuario_id, em alguns fechamentos) de um usuário de perfil CX. O evento guarda o <em>nome</em>, não o perfil — se uma pessoa da CX for renomeada, seus registros antigos deixam de contar. Se virar problema, gravar o perfil em cada evento (coluna nova no fim de <Codigo>quarentena_eventos</Codigo>).</>,
          <>Só a decisão de <em>entrar</em> em Time-out mudou: card que já estava lá não é movido de volta.</>,
          <>A mensagem de encerramento ao cliente é montada no front (<Codigo>gerarMensagemEncerramento</Codigo>); muda pro motivo "Mais de 2 tentativas de coleta" mas a regra de entrada é a mesma.</>,
        ]} />
      </SubSecao>

      <SubSecao titulo="Genéricos (TabGenericos.tsx, ModalGenerico.tsx)">
        <p>
          Peça que não volta pro cliente nem pro fluxo vira entrada de <strong>estoque genérico</strong>. Cada
          lançamento tem 3 origens (<Codigo>ORIGEM_GENERICO</Codigo>): <strong>QUARENTENA</strong> (card em Time-out),
          <strong> LOGISTICA</strong> (botão "Lançar item genérico" no Mecanilog) e <strong>AVULSO</strong> (aberto direto
          na tela Genéricos). O formulário é único (<Codigo>ModalGenerico</Codigo>); quem abre decide qual
          <Codigo> Api.criarGenerico*</Codigo> vira o salvar.
        </p>
        <Lista itens={[
          <>Local: tabela <Codigo>estoque_generico</Codigo> (histórico/auditoria + controle de envio: <Codigo>status_envio</Codigo>, <Codigo>erro_envio</Codigo>, <Codigo>tentativas_envio</Codigo>). O estoque de verdade é a <strong>planilha EXTERNA</strong>.</>,
          <>O envio é imediato, mas pode falhar sem desfazer nada: o registro local resolve o caso (card finalizado, recebimento registrado) e fica <Codigo>ERRO</Codigo> esperando <strong>Reenviar</strong>. O <Codigo>ID STOCK</Codigo> externo (<Codigo>GENERICO377</Codigo>...) é reservado localmente e gravado antes do append; geração do generico_id e append andam dentro do mesmo mutex (<Codigo>comFila</Codigo> de estoqueExterno.ts) pra não colidir.</>,
          <>Reenvio recusa se já ENVIADO ou se o erro tem a marca de desalinhamento (<Codigo>MARCA_CONFERENCIA_MANUAL</Codigo>): a linha pode já estar fora de posição na planilha externa e reenviar duplicaria.</>,
          <>Mapeamento coluna interna → cabeçalho externo em <Codigo>CABECALHO_ESTOQUE_EXTERNO</Codigo>: o texto é o nome <em>literal</em> da planilha externa (inclusive grafia estranha) — nunca "corrigir".</>,
          <><strong>Valores em reais</strong> (preço unitário/total) são digitados com <strong>vírgula</strong> (200,99) e convertidos por <Codigo>paraNumero</Codigo>; o total sugerido é qtd × unitário, editável. Embalagem e Condição da peça usam as 3 opções literais <Codigo>1. Ok / 2. Pequeno Dano / 3. Danificado</Codigo>.</>,
        ]} />
      </SubSecao>

      <SubSecao titulo="Quarentena de Fornecedor (QuarentenaFornecedor.tsx)">
        <p>
          Fluxo separado: item que voltou pro estoque porque o <strong>fornecedor recusou a devolução</strong>. Sem
          dono por perfil, sem time-out, sem CX. O card nasce <strong>atribuído a um usuário específico</strong>
          (<Codigo>atribuido_para</Codigo>, qualquer perfil) com nº da nota e observação, e só esse usuário finaliza
          ("nem o Admin que criou tem esse atalho"). Gestão (criar, reatribuir card NOVO) pela permissão
          <Codigo> quarentena_fornecedor</Codigo>; cada pessoa vê os seus por <Codigo>/api/quarentena-fornecedor/minhas</Codigo>.
          Excluir é só ADMIN. Criar o card não muda o <Codigo>status_item</Codigo> do item.
        </p>
      </SubSecao>
    </Secao>
  );
}

/* ───────────────────────────────────────────────────────────── 11 */

function Etiquetagem() {
  return (
    <Secao id="s-etiq" titulo="11. Etiquetagem">
      <p>
        <Codigo>TabEtiquetagem.tsx</Codigo> substitui a planilha + script que gerava o CSV de etiquetas. A pessoa monta
        a lista (ID, código, marca, descrição, quantidade) e clica "Enviar pra impressão": o backend
        (<Codigo>enviarEtiquetas</Codigo>) gera o CSV e sobe pra pasta compartilhada do Google Drive
        (<Codigo>drive.ts</Codigo>). Um computador ligado à impressora Brother sincroniza a pasta (Google Drive pra
        Desktop) e o <Codigo>watcher.js</Codigo> dele detecta o arquivo e imprime — essa parte vive fora deste repositório e
        não mudou.
      </p>
      <Lista itens={[
        <>Modos <strong>Normal</strong> e <strong>Avulsa</strong> espelham os 2 nomes de CSV que o watcher já trata; qual usar em cada caso é definido com quem opera.</>,
        <>Nenhum campo é obrigatório isoladamente; a única exigência é a linha não ir totalmente em branco.</>,
        <>O app roda hospedado fora da rede da loja (AI Studio), por isso não escreve direto na pasta local — por isso o Drive.</>,
      ]} />
    </Secao>
  );
}

/* ───────────────────────────────────────────────────────────── 12 */

function Custos() {
  return (
    <Secao id="s-custos" titulo="12. Centro de Custos (dashboard financeiro)">
      <p>Permissão <Codigo>financeiro</Codigo>. Três telas que compartilham filtros e componentes (<Codigo>DashboardCompartilhado.tsx</Codigo>); os números vêm de <Codigo>getDashboard</Codigo> e funções irmãs.</p>
      <Tabela
        cabecalho={['Tela', 'O que mostra', 'Backend']}
        linhas={[
          ['Custos de Rotas', 'KPIs: custo de coleta, custo médio, valor total das peças, valor estornado, margem operacional, pontos que não compensaram. Gráficos: quantidade de ID por dia (clicável → relação do dia, exportável), clientes com mais devolução, motivos de acionamento Lalamove, custo por praça e por provedor. Busca por ID/cliente (em que datas teve rota). Card "Registrar despacho Lalamove" (MG)', 'getDashboard, getParadasDoDia, buscarRotasPorIdOuCliente, registrarDespachoLalamove'],
          ['Quarentenas', 'KPIs: em aberto, em time-out, comunicados, taxa de reacionamento. Quarentena por motivo, clientes com mais quarentena, histórico por cliente/ID (ignora filtros) e extração', 'getDashboard (quarentena), extrairQuarentenas'],
          ['Pagamentos', 'Fechamento de custo por provedor, mês a mês; relatório de rotas (XLSX com resumo + histórico por ponto, no formato do template do transportador); comparativo trimestral (histórico pré-PIT-M fixo SP + É Pra Já × sistema, com tendência/projeção e comparação entre 2 trimestres)', 'getPagamentosProvedores, calcularPagamentosPorMes, getComparativoTrimestral, calcularRelatorioRotas, extrairHistoricoDetalhadoRotas'],
        ]}
      />
      <Lista itens={[
        <>Filtros: período (calendário de intervalo + atalhos), tipo de rota e praça — <strong>todos os números reagem aos 3</strong>. O mesmo recorte vale pros gráficos e pras extrações (<Codigo>loteAtendeFiltro</Codigo>, <Codigo>quarentenaNoFiltro</Codigo>), então o arquivo baixado nunca diverge da tela.</>,
        <><strong>Só lote FECHADO entra nas contas.</strong> Corrida avulsa só conta depois de <Codigo>confirmada=SIM</Codigo>.</>,
        <>Valor da peça é contado <strong>por ID</strong> a partir dos acionamentos (extração é a fonte da verdade da coleta). Rota de histórico manual não carrega valor de peça → entra no custo, não na margem. Corrida avulsa mostra "—" em valor de peças/margem.</>,
        <>Quarentena é sempre fluxo de cliente: tipo FORNECEDOR zera a lista; card avulso (sem item) aparece em qualquer praça.</>,
        <>Comparativo trimestral é sempre SP + É Pra Já (único escopo com histórico pré-sistema) e ignora os filtros de praça/provedor de propósito.</>,
        <>Pagamentos ignora o filtro de tipo de rota: o provedor cobra pelo ponto de qualquer jeito.</>,
      ]} />
    </Secao>
  );
}

/* ───────────────────────────────────────────────────────────── 13 */

function Cadastros() {
  return (
    <Secao id="s-cadastros" titulo="13. Cadastros, usuários e autenticação">
      <SubSecao titulo="Cadastros & usuários (TabCadastros.tsx)">
        <Lista itens={[
          <><strong>Solicitações de acesso</strong> (permissão <Codigo>usuarios</Codigo>): quem não tem login pede acesso na tela de login (<Codigo>solicitarAcesso</Codigo>); o ADMIN aprova ("Aprovar e criar usuário", já escolhendo o perfil) ou recusa.</>,
          <><strong>Usuários</strong>: criar (senha inicial <Codigo>Mudar@123</Codigo> se não informada, com troca obrigatória), mudar perfil e <strong>editar permissões</strong> granulares (modal "Editar permissões": lista de chaves que substitui as do perfil).</>,
          <><strong>Tarifas por vigência</strong>: valor por (modal, provedor, praça) com início e fim de vigência — é de onde o sistema tira o custo estimado de cada parada.</>,
          <><strong>Fornecedores</strong>: cadastro com endereço; desativar (<Codigo>ativo</Codigo>) remove do autocomplete sem excluir.</>,
        ]} />
      </SubSecao>
      <SubSecao titulo="Autenticação (server/auth.ts)">
        <Lista itens={[
          <>Login por e-mail/senha (bcrypt, 12 rounds). JWT assinado com <Codigo>JWT_SECRET</Codigo> num cookie <Codigo>httpOnly</Codigo> de 12 horas (<Codigo>sameSite: none + secure</Codigo> quando em HTTPS, <Codigo>lax</Codigo> em dev). Cookie cross-site exige a allowlist de CORS (<Codigo>CORS_ORIGENS</Codigo>).</>,
          <>Troca de senha obrigatória: enquanto <Codigo>precisa_redefinir_senha</Codigo> for SIM, a tela <Codigo>TrocarSenhaObrigatoria</Codigo> bloqueia o app e o servidor também recusa as rotas (enforcement real, não só visual).</>,
          <>"Meu perfil" (<Codigo>ModalPerfilUsuario</Codigo>): trocar senha e solicitar acesso a mais telas.</>,
          <>A tabela <Codigo>usuarios</Codigo> é uma <strong>view</strong> sobre <Codigo>usuarios_base</Codigo> + <Codigo>usuario_permissoes</Codigo>; a lista de permissões customizadas aparece como CSV pra camada de cima.</>,
        ]} />
      </SubSecao>
    </Secao>
  );
}

/* ───────────────────────────────────────────────────────────── 14 */

function Notificacoes() {
  return (
    <Secao id="s-notif" titulo="14. Notificações">
      <p>
        O sino do cabeçalho (<Codigo>Notificacoes.tsx</Codigo>) consulta a cada 60s e junta: cards de Quarentena
        (atualizados pelo <em>outro</em> perfil, novos, parados há 2+ dias; COMUNICADO só pro Admin), cards do
        Mecanilog que dependem do perfil e cards de Quarentena de Fornecedor atribuídos ao usuário. A seleção e a ordem
        (<Codigo>selecionarNotificacoes</Codigo>) decidem o número do badge — mexa nelas com teste (tests/notificacoes.test.ts).
      </p>
      <Lista itens={[
        <>"Lida" é guardada só no navegador (<Codigo>localStorage</Codigo>, chave <Codigo>pitm_notificacoes_lidas</Codigo>) — cada pessoa marca no seu computador; some da lista 30 min depois de lida.</>,
        <>O "visto" do card de Quarentena (que apaga o pontinho de atualização nova) também é local: <Codigo>utils/quarentenaVistos.ts</Codigo>.</>,
      ]} />
    </Secao>
  );
}

/* ───────────────────────────────────────────────────────────── 15 */

function Banco() {
  return (
    <Secao id="s-banco" titulo="15. Banco de dados (Supabase / Postgres)">
      <Aviso>
        O sistema <strong>deixou de usar o Google Sheets</strong> como banco. A planilha antiga está congelada como
        backup; a leitura/escrita de produção é no Postgres do Supabase. O Sheets continua sendo usado só pela planilha
        de estoque externa.
      </Aviso>
      <SubSecao titulo="Como a migração foi feita (e o que isso garante)">
        <Lista itens={[
          <>O DDL está em <Codigo>scripts/sql/supabase-schema.sql</Codigo>; a carga única de dados em <Codigo>scripts/migrar-dados-sheets-para-supabase.ts</Codigo> (idempotente, com conferência de contagem e auditoria de integridade).</>,
          <>Cada "aba" virou 1 tabela com a mesma chave de negócio (ex.: <Codigo>item_id text primary key</Codigo>, sem surrogate key). Toda coluna não-chave é <Codigo>text</Codigo> (o código converte), pra preservar o contrato "tudo é string" do <Codigo>db.ts</Codigo>.</>,
          <>RLS habilitada em toda tabela, <strong>sem política</strong> (default-deny): o backend conecta direto como role privilegiada e não passa pela API REST pública do Supabase, que assim fica fechada.</>,
          <>Conexão pelo <strong>Session Pooler</strong> (<Codigo>DATABASE_URL</Codigo>), SSL obrigatório, <Codigo>max: 10</Codigo>, <Codigo>idle_timeout: 20</Codigo>. Não usar o pooler em modo transação.</>,
        ]} />
      </SubSecao>
      <SubSecao titulo="Normalização (o motivo de ter migrado)">
        <Tabela
          cabecalho={['Antes (Sheets)', 'Agora (Postgres)']}
          linhas={[
            ['Lista de IDs numa célula: paradas.item_ids, retorno_rota.item_ids, lalamove_avulso.ids', 'Tabelas de junção parada_itens, retorno_rota_itens, lalamove_avulso_itens'],
            ['mecanilog_chegadas.ids_volumes ("ID1:2;ID2:1")', 'mecanilog_chegada_volumes (chegada, item, qtd)'],
            ['usuarios.permissoes_customizadas (CSV)', 'usuario_permissoes + permissoes_catalogo'],
            ['acionamentos.retorno_status/observacao copiados de retorno_rota', 'Só retorno_id (FK); a view acionamentos faz o JOIN — nunca desincroniza'],
          ]}
        />
        <p>
          As <strong>views</strong> (<Codigo>usuarios</Codigo>, <Codigo>paradas</Codigo>, <Codigo>retorno_rota</Codigo>,
          <Codigo> acionamentos</Codigo>, <Codigo>lalamove_avulso_com_ids</Codigo>, <Codigo>mecanilog_chegadas</Codigo>) expõem o
          formato antigo; o <Codigo>db.ts</Codigo> lê da view e grava na tabela base + junção. É por isso que
          <Codigo> service.ts</Codigo> quase não mudou na migração.
        </p>
        <p>
          Snapshot que parece duplicação mas <strong>não é</strong>: nome/endereço do cliente em <Codigo>paradas</Codigo>,
          <Codigo> quarentena</Codigo> e <Codigo>retorno_rota</Codigo> é a foto do momento (o endereço pode mudar depois no
          cadastro). Virar FK destruiria o histórico.
        </p>
      </SubSecao>
      <SubSecao titulo="Níveis de chave estrangeira">
        <Tabela
          cabecalho={['Nível', 'Significado']}
          linhas={[
            ['forte', 'FK validada contra todos os dados existentes'],
            ['nova (NOT VALID)', 'Não valida o que já existe, mas ainda barra linhas NOVAS — não é "sem FK"'],
            ['livre', 'Sem FK: a coluna aceita valor que não existe na tabela referenciada'],
          ]}
        />
        <Aviso tipo="atencao">
          Lição aprendida: FK <em>NOT VALID</em> ainda rejeita linha nova. Coluna que legitimamente guarda ID ausente da
          tabela referenciada <strong>não pode ter FK</strong> (ver "card avulso" na seção 21). Ao acrescentar FK, pergunte:
          existe fluxo que grava valor fora da tabela de referência?
        </Aviso>
      </SubSecao>
      <SubSecao titulo="Prefixos de ID">
        <p>
          <Codigo>PREFIXOS</Codigo> em schema.ts: USR, CLI, LOTE, PAR, ACI, QRT, EVT, QRF, FORN, DEVF, TAR, SOL, LLA, LEM, VAL,
          RET, MLG (legado) / COM / EXP (Mecanilog), MLC, GEN. Itens usam o ID da extração (numérico) como chave.
        </p>
      </SubSecao>
      <SubSecao titulo="Mudança de schema (checklist)">
        <FluxoBox passos={[
          <>Atualizar <Codigo>COLUNAS</Codigo> em schema.ts (coluna nova <strong>no fim</strong>) e, se for o caso, enum/prefixo</>,
          <>Atualizar <Codigo>scripts/sql/supabase-schema.sql</Codigo> pra um banco recriado do zero ficar certo</>,
          <>Escrever script <Codigo>scripts/&lt;nome&gt;.ts</Codigo> idempotente (simulação por padrão, <Codigo>--aplicar</Codigo> grava) pra aplicar no banco real — só rodar com confirmação</>,
          <>Se a coluna alimenta uma view, atualizar a view</>,
          <>Atualizar este manual (o dicionário abaixo é gerado de COLUNAS) e rodar os testes de schema</>,
        ]} />
      </SubSecao>
    </Secao>
  );
}

/* ───────────────────────────────────────────────────────────── 16 */

function Entidade({ nome, chave, descricao }: { nome: string; chave: string; descricao: string }) {
  return (
    <div className="p-3.5 rounded-xl border border-border bg-surface-alt">
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-display text-[13.5px] font-bold">{nome}</span>
        <span className="text-[10.5px] font-bold text-primary bg-primary-tint px-1.5 py-0.5 rounded">{chave}</span>
      </div>
      <p className="text-[12px] text-text-muted mt-1 leading-snug">{descricao}</p>
    </div>
  );
}

function ModeloER() {
  return (
    <Secao id="s-er" titulo="16. Modelo de entidades">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-2">
        <Entidade nome="clientes" chave="cliente_id" descricao="Quem devolveu a peça. 1 cliente tem vários pedidos. Rede com várias filiais usa o endereço de cada coleta (itens.endereco_coleta)." />
        <Entidade nome="pedidos" chave="pedido_id → cliente_id" descricao="Agrupa itens de uma mesma compra." />
        <Entidade nome="itens" chave="item_id → pedido_id" descricao="1 peça a devolver. cliente_id é derivado do pedido." />
        <Entidade nome="lotes" chave="lote_id" descricao="1 rota salva (praça + tipo, num dia). Só existe depois de Salvar rota (FECHADO)." />
        <Entidade nome="paradas" chave="parada_id → lote_id" descricao="1 ponto de coleta do lote; vários itens via parada_itens." />
        <Entidade nome="acionamentos" chave="acionamento_id → item_id, lote_id, parada_id" descricao="1 tentativa de coleta de 1 item. Permite contar tentativas por ID." />
        <Entidade nome="retorno_rota" chave="retorno_id" descricao="1 ponto do relatório da transportadora; explica por que uma tentativa falhou, nunca decide." />
        <Entidade nome="quarentena / quarentena_eventos" chave="quarentena_id / evento_id" descricao="Card de problema e seu histórico de observações. item_id sem FK (card avulso)." />
        <Entidade nome="quarentena_fornecedor" chave="quarentena_fornecedor_id → item_id" descricao="Peça que o fornecedor recusou; atribuída a um usuário." />
        <Entidade nome="estoque_generico" chave="generico_id" descricao="Lançamento de peça genérica + controle do envio pra planilha externa. item_id sem FK." />
        <Entidade nome="lalamove_avulso / lembretes_lalamove" chave="corrida_id / lembrete_id" descricao="Corridas Lalamove fora do lote e lembretes que viram corrida." />
        <Entidade nome="validacao_estoque" chave="validacao_id → item_id" descricao="Conferência de prateleira antes de decidir quarentena." />
        <Entidade nome="mecanilog / mecanilog_chegadas" chave="mecanilog_id / chegada_id" descricao="Pedido de crossdocking e suas chegadas (+ volumes por ID)." />
        <Entidade nome="fornecedores / devolucoes_fornecedor" chave="fornecedor_id / devolucao_id" descricao="Cadastro e devoluções pra fornecedor." />
        <Entidade nome="tarifas / modal_excecoes" chave="tarifa_id / peca_chave" descricao="Preço por vigência e correções manuais de modal." />
        <Entidade nome="usuarios / solicitacoes_acesso" chave="usuario_id / solicitacao_id" descricao="Login, permissões e pedidos de acesso." />
      </div>
      <Lista itens={[
        <><Codigo>clientes</Codigo> 1─N <Codigo>pedidos</Codigo> 1─N <Codigo>itens</Codigo></>,
        <><Codigo>lotes</Codigo> 1─N <Codigo>paradas</Codigo> 1─N <Codigo>acionamentos</Codigo> (cada acionamento também aponta pro item)</>,
        <><Codigo>itens</Codigo> 1─N <Codigo>quarentena</Codigo> 1─N <Codigo>quarentena_eventos</Codigo> (exceto card avulso)</>,
        <><Codigo>mecanilog</Codigo> 1─N <Codigo>mecanilog_chegadas</Codigo> 1─N <Codigo>mecanilog_chegada_volumes</Codigo></>,
        <><Codigo>entrada_rota</Codigo> e <Codigo>entrada_rota_fornecedor</Codigo> são staging (buffer do import, sem relação): nomes de coluna com espaço/ponto ("Item ID", "O.I") são aliasados dentro do db.ts.</>,
      ]} />
    </Secao>
  );
}

/* ───────────────────────────────────────────────────────────── 17 */

function Dicionario() {
  return (
    <Secao id="s-dic" titulo="17. Dicionário de dados">
      <p className="mb-1">
        Gerado de <Codigo>COLUNAS</Codigo> (server/schema.ts), na ordem do schema. Nome exato de cada coluna. Tabelas
        com junção/view têm campos extras no SQL (ver supabase-schema.sql).
      </p>
      {DICIONARIO.map((d) => (
        <div key={d.aba} className="mb-3">
          <h4 className="font-display text-[13.5px] font-bold mb-1">{d.aba}</h4>
          <p className="text-[12px] text-text-faint">{d.colunas.join(', ')}</p>
        </div>
      ))}
    </Secao>
  );
}

/* ───────────────────────────────────────────────────────────── 18 */

function Integracoes() {
  return (
    <Secao id="s-integ" titulo="18. Integrações externas">
      <Tabela
        cabecalho={['Integração', 'Uso', 'Arquivo']}
        linhas={[
          ['Planilha de estoque (Google Sheets, externa)', 'Leitura: conciliar a auditoria (match por cliente / ID STOCK). Escrita: Genéricos anexa 1 linha por item, com ID STOCK sequencial calculado localmente. A planilha é de outra equipe e precisa estar compartilhada com a Service Account como EDITORA', 'server/estoqueExterno.ts'],
          ['Google Drive', 'Etiquetagem e etiquetas do Mecanilog (CSV na pasta que a impressora observa) e anexos NF/CSV do Mecanilog (pasta separada)', 'server/drive.ts'],
          ['É Pra Já / Lalamove', 'Não há API: o sistema gera o arquivo/descrição no formato do provedor e registra valores e códigos que a pessoa informa', 'utils/exporting.ts, utils/roteirizacao.ts'],
          ['Relatório da transportadora', 'Arquivo importado junto com a extração (conciliação)', 'service.importarRetornoRota, utils/retornoRota.ts'],
        ]}
      />
      <Aviso tipo="atencao">
        Falha de serviço externo não pode travar o fluxo interno: Genéricos grava local primeiro e fica em ERRO esperando Reenviar.
      </Aviso>
    </Secao>
  );
}

/* ───────────────────────────────────────────────────────────── 19 */

function MapaApi() {
  return (
    <Secao id="s-api" titulo="19. Mapa da API">
      <p>Todas as rotas começam com <Codigo>/api</Codigo> e exigem sessão (exceto login, solicitar-acesso e health). A permissão entre colchetes é checada no servidor.</p>
      <Tabela
        cabecalho={['Grupo', 'Rotas principais', 'Permissão']}
        linhas={[
          ['Autenticação', 'POST auth/login, auth/logout, auth/solicitar-acesso, auth/trocar-senha; GET auth/me; GET health', '— / sessão'],
          ['Busca', 'GET clientes/buscar, fornecedores/buscar', 'rota | quarentena | mecanilog'],
          ['Importar', 'POST importar/rota-csv, importar/fornecedor-csv, importar/cancelar; GET importar/auditoria, importar/aguardando; POST importar/auditoria/aprovar, importar/confirmar-praca', 'importar'],
          ['Rota do dia', 'GET rota-do-dia, rota-do-dia/revisar; POST rota-do-dia/salvar, descartar, alterar-modal, alterar-modal-fornecedor, editar-endereco(-fornecedor), enviar-quarentena, item/excluir, auditoria/{acionar-lalamove, validar-estoque, conciliar-estoque}; GET auditoria/sugerir-conciliacao-estoque', 'rota'],
          ['Lalamove', 'POST rota-do-dia/lalamove-avulso, lalamove-agrupada, lalamove-confirmar, lalamove-cancelar-rascunho; GET lalamove-avulso; POST lalamove-excluir-confirmada e lalamove-editar-valor (admin)', 'rota / admin'],
          ['Lembretes e Validação', 'GET/POST lembretes-lalamove (+ :id/acionar, :id/cancelar, acionar-grupo); GET validacao-estoque; POST validacao-estoque/:id/{encontrado,quarentena,cancelar}', 'rota'],
          ['Quarentena', 'GET/POST quarentena; POST :id/{aceitar,eventos,finalizar,comunicar-cliente,estoque-generico}; GET :id/eventos; POST :id/cancelar-devolucao e :id/excluir (admin)', 'quarentena / admin'],
          ['Genéricos', 'GET/POST genericos; POST genericos/:id/reenviar', 'quarentena_genericos'],
          ['Quarentena de Fornecedor', 'GET/POST quarentena-fornecedor; GET /minhas; POST :id/{finalizar,reatribuir}; POST :id/excluir (admin)', 'quarentena_fornecedor'],
          ['Mecanilog', 'GET/POST mecanilog; PATCH/DELETE :id; chegadas (GET/POST/PATCH); POST :id/{indicar-estoque,conferir-volumes,recebido,imprimir-etiqueta,liberar-acionamento,pronto-envio,despachar}; POST estoque-generico', 'mecanilog'],
          ['Etiquetas', 'POST etiquetas', 'etiquetas'],
          ['Dashboard', 'GET dashboard, dashboard/{dia/:data,quarentenas,pagamentos,comparativo-trimestral,relatorio-rotas,relatorio-rotas-detalhado,buscar,lalamove-pendentes}; POST dashboard/lalamove-despacho', 'financeiro'],
          ['Cadastros', 'GET/POST cadastros/fornecedores, cadastros/tarifas', 'cadastros'],
          ['Usuários', 'GET permissoes, usuarios, solicitacoes-acesso; POST usuarios, solicitacoes-acesso/:id/decidir; DELETE usuarios/:id', 'usuarios'],
          ['Admin', 'POST refresh-cache', 'admin'],
        ]}
      />
      <p>No frontend cada rota tem um método em <Codigo>src/api.ts</Codigo>.</p>
    </Secao>
  );
}

/* ───────────────────────────────────────────────────────────── 20 */

function ScriptsTestesDeploy() {
  return (
    <Secao id="s-scripts" titulo="20. Scripts, testes e deploy">
      <SubSecao titulo="Scripts pontuais (scripts/)">
        <p>
          Rodar com <Codigo>npx tsx scripts/&lt;nome&gt;.ts</Codigo>. <strong>Escrevem no banco real.</strong> Convenção:
          sem flag = simulação (mostra o que faria); <Codigo>--aplicar</Codigo> grava; idempotentes; só rodar com
          confirmação de quem é dono do dado. Exemplos úteis:
        </p>
        <Tabela
          cabecalho={['Script', 'Faz']}
          linhas={[
            ['excluir-rota.ts LOTE000049 [--aplicar]', 'Desfaz uma rota salva (ver seção 7)'],
            ['corrigir-modal-carro.ts [--aplicar]', 'Corrige exceção de modal errada e itens pendentes que a regra manda pra Carro'],
            ['remover-fks-card-avulso.ts [--aplicar]', 'Remove as FKs de quarentena.item_id e estoque_generico.item_id'],
            ['migrar-dados-sheets-para-supabase.ts', 'Carga única Sheets → Supabase (já executada)'],
            ['auditar-integridade.ts', 'Confere integridade dos dados'],
            ['atualizar-admin.ts', 'Troca o e-mail do admin inicial'],
            ['transferir-quarentena-fornecedor.ts', 'Reatribui cards de Quarentena de Fornecedor'],
            ['adicionar-coluna-*.ts, criar-aba-*.ts', 'Históricos da era Sheets (já aplicados). Não rodar de novo no Postgres: o DDL oficial é scripts/sql/supabase-schema.sql'],
          ]}
        />
      </SubSecao>
      <SubSecao titulo="Testes">
        <p>
          <Codigo>tests/*.test.ts</Codigo> com <Codigo>node:test</Codigo> + <Codigo>tsx</Codigo>. O foco é regra pura e
          funções do service que não dependem de I/O (regras, schema, permissões, quarentena/time-out, Mecanilog,
          Genéricos, Lalamove avulso, notificações, exporting). Toda regra nova deve entrar com teste no arquivo do
          assunto. Rode o arquivo específico antes da suíte inteira.
        </p>
      </SubSecao>
      <SubSecao titulo="Deploy">
        <Lista itens={[
          <>Hoje roda no <strong>Google AI Studio</strong>, conectado ao mesmo repositório do GitHub — um push na <Codigo>main</Codigo> é o jeito de atualizar lá. Variáveis e segredos são configurados no ambiente do AI Studio, separados do <Codigo>.env.local</Codigo>.</>,
          <>Build: <Codigo>npm run build</Codigo> (vite + esbuild → <Codigo>dist/</Codigo>); start: <Codigo>npm run start</Codigo>. A produção só serve <Codigo>dist/</Codigo>.</>,
          <>Mudança de banco já aplicada direto no Supabase não precisa de redeploy; mudança de código sim.</>,
          <>Há planos de migrar a hospedagem; antes disso vale revisar o armazenamento do token no navegador e rodar <Codigo>npm audit</Codigo>.</>,
        ]} />
      </SubSecao>
      <SubSecao titulo="Reconectar o banco / trocar de responsável">
        <PassoNumerado n={1} titulo="Banco (Supabase)">
          Criar/obter o projeto Supabase, aplicar <Codigo>scripts/sql/supabase-schema.sql</Codigo> (SQL Editor) e copiar a
          string do <strong>Session Pooler</strong> pra <Codigo>DATABASE_URL</Codigo>. Se a senha do banco for trocada, atualizar
          a URL no <Codigo>.env.local</Codigo> e no ambiente de produção.
        </PassoNumerado>
        <PassoNumerado n={2} titulo="Google (planilha de estoque e Drive)">
          No Google Cloud, criar uma Service Account, gerar a chave JSON e usar <Codigo>client_email</Codigo> e
          <Codigo> private_key</Codigo> em <Codigo>GOOGLE_CLIENT_EMAIL</Codigo>/<Codigo>GOOGLE_PRIVATE_KEY</Codigo>. Compartilhar como
          <strong> Editor</strong> a planilha de estoque externa e as pastas do Drive (etiquetas e Mecanilog).
        </PassoNumerado>
        <PassoNumerado n={3} titulo="Sessão e primeiro admin">
          Definir <Codigo>JWT_SECRET</Codigo> e, se a tabela de usuários estiver vazia, <Codigo>ADMIN_EMAIL</Codigo>/
          <Codigo>ADMIN_SENHA</Codigo>. Trocar a senha inicial no primeiro acesso.
        </PassoNumerado>
      </SubSecao>
    </Secao>
  );
}

/* ───────────────────────────────────────────────────────────── 21 */

function Armadilhas() {
  return (
    <Secao id="s-armadilhas" titulo="21. Decisões e armadilhas já pagas">
      <p>Cada item abaixo já causou ou quase causou um problema real. Releia antes de mexer na área.</p>
      <Tabela
        cabecalho={['Assunto', 'O que aprendemos']}
        linhas={[
          ['Card avulso × FK', 'Criar card avulso na Quarentena falhou com "violates foreign key quarentena_item_id_fkey": o ID digitado não existe em itens. Solução: quarentena.item_id e estoque_generico.item_id ficam SEM FK (schema SQL, script de migração e banco real alinhados). validacao_estoque e quarentena_fornecedor continuam com FK porque só nascem de itens reais.'],
          ['Modal "sempre Carro" saindo como Moto', 'Duas causas: (1) palavra fora da lista (cubo de roda nunca esteve nela); (2) exceção em modal_excecoes marcada como MOTO por engano, que vence a lista. Investigar nessa ordem: exceção → lista → peça com código/modelo na frente.'],
          ['Time-out', 'Card só entra em Time-out se a CX já registrou algo (além dos 15 dias). Evento guarda o nome do autor, não o perfil.'],
          ['Valor em reais', 'Campos de preço no ModalGenerico são texto com vírgula (type=number mostrava ponto dependendo do navegador). Backend aceita as duas formas via paraNumero; extração do sistema de devolução vem com ponto (paraNumeroDolar).'],
          ['Coletado = saiu da extração', 'O sistema não tem integração com o estoque. EM_ROTA só quer dizer "acionado". Sem o relatório da transportadora a auditoria vira lista sem explicação — por isso os dois arquivos são obrigatórios.'],
          ['Desfazer rota', 'Não existe botão. Usar scripts/excluir-rota.ts (ordem de exclusão importa por causa das FKs).'],
          ['Cache de 90s', 'lerAba usa cache; antes de escrever em cima de uma leitura, use semCache: true. refresh-cache (admin) limpa tudo.'],
          ['ID sequencial', 'proximoId não reserva; criações simultâneas podem colidir e a PK recusa a segunda — a tela mostra o erro e basta repetir.'],
          ['Colunas novas', 'Sempre no fim de COLUNAS (e do SQL). Nunca reordenar tabela já populada.'],
          ['Genéricos × planilha externa', 'Cabeçalho externo é literal (inclui grafia estranha). Reenvio recusa linha possivelmente desalinhada pra não duplicar.'],
          ['Segredos', 'A senha do banco nunca deve aparecer em chat/log; se aparecer, resetar no Supabase e atualizar DATABASE_URL local e em produção.'],
        ]}
      />
    </Secao>
  );
}

/* ───────────────────────────────────────────────────────────── 22 */

function ComClaude() {
  return (
    <Secao id="s-claude" titulo="22. Trabalhando com outro Claude / outra pessoa">
      <p>
        Pra dar contexto a outro Claude (ou a um desenvolvedor novo) basta apontar estes documentos, nesta ordem:
      </p>
      <FluxoBox passos={[
        <><Codigo>CLAUDE.md</Codigo> (raiz): stack, comandos, regras críticas, fluxo de mudança — lido automaticamente pelo Claude Code</>,
        <>Este Manual do sistema (tela "Manual do sistema" ou o arquivo <Codigo>src/components/manual/ManualSistema.tsx</Codigo>)</>,
        <><Codigo>server/schema.ts</Codigo> (domínio, status, permissões) e <Codigo>scripts/sql/supabase-schema.sql</Codigo> (banco)</>,
        <><Codigo>HISTORICO_DO_PROJETO.md</Codigo> e <Codigo>README.md</Codigo> (contexto histórico; partes do texto ainda falam em Google Sheets)</>,
      ]} />
      <Lista itens={[
        <><Codigo>.claude/agents/</Codigo> e <Codigo>.claude/skills/</Codigo> são a infra de desenvolvimento assistido por IA (agents especializados e atalhos como /feature, /bug-fix, /review, /test, /commit). São internos: nunca referencie <Codigo>.claude/</Codigo> a partir de <Codigo>src/</Codigo> ou <Codigo>server/</Codigo>.</>,
        <>Um bom pedido pra um Claude novo: "leia CLAUDE.md e o Manual do sistema, depois localize onde fica a regra X antes de editar". Peça pra buscar pelo símbolo (<Codigo>grep</Codigo>) em vez de ler o repositório inteiro.</>,
        <>O repositório é <Codigo>github.com/lucaskbca/PIT-M-V1.0</Codigo> (privado, branch main, sem PR). Nunca dar push sem a aprovação do teste no localhost.</>,
      ]} />
    </Secao>
  );
}

/* ───────────────────────────────────────────────────────────── 23 */

function Manter() {
  return (
    <Secao id="s-manter" titulo="23. Como manter este manual" semBorda>
      <p>Este manual é código (React), então muda por commit como qualquer tela. Sempre que uma entrega mudar o comportamento, atualize junto:</p>
      <Tabela
        cabecalho={['Mudou...', 'Atualize']}
        linhas={[
          ['Regra de negócio / fluxo de uma tela', 'A seção do módulo aqui (técnica) e o passo a passo no Manual do usuário'],
          ['Status, enum, permissão, perfil', 'Seções 5 e 6 (e schema.ts/SQL)'],
          ['Coluna ou tabela', <>Regerar <Codigo>src/components/manual/dicionario.ts</Codigo> a partir de COLUNAS (script curto com tsx que escreve o arquivo) e revisar a seção 15/16</>],
          ['Rota da API', 'Seção 19'],
          ['Variável de ambiente', 'Seção 2'],
          ['Armadilha nova descoberta', 'Seção 21 — cada incidente real merece uma linha'],
        ]}
      />
      <p className="text-text-faint text-[12px]">Se este manual e o código divergirem, o código está certo.</p>
    </Secao>
  );
}
