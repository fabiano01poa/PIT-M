/**
 * "Visto" de um card de Quarentena: até qual atualizadoEm o navegador de quem
 * está usando já viu o card. Fica só no localStorage — cada pessoa marca como
 * visto no seu próprio aparelho, sem afetar ninguém mais (mesmo padrão de
 * CHAVE_LIDAS em Notificacoes.tsx, mas separado porque é um conceito
 * diferente: lida é "descartei esse aviso"; visto é "abri o card depois da
 * última atualização dele").
 *
 * Compartilhado entre TabQuarentena.tsx (o pontinho no card + a ordenação da
 * coluna Em tratativa) e Notificacoes.tsx (o sino avisando o outro perfil) —
 * as duas telas têm que concordar sobre o que já foi visto, senão o pontinho
 * some no card mas a notificação continua tocando, ou vice-versa.
 */
import { CardQuarentena } from '../types';

const CHAVE_VISTOS = 'pitm_quarentena_vistos';

/** id da quarentena -> atualizadoEm (ISO) visto pela última vez. */
export type MapaVistos = Record<string, string>;

export function carregarVistos(): MapaVistos {
  try {
    const bruto = JSON.parse(localStorage.getItem(CHAVE_VISTOS) || '{}');
    return bruto && typeof bruto === 'object' ? bruto : {};
  } catch { return {}; }
}

export function salvarVistos(vistos: MapaVistos) {
  try { localStorage.setItem(CHAVE_VISTOS, JSON.stringify(vistos)); }
  catch { /* localStorage indisponível não pode quebrar a tela */ }
}

// Comparação de string ISO 8601 já ordena cronologicamente igual a Date —
// sem precisar converter nada. Nunca visto = tem atualização nova.
export function temAtualizacaoNova(card: CardQuarentena, vistos: MapaVistos): boolean {
  const visto = vistos[card.quarentenaId];
  return !visto || visto < card.atualizadoEm;
}

/** Marca `card` como visto agora (no atualizadoEm dele) e já salva no localStorage. */
export function marcarVisto(vistos: MapaVistos, card: CardQuarentena): MapaVistos {
  if (vistos[card.quarentenaId] >= card.atualizadoEm) return vistos;
  const novo = { ...vistos, [card.quarentenaId]: card.atualizadoEm };
  salvarVistos(novo);
  return novo;
}

/**
 * Um card EM_TRATATIVA pertence a UM perfil só por vez (`donoPerfil`) —
 * "enviar" uma observação pro outro perfil transfere esse dono (ver
 * adicionarEventoQuarentena em server/service.ts). O backend devolve TODO
 * card sempre (pra busca achar um card mesmo depois de enviado — ver
 * TabQuarentena.tsx), então é aqui que se decide se um card está "na minha
 * fila": sem dono definido (card antigo, de antes dessa regra existir) ou
 * fora de EM_TRATATIVA (NOVO/TIME_OUT/FINALIZADO não têm o conceito) sempre
 * conta como meu. Compartilhado entre TabQuarentena.tsx (esconder card de
 * fora da minha fila, exceto quando a busca acha ele) e Notificacoes.tsx
 * (nunca notificar sobre card que nunca foi meu).
 */
// Reduz qualquer perfil a um dos 2 "lados" que dono_perfil assume de verdade
// (ver normalização em adicionarEventoQuarentena/aceitarCardQuarentena no
// server) — ESTOQUE se comporta como "lado admin" pra esse toggle CX↔ADMIN,
// já que card.donoPerfil nunca grava 'ESTOQUE' nele mesmo.
const ladoDe = (perfil: string) => (perfil === 'CX' ? 'CX' : 'ADMIN');

export function cardEhMeu(card: CardQuarentena, meuPerfil: string): boolean {
  if (card.status !== 'EM_TRATATIVA') return true;
  if (!card.donoPerfil) return true;
  return ladoDe(card.donoPerfil) === ladoDe(meuPerfil);
}
