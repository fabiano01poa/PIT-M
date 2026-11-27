import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { COLUNAS } from '../server/schema';

// O projeto é ES module (__dirname não existe) e o caminho tem acento e
// espaço — fileURLToPath é o que decodifica isso direito.
const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Toda gravação no Sheets passa por montarLinha, que monta a linha buscando
 * `registro[nomeDaColuna]`. Chave que não bate com coluna nenhuma grava o
 * campo VAZIO. Aconteceu de verdade: um `primeiraObservacao` (camelCase) no
 * lugar de `primeira_observacao` fez toda quarentena nova nascer com a
 * observação em branco, e a tela ainda dizia "salvo com sucesso".
 *
 * Estes testes existem pra travar essa classe de erro: nome de coluna é
 * sempre snake_case, e as colunas que o código escreve têm que existir mesmo.
 */

test('toda coluna do schema é snake_case — camelCase não bate com o Sheets', () => {
  // entrada_rota e entrada_rota_fornecedor são áreas de colagem: o cabeçalho
  // é o da extração original ("Item ID", "Valor Solicitado"), não nosso.
  const abasDeColagem = ['entrada_rota', 'entrada_rota_fornecedor'];

  for (const [aba, colunas] of Object.entries(COLUNAS)) {
    if (abasDeColagem.includes(aba)) continue;
    for (const coluna of colunas) {
      assert.match(
        coluna,
        /^[a-z][a-z0-9_]*$/,
        `Coluna "${coluna}" da aba "${aba}" não é snake_case`,
      );
    }
  }
});

test('quarentena tem primeira_observacao (a coluna que a regressão quebrou)', () => {
  assert.ok(
    COLUNAS.quarentena.includes('primeira_observacao'),
    'a coluna primeira_observacao sumiu do schema',
  );
  assert.ok(
    !COLUNAS.quarentena.includes('primeiraObservacao'),
    'primeiraObservacao (camelCase) não é nome de coluna válido',
  );
});

test('nenhum campo gravado em anexar() está fora do schema da aba', () => {
  // Varre o código do servidor procurando `anexar(ABAS.X, [{ ... }])` e
  // confere cada chave literal do objeto contra as colunas daquela aba.
  const arquivos = ['server/service.ts', 'server/auth.ts'];
  const problemas: string[] = [];

  for (const arquivo of arquivos) {
    const codigo = fs.readFileSync(path.join(RAIZ, arquivo), 'utf-8');
    const regex = /anexar\(ABAS\.([A-Z_]+),\s*\[\{([\s\S]*?)\}\]\)/g;
    let m: RegExpExecArray | null;

    while ((m = regex.exec(codigo)) !== null) {
      const aba = m[1].toLowerCase();
      const colunas = COLUNAS[aba];
      if (!colunas) continue;

      // Pega só as chaves do nível de cima (`chave:`), ignorando o que estiver
      // dentro de template string ou chamada aninhada.
      const corpo = m[2];
      const chaves = [...corpo.matchAll(/(?:^|[,{]\s*)([a-zA-Z_][a-zA-Z0-9_]*)\s*:/g)]
        .map((k) => k[1]);

      for (const chave of chaves) {
        if (!colunas.includes(chave)) {
          problemas.push(`${arquivo}: aba "${aba}" não tem a coluna "${chave}"`);
        }
      }
    }
  }

  assert.deepEqual(problemas, [], `Campos fora do schema:\n${problemas.join('\n')}`);
});
