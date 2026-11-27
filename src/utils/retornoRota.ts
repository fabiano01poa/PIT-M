/**
 * Leitura do relatório de rota da transportadora (planilhaServicosFinalizados.xlsx).
 *
 * O arquivo tem 1 linha por PONTO da rota, mas nem toda informação do ponto
 * está em coluna própria: o que o entregador digitou e quem recebeu a peça vêm
 * dentro da célula "Endereco", junto do endereço e dos horários, num texto de
 * 4 linhas com marcação HTML. Daí a quantidade de regex aqui.
 *
 * Formato da célula "Endereco" (as 4 linhas separadas por \n):
 *   Ponto 3 : Avenida X 4707 Bairro Cidade UF 0533900 NOME DA LOJA -  - Nº Nota: 597400  - Peça - Número: 4707
 *   Peça
 *   Chegou neste endereço 24/09 14:29:10
 *   Finalizou endereço : 24/09 14:31:07 <b>Ok</b>  - Jair Documento:38683867
 *
 * O `<b>...</b>` é a observação do entregador. O que vem depois dele, quando
 * vem, é o nome de quem recebeu mais o documento. São campos diferentes e o
 * import não os mistura: é justamente essa confusão que gera a maior parte do
 * preenchimento errado (ver a orientação passada pra transportadora).
 *
 * Por que a leitura é do xlsx e não do PDF: os dois carregam exatamente a mesma
 * informação (mesmos 147 pontos, mesmas 90 observações, mesmos 31 documentos),
 * mas aqui `Motivo`, `Ocorrências`, `Numero Nota` e os horários são colunas, e
 * no PDF são texto corrido que a quebra de página reordena. Além disso o xlsx
 * já vem com `Ocorrências` classificado em Sucesso/Erro pela transportadora.
 */
import type { RetornoDaTentativa } from '../types';

/**
 * Contagem pra prévia do import, antes de gravar qualquer coisa.
 *
 * De propósito só relata o que o ARQUIVO diz (a classificação Sucesso/Erro é da
 * própria transportadora, e status vazio é status vazio), sem aplicar nenhuma
 * regra nossa. A classificação do PIT-M (ver classificarRetornoRota em
 * server/regras.ts) depende de o item estar na Auditoria, o que só se sabe no
 * servidor — tentar adiantá-la aqui daria número diferente do que a tela mostra
 * depois, e a regra passaria a viver em dois lugares.
 */
export function resumirRetornoRota(pontos: PontoRetornoRota[]) {
  return {
    total: pontos.length,
    comItem: pontos.filter((p) => p.itemIds.length > 0).length,
    comErro: pontos.filter((p) => /^erro$/i.test(p.ocorrencia.trim())).length,
    semStatus: pontos.filter((p) => !p.statusTransportadora.trim()).length,
  };
}

/** Um ponto da rota, como a transportadora devolveu. Nada aqui é interpretado. */
export interface PontoRetornoRota {
  /** Número da O.S. da transportadora. Vem só na 1ª linha de cada rota e é repetido pra baixo. */
  os: string;
  /** Posição do ponto na rota. 1 é a saída da base. */
  ponto: number;
  /** Data da operação, em ISO. No arquivo vem como "24-09-2026". */
  dataRota: string;
  /** "07:17:17". No arquivo a hora de chegada vem com "_" em vez de ":". */
  horaChegada: string;
  horaFinalizado: string;
  /**
   * Os Item IDs do ponto. É o campo "Nº Nota" do relatório dela, que na verdade
   * é o `numero_nota` que o PIT-M mandou (ver montarGruposParada em service.ts:
   * `itemIds.join(' - ')`). Por isso o casamento é exato, sem busca aproximada.
   * Vazio nos pontos de saída/retorno da base, que não têm peça.
   */
  itemIds: string[];
  clienteNome: string;
  endereco: string;
  /** Cru, como veio: "Coletado", "Local fechado"... Vazio = entregador não marcou nada. */
  statusTransportadora: string;
  /** Cru, como veio: "Sucesso" ou "Erro", já classificado pela transportadora. */
  ocorrencia: string;
  /** Texto livre do entregador. */
  observacao: string;
  /** Nome de quem recebeu a peça, com documento quando informado. */
  recebidoPor: string;
  entregador: string;
}

// Mesma faixa de acentos combinantes usada em TabImportar/regras, montada por
// código em vez de caractere literal — ver o comentário lá.
const DIACRITICOS = new RegExp(`[${String.fromCharCode(0x0300)}-${String.fromCharCode(0x036f)}]`, 'g');

function normalizarChave(s: string): string {
  return String(s || '')
    .normalize('NFD').replace(DIACRITICOS, '')
    .toLowerCase().trim().replace(/\s+/g, ' ');
}

/**
 * Pega o valor de uma coluna tolerando acento, maiúscula e espaço diferente —
 * "Ocorrências" e "Ocorrencias" têm que dar no mesmo. Sem isso, um arquivo
 * exportado com o cabeçalho levemente diferente silenciosamente perderia a
 * coluna e todo ponto viraria "entregador não marcou status".
 */
function valor(linha: Record<string, unknown>, ...nomes: string[]): string {
  const alvos = nomes.map(normalizarChave);
  for (const [chave, v] of Object.entries(linha)) {
    if (alvos.includes(normalizarChave(chave))) {
      const s = String(v ?? '').trim();
      // Célula numérica pode chegar como número; "597752.0" nunca deve virar ID.
      return s.endsWith('.0') ? s.slice(0, -2) : s;
    }
  }
  return '';
}

/** "24-09-2026" e "24/09/2026" -> "2026-09-24". Já-ISO passa direto. Resto vira vazio. */
export function dataRetornoParaISO(bruta: string): string {
  const s = String(bruta || '').trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
  if (!m) return '';
  return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}

/**
 * Os Item IDs do campo "Nº Nota": um só, ou vários separados por " - ".
 * Só dígitos entram — o campo às vezes vem com texto ("- retorno") nos pontos
 * de base, e isso não é ID de nada.
 */
export function idsDoCampoNota(bruto: string): string[] {
  return String(bruto || '')
    .split(/[-,;]/)
    .map((p) => p.trim().replace(/\.0$/, ''))
    .filter((p) => /^\d+$/.test(p));
}

/**
 * Transforma as linhas cruas do xlsx nos pontos da rota.
 *
 * Duas particularidades do arquivo que o loop resolve:
 * 1. O.S., valor e entregador aparecem só na linha do 1º ponto de cada rota, e
 *    valem pra todos os pontos seguintes até a próxima O.S. — por isso são
 *    arrastados pra baixo.
 * 2. A última linha é um total geral ("Total geral de O.S. : 8"), não um ponto.
 *
 * Linha que não descreve um ponto é simplesmente ignorada, sem erro: o arquivo
 * é de outro sistema e não vale quebrar o import por causa de uma linha de
 * rodapé nova.
 */
export function lerRetornoRota(linhas: Record<string, unknown>[]): PontoRetornoRota[] {
  const pontos: PontoRetornoRota[] = [];
  let osAtual = '';
  let entregadorAtual = '';

  for (const linha of linhas) {
    const os = valor(linha, 'O.S.', 'OS', 'O.S');
    if (os && /^total/i.test(os)) continue;
    if (os) {
      osAtual = os;
      // "Gilberto\nmotofrete" — o nome é a 1ª linha, a 2ª é a categoria do veículo.
      entregadorAtual = valor(linha, 'Profissional - Veiculo', 'Profissional').split('\n')[0].trim();
    }

    const celula = valor(linha, 'Endereco', 'Endereço');
    const cabecalho = celula.split('\n')[0] || '';
    const numero = cabecalho.match(/^Ponto\s+(\d+)\s*:/i);
    if (!numero) continue;

    const observacao = (celula.match(/<b>([\s\S]*?)<\/b>/) || [, ''])[1].trim();
    // O que sobra depois do </b> na linha de finalização é quem recebeu.
    const depoisDaObs = celula.includes('</b>') ? celula.split('</b>').slice(1).join('</b>') : '';
    const recebidoPor = depoisDaObs
      .split('\n')[0]
      .replace(/^[\s-]+/, '')
      .replace(/Documento\s*:\s*/i, 'documento ')
      .trim();

    pontos.push({
      os: osAtual,
      ponto: Number(numero[1]),
      dataRota: dataRetornoParaISO(valor(linha, 'Data Chegada', 'Data Finalizou')),
      horaChegada: valor(linha, 'Hora Chegada').replace(/_/g, ':'),
      horaFinalizado: valor(linha, 'Hora Finalizou').replace(/_/g, ':'),
      itemIds: idsDoCampoNota(valor(linha, 'Numero Nota', 'Número Nota', 'Nº Nota')),
      // O nome da loja está na coluna "Telefone" do relatório, não numa coluna
      // de nome: é desalinhamento do sistema de origem, não erro de leitura
      // daqui. Serve só pra dar pra ler a linha na planilha — o casamento com o
      // sistema é sempre por Item ID.
      clienteNome: valor(linha, 'Telefone'),
      endereco: cabecalho.replace(/^Ponto\s+\d+\s*:\s*/i, '').trim(),
      statusTransportadora: valor(linha, 'Motivo'),
      ocorrencia: valor(linha, 'Ocorrências', 'Ocorrencias'),
      observacao,
      recebidoPor,
      entregador: entregadorAtual,
    });
  }

  return pontos;
}

/**
 * Observação que só repete o status não acrescenta nada e ocuparia metade da
 * linha — numa rota real isso acontece em 4 dos 18 insucessos ("Local fechado"
 * com observação "Fechado"). Só corta quando a observação está CONTIDA no
 * status: "Local fechado, vizinho disse que abre às 13h" contém o status mas
 * acrescenta o essencial, e tem que aparecer.
 */
export function observacaoRepeteStatus(observacao: string, status: string): boolean {
  return normalizarChave(status).includes(normalizarChave(observacao));
}
