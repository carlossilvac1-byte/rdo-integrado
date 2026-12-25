/** Entradas do preenchimento em campo: alvos grandes, busca rápida e texto que salva sozinho. */
import { Search, X } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { casaBusca } from '@/lib/nucleo';

const base = 'block w-full rounded-lg border-0 bg-white px-3 py-2.5 text-base sm:text-sm text-slate-900 ring-1 ring-inset ring-slate-300 focus:ring-2 focus:ring-marinho disabled:bg-slate-50 disabled:text-slate-600';

export function Opcoes<T extends string>({ rotulo, valor, opcoes, aoMudar, disabled, obrigatorio }: {
  rotulo: string; valor: T | undefined; opcoes: { valor: T; texto: ReactNode }[]; aoMudar: (v: T | undefined) => void; disabled?: boolean; obrigatorio?: boolean;
}) {
  const id = useId();
  return (
    <div role="radiogroup" aria-labelledby={id}>
      <span id={id} className="mb-1.5 block text-sm font-medium text-slate-700">{rotulo}{obrigatorio && <span className="text-red-600" aria-hidden> *</span>}</span>
      <div className={opcoes.length === 4 ? 'grid grid-cols-2 gap-2 sm:grid-cols-4' : 'flex flex-wrap gap-2'}>
        {opcoes.map((o) => (
          <button key={o.valor} type="button" role="radio" aria-checked={valor === o.valor} disabled={disabled} onClick={() => aoMudar(valor === o.valor && !obrigatorio ? undefined : o.valor)}
            className={`min-h-11 flex-1 whitespace-nowrap rounded-lg px-3 text-sm font-medium ring-1 ring-inset disabled:opacity-70 ${valor === o.valor ? 'bg-marinho text-white ring-marinho' : 'bg-white text-slate-700 ring-slate-300'}`}>{o.texto}</button>
        ))}
      </div>
    </div>
  );
}

/** Texto que grava a cada tecla sem perder o cursor quando o valor volta do banco local. */
export function TextoAuto({ rotulo, valor, aoMudar, linhas, max = 3000, ajuda, ...p }: {
  rotulo: string; valor: string | undefined; aoMudar: (v: string) => void; linhas?: number; max?: number; ajuda?: string; placeholder?: string; disabled?: boolean; list?: string;
}) {
  const id = useId();
  const [rascunho, setRascunho] = useState<string | null>(null);
  const props = {
    id, className: base, maxLength: max, value: rascunho ?? valor ?? '', ...p,
    onChange: (e: { target: { value: string } }) => { setRascunho(e.target.value); aoMudar(e.target.value); },
    onBlur: () => setRascunho(null),
  };
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium text-slate-700">{rotulo}</label>
      {linhas ? <textarea rows={linhas} {...props} /> : <input type="text" {...props} />}
      {ajuda && <p className="text-xs text-slate-500">{ajuda}</p>}
    </div>
  );
}

export function NumeroAuto({ rotulo, valor, aoMudar, sufixo, obrigatorio, ...p }: {
  rotulo: string; valor: number | undefined; aoMudar: (v: number | undefined) => void; sufixo?: ReactNode; min?: number; max?: number; step?: number | 'any'; disabled?: boolean; obrigatorio?: boolean;
}) {
  const id = useId();
  const [rascunho, setRascunho] = useState<string | null>(null);
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium text-slate-700">{rotulo}{obrigatorio && <span className="text-red-600" aria-hidden> *</span>}</label>
      <div className="flex items-center gap-2">
        <input id={id} type="number" inputMode="decimal" step="any" min={0} className={base} {...p} value={rascunho ?? (valor ?? '')}
          onChange={(e) => { setRascunho(e.target.value); aoMudar(e.target.value === '' || Number.isNaN(Number(e.target.value)) ? undefined : Number(e.target.value)); }}
          onBlur={() => setRascunho(null)} />
        {sufixo}
      </div>
    </div>
  );
}

export interface ItemBusca { id: string; texto: string; grupo?: string; detalhe?: string }

/** Pesquisa e escolha numa lista longa (centenas de torres, dezenas de atividades). */
export function BuscaSelecao({ rotulo, itens, valor, aoEscolher, placeholder, livre, textoLivre, obrigatorio, disabled, vazio }: {
  rotulo: string; itens: ItemBusca[]; valor: string | undefined; aoEscolher: (id: string | undefined) => void; placeholder: string;
  livre?: (texto: string) => void; textoLivre?: string; obrigatorio?: boolean; disabled?: boolean; vazio?: string;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [busca, setBusca] = useState('');
  const [aberto, setAberto] = useState(false);
  const atual = itens.find((i) => i.id === valor);
  const mostrado = atual ? atual.texto : textoLivre;
  const achados = itens.filter((i) => casaBusca(`${i.texto} ${i.grupo ?? ''} ${i.detalhe ?? ''}`, busca));
  const lista = achados.slice(0, 80);

  if (mostrado && !aberto) {
    return (
      <div className="space-y-1.5">
        <span id={id} className="block text-sm font-medium text-slate-700">{rotulo}{obrigatorio && <span className="text-red-600" aria-hidden> *</span>}</span>
        <div className="flex items-stretch gap-2">
          <button type="button" aria-describedby={id} disabled={disabled} onClick={() => { setBusca(''); setAberto(true); }}
            className="min-h-11 min-w-0 flex-1 rounded-lg bg-marinho-50 px-3 py-2 text-left ring-1 ring-inset ring-marinho/20">
            <span className="block font-semibold text-marinho">{mostrado}</span>
            {atual?.grupo && <span className="block truncate text-xs text-slate-600">{atual.grupo}</span>}
          </button>
          {!disabled && <button type="button" aria-label={t('atv.limparEscolha', { campo: rotulo })} onClick={() => { aoEscolher(undefined); livre?.(''); setBusca(''); setAberto(true); }}
            className="flex w-11 items-center justify-center rounded-lg text-slate-500 ring-1 ring-inset ring-slate-300"><X className="h-4 w-4" /></button>}
        </div>
      </div>
    );
  }
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium text-slate-700">{rotulo}{obrigatorio && <span className="text-red-600" aria-hidden> *</span>}</label>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-3 h-5 w-5 text-slate-400" aria-hidden />
        <input id={id} type="text" role="combobox" aria-expanded={aberto} aria-controls={`${id}-lista`} autoComplete="off" disabled={disabled} className={`${base} pl-10`} placeholder={placeholder} value={busca}
          onFocus={() => setAberto(true)} onChange={(e) => { setBusca(e.target.value); setAberto(true); }}
          onKeyDown={(e) => { if (e.key === 'Enter' && lista[0]) { e.preventDefault(); aoEscolher(lista[0].id); setAberto(false); } }} />
      </div>
      {aberto && (
        <ul id={`${id}-lista`} role="listbox" aria-label={rotulo} className="max-h-64 overflow-y-auto rounded-lg ring-1 ring-slate-200">
          {lista.map((i, n) => (
            <li key={i.id} role="presentation">
              {i.grupo && i.grupo !== lista[n - 1]?.grupo && <div className="sticky top-0 bg-slate-100 px-3 py-1 text-[11px] font-bold uppercase tracking-wide text-slate-600">{i.grupo}</div>}
              <button type="button" role="option" aria-selected={i.id === valor} onClick={() => { aoEscolher(i.id); setAberto(false); }}
                className="flex min-h-11 w-full items-center justify-between gap-2 border-b border-slate-100 px-3 py-2 text-left text-sm hover:bg-marinho-50">
                <span>{i.texto}</span>{i.detalhe && <span className="shrink-0 text-xs text-slate-500">{i.detalhe}</span>}
              </button>
            </li>
          ))}
          {achados.length > lista.length && <li className="px-3 py-2 text-xs text-slate-500">{t('atv.maisResultados', { n: achados.length - lista.length })}</li>}
          {livre && busca.trim() && (
            <li role="presentation"><button type="button" role="option" aria-selected={false} onClick={() => { livre(busca.trim()); setAberto(false); }}
              className="min-h-11 w-full px-3 py-2 text-left text-sm font-medium text-marinho hover:bg-marinho-50">{t('atv.usarTexto', { texto: busca.trim() })}</button></li>
          )}
          {!lista.length && !(livre && busca.trim()) && <li className="px-3 py-3 text-sm text-slate-500">{vazio ?? t('atv.nadaEncontrado')}</li>}
        </ul>
      )}
    </div>
  );
}
