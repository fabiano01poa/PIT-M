/**
 * Fake mínimo de server/db.ts e server/estoqueExterno.ts pra testar
 * server/service.ts sem nenhuma chamada de rede real (ver
 * tests/genericos.service.test.ts). O projeto ainda não tinha um jeito
 * padrão de mockar módulo — isso usa `node:test`'s `mock.module`
 * (precisa da flag `--experimental-test-module-mocks` ao chamar
 * `tsx --test`, ver tests/genericos.service.test.ts) pra substituir os 2
 * módulos inteiros por uma "planilha" em memória.
 *
 * Mantém só o mínimo que server/service.ts de fato usa de cada módulo (ver
 * os 2 imports no topo de server/service.ts: de `./db` e de
 * `./estoqueExterno`) — reimplementando o comportamento ESSENCIAL de cada
 * função (append gera __linha nova, atualizarLinha funde o patch por cima
 * da linha existente, proximoId usa o mesmo cálculo de calcularProximoId em
 * cima do que já está "na planilha" em memória), sem nenhuma chamada de
 * rede.
 */
import { COLUNAS, PREFIXOS } from '../../server/schema';

export type LinhaFake = Record<string, any> & { __linha: number };

export function criarFakeDb() {
  const abas: Record<string, LinhaFake[]> = {};
  let proximaLinha = 5; // mesma convenção de PRIMEIRA_LINHA_DADOS do db.ts real

  const linhasDe = (aba: string) => (abas[aba] ??= []);

  async function lerAba(aba: string): Promise<LinhaFake[]> {
    return linhasDe(aba).map((l) => ({ ...l }));
  }

  /** Mesma assinatura de lerAbas em server/db.ts — aqui não há custo de API pra batchar, só lê cada uma. */
  async function lerAbas(abas: string[]): Promise<LinhaFake[][]> {
    return Promise.all(abas.map((aba) => lerAba(aba)));
  }

  /** Mesma assinatura de lerPorChaves em server/db.ts: só as linhas cuja coluna está em `valores`. */
  async function lerPorChaves(aba: string, coluna: string, valores: string[]): Promise<LinhaFake[]> {
    const quer = new Set(valores.map((v) => String(v ?? '').trim()).filter(Boolean));
    return (await lerAba(aba)).filter((l) => quer.has(String(l[coluna] ?? '').trim()));
  }

  async function anexar(aba: string, registros: Record<string, any>[]): Promise<number> {
    const cols = COLUNAS[aba];
    if (cols) {
      for (const r of registros) {
        const desconhecidas = Object.keys(r).filter((k) => !k.startsWith('__') && !cols.includes(k));
        if (desconhecidas.length) {
          throw new Error(`Campo(s) que não existem na aba "${aba}" (fakeDb): ${desconhecidas.join(', ')}.`);
        }
      }
    }
    const rows = linhasDe(aba);
    for (const r of registros) rows.push({ ...r, __linha: proximaLinha++ });
    return registros.length;
  }

  async function atualizarLinha(aba: string, numeroLinha: number, patch: Record<string, any>): Promise<void> {
    const rows = linhasDe(aba);
    const idx = rows.findIndex((r) => r.__linha === numeroLinha);
    if (idx === -1) throw new Error(`Linha ${numeroLinha} não encontrada em "${aba}" (fakeDb)`);
    rows[idx] = { ...rows[idx], ...patch };
  }

  async function atualizarVarias(
    aba: string, edicoes: { linha: number; patch: Record<string, any> }[],
  ): Promise<number> {
    for (const { linha, patch } of edicoes) await atualizarLinha(aba, linha, patch);
    return edicoes.length;
  }

  async function excluirLinha(aba: string, numeroLinha: number): Promise<void> {
    const rows = linhasDe(aba);
    const idx = rows.findIndex((r) => r.__linha === numeroLinha);
    if (idx !== -1) rows.splice(idx, 1);
  }

  async function limparDadosDaAba(aba: string): Promise<number> {
    const n = linhasDe(aba).length;
    abas[aba] = [];
    return n;
  }

  function indexarPor<T extends Record<string, any>>(lista: T[], chave: string): Map<string, T> {
    const m = new Map<string, T>();
    for (const l of lista) {
      const k = String(l[chave] ?? '').trim();
      if (k) m.set(k, l);
    }
    return m;
  }

  function agruparPor<T extends Record<string, any>>(lista: T[], chave: string): Map<string, T[]> {
    const m = new Map<string, T[]>();
    for (const l of lista) {
      const k = String(l[chave] ?? '').trim();
      if (!k) continue;
      const arr = m.get(k);
      if (arr) arr.push(l);
      else m.set(k, [l]);
    }
    return m;
  }

  // Mesmo algoritmo de calcularProximoId em server/db.ts (cópia proposital:
  // é pura e já tem teste próprio em tests/genericos.test.ts — aqui só
  // precisa se comportar igual pra proximoId abaixo refletir a planilha fake).
  function calcularProximoId(
    linhas: Record<string, any>[], meta: { coluna: string; prefixo: string; largura: number }, quantidade = 1,
  ): string[] {
    let maior = 0;
    let largura = meta.largura;
    for (const l of linhas) {
      const bruto = String(l[meta.coluna] || '');
      if (!bruto.startsWith(meta.prefixo)) continue;
      const sufixo = bruto.slice(meta.prefixo.length);
      const n = parseInt(sufixo, 10);
      if (!Number.isFinite(n)) continue;
      if (n >= maior) { maior = n; largura = sufixo.length; }
    }
    const out: string[] = [];
    for (let i = 1; i <= quantidade; i++) out.push(meta.prefixo + String(maior + i).padStart(largura, '0'));
    return out;
  }

  async function proximoId(aba: string, quantidade = 1): Promise<string[]> {
    const meta = PREFIXOS[aba];
    if (!meta) throw new Error(`Aba "${aba}" não tem prefixo de ID definido (fakeDb)`);
    const linhas = await lerAba(aba);
    return calcularProximoId(linhas, meta, quantidade);
  }

  async function proximoIdComPrefixo(
    aba: string, prefixo: string, largura: number, quantidade = 1,
  ): Promise<string[]> {
    const meta = PREFIXOS[aba];
    if (!meta) throw new Error(`Aba "${aba}" não tem prefixo de ID definido (fakeDb)`);
    return calcularProximoId(await lerAba(aba), { coluna: meta.coluna, prefixo, largura }, quantidade);
  }

  return {
    abas,
    /** Insere 1 linha já com __linha, pra teste montar o estado inicial da "planilha". */
    semearLinha(aba: string, registro: Record<string, any>): LinhaFake {
      const linha: LinhaFake = { ...registro, __linha: proximaLinha++ };
      linhasDe(aba).push(linha);
      return linha;
    },
    exports: {
      lerAba, lerAbas, lerPorChaves, anexar, atualizarLinha, atualizarVarias, excluirLinha, limparDadosDaAba,
      indexarPor, agruparPor, calcularProximoId, proximoId, proximoIdComPrefixo,
    },
  };
}

/**
 * Mesmo valor de PREFIXO_ERRO_ALINHAMENTO em server/estoqueExterno.ts —
 * precisa existir aqui porque server/service.ts importa esse nome de
 * `./estoqueExterno`, e esse módulo é inteiramente substituído pelo mock
 * (ver mock.module em tests/genericos.service.test.ts): sem esse named
 * export aqui, o import em service.ts quebraria antes de qualquer teste
 * rodar.
 */
export const PREFIXO_ERRO_ALINHAMENTO = 'ALINHAMENTO: ';

export function criarFakeEstoqueExterno() {
  const estado = {
    contador: 0,
    /** Setar antes de uma chamada pra forçar a PRÓXIMA anexarLinhaEstoque a falhar (reseta sozinho depois de usar). */
    falhaProximoAnexo: null as string | null,
    linhasExternas: [] as Record<string, any>[],
  };

  async function lerPlanilhaEstoque(): Promise<Record<string, any>[]> {
    return estado.linhasExternas;
  }

  function invalidarCacheEstoque(): void {}

  async function lerCabecalhoEstoque(): Promise<string[]> {
    return [];
  }

  async function proximoIdStockGenerico(_reservasLocaisPendentes: string[] = []): Promise<string> {
    estado.contador += 1;
    return `GENERICO${estado.contador}`;
  }

  async function anexarLinhaEstoque(valores: Record<string, any>): Promise<{ faixaExterna: string }> {
    if (estado.falhaProximoAnexo) {
      const msg = estado.falhaProximoAnexo;
      estado.falhaProximoAnexo = null;
      throw new Error(msg);
    }
    estado.linhasExternas.push({ ...valores });
    return { faixaExterna: 'Estoque!A10' };
  }

  function comFila<T>(fn: () => Promise<T>): Promise<T> {
    return fn();
  }

  return {
    estado,
    exports: {
      lerPlanilhaEstoque, invalidarCacheEstoque, lerCabecalhoEstoque, proximoIdStockGenerico, anexarLinhaEstoque, comFila,
      PREFIXO_ERRO_ALINHAMENTO,
    },
  };
}
