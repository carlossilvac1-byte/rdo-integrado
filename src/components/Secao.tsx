import { ChevronDown } from 'lucide-react';
import type { ReactNode } from 'react';

/** Bloco que abre e fecha, com número, resumo e situação. */
export function Secao({ id, numero, titulo, resumo, pronto, aberta, aoAlternar, children }: {
  id: string; numero: number; titulo: string; resumo: ReactNode; pronto: boolean; aberta: boolean; aoAlternar: () => void; children: ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-slate-200" data-testid={`secao-${id}`}>
      <h2>
        <button type="button" onClick={aoAlternar} aria-expanded={aberta} aria-controls={`secao-${id}`} className="flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left">
          <span aria-hidden className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-bold ${pronto ? 'bg-verde text-white' : 'bg-slate-200 text-slate-700'}`}>{numero}</span>
          <span className="min-w-0 flex-1">
            <span className="block font-semibold text-marinho">{titulo}</span>
            <span className="block truncate text-xs text-slate-500" data-testid={`resumo-${id}`}>{resumo}</span>
          </span>
          <ChevronDown className={`h-5 w-5 shrink-0 text-slate-400 transition-transform ${aberta ? 'rotate-180' : ''}`} aria-hidden />
        </button>
      </h2>
      {aberta && <div id={`secao-${id}`} className="space-y-4 border-t border-slate-100 px-4 py-4">{children}</div>}
    </section>
  );
}
