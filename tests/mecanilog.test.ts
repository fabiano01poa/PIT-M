import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  gerarCsvEtiquetas, gerarLinhasEtiquetaMecanilog, parsearIdsVolumes,
  serializarIdsVolumes, somarVolumesPorId, tokensQtdVolumes,
} from '../server/service';

test('serializarIdsVolumes/parsearIdsVolumes — round-trip com vários IDs', () => {
  const texto = serializarIdsVolumes([{ id: 'ID1', qtd: 2 }, { id: 'ID2', qtd: 1 }]);
  assert.equal(texto, 'ID1:2;ID2:1');
  assert.deepEqual(parsearIdsVolumes(texto), [{ id: 'ID1', qtd: 2 }, { id: 'ID2', qtd: 1 }]);
});

test('serializarIdsVolumes — lista vazia e ID sem qtd (cai pra 1)', () => {
  assert.equal(serializarIdsVolumes([]), '');
  assert.equal(serializarIdsVolumes([{ id: 'ID1', qtd: 0 }]), 'ID1:1');
});

test('parsearIdsVolumes — texto vazio/ausente não lança, devolve lista vazia', () => {
  assert.deepEqual(parsearIdsVolumes(''), []);
  assert.deepEqual(parsearIdsVolumes(undefined as unknown as string), []);
});

test('somarVolumesPorId — soma o MESMO ID em chegadas diferentes (chegada parcial)', () => {
  const chegadas = [{ idsVolumes: 'ID1:2' }, { idsVolumes: 'ID1:1;ID2:3' }];
  const somado = somarVolumesPorId(chegadas);
  assert.deepEqual(somado.sort((a, b) => a.id.localeCompare(b.id)), [{ id: 'ID1', qtd: 3 }, { id: 'ID2', qtd: 3 }]);
});

test('somarVolumesPorId — sem chegadas devolve lista vazia', () => {
  assert.deepEqual(somarVolumesPorId([]), []);
});

test('tokensQtdVolumes — "1/2 2/2" vira 2 tokens, "1/1" vira 1, vazio vira []', () => {
  assert.deepEqual(tokensQtdVolumes('1/2 2/2'), ['1/2', '2/2']);
  assert.deepEqual(tokensQtdVolumes('1/1'), ['1/1']);
  assert.deepEqual(tokensQtdVolumes(''), []);
  assert.deepEqual(tokensQtdVolumes(undefined), []);
});

test('gerarLinhasEtiquetaMecanilog — 1 linha por volume, marca fixa CROSSDOCKING', () => {
  const linhas = gerarLinhasEtiquetaMecanilog({ pedido: 'PED123', codigoLoggi: 'LOG9', qtdVolumesTexto: '1/2 2/2' });
  assert.deepEqual(linhas, [
    { id: 'PED123', codigo: 'LOG9', marca: 'CROSSDOCKING', descricao: '1/2', qtd: 1 },
    { id: 'PED123', codigo: 'LOG9', marca: 'CROSSDOCKING', descricao: '2/2', qtd: 1 },
  ]);
});

test('gerarLinhasEtiquetaMecanilog — sem volume nenhum lança erro (não imprime etiqueta vazia)', () => {
  assert.throws(() => gerarLinhasEtiquetaMecanilog({ pedido: 'PED123', codigoLoggi: 'LOG9', qtdVolumesTexto: '' }));
});

test('gerarLinhasEtiquetaMecanilog encadeado com gerarCsvEtiquetas — sai com o cabeçalho de sempre', () => {
  const linhas = gerarLinhasEtiquetaMecanilog({ pedido: 'PED1', codigoLoggi: 'LOGX', qtdVolumesTexto: '1/1' });
  const csv = gerarCsvEtiquetas(linhas);
  assert.equal(csv, 'ID,CODIGO,MARCA,DESCRICAO ITEM,Qtd.\r\nPED1,LOGX,CROSSDOCKING,1/1,1\r\n');
});
