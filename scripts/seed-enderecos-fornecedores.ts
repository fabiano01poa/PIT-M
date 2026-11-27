/**
 * Carrega bairro/cidade/UF de fornecedores a partir de um CSV exportado à
 * mão (colunas: Razao Social, UF, Municipio, Bairro, Numero) — pra que a
 * Rota do dia > Fornecedor já venha com bairro/cidade/UF preenchidos em vez
 * de nascer em branco (ver importarEntradaRotaFornecedor em service.ts, que
 * cria o fornecedor na hora que o nome aparece num import e hoje deixa tudo
 * vazio quando o nome é novo).
 *
 * O CSV não tem rua/logradouro (só Bairro, não endereço completo) — por
 * decisão confirmada com o usuário, a rua (`endereco`) fica de propósito em
 * branco: quem for despachar um motorista pra lá ainda precisa completar a
 * rua de verdade, e o aviso "sem endereço" (TabRotaDoDia, baseado em
 * endereco+numero vazios) continua aparecendo até isso acontecer. Só
 * bairro/cidade/UF saem preenchidos.
 *
 * Nunca sobrescreve um fornecedor que já tem UF preenchida (endereço real ou
 * já seedado numa rodada anterior) — idempotente: rodar de novo não refaz
 * nada que já foi feito, só cobre fornecedor novo ou ainda em branco.
 *
 * Uso:
 *   npx tsx scripts/seed-enderecos-fornecedores.ts ["caminho\do.csv"]
 *   (acrescente --aplicar pra valer; sem isso só mostra o que mudaria)
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config();
import fs from 'node:fs';
import { anexar, atualizarLinha, lerAba, proximoId, type Linha } from '../server/db';
import { ABAS } from '../server/schema';

const argv = process.argv.slice(2);
const APLICAR = argv.includes('--aplicar');
const caminhoCsv = argv.find((a) => !a.startsWith('--'))
  || 'C:\\Users\\Luacs Pereira\\Downloads\\Controle Lucas - Página31.CSV';

if (!fs.existsSync(caminhoCsv)) {
  console.error(`Arquivo não encontrado: ${caminhoCsv}`);
  process.exit(1);
}

interface RegistroCsv { nome: string; uf: string; cidade: string; bairro: string }

const linhasCsv = fs.readFileSync(caminhoCsv, 'utf-8').split(/\r?\n/).slice(1); // pula cabeçalho

// Dedupe por nome: o CSV tem o mesmo fornecedor repetido várias vezes (cada
// rota em que apareceu), às vezes como linha completa, às vezes só o nome
// com o resto em branco. A versão completa sempre vence, não importa a ordem.
const porNome = new Map<string, RegistroCsv>();
for (const linha of linhasCsv) {
  if (!linha.trim()) continue;
  const [nome, uf, cidade, bairro] = linha.split(',').map((s) => s.trim());
  if (!nome) continue;
  const chave = nome.toUpperCase();
  const existente = porNome.get(chave);
  if (!existente || (!existente.uf && uf)) porNome.set(chave, { nome, uf, cidade, bairro });
}
console.log(`${porNome.size} fornecedor(es) distinto(s) no CSV.`);

const fornecedores = await lerAba(ABAS.FORNECEDORES, { semCache: true });
const fornecedoresPorNome = new Map(fornecedores.map((f) => [String(f.nome).trim().toUpperCase(), f]));

const paraAtualizar: { fornecedor: Linha; patch: Record<string, string> }[] = [];
const paraCriar: RegistroCsv[] = [];
let jaCompletos = 0;

for (const reg of porNome.values()) {
  const existente = fornecedoresPorNome.get(reg.nome.toUpperCase());
  if (existente) {
    if (existente.uf) { jaCompletos++; continue; }
    paraAtualizar.push({ fornecedor: existente, patch: { bairro: reg.bairro, cidade: reg.cidade, uf: reg.uf } });
  } else {
    paraCriar.push(reg);
  }
}

console.log(`${paraAtualizar.length} fornecedor(es) já cadastrado(s) sem UF vão ganhar bairro/cidade/UF.`);
console.log(`${paraCriar.length} fornecedor(es) novo(s) serão criados (bairro/cidade/UF preenchidos, rua em branco).`);
console.log(`${jaCompletos} fornecedor(es) já tinham UF preenchida — não tocados.`);

if (!APLICAR) {
  console.log('\n(dry-run — nada foi alterado. Rode com --aplicar pra valer.)');
  process.exit(0);
}

for (const { fornecedor, patch } of paraAtualizar) {
  await atualizarLinha(ABAS.FORNECEDORES, fornecedor.__linha, patch, fornecedor);
}

if (paraCriar.length) {
  const ids = await proximoId(ABAS.FORNECEDORES, paraCriar.length);
  const agora = new Date().toISOString();
  const novos = paraCriar.map((reg, i) => ({
    fornecedor_id: ids[i], nome: reg.nome, endereco: '', numero: '', bairro: reg.bairro,
    cidade: reg.cidade, uf: reg.uf, cep: '', ativo: 'SIM', criado_em: agora,
  }));
  await anexar(ABAS.FORNECEDORES, novos);
}

console.log('\nPronto.');
