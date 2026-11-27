import { CalendarDays, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { DayPicker } from 'react-day-picker';
import { ptBR } from 'react-day-picker/locale';
import { formatarData } from '../utils/datas';

/**
 * Campo de data única, sempre em dd/mm/aaaa.
 *
 * Existe pra substituir o <input type="date"> nativo: o formato que ele mostra
 * é decidido pelo IDIOMA DO NAVEGADOR, não pela página — o Chrome ignora o
 * lang="pt-BR" nesse campo. Num navegador em inglês a data da operação aparecia
 * como 09/13/2026, e dia/mês trocado em data de rota é erro de operação.
 * Mesma base do DateRangePicker do Dashboard (react-day-picker em ptBR).
 *
 * Valor entra e sai como ISO "aaaa-mm-dd", igual ao input nativo, então quem
 * usava o nativo não precisa mudar mais nada.
 */

/** Date local -> "aaaa-mm-dd" sem passar por UTC (toISOString vira o dia seguinte à noite). */
function paraISO(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function deISO(iso?: string): Date | undefined {
  return iso ? new Date(`${iso.slice(0, 10)}T00:00:00`) : undefined;
}

const LARGURA_POPOVER = 300;
const ALTURA_POPOVER = 340;

export function DatePicker({
  valor, onChange, max, opcional, placeholder = 'Selecionar data', className = 'w-full h-11 px-3 rounded-lg text-sm',
}: {
  valor?: string;
  onChange: (iso: string) => void;
  max?: string;
  /** Mostra o X pra limpar o campo. */
  opcional?: boolean;
  placeholder?: string;
  /** Tamanho do campo, pra casar com os inputs em volta. */
  className?: string;
}) {
  const [aberto, setAberto] = useState(false);
  const [posicao, setPosicao] = useState<{ top: number; left: number } | null>(null);
  const botaoRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  // Posição fixa calculada pela tela, não "absolute" no pai: dentro de modal
  // com rolagem (overflow) um popover absoluto fica cortado. E o popover vai
  // pro body num portal (ver render) porque "fixed" sozinho não basta: basta
  // um ancestral com transform/translate — o drawer da Quarentena, que anima
  // deslizando — pra ele virar o bloco de contenção e o calendário abrir
  // deslocado pra fora da tela, em vez de colado no campo.
  const abrir = () => {
    const r = botaoRef.current?.getBoundingClientRect();
    if (!r) return;
    const left = Math.min(Math.max(8, r.left), window.innerWidth - LARGURA_POPOVER - 8);
    const cabeEmbaixo = window.innerHeight - r.bottom > ALTURA_POPOVER + 12;
    const top = cabeEmbaixo ? r.bottom + 6 : Math.max(8, r.top - ALTURA_POPOVER - 6);
    setPosicao({ top, left });
    setAberto(true);
  };

  useEffect(() => {
    if (!aberto) return;
    const aoClicarFora = (e: MouseEvent) => {
      const alvo = e.target as Node;
      if (!botaoRef.current?.contains(alvo) && !popoverRef.current?.contains(alvo)) setAberto(false);
    };
    // Com posição fixa, rolar a tela deixaria o calendário flutuando longe do campo.
    const fechar = () => setAberto(false);
    document.addEventListener('mousedown', aoClicarFora);
    window.addEventListener('resize', fechar);
    window.addEventListener('scroll', fechar, true);
    return () => {
      document.removeEventListener('mousedown', aoClicarFora);
      window.removeEventListener('resize', fechar);
      window.removeEventListener('scroll', fechar, true);
    };
  }, [aberto]);

  const selecionada = deISO(valor);
  const limite = deISO(max);

  return (
    <>
      <button ref={botaoRef} type="button" onClick={aberto ? () => setAberto(false) : abrir}
        className={`flex items-center gap-2 border bg-surface text-left ${aberto ? 'border-primary ring-2 ring-primary/25' : 'border-border'} ${className}`}>
        <CalendarDays className="w-4 h-4 text-text-muted flex-shrink-0" />
        <span className={`flex-1 ${valor ? 'text-text' : 'text-text-muted'}`}>{valor ? formatarData(valor) : placeholder}</span>
        {opcional && valor && (
          <span onClick={(e) => { e.stopPropagation(); onChange(''); setAberto(false); }}
            className="p-0.5 rounded-full hover:bg-surface-alt text-text-faint" title="Limpar data">
            <X className="w-3.5 h-3.5" />
          </span>
        )}
      </button>

      {aberto && posicao && createPortal((
        <div ref={popoverRef} style={{ position: 'fixed', top: posicao.top, left: posicao.left, width: LARGURA_POPOVER }}
          className="z-[60] rounded-2xl border border-border bg-surface shadow-lg p-3">
          <DayPicker
            mode="single"
            locale={ptBR}
            selected={selecionada}
            defaultMonth={selecionada || new Date()}
            disabled={limite ? { after: limite } : undefined}
            onSelect={(d) => { if (d) { onChange(paraISO(d)); setAberto(false); } }}
            className="text-[12.5px]"
            style={{
              ['--rdp-accent-color' as any]: 'var(--primary)',
              ['--rdp-accent-background-color' as any]: 'var(--primary-tint)',
            }}
          />
        </div>
      ), document.body)}
    </>
  );
}
