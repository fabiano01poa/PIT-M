import {
  BellRing, Check, ChevronDown, ChevronLeft, ChevronRight, Inbox, Lock, PackageSearch, Undo2,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Api } from '../api';
import { Header } from './Header';
import { PainelLembretes } from './PainelLembretes';
import { PainelValidacaoEstoque } from './PainelValidacaoEstoque';
import {
  CardAuditoria, CardConfirmarImportPraca, CardImportarClienteCSV, CardImportarFornecedorCSV,
} from './TabImportar';
import { PainelLalamove, PainelRotaDoDia } from './TabRotaDoDia';

type Etapa = 1 | 2 | 3;
type Vista = 'ETAPAS' | 'LEMBRETES' | 'VALIDACAO';

/**
 * Importar + Rota do dia numa tela só, em 3 etapas — uma de cada vez, sem
 * rolar a página procurando o que fazer. A etapa certa é escolhida sozinha
 * ao abrir: se tem coisa esperando auditoria vai pra 2, se tem pendente pra
 * rotear vai pra 3, senão começa na 1.
 *
 * Praça e tipo valem pra tela inteira, escolhidos uma vez no topo — antes
 * eram 2 abas separadas com seus próprios botões, e dava pra importar SP e
 * ficar olhando a rota de MG sem perceber.
 */
export function TabOperacao() {
  const [praca, setPraca] = useState<'SP' | 'MG'>('SP');
  const [tipoRota, setTipoRota] = useState<'CLIENTE' | 'FORNECEDOR'>('CLIENTE');
  const [etapa, setEtapa] = useState<Etapa>(1);
  const [jaEscolheuEtapa, setJaEscolheuEtapa] = useState(false);

  // Provedor segue a praça por padrão (MG->Lalamove, SP->É Pra Já), mas dá pra
  // trocar manualmente (ex. lançar uma corrida Lalamove avulsa em SP) — clique
  // no badge do cabeçalho. Reseta ao trocar de praça/tipo, senão o override de
  // uma tela vaza pra outra.
  const provedorPadrao = praca === 'MG' ? 'LALAMOVE' : 'EPJ';
  const [provedorManual, setProvedorManual] = useState<'EPJ' | 'LALAMOVE' | null>(null);
  const provedor = provedorManual ?? provedorPadrao;
  const [trocandoProvedor, setTrocandoProvedor] = useState(false);
  useEffect(() => { setProvedorManual(null); setTrocandoProvedor(false); }, [praca, tipoRota]);
  // MG não tem operação de fornecedor — trocar pra MG com Fornecedor
  // selecionado (de uma sessão anterior em SP) sempre volta pra Cliente.
  useEffect(() => { if (praca === 'MG' && tipoRota === 'FORNECEDOR') setTipoRota('CLIENTE'); }, [praca, tipoRota]);
  // Só a escolha MANUAL de Lalamove troca de tela — o default automático de MG
  // continua usando as 3 etapas normais (import/auditoria de MG dependem disso).
  const modoLalamove = provedorManual === 'LALAMOVE';

  const [qtdAuditoria, setQtdAuditoria] = useState(0);
  const [qtdRota, setQtdRota] = useState(0);

  // Fecho da rota em dois tempos: primeiro os 3 passos se recolhem pro meio
  // (`juntando`), depois o aviso entra no lugar deles. Em um tempo só o aviso
  // apareceria por cima do stepper ainda esticado e não leria como conclusão.
  const [juntando, setJuntando] = useState(false);
  const [rotaSalva, setRotaSalva] = useState<{ paradas: number; itens: number } | null>(null);
  const timerFecho = useRef<number | null>(null);
  useEffect(() => () => { if (timerFecho.current) window.clearTimeout(timerFecho.current); }, []);

  const fecharRota = (resumo: { paradas: number; itens: number }) => {
    setJuntando(true);
    timerFecho.current = window.setTimeout(() => {
      setRotaSalva(resumo);
      setJuntando(false);
    }, 520);
  };

  // Trocar de praça, de tipo de rota ou de passo com o aviso na tela tira o
  // aviso: ele fala de uma rota que acabou de fechar, não do que está aberto.
  useEffect(() => { setRotaSalva(null); }, [praca, tipoRota]);
  const [qtdOutraPraca, setQtdOutraPraca] = useState(0);
  // Imports que chegaram na mesma extração mas são de outra praça e ainda não
  // foram confirmados (ver AGUARDANDO_IMPORT em server/schema.ts).
  const [esperandoImport, setEsperandoImport] = useState<Record<string, number>>({});
  // Lembretes e Validação de estoque ficam fora das 3 etapas: não são passos
  // do fluxo, são pontos que saíram dele. Por isso são vistas à parte, não
  // etapas 4 e 5 — e uma de cada vez, senão as duas se sobrepõem na tela.
  const [vista, setVista] = useState<Vista>('ETAPAS');
  const [qtdLembretes, setQtdLembretes] = useState(0);
  const [qtdValidacao, setQtdValidacao] = useState(0);
  const verEtapas = vista === 'ETAPAS';
  const abrirVista = (alvo: Vista) => setVista((v) => (v === alvo ? 'ETAPAS' : alvo));
  const [sinal, setSinal] = useState(0);
  const recarregar = () => setSinal((n) => n + 1);

  // Contadores dos badges das etapas — também é o que decide qual etapa abrir.
  // Conta a OUTRA praça junto: uma colagem quase sempre mistura SP e MG, e sem
  // isso dá pra importar 312 linhas, ver "286 aguardando" e achar que sumiram.
  const contar = useCallback(async () => {
    const outra = praca === 'SP' ? 'MG' : 'SP';
    try {
      const [aud, rot, audOutra, lem, val, esp]: any[] = await Promise.all([
        Api.auditoria(praca).catch(() => ({ count: 0 })),
        Api.rotaDoDia(praca, tipoRota).catch(() => ({ count: 0 })),
        Api.auditoria(outra).catch(() => ({ count: 0 })),
        Api.listarLembretesLalamove(praca).catch(() => ({ count: 0 })),
        Api.listarValidacoesEstoque(praca).catch(() => ({ count: 0 })),
        Api.aguardandoImport().catch(() => ({ porPraca: {} })),
      ]);
      setEsperandoImport(esp.porPraca || {});
      setQtdLembretes(lem.count ?? 0);
      setQtdValidacao(val.count ?? 0);
      const nAud = aud.count ?? (aud.data || []).length;
      const nRot = rot.count ?? (rot.data || []).length;
      setQtdAuditoria(nAud);
      setQtdRota(nRot);
      setQtdOutraPraca(audOutra.count ?? (audOutra.data || []).length);
      if (!jaEscolheuEtapa) {
        setEtapa(nAud > 0 ? 2 : nRot > 0 ? 3 : 1);
        setJaEscolheuEtapa(true);
      }
    } catch { /* silencioso: os painéis mostram o erro de verdade */ }
  }, [praca, tipoRota, jaEscolheuEtapa]);

  useEffect(() => { contar(); }, [contar, sinal]);

  // Etapa só abre quando existe o que fazer nela, e isso vem do estado real
  // (o que está aguardando auditoria, o que já foi aprovado pra rota), não de
  // uma flag de sessão: assim recarregar a página no meio do fluxo não tranca
  // ninguém pra fora, e pular etapa clicando no stepper deixa de ser possível.
  // A etapa em que você já está nunca aparece travada, senão a tela se tranca
  // debaixo do próprio pé (aprovar a auditoria zera qtdAuditoria na hora).
  const liberada2 = etapa === 2 || qtdAuditoria > 0 || qtdOutraPraca > 0;
  const liberada3 = etapa === 3 || qtdRota > 0;

  const outraPraca = praca === 'SP' ? 'MG' : 'SP';
  const esperandoAqui = esperandoImport[praca] || 0;
  const esperandoLa = esperandoImport[outraPraca] || 0;

  return (
    <div className="flex-1 flex flex-col h-screen overflow-hidden">
      <Header titulo="Operação" subtitulo={new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' })} />

      {/* Celular (< md): cabeçalho da Operação refeito pro polegar — SP/MG e tipo em
          seletores grandes, "ETAPA n DE 3" com o título da etapa, barra de progresso
          tocável e Lembretes/Validação como botões. O bloco de desktop logo abaixo
          continua igual (só de md pra cima). */}
      <div className="md:hidden px-4 pt-3 pb-3 border-b border-border bg-surface/40 flex-shrink-0">
        <div className="flex items-center gap-2">
          <div className="flex p-1 rounded-[14px] bg-surface-alt">
            {(['SP', 'MG'] as const).map((p) => (
              <button key={p} onClick={() => setPraca(p)} aria-pressed={praca === p}
                className={`h-11 min-w-[56px] rounded-[11px] text-[15px] font-bold ${praca === p ? 'bg-primary text-white' : 'text-text-muted'}`}>
                {p}
              </button>
            ))}
          </div>
          {praca === 'SP' && (
            <div className="flex flex-1 p-1 rounded-[14px] bg-surface-alt">
              {(['CLIENTE', 'FORNECEDOR'] as const).map((t) => (
                <button key={t} onClick={() => setTipoRota(t)} aria-pressed={tipoRota === t}
                  className={`flex-1 h-11 rounded-[11px] text-[14.5px] font-bold ${tipoRota === t ? 'bg-surface text-text shadow-sm' : 'text-text-muted'}`}>
                  {t === 'CLIENTE' ? 'Cliente' : 'Fornecedor'}
                </button>
              ))}
            </div>
          )}
        </div>

        {!modoLalamove && rotaSalva ? (
          <div className="mt-3">
            <AvisoRotaSalva paradas={rotaSalva.paradas} itens={rotaSalva.itens} aoFechar={() => setRotaSalva(null)} />
          </div>
        ) : (
          <div className="mt-4">
            <div className="flex items-baseline justify-between">
              <span className="text-[12.5px] font-bold text-primary tracking-wider">
                {modoLalamove ? 'LALAMOVE' : verEtapas ? `ETAPA ${etapa} DE 3` : 'FORA DAS ETAPAS'}
              </span>
              <button onClick={() => setTrocandoProvedor((v) => !v)} aria-expanded={trocandoProvedor}
                className="h-9 text-[13px] font-semibold text-text-muted">
                Provedor: {provedor === 'LALAMOVE' ? 'Lalamove' : 'É Pra Já'}
              </button>
            </div>
            {trocandoProvedor && (
              <div className="flex gap-2 mt-1 mb-2">
                {(['EPJ', 'LALAMOVE'] as const).map((p) => (
                  <button key={p} onClick={() => { setProvedorManual(p); setTrocandoProvedor(false); }}
                    className={`flex-1 h-11 rounded-xl text-[14px] font-bold border ${
                      provedor === p ? 'bg-primary text-white border-primary' : 'border-border bg-surface'}`}>
                    {p === 'EPJ' ? 'É Pra Já' : 'Lalamove'}
                  </button>
                ))}
              </div>
            )}
            <h2 className="font-display text-[24px] font-bold leading-tight">
              {vista === 'LEMBRETES' ? 'Lembretes' : vista === 'VALIDACAO' ? 'Validação estoque'
                : modoLalamove ? 'Rota Lalamove'
                  : etapa === 1 ? 'Carregar arquivos' : etapa === 2 ? 'Auditar itens' : 'Rotear e salvar'}
            </h2>
            {!modoLalamove && (
              <>
                <div className="flex gap-1.5 mt-2">
                  {([1, 2, 3] as const).map((n) => {
                    const liberada = n === 1 || (n === 2 ? liberada2 : liberada3);
                    const atual = verEtapas && etapa === n;
                    const feita = etapa > n;
                    return (
                      <button key={n} disabled={!liberada} aria-label={`Ir para a etapa ${n}`}
                        aria-current={atual ? 'step' : undefined}
                        onClick={() => { setVista('ETAPAS'); setEtapa(n); }}
                        className="flex-1 h-8 flex items-center disabled:opacity-50">
                        <span className={`block w-full h-1.5 rounded-full ${atual ? 'bg-primary' : feita ? 'bg-success' : 'bg-border'}`} />
                      </button>
                    );
                  })}
                </div>
                <div className="flex justify-between text-[12px] text-text-muted -mt-1">
                  <span className={etapa === 1 && verEtapas ? 'font-bold text-primary' : ''}>Importar</span>
                  <span className={etapa === 2 && verEtapas ? 'font-bold text-primary' : ''}>Auditar{qtdAuditoria + qtdOutraPraca > 0 ? ` · ${qtdAuditoria + qtdOutraPraca}` : ''}</span>
                  <span className={etapa === 3 && verEtapas ? 'font-bold text-primary' : ''}>Rotear{qtdRota > 0 ? ` · ${qtdRota}` : ''}</span>
                </div>
              </>
            )}
          </div>
        )}

        <div className="flex gap-2 mt-3">
          <button onClick={() => abrirVista('LEMBRETES')}
            className={`flex-1 h-12 px-3.5 rounded-[14px] border flex items-center justify-between text-[14.5px] font-semibold ${
              vista === 'LEMBRETES' ? 'border-primary bg-primary-tint text-primary' : 'border-border bg-surface'}`}>
            Lembretes
            {qtdLembretes > 0 && <span className="min-w-[26px] h-[26px] px-1.5 rounded-full bg-warning-tint text-warning-ink text-[13px] font-bold flex items-center justify-center">{qtdLembretes}</span>}
          </button>
          <button onClick={() => abrirVista('VALIDACAO')}
            className={`flex-1 h-12 px-3.5 rounded-[14px] border flex items-center justify-between text-[14.5px] font-semibold ${
              vista === 'VALIDACAO' ? 'border-primary bg-primary-tint text-primary' : 'border-border bg-surface'}`}>
            Validação
            {qtdValidacao > 0 && <span className="min-w-[26px] h-[26px] px-1.5 rounded-full bg-warning-tint text-warning-ink text-[13px] font-bold flex items-center justify-center">{qtdValidacao}</span>}
          </button>
        </div>
      </div>

      {/* Barra fixa: praça/tipo + as 3 etapas. Não rola junto com o conteúdo. */}
      <div className="hidden md:block px-8 pt-6 pb-5 border-b border-border bg-surface/40 flex-shrink-0">
        <div className="flex items-center gap-2 md:gap-3 mb-3 md:mb-5 md:flex-wrap overflow-x-auto md:overflow-visible pb-1 md:pb-0 custom-scrollbar">
          <div className="flex flex-shrink-0 p-1 rounded-[10px] bg-surface-alt border border-border">
            {(['SP', 'MG'] as const).map((p) => (
              <button key={p} onClick={() => setPraca(p)}
                className={`px-4 py-1.5 rounded-lg text-[13px] font-semibold transition-colors ${praca === p ? 'bg-primary text-white' : 'text-text-muted hover:text-text'}`}>
                {p}
              </button>
            ))}
          </div>
          {/* MG não tem operação de fornecedor — a opção nem aparece nessa praça. */}
          <div className="flex flex-shrink-0 p-1 rounded-[10px] bg-surface-alt border border-border">
            {(praca === 'MG' ? (['CLIENTE'] as const) : (['CLIENTE', 'FORNECEDOR'] as const)).map((t) => (
              <button key={t} onClick={() => setTipoRota(t)}
                className={`px-4 py-1.5 rounded-lg text-[13px] font-semibold transition-colors ${tipoRota === t ? 'bg-surface text-text shadow-sm' : 'text-text-muted hover:text-text'}`}>
                {t === 'CLIENTE' ? 'Cliente' : 'Fornecedor'}
              </button>
            ))}
          </div>
          <button onClick={() => abrirVista('LEMBRETES')}
            title="Pontos que saíram de rota e precisam ser acionados via Lalamove"
            className={`flex flex-shrink-0 whitespace-nowrap items-center gap-2 px-3.5 py-2 rounded-[10px] border text-[13px] font-semibold transition-colors ${
              vista === 'LEMBRETES' ? 'border-primary bg-primary-tint text-primary' : 'border-border bg-surface text-text-muted hover:text-text'
            }`}>
            <BellRing className="w-[15px] h-[15px]" /> Lembretes
            {qtdLembretes > 0 && (
              <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${vista === 'LEMBRETES' ? 'bg-primary text-white' : 'bg-warning-tint text-warning'}`}>
                {qtdLembretes}
              </span>
            )}
          </button>
          <button onClick={() => abrirVista('VALIDACAO')}
            title="Itens tirados da auditoria pra conferir no estoque físico"
            className={`flex flex-shrink-0 whitespace-nowrap items-center gap-2 px-3.5 py-2 rounded-[10px] border text-[13px] font-semibold transition-colors ${
              vista === 'VALIDACAO' ? 'border-primary bg-primary-tint text-primary' : 'border-border bg-surface text-text-muted hover:text-text'
            }`}>
            <PackageSearch className="w-[15px] h-[15px]" /> Validação estoque
            {qtdValidacao > 0 && (
              <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${vista === 'VALIDACAO' ? 'bg-primary text-white' : 'bg-warning-tint text-warning'}`}>
                {qtdValidacao}
              </span>
            )}
          </button>
          {trocandoProvedor ? (
            <div className="flex items-center gap-1.5 px-2 py-1.5 rounded-[10px] border border-primary bg-primary-tint/30 ml-auto flex-shrink-0 whitespace-nowrap">
              <span className="text-[12px] font-semibold text-text-muted mr-1">Provedor:</span>
              {(['EPJ', 'LALAMOVE'] as const).map((p) => (
                <button key={p} onClick={() => { setProvedorManual(p); setTrocandoProvedor(false); }}
                  className={`px-2.5 py-1 rounded-lg text-[12.5px] font-semibold ${
                    provedor === p ? 'bg-primary text-white' : 'border border-border bg-surface'
                  }`}>
                  {p === 'EPJ' ? 'É Pra Já' : 'Lalamove'}
                </button>
              ))}
            </div>
          ) : (
            <button onClick={() => setTrocandoProvedor(true)} title="Clique para trocar de provedor"
              className="flex flex-shrink-0 whitespace-nowrap items-center gap-2 px-3.5 py-2 rounded-[10px] border border-border bg-surface ml-auto shadow-sm hover:border-primary hover:bg-primary-tint/30 transition-colors">
              <span className="w-2 h-2 rounded-full bg-primary" />
              <span className="text-[13px] font-semibold text-text-muted">
                Provedor: {provedor === 'LALAMOVE' ? 'Lalamove' : 'É Pra Já'}
              </span>
              <ChevronDown className="w-3.5 h-3.5 text-text-faint" />
            </button>
          )}
        </div>

        {/* Stepper: um trilho só, com os passos ligados pela linha. Lista
            ordenada porque é exatamente isso, uma sequência de passos, e assim
            leitor de tela anuncia "1 de 3" sem precisar de nada extra. */}
        {!modoLalamove && rotaSalva && (
          <AvisoRotaSalva paradas={rotaSalva.paradas} itens={rotaSalva.itens}
            aoFechar={() => setRotaSalva(null)} />
        )}

        {!modoLalamove && !rotaSalva && (
          <ol className="flex items-center justify-center px-1 pb-3 border-b border-hairline">
            <BotaoEtapa numero={1} titulo="Importar" descricao="Ler a extração colada na planilha"
              ativa={verEtapas && etapa === 1} concluida={etapa > 1} liberada recolhendo={juntando}
              onClick={() => { setVista('ETAPAS'); setEtapa(1); }} />
            <LinhaEtapa percorrida={etapa > 1} recolhendo={juntando} />
            <BotaoEtapa numero={2} titulo="Auditar" descricao="Revisar item por item antes de rotear"
              badge={qtdAuditoria + qtdOutraPraca} ativa={verEtapas && etapa === 2} concluida={etapa > 2}
              liberada={liberada2} recolhendo={juntando}
              motivoTravada="Importe uma extração primeiro: não há nada aguardando auditoria."
              onClick={() => { setVista('ETAPAS'); setEtapa(2); }} />
            <LinhaEtapa percorrida={etapa > 2} recolhendo={juntando} />
            <BotaoEtapa numero={3} titulo="Rotear e salvar" descricao="Agrupar, baixar e fechar a rota"
              badge={qtdRota} ativa={verEtapas && etapa === 3} concluida={juntando}
              liberada={liberada3} recolhendo={juntando}
              motivoTravada="Aprove a auditoria primeiro: nenhum item foi liberado pra rota ainda."
              onClick={() => { setVista('ETAPAS'); setEtapa(3); }} />
          </ol>
        )}
      </div>

      {/* Fica fora das etapas de propósito: import parado em outra praça é um
          recado que vale em qualquer passo, inclusive enquanto se roteiriza
          aqui. Clicar troca de praça, que é a única coisa a fazer com ele. */}
      {!modoLalamove && esperandoLa > 0 && (
        <button onClick={() => { setPraca(outraPraca); setVista('ETAPAS'); setEtapa(1); }}
          className="mx-4 md:mx-8 mt-4 px-4 py-3.5 md:py-3 rounded-xl md:rounded-lg bg-warning-tint text-warning-ink text-[14px] md:text-[13px] font-semibold text-left hover:opacity-90 flex items-center gap-2">
          <Inbox className="w-4 h-4 flex-shrink-0" />
          Import de {outraPraca} disponível: {esperandoLa} item(ns) esperando confirmação.
          Clique pra trocar de praça e liberar.
        </button>
      )}

      <div className="flex-1 overflow-auto p-8 custom-scrollbar">
        {vista === 'LEMBRETES' && (
          <PainelLembretes praca={praca} tipoRota={tipoRota} sinalRecarregar={sinal} aoMudar={recarregar} />
        )}

        {vista === 'VALIDACAO' && (
          <PainelValidacaoEstoque praca={praca} sinalRecarregar={sinal} aoMudar={recarregar} />
        )}

        {verEtapas && modoLalamove && (
          <PainelLalamove praca={praca} tipoRota={tipoRota} sinalRecarregar={sinal} aoMudar={recarregar} />
        )}

        {verEtapas && !modoLalamove && etapa === 1 && (
          <EtapaImportar praca={praca} tipoRota={tipoRota} aoImportar={recarregar}
            irParaAuditoria={() => setEtapa(2)} esperandoAqui={esperandoAqui} />
        )}

        {/* Mais largo que as outras etapas de propósito: a auditoria virou
            tabela e as 7 colunas não cabem em max-w-5xl sem rolar de lado. */}
        {verEtapas && !modoLalamove && etapa === 2 && (
          <div className="max-w-7xl">
            {qtdOutraPraca > 0 && (
              <button onClick={() => setPraca(praca === 'SP' ? 'MG' : 'SP')}
                className="w-full mb-4 px-4 py-3 rounded-lg bg-warning-tint text-warning text-[13px] font-semibold text-left hover:opacity-90">
                Tem mais {qtdOutraPraca} item(ns) aguardando auditoria em {praca === 'SP' ? 'MG' : 'SP'} —
                clique aqui pra trocar de praça e revisar.
              </button>
            )}
            <CardAuditoria key={`${praca}-${sinal}`} praca={praca}
              onAprovado={() => { recarregar(); setEtapa(3); }}
              aoTransferir={recarregar} />
            <div className="mt-5">
              <CancelarImport praca={praca} tipoRota={tipoRota} aoCancelar={recarregar} />
            </div>
            <NavegacaoEtapa voltar={() => setEtapa(1)} rotuloVoltar="Voltar pro import" />
          </div>
        )}

        {verEtapas && !modoLalamove && etapa === 3 && (
          <div>
            <PainelRotaDoDia praca={praca} tipoRota={tipoRota} provedor={provedor} sinalRecarregar={sinal}
              aoMudar={recarregar} aoSalvarRota={fecharRota} />
            <NavegacaoEtapa voltar={() => setEtapa(2)} rotuloVoltar="Voltar pra auditoria" />
          </div>
        )}
      </div>
    </div>
  );
}

/** Etapa 1: os 2 cards de import + desfazer import. */
function EtapaImportar({ praca, tipoRota, aoImportar, irParaAuditoria, esperandoAqui }: {
  praca: 'SP' | 'MG'; tipoRota: 'CLIENTE' | 'FORNECEDOR'; aoImportar: () => void;
  irParaAuditoria: () => void; esperandoAqui: number;
}) {
  return (
    <div className="max-w-7xl">
      {/* Vem antes do card de importar de propósito: se já existe lote desta
          praça esperando, confirmar ele é o que a pessoa veio fazer, não
          importar um arquivo novo por cima. */}
      {tipoRota === 'CLIENTE' && esperandoAqui > 0 && (
        <div className="max-w-md mb-5">
          <CardConfirmarImportPraca praca={praca} quantidade={esperandoAqui}
            aposConfirmar={() => { aoImportar(); irParaAuditoria(); }} />
        </div>
      )}
      {/* Só a opção da praça/tipo escolhido no topo — Cliente e Fornecedor não
          se misturam na mesma tela, então mostrar as 2 sempre só confundia. */}
      {tipoRota === 'CLIENTE' && (
        <CardImportarClienteCSV praca={praca} aposImportar={() => { aoImportar(); irParaAuditoria(); }} />
      )}
      {tipoRota === 'FORNECEDOR' && (
        <div className="max-w-md"><CardImportarFornecedorCSV aposImportar={aoImportar} /></div>
      )}

      <div className="mt-6">
        <CancelarImport praca={praca} tipoRota={tipoRota} aoCancelar={aoImportar} />
      </div>
    </div>
  );
}

/**
 * Desfaz o import: cancela o que está aguardando auditoria E esvazia a aba
 * de colagem. Separado do "descartar pendentes" da etapa 3, que é sobre item
 * já aprovado — aqui é sobre desfazer a entrada antes de auditar.
 */
function CancelarImport({ praca, tipoRota, aoCancelar }: {
  praca: 'SP' | 'MG'; tipoRota: 'CLIENTE' | 'FORNECEDOR'; aoCancelar: () => void;
}) {
  const [confirmando, setConfirmando] = useState(false);
  const [rodando, setRodando] = useState(false);
  const [aviso, setAviso] = useState('');
  const [erro, setErro] = useState('');

  const aba = tipoRota === 'FORNECEDOR' ? 'entrada_rota_fornecedor' : 'entrada_rota';

  const cancelar = async () => {
    setRodando(true);
    setErro('');
    try {
      const r: any = await Api.cancelarImport(praca, tipoRota);
      // O que sobrou esperando em outra praça precisa ser dito aqui: cancelar
      // SP não cancela MG, e sem esse aviso a pessoa acha que desfez tudo.
      const sobrou = Object.entries(r.sobrouEmOutraPraca || {})
        .map(([p, n]) => `${n} item(ns) de ${p}`).join(' e ');
      setAviso(`${r.itensCancelados} registro(s) cancelado(s) e ${r.linhasApagadas} linha(s) apagada(s) da aba "${r.aba}".`
        + (sobrou
          ? ` Atenção: ${sobrou} continua(m) aguardando confirmação de import — troque de praça pra confirmar ou cancelar lá também.`
          : ' Pode colar a extração nova.'));
      setConfirmando(false);
      aoCancelar();
    } catch (err: any) {
      setErro(err?.message || 'Erro ao cancelar o import.');
    } finally {
      setRodando(false);
    }
  };

  return (
    <>
      {aviso && <div className="mb-4 px-4 py-2.5 rounded-lg bg-success-tint text-success text-sm">{aviso}</div>}
      {erro && <div className="mb-4 px-4 py-2.5 rounded-lg bg-danger-tint text-danger text-sm">{erro}</div>}

      <div className="p-5 rounded-2xl border border-dashed border-border">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-surface-alt text-text-muted flex items-center justify-center flex-shrink-0">
            <Undo2 className="w-[18px] h-[18px]" />
          </div>
          <div className="flex-1">
            <h4 className="text-[14px] font-bold mb-0.5">Cancelar o import</h4>
            <p className="text-[12.5px] text-text-muted">
              Desfaz a última entrada: cancela tudo que está aguardando auditoria em {praca} e esvazia a aba <strong>{aba}</strong>,
              deixando pronto pra colar uma extração nova. Nada é apagado do banco — os itens viram CANCELADO,
              e se a mesma extração voltar depois eles são reimportados normalmente.
            </p>
          </div>
          <button onClick={() => setConfirmando(true)}
            className="flex-shrink-0 h-10 px-4 rounded-lg border border-border text-[13px] font-semibold text-danger hover:bg-danger-tint">
            Cancelar import
          </button>
        </div>
      </div>

      {confirmando && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-6">
          <div className="bg-surface rounded-2xl w-full max-w-md border border-border p-6">
            <h2 className="font-display text-lg font-bold mb-3">Cancelar o import de {praca}?</h2>
            <p className="text-sm text-text-muted mb-2">Duas coisas acontecem:</p>
            <ul className="text-sm text-text-muted mb-6 space-y-1.5 list-disc pl-5">
              <li>Tudo que está <strong className="text-text">aguardando auditoria</strong> em {praca} vira CANCELADO (não some do banco, e volta se a extração for reimportada).</li>
              <li>As linhas coladas na aba <strong className="text-text">{aba}</strong> são apagadas.</li>
            </ul>
            <p className="text-sm text-text-muted mb-6">
              O que já foi aprovado na auditoria ou já virou rota <strong className="text-text">não é afetado</strong>.
            </p>
            <div className="flex justify-end gap-2.5">
              <button onClick={() => setConfirmando(false)}
                className="h-10 px-4 rounded-lg border border-border text-sm font-semibold">Voltar</button>
              <button onClick={cancelar} disabled={rodando}
                className="h-10 px-4 rounded-lg bg-danger text-white text-sm font-bold disabled:opacity-60">
                {rodando ? 'Cancelando...' : 'Cancelar import'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/**
 * Um passo do stepper. Sem a caixa em volta de cada passo, quem carrega o
 * estado é o círculo: número no que ainda não chegou, azul cheio no atual com
 * um halo que respira, check verde no que já passou. O badge encosta no título
 * porque não existe mais borda direita pra onde ele ia antes.
 *
 * `liberada` é o que impede pular etapa: travada, o passo não é botão nenhum,
 * e o motivo aparece no title em vez de o clique simplesmente não fazer nada.
 */
function BotaoEtapa({
  numero, titulo, descricao, badge, ativa, concluida, liberada, recolhendo, motivoTravada, onClick,
}: {
  numero: number; titulo: string; descricao: string; badge?: number;
  ativa: boolean; concluida: boolean; liberada: boolean; recolhendo?: boolean;
  motivoTravada?: string; onClick: () => void;
}) {
  return (
    <li className="min-w-0">
      <button onClick={onClick} disabled={!liberada || recolhendo}
        aria-current={ativa ? 'step' : undefined}
        title={liberada ? undefined : motivoTravada}
        className={`w-full flex items-center py-1.5 rounded-xl text-left transition-[gap,padding,background-color,opacity] duration-500 motion-reduce:transition-none ${
          recolhendo ? 'gap-0 px-0.5 cursor-default' : 'gap-2.5 px-2.5'
        } ${liberada ? 'hover:bg-surface-alt cursor-pointer' : 'opacity-50 cursor-not-allowed'}`}>
        <span className={`w-7 h-7 rounded-full text-[12px] font-bold flex items-center justify-center flex-shrink-0 transition-colors duration-300 ${
          ativa ? 'bg-primary text-white etapa-halo'
            : concluida ? 'bg-success text-white'
              : 'bg-surface-alt text-text-muted border border-border'
        }`}>
          {concluida && !ativa
            ? <Check className="w-4 h-4 etapa-check" />
            : liberada || ativa ? numero : <Lock className="w-3 h-3" />}
        </span>
        <span className={`${ativa ? 'grid' : 'hidden sm:grid'} min-w-0 transition-[grid-template-columns,opacity] duration-500 ease-in motion-reduce:transition-none ${
          recolhendo ? 'grid-cols-[0fr] opacity-0' : 'grid-cols-[1fr] opacity-100'
        }`}>
        <span className="min-w-0 overflow-hidden">
          <span className="flex items-center gap-1.5">
            <span className={`text-[13.5px] font-bold truncate ${ativa ? 'text-primary' : 'text-text'}`}>
              {titulo}
            </span>
            {badge !== undefined && badge > 0 && (
              <span className={`flex-shrink-0 text-[11px] font-bold px-1.5 py-0.5 rounded-full leading-none ${
                ativa ? 'bg-primary text-white' : 'bg-warning-tint text-warning'
              }`}>
                {badge}
              </span>
            )}
          </span>
          {/* Some em tela estreita em vez de virar reticência: abaixo de ~1280
              as 3 descrições não cabem e cortam no meio da palavra
              ("Agrupar, baixar e fecha..."), que fica pior do que não ter. */}
          <span className="hidden xl:block text-[11.5px] text-text-muted truncate">{descricao}</span>
        </span>
        </span>
      </button>
    </li>
  );
}

/**
 * O trilho entre dois passos. A barra de dentro cresce da esquerda pra direita
 * quando o passo anterior conclui: é o único movimento do stepper que conta
 * alguma coisa, e é ele que faz parecer progresso em vez de três botões.
 */
function LinhaEtapa({ percorrida, recolhendo }: { percorrida: boolean; recolhendo?: boolean }) {
  return (
    <li aria-hidden="true"
      className={`relative h-[3px] flex-1 rounded-full bg-border overflow-hidden transition-[max-width,margin,opacity] duration-500 ease-in motion-reduce:transition-none ${
        recolhendo ? 'max-w-0 mx-0 opacity-0' : 'max-w-[999px] min-w-[14px] mx-2'
      }`}>
      <span className={`absolute inset-0 origin-left rounded-full bg-primary transition-transform duration-700 ease-out motion-reduce:transition-none ${
        percorrida ? 'scale-x-100' : 'scale-x-0'
      }`} />
      {/* Montado só no instante em que o trecho vira percorrido, então a luz
          corre uma vez por transição e não precisa de estado nenhum. */}
      {percorrida && <span className="absolute inset-y-0 left-0 w-1/3 etapa-brilho" />}
    </li>
  );
}

/**
 * O que os 3 passos viram depois que a rota fecha. Substitui o stepper em vez
 * de aparecer embaixo dele de propósito: o ciclo acabou, e deixar os passos na
 * tela convidaria a clicar num fluxo que não existe mais até o próximo import.
 */
function AvisoRotaSalva({ paradas, itens, aoFechar }: {
  paradas: number; itens: number; aoFechar: () => void;
}) {
  return (
    <div className="banner-rota-salva flex items-center gap-3.5 px-1 pb-3 border-b border-hairline">
      <span className="w-9 h-9 rounded-full bg-success text-white flex items-center justify-center flex-shrink-0">
        <Check className="w-5 h-5 etapa-check" />
      </span>
      <div className="min-w-0">
        <div className="text-[15px] font-bold text-success-ink">Rota salva com sucesso</div>
        <div className="text-[12.5px] text-text-muted">
          <b className="font-bold text-text">{paradas}</b> ponto(s)
          {itens > 0 && <> · <b className="font-bold text-text">{itens}</b> ID(s) no total</>}
        </div>
      </div>
      <span className="flex-1" />
      <button onClick={aoFechar}
        className="h-9 px-3.5 rounded-[10px] border border-hairline text-[12.5px] font-bold text-text hover:border-border">
        Voltar pros passos
      </button>
    </div>
  );
}

function NavegacaoEtapa({ voltar, rotuloVoltar, avancar, rotuloAvancar }: {
  voltar?: () => void; rotuloVoltar?: string; avancar?: () => void; rotuloAvancar?: string;
}) {
  return (
    <div className="flex items-center justify-between mt-6">
      {voltar ? (
        <button onClick={voltar} className="flex items-center gap-1.5 text-[13px] font-semibold text-text-muted hover:text-text">
          <ChevronLeft className="w-4 h-4" /> {rotuloVoltar}
        </button>
      ) : <span />}
      {avancar && (
        <button onClick={avancar} className="flex items-center gap-1.5 text-[13px] font-semibold text-primary">
          {rotuloAvancar} <ChevronRight className="w-4 h-4" />
        </button>
      )}
    </div>
  );
}
