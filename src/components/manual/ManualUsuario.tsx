import { Aviso, FluxoBox, Lista, Secao, SubSecao, Sumario, Tabela } from './ComponentesManual';

/**
 * Manual do usuário = passo a passo de USO, tela por tela, escrito pra quem
 * opera o sistema no dia a dia (sem precisar saber de código). A explicação
 * técnica das mesmas regras fica em ManualSistema.tsx — se mudar o
 * comportamento de uma tela, atualize os dois.
 */

const SUMARIO = [
  { id: 'u-comecar', titulo: '1. Primeiros passos' },
  { id: 'u-quem', titulo: '2. Quem vê o quê' },
  { id: 'u-operacao', titulo: '3. Operação — importar, auditar e rotear' },
  { id: 'u-lalamove', titulo: '4. Lalamove: rota avulsa, lembretes e despacho' },
  { id: 'u-mecanilog', titulo: '5. Mecanilog (Comum Log e Expansão Log)' },
  { id: 'u-etiq', titulo: '6. Etiquetagem' },
  { id: 'u-quarentena', titulo: '7. Quarentena' },
  { id: 'u-genericos', titulo: '8. Genéricos (lançar item genérico)' },
  { id: 'u-fornecedor', titulo: '9. Quarentena de Fornecedor' },
  { id: 'u-custos', titulo: '10. Centro de Custos' },
  { id: 'u-cadastros', titulo: '11. Cadastros & usuários (Admin)' },
  { id: 'u-faq', titulo: '12. Dúvidas e problemas comuns' },
  { id: 'u-glossario', titulo: '13. Glossário' },
];

export function ManualUsuario() {
  return (
    <>
      <Sumario itens={SUMARIO} />
      <Comecar />
      <Quem />
      <Operacao />
      <Lalamove />
      <Mecanilog />
      <Etiquetagem />
      <Quarentena />
      <Genericos />
      <Fornecedor />
      <Custos />
      <Cadastros />
      <Faq />
      <Glossario />
    </>
  );
}

/* ───────────────────────────────────────────────────────────── 1 */

function Comecar() {
  return (
    <Secao id="u-comecar" titulo="1. Primeiros passos">
      <SubSecao titulo="Entrar no sistema">
        <FluxoBox passos={[
          'Abra o endereço do PIT-M e entre com seu e-mail e senha.',
          'No primeiro acesso (ou depois de uma senha inicial/redefinida) o sistema pede pra você criar uma senha nova antes de qualquer coisa. Não dá pra pular essa tela.',
          'Se ainda não tem login, use a opção de pedir acesso na própria tela de login: informe nome, e-mail e uma justificativa. Um administrador recebe o pedido, aprova (escolhendo seu perfil) ou recusa.',
        ]} />
        <Aviso tipo="atencao">
          A sessão dura cerca de 12 horas. Se a tela pedir login de novo no meio do dia, é normal — entre outra vez.
        </Aviso>
      </SubSecao>
      <SubSecao titulo="Conhecendo a tela">
        <Lista itens={[
          <><strong>Menu lateral</strong>: mostra só as telas que o seu perfil pode usar (Operação, Mecanilog, Etiquetagem, Quarentena, Centro de Custos, Cadastros, Manual). Se falta uma tela que você precisa, peça a um administrador pra liberar.</>,
          <><strong>Sino de notificações</strong> (canto superior): avisa cards que precisam de você — quarentenas novas, paradas há dias, atualizações do outro time, cards do Mecanilog e da Quarentena de Fornecedor. Marcar como lida vale só no seu computador, e a notificação some da lista depois de 30 minutos.</>,
          <><strong>Seu nome/avatar</strong> (menu lateral ou canto superior): abre "Meu perfil", onde você troca a senha e pode solicitar acesso a mais telas.</>,
          <><strong>Tema claro/escuro</strong>: alternável pelo botão de tema no cabeçalho; a escolha fica salva no navegador.</>,
          <>Em qualquer tela com busca, digite o ID do item, o número do pedido, o nome do cliente ou o código do card (ex.: QRT000042) pra achar mais rápido.</>,
        ]} />
      </SubSecao>
      <SubSecao titulo="Baixar este manual em PDF">
        <p>Use o botão "Baixar PDF" no topo desta tela: ele imprime a parte que está aberta (Manual do usuário ou Manual do sistema).</p>
      </SubSecao>
    </Secao>
  );
}

/* ───────────────────────────────────────────────────────────── 2 */

function Quem() {
  return (
    <Secao id="u-quem" titulo="2. Quem vê o quê">
      <Tabela
        cabecalho={['Perfil', 'Telas', 'Resumo do papel']}
        linhas={[
          ['Administrador', 'Todas', 'Gestão, cadastros, usuários e ações que apagam ou corrigem dados'],
          ['Operação', 'Operação, Etiquetagem, Manual', 'Importa a extração, audita e monta a rota do dia'],
          ['CX', 'Quarentena (+ Genéricos), Etiquetagem, Manual', 'Atende os cards de problema com o cliente'],
          ['Estoque', 'Operação, Mecanilog, Quarentena (+ Genéricos), Etiquetagem, Manual', 'Confere o que chega fisicamente, valida peças, despacha'],
          ['Logística', 'Mecanilog, Genéricos, Etiquetagem, Manual', 'Lança pedidos do Mecanilog e itens genéricos, imprime etiquetas, aciona'],
          ['Leitura', 'Etiquetagem, Manual', 'Só consulta'],
        ]}
      />
      <p>
        Um administrador pode ainda ajustar as telas de uma pessoa individualmente (em Cadastros), então o que você vê
        pode ser diferente da tabela acima.
      </p>
    </Secao>
  );
}

/* ───────────────────────────────────────────────────────────── 3 */

function Operacao() {
  return (
    <Secao id="u-operacao" titulo="3. Operação — importar, auditar e rotear">
      <p>
        É a tela do dia a dia de quem monta a rota. No topo você escolhe a <strong>praça (SP ou MG)</strong> e o
        <strong> tipo (Cliente ou Fornecedor)</strong> — essa escolha vale pras três etapas. MG só tem operação de
        Cliente. Ao abrir, o sistema já leva você pra etapa que tem trabalho: se há itens esperando auditoria, vai pra
        etapa 2; se há itens prontos pra rota, etapa 3; senão, etapa 1.
      </p>
      <FluxoBox passos={[
        'Etapa 1 — Importar: carregar a extração do dia e o relatório da transportadora',
        'Etapa 2 — Auditar: revisar o que já foi acionado antes e decidir o que fazer com cada item',
        'Etapa 3 — Rotear: revisar a rota, baixar o arquivo do provedor e salvar',
      ]} />
      <p>
        O provedor segue a praça: <strong>SP → É Pra Já</strong>, <strong>MG → Lalamove</strong>. Dá pra trocar pelo
        selo "Provedor" do cabeçalho (útil pra lançar uma corrida Lalamove avulsa em SP).
      </p>

      <SubSecao titulo="Etapa 1 — Importar">
        <p><strong>Rota de cliente</strong> — são sempre <strong>dois arquivos juntos</strong>:</p>
        <Lista itens={[
          <><strong>1. Extração de solicitações</strong> (CSV) — as devoluções aprovadas do dia.</>,
          <><strong>2. Relatório da última rota</strong> (xlsx) — o que a transportadora devolveu sobre a rota anterior. Ele é obrigatório porque é ele que explica, na auditoria, por que cada item voltou.</>,
        ]} />
        <FluxoBox passos={[
          'Escolha os dois arquivos. A tela mostra quantos itens com ID foram lidos e um resumo do relatório (pontos, insucessos, pontos sem ocorrência).',
          'Confira o resumo e confirme o import (botão "Confirmar import de ...").',
          'O sistema mostra a quebra por praça (ex.: "312 novos: 286 em SP · 26 em MG").',
        ]} />
        <Lista itens={[
          <>Importar o mesmo arquivo duas vezes <strong>não duplica nada</strong>: o que já existe só é contado como "já existia".</>,
          <>Se o mesmo ID voltar com <strong>protocolo diferente</strong>, ele é tratado como nova tentativa e volta pra auditoria, mesmo que já tenha sido coletado antes.</>,
          <>Uma extração quase sempre mistura SP e MG. Só a praça que está na tela segue pra auditoria; a outra fica "aguardando import" até alguém daquela praça confirmar (aparece um aviso clicável). Isso evita você revisar MG no dia em que só ia mexer com SP.</>,
          <><strong>Cancelar import</strong> desfaz uma importação feita por engano: cancela o que ainda está aguardando auditoria naquela praça, pronto pra você carregar uma extração nova. Não mexe no que já foi aprovado nem em rota salva.</>,
        ]} />
        <p>
          <strong>Devolução pra fornecedor</strong> (só SP): carregue o CSV com Fornecedor, O.I e Notas. Ele substitui o que
          estava carregado antes. Fornecedor novo nasce sem endereço — preencha-o na rota (ícone de editar endereço).
        </p>
      </SubSecao>

      <SubSecao titulo="Etapa 2 — Auditar">
        <p>
          Lista tudo que entrou e ainda não foi aprovado. A tela já abre filtrada em <strong>"Precisam de atenção"</strong>:
          itens que já foram acionados antes, do mais acionado pro menos, mostrando quantas vezes e quando foi a última,
          mais o motivo informado pelo motorista. Quem tem só a primeira tentativa não exige decisão.
        </p>
        <Tabela
          cabecalho={['Ação no item', 'Quando usar', 'O que acontece']}
          linhas={[
            ['Enviar pra Quarentena', 'O item tem um problema que o CX precisa tratar (endereço não localizado, mais de 2 tentativas, item sem solicitação...)', 'Abre um card em Quarentena com as tentativas anteriores já escritas na primeira observação. O item sai da rota'],
            ['Validar no estoque', 'Suspeita de que a peça JÁ chegou e só não foi baixada na origem', 'Tira o item da rota e cria um card em Validação estoque pra alguém conferir a prateleira'],
            ['Acionar como Lalamove', 'O ponto deve sair por Lalamove, não pelo provedor padrão', 'Vira um card em Lembretes (seção 4). Se houver lembrete aberto do mesmo cliente, o sistema pergunta se quer agrupar'],
            ['Excluir vários IDs', 'Muitos IDs que não devem ir pra rota de hoje (ex.: já coletados)', 'Marque os checkboxes (ou o da faixa / do topo pra marcar todos) e clique em Excluir selecionados. Escolhe o motivo uma vez e vale pra todos'],
            ['Conciliar com o estoque', 'Vários itens que já estão fisicamente no estoque', 'O sistema procura o Item ID na planilha de estoque. Quando o ID da peça (depois do hífen no ID STOCK) é o mesmo do item, é match exato e vira COLETADO; match possível (ID em outra posição) abre um card em Validação estoque pra conferir na prateleira'],
            ['Alterar modal', 'O sistema classificou Carro/Moto errado', 'Um clique no Carro/Moto troca na hora (clicar de novo destroca) e memoriza a decisão pra essa peça nas próximas importações'],
            ['Editar endereço', 'Endereço da solicitação veio errado', 'Corrige só aquele item (o cadastro do cliente não muda)'],
            ['Excluir (lixeira)', 'Item que não deve seguir', 'Você escolhe o motivo — veja a tabela abaixo'],
          ]}
        />
        <Tabela
          cabecalho={['Motivo da exclusão', 'Use quando', 'Efeito']}
          linhas={[
            ['Cancelar', 'O ID não devia estar ali (duplicado, extração errada, pedido cancelado)', 'Some sem contar como coletado nem entrar no financeiro'],
            ['Cliente manteve a peça', 'O pedido é válido, mas o cliente desistiu da devolução', 'Mesmo efeito, com registro próprio pra relatório'],
            ['Já está no estoque', 'A peça já chegou fisicamente', 'Vira coletado, com o registro da validação'],
          ]}
        />
        <p>
          Quando terminar de decidir, use <strong>"Aprovar e ir pra rota"</strong>: todos os itens que continuam na
          auditoria dessa praça passam a pendentes e aparecem na etapa 3. Quem foi mandado pra quarentena, validação ou
          lembrete não entra.
        </p>
      </SubSecao>

      <SubSecao titulo="Etapa 3 — Rotear e salvar (SP / É Pra Já)">
        <FluxoBox passos={[
          'Revisar rota: mostra a prévia agrupada por cliente + endereço, sem gravar nada. Confira modal e endereço dos pontos.',
          'Baixar rota: gera o arquivo no formato do provedor pra você enviar.',
          'Ajuste as duas datas: data de roteirização (por padrão hoje) e data da operação (por padrão amanhã).',
          'Salvar rota: fecha a rota. Os itens passam a "em rota" e a rota entra no histórico e no financeiro.',
        ]} />
        <Lista itens={[
          <>Cada item mostra o modal (Carro/Moto). Se estiver errado, corrija antes de salvar (um clique no Carro/Moto troca na hora) — a correção vale pras próximas importações da mesma peça.</>,
          <><strong>Descartar pendentes</strong> cancela tudo que está pendente daquela praça/tipo (nada some do banco, só para de aparecer). Use pra limpar uma importação que você decidiu não rotear.</>,
          <>Depois de salvar, aparece um aviso de conclusão com o número de paradas e de itens.</>,
          <>Item "em rota" só vira coletado quando <strong>some da extração seguinte</strong>. Se continuar aparecendo, a tentativa falhou e ele volta pra auditoria.</>,
        ]} />
        <Aviso tipo="perigo">
          Depois que a rota é salva <strong>não existe botão pra desfazer</strong>. Antes de salvar, revise datas, modais e
          endereços. Se salvou errado, avise um administrador: ele consegue desfazer a rota (os itens voltam pra pendentes)
          pra você montar de novo.
        </Aviso>
      </SubSecao>

      <SubSecao titulo="Validação estoque">
        <p>
          Botão "Validação estoque" no topo (com o número de cards). Cada card é um item tirado da auditoria pra alguém
          olhar a prateleira:
        </p>
        <Lista itens={[
          <><strong>Achei a peça</strong>: o caso morre ali, o item vira coletado, o custo não muda.</>,
          <><strong>Não achei</strong>: abre um card de Quarentena normal pro CX tratar.</>,
          <><strong>Cancelar</strong>: desfaz um clique errado; o item volta pra auditoria.</>,
        ]} />
      </SubSecao>
    </Secao>
  );
}

/* ───────────────────────────────────────────────────────────── 4 */

function Lalamove() {
  return (
    <Secao id="u-lalamove" titulo="4. Lalamove: rota avulsa, lembretes e despacho">
      <p>A Lalamove cobra por corrida, por isso tem fluxos próprios:</p>
      <Tabela
        cabecalho={['Quando', 'Como']}
        linhas={[
          ['Montar a rota de MG por pontos escolhidos', 'Em Operação (MG), etapa 3: "Selecionar pontos" → escolha e ordene as paradas (o sistema gera a descrição pronta pra colar no site da Lalamove) → "Gerar rota" informando o valor real da corrida → "Salvar rota" confirma todas as rotas geradas. Antes de confirmar dá pra descartar um rascunho; os itens voltam a aparecer pra serem organizados de novo'],
          ['Corrida fora do fluxo (retirada no cliente, envio/coleta no fornecedor, outro)', '"Rota avulsa": escolha o tipo, o destinatário (digite o nome — o sistema sugere clientes ou fornecedores), os IDs, a categoria do veículo e o valor. A corrida entra direto no financeiro'],
          ['Ponto que precisa sair por Lalamove', '"Acionar como Lalamove" na auditoria, ou um lembrete anotado à mão em Lembretes. Depois, em Lembretes, "Acionar" gera a corrida. Dá pra juntar vários lembretes do mesmo cliente e da mesma praça numa corrida só'],
          ['Cancelei sem querer um ponto em Lembretes', 'Cancelar devolve o item pra onde ele veio (auditoria, ou pendente se veio de um reacionamento da Quarentena)'],
          ['Registrar o valor real da corrida em MG (despacho)', 'Em Centro de Custos > Custos de Rotas (praça MG), no card de despacho: marque as paradas que saíram juntas no mesmo pedido, digite o valor total cobrado e o código do pedido. O sistema divide o valor entre as paradas e troca a estimativa pelo valor real'],
        ]}
      />
      <Lista itens={[
        <>Paradas de MG nascem com o valor <em>estimado</em> da tarifa. Enquanto o despacho não for registrado, elas ficam listadas no card de despacho — inclusive as de dias anteriores.</>,
        <>Só o administrador consegue excluir uma corrida já confirmada ou corrigir o valor dela.</>,
      ]} />
    </Secao>
  );
}

/* ───────────────────────────────────────────────────────────── 5 */

function Mecanilog() {
  return (
    <Secao id="u-mecanilog" titulo="5. Mecanilog (Comum Log e Expansão Log)">
      <p>
        O Mecanilog controla o crossdocking: peças que chegam por motoristas e precisam ser conferidas, etiquetadas e
        despachadas. Há dois tipos de registro:
      </p>
      <Tabela
        cabecalho={['Tipo', 'O que é', 'Quem usa']}
        linhas={[
          ['Comum Log', 'Registro simples: motorista, pedido, ID, peça, link da corrida e observação. Só histórico — não tem etapas', 'Logística'],
          ['Expansão Log', 'Pedido com várias chegadas de motoristas e um fluxo de conferência, etiqueta, acionamento e despacho', 'Logística e Estoque'],
        ]}
      />
      <SubSecao titulo="Fluxo da Expansão Log — passo a passo">
        <Tabela
          cabecalho={['Etapa', 'Quem age', 'O que fazer']}
          linhas={[
            ['1. Lançado / Aguardando recebimento', 'Logística', 'Criar o pedido já informando a primeira chegada: motorista, IDs com quantidade de volumes, peça, link da corrida, observação e os anexos de NF/CSV. Se vier outro motorista do mesmo pedido, lance uma nova chegada. Dá pra corrigir motorista/IDs/peça de uma chegada enquanto o Estoque ainda não a conferiu'],
            ['2. Conferência', 'Estoque', 'Conforme cada motorista entrega, arraste a chegada pra confirmar. Quando todas estiverem conferidas, use "Conferir volumes" e, depois, indique que está conferido. O sistema só deixa avançar quando TODA chegada foi conferida'],
            ['3. Conferido', 'Logística, depois Estoque', 'A Logística imprime a etiqueta Loggi (1 por volume; pode reimprimir) e reúne as NFs de cada chegada. Só depois da etiqueta impressa o Estoque libera o acionamento'],
            ['4. Acionado', 'Logística', 'Com o Estoque tendo liberado, a Logística aciona o pedido no fluxo normal de rota (fora do Mecanilog) e confirma aqui que acionou'],
            ['5. Despachado', 'Estoque', 'Quando o carro chega, o Estoque usa "Despachar". Fim do fluxo'],
          ]}
        />
        <Lista itens={[
          <>A bolinha de status "atual" só pulsa pra equipe que tem a vez — assim cada time vê o que é seu.</>,
          <>Dá pra editar ou excluir um card só enquanto o Estoque ainda não começou a trabalhar nele, e só quem criou (ou um admin). Em Expansão Log só o número do pedido é editável no card; o resto fica em cada chegada.</>,
          <>O botão <strong>"Lançar item genérico"</strong> abre o formulário de item genérico (seção 8) com origem Logística.</>,
        ]} />
      </SubSecao>
    </Secao>
  );
}

/* ───────────────────────────────────────────────────────────── 6 */

function Etiquetagem() {
  return (
    <Secao id="u-etiq" titulo="6. Etiquetagem">
      <p>Substitui a planilha de etiquetas. Você monta a lista aqui e o sistema manda pra impressora Brother.</p>
      <FluxoBox passos={[
        'Escolha o modo no topo: Normal ou Avulsa (use o que o seu time combinou pra cada caso).',
        'Preencha uma linha por etiqueta: ID, código, marca, descrição e quantidade. Nenhum campo é obrigatório sozinho, mas a linha não pode ir toda em branco. Use "adicionar linha" pra mais itens e a lixeira pra remover.',
        'Clique em "Enviar pra impressão". Aparece a confirmação com a quantidade enviada.',
      ]} />
      <Aviso>
        A impressão acontece no computador que está ligado à impressora: ele precisa estar ligado e com o Google Drive
        sincronizado. Se a etiqueta não sair, verifique isso antes de reenviar.
      </Aviso>
    </Secao>
  );
}

/* ───────────────────────────────────────────────────────────── 7 */

function Quarentena() {
  return (
    <Secao id="u-quarentena" titulo="7. Quarentena">
      <p>
        Cards de problema, em colunas: <strong>Novos → Em tratativa → Time-out → Finalizado</strong>. Administradores
        ainda veem a coluna <strong>Comunicado</strong>. Cada card mostra há quantos dias está no status atual
        (1 dia ok, 2 dias atenção, 3 ou mais prioridade).
      </p>
      <SubSecao titulo="Como um card nasce">
        <Lista itens={[
          <><strong>Da auditoria</strong>: "Enviar pra Quarentena" no item (seção 3).</>,
          <><strong>Avulso</strong>: botão "Abrir card avulso" — informe o motivo, o cliente (se ele já existir no cadastro o endereço vem sozinho), o ID e o número do pedido quando houver. No motivo "Enviado outro Item", o ID preenche peça e código pra você conferir o que devia ter vindo.</>,
          <>O administrador pode abrir o card já <strong>direto pro CX</strong> (fica com destaque de prioridade).</>,
        ]} />
      </SubSecao>
      <SubSecao titulo="Tratando um card">
        <FluxoBox passos={[
          'Novo: leia o card e clique em "Aceitar chamado" (ou arraste pra Em tratativa). Você passa a ser o responsável e o card some da tela do outro time.',
          'Em tratativa: escreva cada contato/andamento em "Nova observação". "Registrar" só anota e o card continua com você. "Enviar" anota e passa o card pro outro time (CX ↔ Admin/Estoque), que vai ser avisado no sino.',
          'Finalizar: escolha o desfecho — veja a tabela abaixo.',
        ]} />
        <Tabela
          cabecalho={['Desfecho', 'Quando', 'O que acontece']}
          linhas={[
            ['Resolvido', 'Caso encerrado, o item não volta a ser acionado', 'Item baixado'],
            ['Reacionar', 'Foi aprovada uma nova tentativa de coleta', 'Vira um lembrete Lalamove pra acionar com cuidado. O sistema pergunta se quer agrupar com outro lembrete aberto do mesmo cliente'],
            ['Estoque genérico', 'A peça não volta pro cliente nem pro fluxo (só a partir de Time-out)', 'Abre o formulário de Genéricos; ao confirmar, o card fecha'],
          ]}
        />
        <p>Soltar um card em "Finalizado" abre o card pra você escolher o desfecho — não adivinha.</p>
      </SubSecao>
      <SubSecao titulo="Time-out e Comunicado">
        <Lista itens={[
          <>Um card em tratativa <strong>vai sozinho pra Time-out depois de 15 dias</strong> sem desfecho, mas <strong>só se o time de CX já tiver registrado alguma observação nele</strong>. Se a CX nunca escreveu no card, ele continua em Em tratativa mesmo vencido.</>,
          <>Em Time-out, a CX usa <strong>"Cliente Comunicado"</strong>: o sistema monta a mensagem padrão de encerramento (texto diferente quando o motivo é "Mais de 2 tentativas de coleta"), você copia e envia ao cliente e confirma.</>,
          <>O card vai pra <strong>Comunicado</strong> (só Admin vê). O administrador cancela a devolução no sistema de pedidos e confirma aqui — só então o card é finalizado.</>,
          <>Excluir um card é ação de administrador, pra card criado por engano ou duplicado.</>,
        ]} />
      </SubSecao>
      <SubSecao titulo="Dicas da tela">
        <Lista itens={[
          <>Cada coluna tem ordenação e filtro por motivo próprios, e pode ser minimizada.</>,
          <>A coluna Finalizado mostra só o que fechou hoje; use a busca pra ver o resto.</>,
          <>Um pontinho no card indica atualização nova feita pelo outro time desde a última vez que você abriu.</>,
          <>Um card que está com o outro time some da sua coluna, mas aparece na busca com o selo "Com o Admin/CX".</>,
          <>Um aviso no canto da tela lembra de cards "Novos" parados há 3 dias ou mais.</>,
        ]} />
      </SubSecao>
    </Secao>
  );
}

/* ───────────────────────────────────────────────────────────── 8 */

function Genericos() {
  return (
    <Secao id="u-genericos" titulo="8. Genéricos (lançar item genérico)">
      <p>
        Genérico é a peça que não volta pro cliente nem pro fluxo normal e passa a ser estoque. Cada lançamento é gravado
        no PIT-M <strong>e enviado pra planilha de estoque</strong>. Há três jeitos de abrir o formulário:
      </p>
      <Tabela
        cabecalho={['De onde', 'Como', 'Título do formulário']}
        linhas={[
          ['Quarentena (card em Time-out)', 'Finalizar → Estoque genérico', 'Enviar pro estoque genérico'],
          ['Mecanilog (Logística)', 'Botão "Lançar item genérico"', 'Lançar item genérico'],
          ['Quarentena > Genéricos', 'Botão "Abrir genérico avulso"', 'Abrir genérico avulso'],
        ]}
      />
      <SubSecao titulo="Preenchendo o formulário">
        <Lista itens={[
          <>Descrição é obrigatória; no avulso, a data de incidência também.</>,
          <><strong>Valores em reais com vírgula</strong>, por exemplo <strong>200,99</strong>. Se digitar ponto, o sistema troca por vírgula.</>,
          <>"Quant. em Estoque" acompanha "Nova (QTD)" até você editá-la; "Preço Total Compra" é quantidade × preço unitário até você editá-lo.</>,
          <>Embalagem e Condição da peça têm 3 opções: <strong>1. Ok</strong>, <strong>2. Pequeno Dano</strong>, <strong>3. Danificado</strong>.</>,
          <>Quem abre o lançamento e quem recebeu ficam registrados automaticamente.</>,
        ]} />
      </SubSecao>
      <SubSecao titulo="Se o envio pra planilha falhar">
        <p>
          O lançamento no PIT-M já está salvo e o caso (card, recebimento) já está resolvido. Na tela Genéricos a linha
          fica com status de erro; clique em <strong>Reenviar</strong>. Se o erro avisar que a linha pode estar fora de
          posição na planilha de estoque, confira a planilha à mão antes de reenviar, pra não duplicar.
        </p>
      </SubSecao>
    </Secao>
  );
}

/* ───────────────────────────────────────────────────────────── 9 */

function Fornecedor() {
  return (
    <Secao id="u-fornecedor" titulo="9. Quarentena de Fornecedor">
      <p>
        Usada quando o <strong>fornecedor recusou a devolução</strong> e a peça voltou pro estoque. Fica acessível por
        quem tem a permissão específica (em geral administradores), pela troca de aba dentro da Quarentena.
      </p>
      <Lista itens={[
        <>O card é criado já <strong>atribuído a uma pessoa</strong>, com número da nota e observação. Só essa pessoa consegue finalizá-lo, escrevendo como foi resolvido.</>,
        <>Quem gerencia pode reatribuir um card que ainda está Novo pra outra pessoa.</>,
        <>Cards parados há muito tempo geram notificação no sino pra pessoa responsável.</>,
        <>Excluir é só administrador.</>,
      ]} />
    </Secao>
  );
}

/* ───────────────────────────────────────────────────────────── 10 */

function Custos() {
  return (
    <Secao id="u-custos" titulo="10. Centro de Custos">
      <p>
        Painéis financeiros (acesso por permissão). Os filtros de <strong>período</strong> (calendário e atalhos como
        Hoje, 7 dias, 30 dias, 3 meses), <strong>tipo de rota</strong> e <strong>praça</strong> mudam todos os números da tela.
        Só entram nas contas as rotas <strong>salvas</strong>; corridas avulsas só contam depois de confirmadas.
      </p>
      <Tabela
        cabecalho={['Tela', 'Pra que serve', 'Como usar']}
        linhas={[
          ['Custos de Rotas', 'Custo de coleta, custo médio, valor das peças, valor estornado, margem operacional e pontos que não compensaram; quantidade de IDs por dia; clientes com mais devolução; custo por praça e por provedor', 'Clique numa barra do gráfico por dia pra ver a relação daquele dia e exportar. Use a busca por ID ou cliente pra descobrir em que datas houve rota. Em MG, registre aqui o despacho Lalamove'],
          ['Quarentenas', 'Quarentenas em aberto, em time-out, comunicadas, taxa de reacionamento, motivos mais comuns e clientes com mais casos', 'Clique numa fatia ou cliente pra detalhar. A busca por cliente/ID mostra todo o histórico, ignorando o filtro de data. Há extração das quarentenas do recorte'],
          ['Pagamentos', 'Fechamento mensal de custo por provedor e comparativo trimestral (histórico anterior ao sistema × sistema, com projeção)', 'Use pra conferir a fatura do transportador. O relatório de rotas baixa em planilha com resumo e histórico ponto a ponto. O botão Trimestral compara dois trimestres'],
        ]}
      />
      <Aviso>
        Rotas lançadas pelo histórico manual não têm valor de peça: entram no custo, mas não na margem. O comparativo
        trimestral considera só SP com É Pra Já, por ser o único com histórico anterior.
      </Aviso>
    </Secao>
  );
}

/* ───────────────────────────────────────────────────────────── 11 */

function Cadastros() {
  return (
    <Secao id="u-cadastros" titulo="11. Cadastros & usuários (Admin)">
      <Lista itens={[
        <><strong>Solicitações de acesso</strong>: pedidos feitos na tela de login. "Aprovar e criar usuário" já cria o login com o perfil que você escolher; ou recuse.</>,
        <><strong>Usuários</strong>: criar (a senha inicial padrão obriga a troca no primeiro acesso), mudar o perfil e <strong>editar permissões</strong>: marque as telas específicas que a pessoa pode usar — quando há uma seleção, ela vale no lugar do perfil. Permissões sensíveis (usuários e administração) só são concedidas por quem já tem administração, e ninguém consegue tirar de si mesmo o acesso que o mantém dentro do sistema.</>,
        <><strong>Tarifas por vigência</strong>: valor por modal, provedor e praça, com data de início e fim. É daqui que sai o custo estimado de cada parada — mantenha atualizado antes de mudar o valor cobrado.</>,
        <><strong>Fornecedores</strong>: cadastro de endereço. Desativar tira o fornecedor da busca sem apagá-lo.</>,
      ]} />
    </Secao>
  );
}

/* ───────────────────────────────────────────────────────────── 12 */

function Faq() {
  return (
    <Secao id="u-faq" titulo="12. Dúvidas e problemas comuns">
      <Tabela
        cabecalho={['Situação', 'O que fazer']}
        linhas={[
          ['Não consigo salvar e aparece erro de banco', 'O sistema nunca finge sucesso. Espere um instante e tente de novo; se persistir, avise o administrador'],
          ['Um item de peça de carro (disco, cubo de roda, bandeja...) saiu como Moto', 'Antes de salvar a rota, troque o modal do item (ícone de modal). Avise o administrador pra checar a regra dessa peça'],
          ['Salvei a rota errada', 'Não há botão pra desfazer. Peça a um administrador pra desfazer a rota — os itens voltam pra pendentes e você monta de novo'],
          ['Importei a extração errada', 'Use "Cancelar import" na etapa 1 e carregue de novo'],
          ['Itens de MG não aparecem na auditoria', 'Estão aguardando import: confirme o import da praça MG na etapa 1/2'],
          ['O item que eu mandei coletar continua na auditoria', 'Faz parte do fluxo: item que continua na extração seguinte significa que a coleta falhou e volta pra auditoria, com o motivo da transportadora'],
          ['Um card de Quarentena sumiu da minha tela', 'Foi enviado pro outro time. Procure pela busca: aparece com o selo "Com o Admin/CX"'],
          ['Um card de 15+ dias não foi pra Time-out', 'A CX ainda não registrou nenhuma observação nele'],
          ['Genérico ficou com status de erro', 'Clique em "Reenviar" na tela Genéricos (veja a seção 8)'],
          ['A etiqueta não imprimiu', 'Confira se o computador da impressora está ligado e sincronizando o Google Drive'],
          ['Falta uma tela no menu', 'Peça a um administrador pra liberar a permissão'],
          ['A tela mostra dado antigo', 'Recarregue a página; o sistema guarda leituras por até 90 segundos'],
        ]}
      />
    </Secao>
  );
}

/* ───────────────────────────────────────────────────────────── 13 */

function Glossario() {
  return (
    <Secao id="u-glossario" titulo="13. Glossário" semBorda>
      <Tabela
        cabecalho={['Termo', 'Significado']}
        linhas={[
          ['Extração', 'Arquivo do dia com as solicitações de devolução aprovadas'],
          ['Auditoria', 'Revisão, antes da rota, dos itens que entraram na importação'],
          ['Pendente', 'Item aprovado na auditoria, pronto pra entrar na rota'],
          ['Em rota', 'Item acionado numa rota salva; ainda não confirmado como coletado'],
          ['Coletado', 'Item que saiu da extração seguinte (ou cuja peça foi achada no estoque)'],
          ['Modal', 'Carro ou Moto — tipo de veículo da coleta, definido pela peça'],
          ['Praça', 'SP ou MG'],
          ['Provedor', 'Transportadora da rota: É Pra Já (SP) ou Lalamove (MG)'],
          ['Lote / parada', 'Rota salva / ponto de coleta dentro dela'],
          ['Quarentena', 'Fila de problemas que o CX trata'],
          ['Time-out', 'Card em tratativa há mais de 15 dias, com registro da CX'],
          ['Genérico', 'Peça sem destino de devolução que entra como estoque'],
          ['Comum Log / Expansão Log', 'Dois tipos de pedido do Mecanilog (crossdocking)'],
          ['Chegada', 'Entrega de um motorista dentro de um pedido de Expansão Log'],
          ['ID STOCK', 'Código da peça na planilha de estoque (ex.: GENERICO377)'],
        ]}
      />
    </Secao>
  );
}
