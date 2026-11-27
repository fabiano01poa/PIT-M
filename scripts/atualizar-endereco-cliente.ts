/**
 * Corrige o endereço de 1 cliente já cadastrado — não existe tela de editar
 * cliente no Cadastros hoje, então esse tipo de correção (cliente mudou de
 * endereço, digitação errada no cadastro original) precisa ir direto na
 * planilha. Acha o cliente pelo nome (sem acento/caixa, igual o resto do
 * sistema já compara nome de cliente) e recusa se achar mais de 1 — nesse
 * caso é melhor resolver à mão do que arriscar atualizar o errado.
 *
 * Idempotente: rodar de novo com os mesmos valores não muda nada de
 * diferente (sobrescreve com o mesmo dado).
 *
 * Uso:
 *   npx tsx scripts/atualizar-endereco-cliente.ts "Nome do Cliente" \
 *     --endereco "Avenida Tal" --numero 890 --bairro "Bairro" --cidade "Cidade" --uf SP --cep 00000-000
 *   (acrescente --aplicar pra valer; sem isso só mostra o antes/depois)
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config();
import { atualizarLinha, lerAba } from '../server/db';
import { ABAS } from '../server/schema';

const semAcento = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

const argv = process.argv.slice(2);
const APLICAR = argv.includes('--aplicar');
const nomeAlvo = argv.find((a) => !a.startsWith('--'));
if (!nomeAlvo) {
  console.error('Informe o nome do cliente. Ex.: npx tsx scripts/atualizar-endereco-cliente.ts "Nome" --endereco "..." ...');
  process.exit(1);
}

function flag(nome: string): string | undefined {
  const i = argv.indexOf(`--${nome}`);
  return i >= 0 ? argv[i + 1] : undefined;
}

const patch: Record<string, string> = {};
for (const campo of ['endereco', 'numero', 'bairro', 'cidade', 'uf', 'cep']) {
  const v = flag(campo);
  if (v !== undefined) patch[campo] = campo === 'uf' ? v.toUpperCase() : v;
}
if (!Object.keys(patch).length) {
  console.error('Informe pelo menos um campo: --endereco --numero --bairro --cidade --uf --cep');
  process.exit(1);
}

const clientes = await lerAba(ABAS.CLIENTES, { semCache: true });
let achados = clientes.filter((c) => semAcento(String(c.nome)) === semAcento(nomeAlvo));

// Sem igualdade exata, tenta por "contém" (nome cadastrado às vezes tem
// sufixo tipo "Ltda", ou vem abreviado/diferente do que foi digitado aqui).
if (!achados.length) {
  const alvo = semAcento(nomeAlvo);
  achados = clientes.filter((c) => semAcento(String(c.nome)).includes(alvo) || alvo.includes(semAcento(String(c.nome))));
}

if (!achados.length) {
  console.error(`Nenhum cliente achado parecido com "${nomeAlvo}".`);
  process.exit(1);
}
if (achados.length > 1) {
  console.error(`${achados.length} clientes com esse nome — resolva à mão, não vou arriscar atualizar o errado:`);
  for (const c of achados) console.error(`   ${c.cliente_id} · linha ${c.__linha} · ${c.endereco}, ${c.numero} - ${c.bairro} - ${c.cidade}/${c.uf}`);
  process.exit(1);
}

const cliente = achados[0];
console.log(`Cliente: ${cliente.cliente_id} · ${cliente.nome} (linha ${cliente.__linha})\n`);
console.log('Antes:');
for (const campo of Object.keys(patch)) console.log(`   ${campo}: ${cliente[campo] || '(vazio)'}`);
console.log('Depois:');
for (const campo of Object.keys(patch)) console.log(`   ${campo}: ${patch[campo]}`);

if (!APLICAR) {
  console.log('\n(dry-run — nada foi alterado. Rode com --aplicar pra valer.)');
  process.exit(0);
}

await atualizarLinha(ABAS.CLIENTES, cliente.__linha, { ...patch, atualizado_em: new Date().toISOString() }, cliente);
console.log('\nPronto. Endereço atualizado.');
