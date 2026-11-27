import { Copy } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Api } from '../api';
import { gerarDescricaoEnvioFornecedor, gerarDescricaoLalamove, LIMITE_DESCRICAO_LALAMOVE } from '../utils/exporting';
import { DatePicker } from './DatePicker';

const OUTRO = 'Outro';
const TIPOS_LOGISTICA = ['Retirada no Cliente', 'Envio Para o Fornecedor', 'Envio para o Cliente', 'Coleta no Fornecedor', OUTRO];
const MODAIS = ['Lalago', 'LalaPro', 'Carro', 'Utilitario', 'Van', 'Caminhão'];

/** Autocomplete do destinatário busca cliente ou fornecedor dependendo do tipo — mesmo formato de resultado dos dois lados (ver buscarClientes/buscarFornecedores em service.ts), só o id muda de nome. */
interface SugestaoDestinatario { chave: string; nome: string; endereco: string; enderecoCru: string }

const hoje = () => new Date().toISOString().slice(0, 10);

/** Mesma lógica de server/regras.ts:dividirIds() — usado tanto pra contar ao vivo quanto pra buscar a peça de cada ID na prévia da descrição. */
function dividirIds(texto: string): string[] {
  return texto.split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean);
}

/**
 * Lançamento de uma corrida Lalamove com valor real — 2 modos:
 * - Avulsa (idsPreDefinidos ausente): errança fora do fluxo de import/itens,
 *   IDs digitados à mão.
 * - Agrupada (idsPreDefinidos presente): veio de "Selecionar pontos" — os
 *   IDs já são os itens escolhidos, não dá pra editar aqui; ao lançar, esses
 *   itens saem de pendente (não são mais pegos pelo "Salvar rota" normal).
 * - Lembrete (lembrete presente): "Acionar" de um card de Operação >
 *   Lembretes. É o mesmo lançamento avulso, só que já vem com destinatário e
 *   ID preenchidos, e quem grava é `lancar` — o servidor fecha o card e, se
 *   houver item, registra a tentativa.
 * praca/tipoRota vêm do contexto da tela onde foi aberta.
 */
export function ModalRotaAvulsaLalamove({ praca, tipoRota, idsPreDefinidos, lembrete, lancar: lancarCustom, onFechar, onLancado }: {
  praca: string; tipoRota: string; idsPreDefinidos?: string[];
  lembrete?: { destinatario: string; ids: string; idsFixos: boolean; endereco?: string };
  lancar?: (args: {
    dataAcionamento: string; tipoLogistica: string; descricaoOutro?: string; destinatario: string;
    modal: string; ids: string; codigoLogistica?: string; valorCorrida: number;
  }) => Promise<any>;
  onFechar: () => void; onLancado: (corridaId: string) => void;
}) {
  const [dataAcionamento, setDataAcionamento] = useState(hoje());
  const [tipoLogistica, setTipoLogistica] = useState(TIPOS_LOGISTICA[0]);
  const [descricaoOutro, setDescricaoOutro] = useState('');
  const [destinatario, setDestinatario] = useState(lembrete?.destinatario ?? '');
  const [endereco, setEndereco] = useState(lembrete?.endereco ?? '');
  const [sugestoesDestinatario, setSugestoesDestinatario] = useState<SugestaoDestinatario[]>([]);
  const [mostrarSugestoes, setMostrarSugestoes] = useState(false);
  const [modal, setModal] = useState(MODAIS[0]);
  const [ids, setIds] = useState(lembrete?.ids ?? '');
  const [codigoLogistica, setCodigoLogistica] = useState('');
  const [valorCorrida, setValorCorrida] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');
  const [pecasPorId, setPecasPorId] = useState<Record<string, string>>({});
  const [copiado, setCopiado] = useState(false);
  const debounceCliente = useRef<ReturnType<typeof setTimeout> | null>(null);

  // "Envio Para o Fornecedor"/"Coleta no Fornecedor" é endereço de fornecedor,
  // não de cliente — buscar em CLIENTES nesses 2 tipos nunca achava nada
  // (ex: "JAHU", "Cobra"), mesmo o fornecedor já estando cadastrado.
  const destinatarioEhFornecedor = tipoLogistica === 'Envio Para o Fornecedor' || tipoLogistica === 'Coleta no Fornecedor';

  // Busca o endereço pelo nome digitado no destinatário — mesmo autocomplete
  // do "Abrir lembrete avulso", só que aqui é informativo (não é gravado na
  // corrida): ajuda quem está lançando a saber pra onde mandar o motorista.
  const digitarDestinatario = (valor: string) => {
    setDestinatario(valor);
    setMostrarSugestoes(true);
    if (debounceCliente.current) clearTimeout(debounceCliente.current);
    const buscarFornecedor = destinatarioEhFornecedor;
    debounceCliente.current = setTimeout(async () => {
      try {
        const r: any = buscarFornecedor ? await Api.fornecedoresBuscar(valor) : await Api.clientesBuscar(valor);
        const sugestoes: SugestaoDestinatario[] = (r.data || []).map((d: any) => ({
          chave: d.fornecedorId || d.clienteId, nome: d.nome, endereco: d.endereco, enderecoCru: d.enderecoCru,
        }));
        setSugestoesDestinatario(sugestoes);
      } catch { /* autocomplete falhar não deve travar o form */ }
    }, 250);
  };

  const escolherDestinatario = (s: SugestaoDestinatario) => {
    setDestinatario(s.nome);
    setEndereco(s.enderecoCru || s.endereco);
    setMostrarSugestoes(false);
  };

  const agrupada = Boolean(idsPreDefinidos);
  // "Envio Para o Fornecedor" não lida com Item ID nenhum — é devolução de
  // peça pro fornecedor, identificada pelo número da nota fiscal. Deixar o
  // campo com cara de "ID" fazia gente digitar qualquer coisa ali (às vezes
  // nota, às vezes outra coisa), contaminando um campo que noutros tipos é
  // ID de item de verdade. Só vale pro lançamento manual (textarea livre) —
  // agrupada/lembrete sempre carregam Item ID real, de outro fluxo.
  const envioFornecedor = !agrupada && !lembrete?.idsFixos && tipoLogistica === 'Envio Para o Fornecedor';
  const idsArray = agrupada ? idsPreDefinidos! : dividirIds(ids);
  const quantidadeId = idsArray.length;
  const valor = Number(valorCorrida.replace(',', '.')) || 0;
  const valorPorId = quantidadeId > 0 ? valor / quantidadeId : 0;

  // Prévia da descrição pra colar na Lalamove — mesmo texto que "Selecionar
  // pontos" já gera pronto pra rota agrupada, agora também na avulsa. Busca a
  // peça de cada ID digitado (debounce pra não bater na API a cada tecla);
  // ID que não existir no sistema simplesmente não aparece com peça. Não
  // faz sentido nenhum pra "Envio Para o Fornecedor" (o campo é nota, não
  // ID) — nem busca peça nem monta descrição por ID nesse caso (ver
  // gerarDescricaoEnvioFornecedor abaixo, que não depende de peça/ID).
  useEffect(() => {
    if (agrupada || envioFornecedor || !idsArray.length) { setPecasPorId({}); return; }
    const timer = setTimeout(() => {
      Api.buscarPecasPorId(idsArray, tipoRota).then((r: any) => setPecasPorId(r.data || {})).catch(() => {});
    }, 400);
    return () => clearTimeout(timer);
  }, [ids, agrupada, envioFornecedor, tipoRota]);

  const descricao = agrupada ? ''
    : envioFornecedor ? gerarDescricaoEnvioFornecedor(destinatario)
    : !idsArray.length ? ''
    : gerarDescricaoLalamove(
      [{ clienteNome: destinatario.trim() || 'Destinatário', itemIds: idsArray, pecas: [...new Set(idsArray.map((id) => pecasPorId[id]).filter(Boolean))] }],
      (praca === 'MG' ? 'MG' : 'SP'),
    );
  const descricaoExcedeLimite = descricao.length > LIMITE_DESCRICAO_LALAMOVE;

  const copiarDescricao = async () => {
    try {
      await navigator.clipboard.writeText(descricao);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      setErro('Não foi possível copiar automaticamente — selecione o texto e copie manualmente.');
    }
  };

  const lancar = async () => {
    if (!agrupada && !destinatario.trim()) { setErro('Informe o destinatário.'); return; }
    if (tipoLogistica === OUTRO && !descricaoOutro.trim()) { setErro('Descreva o tipo de logística.'); return; }
    // "Outro" é a errança que não se encaixa nos outros tipos — às vezes não
    // tem Item ID nenhum envolvido (ex: taxa, corrida de suporte). Só os
    // outros tipos exigem pelo menos 1 ID/nota.
    if (!quantidadeId && tipoLogistica !== OUTRO) {
      setErro(envioFornecedor ? 'Informe ao menos 1 número de nota.' : 'Informe ao menos 1 ID.');
      return;
    }
    if (!(valor > 0)) { setErro('Informe o valor da corrida.'); return; }
    setEnviando(true);
    setErro('');
    try {
      const args = {
        dataAcionamento, tipoLogistica, descricaoOutro: tipoLogistica === OUTRO ? descricaoOutro.trim() : undefined,
        destinatario: destinatario.trim() || undefined, modal, codigoLogistica: codigoLogistica.trim() || undefined,
        valorCorrida: valor, praca, tipoRota,
      };
      const r: any = lancarCustom
        ? await lancarCustom({ ...args, destinatario: destinatario.trim(), ids })
        : agrupada
          ? await Api.gerarRascunhoRotaLalamove({ ...args, itemIds: idsPreDefinidos! })
          : await Api.lancarLalamoveAvulso({ ...args, destinatario: destinatario.trim(), ids });
      onLancado(r.corridaId);
    } catch (err: any) {
      setErro(err?.message || 'Erro ao lançar a corrida.');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-6">
      <div className="bg-surface rounded-2xl w-full max-w-lg border border-border p-6 max-h-[90vh] overflow-y-auto custom-scrollbar">
        <h2 className="font-display text-lg font-bold mb-1">
          {lembrete ? 'Acionar lembrete — Lalamove' : agrupada ? 'Gerar rota — Lalamove' : 'Rota avulsa — Lalamove'}
        </h2>
        <p className="text-[12.5px] text-text-muted mb-4">
          {lembrete
            ? 'Lança a corrida avulsa desse ponto com o valor real e move o lembrete pra "Acionados".'
            : agrupada
            ? 'Valor real dessa corrida (não é estimativa de tarifa) — gera o código da rota, mas só confirma de vez (item + Dashboard) quando você clicar em "Salvar rota".'
            : 'Errança fora do fluxo normal de import (retirada no cliente, envio/coleta no fornecedor). Não precisa baixar CSV pra 1 destino só.'}
        </p>

        <div className="grid grid-cols-2 gap-3 mb-4">
          <div>
            <label className="block text-sm font-semibold mb-1.5">Data do acionamento</label>
            <DatePicker valor={dataAcionamento} max={hoje()} onChange={setDataAcionamento} />
          </div>
          <div>
            <label className="block text-sm font-semibold mb-1.5">Modal</label>
            <select value={modal} onChange={(e) => setModal(e.target.value)}
              className="w-full h-11 px-3 rounded-lg border border-border bg-surface text-sm">
              {MODAIS.map((m) => <option key={m}>{m}</option>)}
            </select>
          </div>
        </div>

        <label className="block text-sm font-semibold mb-1.5">Tipo da logística</label>
        <select value={tipoLogistica} onChange={(e) => setTipoLogistica(e.target.value)}
          className="w-full h-11 px-3 mb-4 rounded-lg border border-border bg-surface text-sm">
          {TIPOS_LOGISTICA.map((t) => <option key={t}>{t}</option>)}
        </select>
        {tipoLogistica === OUTRO && (
          <input value={descricaoOutro} onChange={(e) => setDescricaoOutro(e.target.value)} placeholder="Descreva o tipo de logística"
            className="w-full h-11 px-3 mb-4 rounded-lg border border-border bg-surface text-sm" />
        )}

        <label className="block text-sm font-semibold mb-1.5">Destinatário{agrupada ? ' (opcional)' : ''}</label>
        {agrupada ? (
          <input value={destinatario} onChange={(e) => setDestinatario(e.target.value)}
            placeholder={`Padrão: "${quantidadeId} ponto(s) agrupado(s)"`}
            className="w-full h-11 px-3 mb-4 rounded-lg border border-border bg-surface text-sm" />
        ) : (
          <div className="relative mb-4">
            <input value={destinatario} onChange={(e) => digitarDestinatario(e.target.value)}
              onFocus={() => setMostrarSugestoes(true)} onBlur={() => setTimeout(() => setMostrarSugestoes(false), 150)}
              placeholder="Comece a digitar o nome cadastrado..."
              className="w-full h-11 px-3 rounded-lg border border-border bg-surface text-sm" />
            {mostrarSugestoes && sugestoesDestinatario.length > 0 && (
              <div className="absolute z-10 mt-1 w-full rounded-lg border border-border bg-surface shadow-lg max-h-48 overflow-y-auto">
                {sugestoesDestinatario.map((s) => (
                  <button key={s.chave + s.enderecoCru} type="button" onClick={() => escolherDestinatario(s)}
                    className="w-full text-left px-3 py-2 text-[13px] hover:bg-surface-alt">
                    <div className="font-semibold">{s.nome}</div>
                    <div className="text-[11.5px] text-text-muted truncate">{s.endereco || 'sem endereço cadastrado'}</div>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {!agrupada && (
          <>
            <label className="block text-sm font-semibold mb-1.5">Endereço</label>
            <input value={endereco} onChange={(e) => setEndereco(e.target.value)}
              placeholder="Preenche sozinho ao escolher um destinatário já cadastrado"
              className="w-full h-11 px-3 mb-4 rounded-lg border border-border bg-surface text-sm" />
          </>
        )}

        <label className="block text-sm font-semibold mb-1.5">
          {envioFornecedor ? 'Número(s) da nota' : 'ID(s)'}{tipoLogistica === OUTRO ? ' (opcional)' : ''}
        </label>
        {agrupada || lembrete?.idsFixos ? (
          <div className="w-full px-3 py-2 rounded-lg border border-dashed border-border bg-surface-alt text-[13px] text-text-muted">
            {agrupada ? idsPreDefinidos!.join(', ') : ids}
          </div>
        ) : (
          <textarea value={ids} onChange={(e) => setIds(e.target.value)} rows={3}
            placeholder={envioFornecedor ? 'Número da nota fiscal — 1 por linha ou separados por vírgula' : '1 por linha ou separados por vírgula'}
            className="w-full px-3 py-2 rounded-lg border border-border bg-surface text-sm resize-none" />
        )}
        <p className="text-[11.5px] text-text-muted mt-1 mb-4">
          {envioFornecedor ? 'Quantidade de nota(s)' : 'Quantidade de ID'}: <strong className="text-text">{quantidadeId}</strong>
        </p>

        <div className="grid grid-cols-2 gap-3 mb-4">
          <div>
            <label className="block text-sm font-semibold mb-1.5">Código da logística (opcional)</label>
            <input value={codigoLogistica} onChange={(e) => setCodigoLogistica(e.target.value)}
              placeholder="Código do pedido no Lalamove"
              className="w-full h-11 px-3 rounded-lg border border-border bg-surface text-sm" />
          </div>
          <div>
            <label className="block text-sm font-semibold mb-1.5">Valor da corrida (R$)</label>
            <input value={valorCorrida} onChange={(e) => setValorCorrida(e.target.value)} inputMode="decimal" placeholder="0,00"
              className="w-full h-11 px-3 rounded-lg border border-border bg-surface text-sm" />
          </div>
        </div>

        {quantidadeId > 0 && valor > 0 && (
          <p className="text-[12.5px] text-text-muted mb-4">
            {envioFornecedor ? 'Valor por nota' : 'Valor por ID'}: <strong className="text-text">R$ {valorPorId.toFixed(2)}</strong>
          </p>
        )}

        {!agrupada && descricao && (
          <div className="mb-4">
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-sm font-semibold">Descrição pra colar na Lalamove</label>
              <div className="flex items-center gap-3">
                <span className={`text-[11.5px] font-semibold ${descricaoExcedeLimite ? 'text-danger' : 'text-text-faint'}`}>
                  {descricao.length}/{LIMITE_DESCRICAO_LALAMOVE}
                </span>
                <button onClick={copiarDescricao} disabled={descricaoExcedeLimite}
                  className="flex items-center gap-1.5 text-[12px] font-semibold text-primary disabled:opacity-40 disabled:cursor-not-allowed">
                  <Copy className="w-3.5 h-3.5" /> {copiado ? 'Copiado!' : 'Copiar'}
                </button>
              </div>
            </div>
            <textarea readOnly value={descricao} rows={6}
              className={`w-full text-[12.5px] font-mono px-3 py-2.5 rounded-lg border bg-surface-alt resize-none ${
                descricaoExcedeLimite ? 'border-danger' : 'border-border'
              }`} />
            {descricaoExcedeLimite && (
              <p className="mt-1.5 text-[12px] font-semibold text-danger">
                Descrição passou de {LIMITE_DESCRICAO_LALAMOVE} caracteres — não vai caber no site da Lalamove.
              </p>
            )}
          </div>
        )}

        {erro && <div className="mb-4 px-3 py-2 rounded-lg bg-danger-tint text-danger text-sm">{erro}</div>}

        <div className="flex justify-end gap-2.5">
          <button onClick={onFechar} className="h-10 px-4 rounded-lg border border-border text-sm font-semibold">Cancelar</button>
          <button onClick={lancar} disabled={enviando} className="h-10 px-4 rounded-lg bg-primary text-white text-sm font-bold disabled:opacity-60">
            {enviando ? 'Lançando...' : lembrete ? 'Acionar' : agrupada ? 'Gerar rota' : 'Lançar corrida'}
          </button>
        </div>
      </div>
    </div>
  );
}
