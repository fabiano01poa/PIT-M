import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gerarCsvEtiquetas } from '../server/service';

test('gerarCsvEtiquetas — cabeçalho exato que o index.js do lado da impressora espera', () => {
  const csv = gerarCsvEtiquetas([{ codigo: 'ABC', marca: 'Bosch', descricao: 'Pastilha', qtd: 2 }]);
  const [cabecalho] = csv.split('\r\n');
  assert.equal(cabecalho, 'ID,CODIGO,MARCA,DESCRICAO ITEM,Qtd.');
});

test('gerarCsvEtiquetas — 1 linha por item, na ordem ID,CODIGO,MARCA,DESCRICAO ITEM,Qtd.', () => {
  const csv = gerarCsvEtiquetas([{ id: '123', codigo: 'ABC', marca: 'Bosch', descricao: 'Pastilha', qtd: 2 }]);
  const linhas = csv.split('\r\n').filter(Boolean);
  assert.equal(linhas[1], '123,ABC,Bosch,Pastilha,2');
});

test('gerarCsvEtiquetas — ID ausente vira campo vazio, não "undefined"', () => {
  const csv = gerarCsvEtiquetas([{ codigo: 'ABC', marca: 'Bosch', descricao: 'Pastilha', qtd: 1 }]);
  const linhas = csv.split('\r\n').filter(Boolean);
  assert.equal(linhas[1], ',ABC,Bosch,Pastilha,1');
});

test('gerarCsvEtiquetas — qtd 0/ausente cai pra 1, nunca imprime 0 etiqueta', () => {
  const csv = gerarCsvEtiquetas([{ codigo: 'ABC', marca: 'Bosch', descricao: 'Pastilha', qtd: 0 }]);
  const linhas = csv.split('\r\n').filter(Boolean);
  assert.equal(linhas[1], ',ABC,Bosch,Pastilha,1');
});

test('gerarCsvEtiquetas — campo com vírgula ou aspas vem escapado entre aspas', () => {
  const csv = gerarCsvEtiquetas([{ codigo: 'ABC', marca: 'Bosch', descricao: 'Pastilha, dianteira "premium"', qtd: 1 }]);
  const linhas = csv.split('\r\n').filter(Boolean);
  assert.equal(linhas[1], ',ABC,Bosch,"Pastilha, dianteira ""premium""",1');
});

test('gerarCsvEtiquetas — etiqueta com só 1 campo preenchido (ex: só o código) não é obrigada a ter os outros', () => {
  const csv = gerarCsvEtiquetas([{ codigo: 'ABC', marca: '', descricao: '', qtd: 1 }]);
  const linhas = csv.split('\r\n').filter(Boolean);
  assert.equal(linhas[1], ',ABC,,,1');
});

test('gerarCsvEtiquetas — vários itens, uma linha cada, terminando em \\r\\n', () => {
  const csv = gerarCsvEtiquetas([
    { codigo: 'A', marca: 'X', descricao: 'Item A', qtd: 1 },
    { codigo: 'B', marca: 'Y', descricao: 'Item B', qtd: 3 },
  ]);
  assert.equal(csv, 'ID,CODIGO,MARCA,DESCRICAO ITEM,Qtd.\r\n,A,X,Item A,1\r\n,B,Y,Item B,3\r\n');
});
