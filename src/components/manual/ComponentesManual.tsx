import type { ReactNode } from 'react';

/** Blocos de layout compartilhados pelo Manual do sistema e pelo Manual do usuário. */

export function Secao({ id, titulo, children, semNumero, semBorda }: {
  id: string; titulo: string; children: ReactNode; semNumero?: boolean; semBorda?: boolean;
}) {
  return (
    <section id={id} className={`py-6 ${semBorda ? '' : 'border-b border-border'} text-[13.5px] leading-relaxed text-text scroll-mt-4`}>
      <h2 className={`font-display font-bold mb-3 ${semNumero ? 'text-[15px]' : 'text-xl'}`}>{titulo}</h2>
      <div className="flex flex-col gap-3">{children}</div>
    </section>
  );
}

export function SubSecao({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <div>
      <h3 className="font-display text-[15px] font-bold mb-1.5">{titulo}</h3>
      <div className="text-text-muted flex flex-col gap-2">{children}</div>
    </div>
  );
}

export function Lista({ itens }: { itens: ReactNode[] }) {
  return (
    <ul className="list-disc pl-5 flex flex-col gap-1.5">
      {itens.map((it, i) => <li key={i}>{it}</li>)}
    </ul>
  );
}

export function FluxoBox({ passos }: { passos: ReactNode[] }) {
  return (
    <div className="flex flex-col gap-2">
      {passos.map((p, i) => (
        <div key={i} className="flex items-center gap-3 px-3.5 py-2.5 rounded-lg bg-surface-alt border border-border">
          <span className="w-6 h-6 rounded-full bg-primary text-white text-[11.5px] font-bold flex items-center justify-center flex-shrink-0">{i + 1}</span>
          <span className="text-[13px]">{p}</span>
        </div>
      ))}
    </div>
  );
}

export function PassoNumerado({ n, titulo, children }: { n: number; titulo: string; children: ReactNode }) {
  return (
    <div className="flex gap-3">
      <span className="w-6 h-6 rounded-full bg-primary-tint text-primary text-[12px] font-bold flex items-center justify-center flex-shrink-0 mt-0.5">{n}</span>
      <div className="flex-1">
        <div className="text-[13.5px] font-semibold mb-1">{titulo}</div>
        <div className="text-text-muted">{children}</div>
      </div>
    </div>
  );
}

export function Tabela({ cabecalho, linhas }: { cabecalho: string[]; linhas: ReactNode[][] }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <table className="w-full text-[12.5px]">
        <thead>
          <tr className="bg-surface-alt">
            {cabecalho.map((h) => (
              <th key={h} className="text-left px-3 py-2 font-bold uppercase text-[10.5px] tracking-wide text-text-faint">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {linhas.map((l, i) => (
            <tr key={i} className="border-t border-border">
              {l.map((c, j) => <td key={j} className="px-3 py-2 align-top">{c}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Aviso({ tipo = 'info', children }: { tipo?: 'info' | 'atencao' | 'perigo'; children: ReactNode }) {
  const estilo = tipo === 'perigo'
    ? 'bg-danger-tint text-danger'
    : tipo === 'atencao' ? 'bg-warning-tint text-warning' : 'bg-primary-tint text-primary';
  return <div className={`px-4 py-3 rounded-lg text-[13px] ${estilo}`}>{children}</div>;
}

export function Codigo({ children }: { children: ReactNode }) {
  return <code className="px-1 py-0.5 rounded bg-surface-alt text-[12px]">{children}</code>;
}

/** Bloco de código/comando em várias linhas. */
export function Bloco({ children }: { children: string }) {
  return (
    <pre className="px-3.5 py-3 rounded-lg bg-surface-alt border border-border text-[12px] overflow-x-auto whitespace-pre-wrap leading-snug">
      {children}
    </pre>
  );
}

export function Sumario({ itens }: { itens: { id: string; titulo: string }[] }) {
  return (
    <Secao id="sumario" titulo="Sumário" semNumero>
      <ol className="flex flex-col gap-1.5">
        {itens.map((s) => (
          <li key={s.id}>
            <a href={`#${s.id}`} className="text-[13.5px] text-primary hover:underline">{s.titulo}</a>
          </li>
        ))}
      </ol>
    </Secao>
  );
}
