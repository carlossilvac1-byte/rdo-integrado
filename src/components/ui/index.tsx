import { forwardRef, useEffect, useId, useRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { AlertCircle, CheckCircle2, Info, Loader2, X } from 'lucide-react';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

type Variante = 'primario' | 'secundario' | 'perigo' | 'fantasma';
const estilos: Record<Variante, string> = {
  primario: 'bg-marinho text-white hover:bg-marinho-600 disabled:bg-marinho/50',
  secundario: 'bg-white text-marinho ring-1 ring-inset ring-slate-300 hover:bg-slate-50',
  perigo: 'bg-red-600 text-white hover:bg-red-700 disabled:bg-red-300',
  fantasma: 'text-marinho hover:bg-marinho-50',
};

export const Botao = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { variante?: Variante; carregando?: boolean; icone?: ReactNode }>(
  ({ variante = 'primario', carregando, icone, className, children, disabled, ...p }, ref) => (
    <button
      ref={ref}
      disabled={disabled || carregando}
      className={cx('inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold transition disabled:cursor-not-allowed', estilos[variante], className)}
      {...p}
    >
      {carregando ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : icone}
      {children}
    </button>
  ),
);
Botao.displayName = 'Botao';

export function Cartao({ titulo, acao, children, className }: { titulo?: ReactNode; acao?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx('rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200 sm:p-5', className)}>
      {(titulo || acao) && (
        <header className="mb-3 flex items-center justify-between gap-2">
          {titulo && <h2 className="text-base font-semibold text-marinho">{titulo}</h2>}
          {acao}
        </header>
      )}
      {children}
    </section>
  );
}

function Rotulo({ id, rotulo, erro, ajuda, children }: { id: string; rotulo: string; erro?: string; ajuda?: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-sm font-medium text-slate-700">{rotulo}</label>
      {children}
      {ajuda && !erro && <p className="text-xs text-slate-500">{ajuda}</p>}
      {erro && <p role="alert" className="text-xs text-red-600">{erro}</p>}
    </div>
  );
}

const campoBase = 'block w-full rounded-lg border-0 px-3 py-2.5 text-base sm:text-sm text-slate-900 ring-1 ring-inset ring-slate-300 focus:ring-2 focus:ring-marinho';

export function Campo({ rotulo, erro, ajuda, ...p }: InputHTMLAttributes<HTMLInputElement> & { rotulo: string; erro?: string; ajuda?: string }) {
  const id = useId();
  return (
    <Rotulo id={id} rotulo={rotulo} erro={erro} ajuda={ajuda}>
      <input id={id} aria-invalid={Boolean(erro)} className={cx(campoBase, erro && 'ring-red-500')} {...p} />
    </Rotulo>
  );
}

export function AreaTexto({ rotulo, erro, ...p }: TextareaHTMLAttributes<HTMLTextAreaElement> & { rotulo: string; erro?: string }) {
  const id = useId();
  return (
    <Rotulo id={id} rotulo={rotulo} erro={erro}>
      <textarea id={id} rows={3} aria-invalid={Boolean(erro)} className={cx(campoBase, erro && 'ring-red-500')} {...p} />
    </Rotulo>
  );
}

export function Selecao({ rotulo, erro, children, ...p }: SelectHTMLAttributes<HTMLSelectElement> & { rotulo: string; erro?: string }) {
  const id = useId();
  return (
    <Rotulo id={id} rotulo={rotulo} erro={erro}>
      <select id={id} className={cx(campoBase, 'bg-white')} {...p}>{children}</select>
    </Rotulo>
  );
}

export function Aviso({ tipo = 'info', children }: { tipo?: 'info' | 'sucesso' | 'erro'; children: ReactNode }) {
  const cfg = {
    info: ['bg-marinho-50 text-marinho', Info],
    sucesso: ['bg-verde-50 text-green-800', CheckCircle2],
    erro: ['bg-red-50 text-red-800', AlertCircle],
  } as const;
  const [cor, Icone] = cfg[tipo];
  return (
    <div role={tipo === 'erro' ? 'alert' : 'status'} className={cx('flex gap-2 rounded-lg p-3 text-sm', cor)}>
      <Icone className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <div>{children}</div>
    </div>
  );
}

export function Selo({ children, cor = 'cinza' }: { children: ReactNode; cor?: 'cinza' | 'verde' | 'amarelo' | 'vermelho' | 'azul' }) {
  const cores = {
    cinza: 'bg-slate-100 text-slate-700',
    verde: 'bg-verde-50 text-green-800',
    amarelo: 'bg-amber-50 text-amber-800',
    vermelho: 'bg-red-50 text-red-700',
    azul: 'bg-marinho-50 text-marinho',
  };
  return <span className={cx('inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium', cores[cor])}>{children}</span>;
}

export function Carregando({ texto }: { texto: string }) {
  return (
    <div className="flex min-h-[40vh] items-center justify-center gap-2 text-slate-500" role="status">
      <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> {texto}
    </div>
  );
}

/** Janela modal própria (confirm() nativo é bloqueado em PWA no iOS). */
export function Modal({ aberto, titulo, aoFechar, children, rodape }: { aberto: boolean; titulo: string; aoFechar: () => void; children: ReactNode; rodape?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const fechar = useRef(aoFechar);
  useEffect(() => { fechar.current = aoFechar; });
  useEffect(() => {
    if (!aberto) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && fechar.current();
    document.addEventListener('keydown', esc);
    ref.current?.querySelector<HTMLElement>('input,select,textarea,button')?.focus();
    return () => document.removeEventListener('keydown', esc);
  }, [aberto]);
  if (!aberto) return null;
  return (
    <div className="!m-0 fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 sm:items-center" onClick={aoFechar}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={titulo}
        className="max-h-[90vh] w-full overflow-y-auto rounded-t-2xl bg-white p-5 shadow-xl sm:max-w-lg sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="mb-4 flex items-start justify-between gap-3">
          <h2 className="text-lg font-semibold text-marinho">{titulo}</h2>
          <button onClick={aoFechar} className="rounded p-1 text-slate-500 hover:bg-slate-100" aria-label="Fechar"><X className="h-5 w-5" /></button>
        </header>
        <div className="space-y-4">{children}</div>
        {rodape && <footer className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">{rodape}</footer>}
      </div>
    </div>
  );
}
