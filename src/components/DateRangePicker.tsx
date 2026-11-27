import { CalendarRange, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { DayPicker, type DateRange } from 'react-day-picker';
import { ptBR } from 'react-day-picker/locale';
import { formatarData as paraLongo } from '../utils/datas';

function paraISO(d?: Date): string | undefined {
  return d ? d.toISOString().slice(0, 10) : undefined;
}

function inicioDoDia(d: Date): Date {
  const c = new Date(d);
  c.setHours(0, 0, 0, 0);
  return c;
}

const ATALHOS: { rotulo: string; calcular: () => DateRange }[] = [
  // "to" é o último dia do mês, não "hoje" — rota salva hoje pode ter data
  // de operação no futuro (ver mesAtual em DashboardCompartilhado.tsx),
  // então o atalho precisa cobrir o mês inteiro, não só até agora.
  { rotulo: 'Este mês', calcular: () => { const hoje = inicioDoDia(new Date()); return { from: new Date(hoje.getFullYear(), hoje.getMonth(), 1), to: new Date(hoje.getFullYear(), hoje.getMonth() + 1, 0) }; } },
  { rotulo: 'Hoje', calcular: () => { const hoje = inicioDoDia(new Date()); return { from: hoje, to: hoje }; } },
  { rotulo: 'Últimos 7 dias', calcular: () => { const fim = inicioDoDia(new Date()); const ini = new Date(fim); ini.setDate(ini.getDate() - 6); return { from: ini, to: fim }; } },
  { rotulo: 'Últimos 30 dias', calcular: () => { const fim = inicioDoDia(new Date()); const ini = new Date(fim); ini.setDate(ini.getDate() - 29); return { from: ini, to: fim }; } },
  { rotulo: 'Últimos 3 meses', calcular: () => { const fim = inicioDoDia(new Date()); const ini = new Date(fim); ini.setMonth(ini.getMonth() - 3); return { from: ini, to: fim }; } },
];

/** Campo único de período: abre um popover com calendário de intervalo + atalhos + Cancelar/Aplicar. */
export function DateRangePicker({ inicio, fim, onChange }: {
  inicio?: string; fim?: string; onChange: (inicio?: string, fim?: string) => void;
}) {
  const [aberto, setAberto] = useState(false);
  const [pendente, setPendente] = useState<DateRange | undefined>(undefined);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function aoClicarFora(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setAberto(false);
    }
    document.addEventListener('mousedown', aoClicarFora);
    return () => document.removeEventListener('mousedown', aoClicarFora);
  }, []);

  const rangeAplicado: DateRange | undefined = inicio
    ? { from: new Date(inicio + 'T00:00:00'), to: fim ? new Date(fim + 'T00:00:00') : undefined }
    : undefined;

  const abrir = () => {
    setPendente(rangeAplicado);
    setAberto(true);
  };

  const aplicar = () => {
    onChange(paraISO(pendente?.from), paraISO(pendente?.to));
    setAberto(false);
  };

  const limpar = (e: React.MouseEvent) => {
    e.stopPropagation();
    onChange(undefined, undefined);
    setAberto(false);
  };

  const rotulo = inicio ? `${paraLongo(inicio)}${fim && fim !== inicio ? ' - ' + paraLongo(fim) : ''}` : 'Selecionar período';

  return (
    <div className="relative" ref={ref}>
      <button onClick={aberto ? () => setAberto(false) : abrir} type="button"
        className={`flex items-center gap-2 h-9 pl-3 pr-2 rounded-lg border text-[12.5px] font-semibold ${aberto ? 'border-primary ring-2 ring-primary/25' : 'border-border'} bg-surface`}>
        <CalendarRange className="w-3.5 h-3.5 text-text-muted flex-shrink-0" />
        <span className={inicio ? 'text-text' : 'text-text-muted'}>{rotulo}</span>
        {inicio && (
          <span onClick={limpar} className="ml-1 p-0.5 rounded-full hover:bg-surface-alt text-text-faint" title="Limpar período">
            <X className="w-3.5 h-3.5" />
          </span>
        )}
      </button>

      {aberto && (
        <div className="absolute z-20 top-[calc(100%+6px)] left-0 rounded-2xl border border-border bg-surface shadow-lg overflow-hidden w-[300px]">
          <div className="flex flex-wrap gap-1.5 p-3 border-b border-border">
            {ATALHOS.map((a) => (
              <button key={a.rotulo} onClick={() => setPendente(a.calcular())}
                className="px-2.5 py-1 rounded-lg bg-surface-alt text-[11.5px] font-semibold text-text-muted hover:text-text">
                {a.rotulo}
              </button>
            ))}
          </div>

          <div className="p-3">
            <DayPicker
              mode="range"
              locale={ptBR}
              selected={pendente}
              defaultMonth={pendente?.from || new Date()}
              onSelect={setPendente}
              className="text-[12.5px]"
              style={{
                ['--rdp-accent-color' as any]: 'var(--primary)',
                ['--rdp-accent-background-color' as any]: 'var(--primary-tint)',
                ['--rdp-range_middle-color' as any]: 'var(--text)',
              }}
            />
          </div>

          <div className="flex items-center justify-end gap-2 p-3 border-t border-border">
            <button onClick={() => setAberto(false)} className="h-9 px-3.5 rounded-lg border border-border text-[12.5px] font-semibold">Cancelar</button>
            <button onClick={aplicar} disabled={!pendente?.from} className="h-9 px-3.5 rounded-lg bg-primary text-white text-[12.5px] font-bold disabled:opacity-50">Aplicar</button>
          </div>
        </div>
      )}
    </div>
  );
}
