/**
 * Google Drive (Etiquetagem): o PIT-M roda hospedado fora da rede da loja
 * (Google AI Studio), então não tem como escrever direto na pasta local
 * "G:/Drives compartilhados/Etiquetas Compartilhado" do computador ligado
 * na impressora Brother. Em vez disso, sobe o CSV pro Google Drive, na
 * MESMA pasta compartilhada — o Google Drive para Desktop daquele
 * computador sincroniza e o `watcher.js` (que já existe lá, sem mudar nada)
 * detecta o arquivo novo e imprime, exatamente como fazia recebendo o CSV
 * exportado da planilha antiga.
 *
 * Reaproveita a mesma Service Account do Sheets (GOOGLE_CLIENT_EMAIL/
 * GOOGLE_PRIVATE_KEY, já compartilhados no .env) — só precisa de um escopo
 * novo (Drive) e de a pasta ter sido compartilhada com esse e-mail, do
 * mesmo jeito que a planilha já é.
 */
import { google } from 'googleapis';

function getPrivateKey(): string {
  let key = process.env.GOOGLE_PRIVATE_KEY || '';
  if ((key.startsWith('"') && key.endsWith('"')) || (key.startsWith("'") && key.endsWith("'"))) {
    key = key.slice(1, -1);
  }
  return key.replace(/\\n/g, '\n').replace(/\\\\n/g, '\n').trim();
}

const CLIENT_EMAIL = process.env.GOOGLE_CLIENT_EMAIL || '';
const PRIVATE_KEY = getPrivateKey();
const PASTA_ETIQUETAS_ID = process.env.DRIVE_PASTA_ETIQUETAS_ID || '';
// Pasta separada da de Etiquetagem: recebe anexos de NF/CSV do fluxo MECANILOG
// (ver registrarChegadaMecanilog em service.ts). Nome de arquivo arbitrário
// (anexo de terceiro) não pode arriscar colidir com os 2 nomes fixos que o
// watcher.js da impressora procura na pasta de Etiquetagem. Exportado pra
// service.ts poder passar pra enviarArquivoParaPasta sem ler process.env
// fora deste módulo (mesma convenção de PASTA_ETIQUETAS_ID ficar só aqui).
export const PASTA_MECANILOG_ID = process.env.DRIVE_PASTA_MECANILOG_ID || '';

let clienteDrive: any = null;

function drive() {
  if (clienteDrive) return clienteDrive;
  if (!CLIENT_EMAIL || !PRIVATE_KEY || !PRIVATE_KEY.includes('BEGIN PRIVATE KEY')) {
    throw new Error('Sem credenciais de Service Account válidas: defina GOOGLE_CLIENT_EMAIL e GOOGLE_PRIVATE_KEY no .env');
  }
  try {
    const auth = new google.auth.JWT({
      email: CLIENT_EMAIL, key: PRIVATE_KEY, scopes: ['https://www.googleapis.com/auth/drive'],
    });
    clienteDrive = google.drive({ version: 'v3', auth });
  } catch (err: any) {
    throw new Error(`Falha ao inicializar autenticação do Drive (chave privada inválida?): ${err?.message}`);
  }
  return clienteDrive;
}

/**
 * Sobe `conteudo` como `nomeArquivo` na pasta de Etiquetagem, tirando da
 * pasta (lixeira, não exclusão definitiva) qualquer arquivo com esse mesmo
 * nome que já esteja lá.
 *
 * Tira de circulação antes de criar (em vez de atualizar o conteúdo do
 * arquivo existente) de propósito: o `watcher.js` do lado da impressora só
 * reage ao evento "add" (arquivo novo) do chokidar — se a gente só
 * sobrescrevesse o conteúdo, o Google Drive para Desktop sincronizaria como
 * "change", e o watcher nunca disparava a impressão.
 *
 * Vai pra lixeira (`trashed: true`), não exclusão definitiva
 * (`files.delete`): excluir de vez pede um nível de permissão que a Service
 * Account pode não ter sobre um arquivo que ela não criou (ex: sobra do
 * fluxo antigo da planilha, ou de um teste manual) — mesmo com acesso de
 * Editor/Gerente de conteúdo na pasta, isso já gerou "File not found" aqui.
 * Mover pra lixeira só precisa de permissão de escrita, bem mais provável
 * de já estar liberada. Se mesmo assim falhar, não trava o envio: o que
 * importa é o arquivo NOVO existir pro watcher pegar — um arquivo velho
 * sobrando na pasta não quebra nada, só suja.
 */
export async function enviarCsvParaPastaEtiquetas(nomeArquivo: string, conteudo: string): Promise<void> {
  if (!PASTA_ETIQUETAS_ID) {
    throw new Error(
      'Defina DRIVE_PASTA_ETIQUETAS_ID no .env com o ID da pasta "Etiquetas Compartilhado" do Drive ' +
      '(compartilhada com o e-mail da Service Account, igual à planilha).',
    );
  }
  const api = drive();

  try {
    // supportsAllDrives: a pasta é uma Unidade/Drive compartilhado ("Drives
    // compartilhados" no caminho local), não uma pasta comum — sem essa flag
    // nas chamadas a Service Account nem acha o arquivo.
    const existentes = await api.files.list({
      q: `'${PASTA_ETIQUETAS_ID}' in parents and name = '${nomeArquivo.replace(/'/g, "\\'")}' and trashed = false`,
      fields: 'files(id)',
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    });
    for (const arquivo of existentes.data.files || []) {
      await api.files.update({ fileId: arquivo.id!, requestBody: { trashed: true }, supportsAllDrives: true });
    }
  } catch (err: any) {
    console.warn(`[etiquetas] não consegui limpar "${nomeArquivo}" antigo (seguindo mesmo assim): ${err?.message}`);
  }

  await api.files.create({
    requestBody: { name: nomeArquivo, parents: [PASTA_ETIQUETAS_ID] },
    media: { mimeType: 'text/csv', body: conteudo },
    supportsAllDrives: true,
  });
}

/**
 * Sobe `conteudoBase64` como `nomeArquivo` na pasta MECANILOG
 * (`DRIVE_PASTA_MECANILOG_ID`), SEM a lógica de "achar duplicata por nome e
 * mandar pra lixeira" que `enviarCsvParaPastaEtiquetas` tem — lá é
 * intencional porque o nome é sempre fixo (watcher.js procura por ele); aqui
 * o nome vem de um anexo de terceiro (NF, CSV de corrida) e pode colidir por
 * acaso, não de propósito. O chamador (ver registrarChegadaMecanilog em
 * service.ts) prefixa o nome com o ID da chegada antes de chamar, pra
 * eliminar a colisão sem precisar de limpeza aqui.
 */
export async function enviarArquivoParaPasta(
  pastaId: string, nomeArquivo: string, conteudoBase64: string, mimeType: string,
): Promise<{ id: string; link: string }> {
  if (!pastaId) {
    throw new Error(
      'Defina DRIVE_PASTA_MECANILOG_ID no .env com o ID da pasta de anexos do MECANILOG no Drive ' +
      '(compartilhada com o e-mail da Service Account, igual à planilha).',
    );
  }
  const api = drive();
  const resposta = await api.files.create({
    requestBody: { name: nomeArquivo, parents: [pastaId] },
    media: { mimeType, body: Buffer.from(conteudoBase64, 'base64') },
    fields: 'id, webViewLink',
    supportsAllDrives: true,
  });
  return { id: resposta.data.id!, link: resposta.data.webViewLink || '' };
}
