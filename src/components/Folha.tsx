import { X } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

/** Painel de preenchimento: tela cheia no celular, janela larga no computador. Fecha sem perder nada (tudo já foi salvo). */
export function Folha({ titulo, aoFechar, children, rodape }: { titulo: string; aoFechar: () => void; children: ReactNode; rodape?: ReactNode }) {
  const { t } = useTranslation();
  const fechar = useRef(aoFechar);
  useEffect(() => { fechar.current = aoFechar; });
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') fechar.current(); };
    const antes = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', esc);
    return () => { document.body.style.overflow = antes; document.removeEventListener('keydown', esc); };
  }, []);
  return (
    <div className="!m-0 fixed inset-0 z-50 flex justify-center bg-slate-900/40 sm:items-center sm:p-6">
      <div role="dialog" aria-modal="true" aria-label={titulo} className="flex h-dvh w-full flex-col bg-white shadow-xl sm:h-auto sm:max-h-[92vh] sm:max-w-2xl sm:rounded-2xl">
        <header className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
          <h2 className="truncate text-lg font-semibold text-marinho">{titulo}</h2>
          <button type="button" onClick={aoFechar} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100" aria-label={t('app.fechar')}><X className="h-5 w-5" /></button>
        </header>
        <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4">{children}</div>
        {rodape && <footer className="flex gap-2 border-t border-slate-200 bg-white px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">{rodape}</footer>}
      </div>
    </div>
  );
}
