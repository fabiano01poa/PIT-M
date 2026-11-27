/**
 * Formatação de data pra tela, em pt-BR.
 *
 * O banco guarda tudo em ISO ("2026-08-23") porque é o formato que ordena
 * como texto e não tem ambiguidade dia/mês. Na tela nunca é isso que se mostra.
 *
 * O `+ 'T00:00:00'` não é enfeite: `new Date('2026-08-23')` é interpretado
 * como UTC, e num fuso negativo (o nosso) vira 22/08 às 21h — a data aparece
 * um dia atrás. Com a hora junto, o JS lê como horário local e o dia bate.
 *
 * Serve pra DATA ("2026-08-23"), não pra timestamp com hora. Timestamp gravado
 * por agora() está em UTC e precisa ser convertido pro fuso local antes de
 * virar dia (é o que TabQuarentena faz) — passar um por aqui mostraria o dia
 * de UTC, que à noite já é o dia seguinte.
 */

/** "2026-08-23" -> "23/08/2026". Vazio devolve vazio, nunca "Invalid Date". */
export function formatarData(iso: string | null | undefined): string {
  if (!iso) return '';
  const soData = String(iso).slice(0, 10);
  const d = new Date(`${soData}T00:00:00`);
  return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleDateString('pt-BR');
}

/** "2026-08-23" -> "23/08". Pra eixo de gráfico e card, onde o ano só ocupa espaço. */
export function formatarDataCurta(iso: string | null | undefined): string {
  if (!iso) return '';
  const soData = String(iso).slice(0, 10);
  const d = new Date(`${soData}T00:00:00`);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
}
