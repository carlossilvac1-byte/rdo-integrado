import { Camera, FileText, Images, LocateFixed, Trash2 } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Miniatura } from '@/components/Miniatura';
import { textoI18n } from '@/i18n';
import { ehAnexo, visivel, type Campo, type Dados, type Esquema } from '@/lib/esquema';

export interface ArquivoExibido { id: string; url?: string; bytes?: ArrayBuffer; mime: string; pendente?: boolean }


interface Props {
  esquema: Esquema;
  dados: Dados;
  aoMudar?: (d: Dados) => void;
  arquivos?: Record<string, ArquivoExibido[]>;
  aoAdicionarArquivo?: (campo: Campo, arquivo: File) => Promise<void> | void;
  aoRemoverArquivo?: (campo: Campo, id: string) => void;
  estruturas?: { id: string; numero: string }[];
  erros?: Record<string, string>;
  somenteLeitura?: boolean;
}

/** Campos exibidos como grupo de botões (rótulo via aria-labelledby, não via htmlFor). */
const ehGrupo = (c: Campo) => ehAnexo(c.tipo) || c.tipo === 'sim_nao' || c.tipo === 'selecao_multipla' || c.tipo === 'localizacao'
  || (c.tipo === 'selecao' && (c.opcoes?.length ?? 0) <= 4);

const base = 'block w-full rounded-lg border-0 px-3 py-2.5 text-base sm:text-sm text-slate-900 ring-1 ring-inset ring-slate-300 focus:ring-2 focus:ring-marinho disabled:bg-slate-50';

function Opcao({ ativo, children, onClick, disabled }: { ativo: boolean; children: ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" disabled={disabled} aria-pressed={ativo} onClick={onClick}
      className={`min-h-11 rounded-lg px-3 text-sm font-medium ring-1 ring-inset ${ativo ? 'bg-marinho text-white ring-marinho' : 'bg-white text-slate-700 ring-slate-300'} disabled:opacity-70`}>
      {children}
    </button>
  );
}

export function RenderizadorFormulario({ esquema, dados, aoMudar, arquivos = {}, aoAdicionarArquivo, aoRemoverArquivo, estruturas = [], erros = {}, somenteLeitura }: Props) {
  const { t, i18n } = useTranslation();
  const lng = i18n.language;
  const definir = (chave: string, v: unknown) => aoMudar?.({ ...dados, [chave]: v });
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [gps, setGps] = useState<string | null>(null);
  const entradas = useRef<Record<string, HTMLInputElement | null>>({});

  function widget(c: Campo) {
    const v = dados[c.chave];
    const id = `campo-${c.chave}`;
    const dis = somenteLeitura;
    switch (c.tipo) {
      case 'texto':
        return <input id={id} className={base} disabled={dis} maxLength={500} value={(v as string) ?? ''} onChange={(e) => definir(c.chave, e.target.value)} />;
      case 'texto_longo': case 'observacoes':
        return <textarea id={id} rows={3} className={base} disabled={dis} maxLength={5000} value={(v as string) ?? ''} onChange={(e) => definir(c.chave, e.target.value)} />;
      case 'numero':
        return (
          <div className="flex items-center gap-2">
            <input id={id} type="number" inputMode="decimal" step="any" min={c.min} max={c.max} className={base} disabled={dis}
              value={typeof v === 'number' ? v : ''} onChange={(e) => definir(c.chave, e.target.value === '' ? undefined : Number(e.target.value))} />
            {c.unidade && <span className="text-sm text-slate-500">{c.unidade}</span>}
          </div>
        );
      case 'data':
        return <input id={id} type="date" className={base} disabled={dis} value={(v as string) ?? ''} onChange={(e) => definir(c.chave, e.target.value)} />;
      case 'hora':
        return <input id={id} type="time" className={base} disabled={dis} value={(v as string) ?? ''} onChange={(e) => definir(c.chave, e.target.value)} />;
      case 'selecao':
        return (c.opcoes?.length ?? 0) <= 4 ? (
          <div role="radiogroup" aria-labelledby={`${id}-rotulo`} className="flex flex-wrap gap-2">
            {c.opcoes!.map((o) => <Opcao key={o} disabled={dis} ativo={v === o} onClick={() => definir(c.chave, v === o ? undefined : o)}>{o}</Opcao>)}
          </div>
        ) : (
          <select id={id} className={`${base} bg-white`} disabled={dis} value={(v as string) ?? ''} onChange={(e) => definir(c.chave, e.target.value || undefined)}>
            <option value="">—</option>
            {c.opcoes!.map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
        );
      case 'selecao_multipla': {
        const atual = Array.isArray(v) ? (v as string[]) : [];
        return (
          <div className="flex flex-wrap gap-2" role="group" aria-labelledby={`${id}-rotulo`}>
            {c.opcoes!.map((o) => (
              <Opcao key={o} disabled={dis} ativo={atual.includes(o)}
                onClick={() => definir(c.chave, atual.includes(o) ? atual.filter((x) => x !== o) : [...atual, o])}>{o}</Opcao>
            ))}
          </div>
        );
      }
      case 'sim_nao':
        return (
          <div role="radiogroup" aria-labelledby={`${id}-rotulo`} className="flex gap-2">
            <Opcao disabled={dis} ativo={v === true} onClick={() => definir(c.chave, v === true ? undefined : true)}>{t('form.sim')}</Opcao>
            <Opcao disabled={dis} ativo={v === false} onClick={() => definir(c.chave, v === false ? undefined : false)}>{t('form.nao')}</Opcao>
          </div>
        );
      case 'checkbox':
        return (
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input id={id} type="checkbox" className="h-5 w-5 rounded" disabled={dis} checked={v === true} onChange={(e) => definir(c.chave, e.target.checked)} />
            {t('form.marcar')}
          </label>
        );
      case 'estrutura':
        return (
          <select id={id} className={`${base} bg-white`} disabled={dis} value={(v as string) ?? ''} onChange={(e) => definir(c.chave, e.target.value || undefined)}>
            <option value="">—</option>
            {estruturas.map((e) => <option key={e.id} value={e.id}>{e.numero}</option>)}
          </select>
        );
      case 'localizacao': {
        const loc = v as { lat: number; lng: number } | undefined;
        return (
          <div className="space-y-1">
            {loc && <p className="text-sm text-slate-700">{loc.lat.toFixed(6)}, {loc.lng.toFixed(6)}</p>}
            {!dis && (
              <button type="button" className="inline-flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm font-medium text-marinho ring-1 ring-inset ring-slate-300"
                onClick={() => {
                  setGps(null);
                  navigator.geolocation?.getCurrentPosition(
                    (p) => definir(c.chave, { lat: Number(p.coords.latitude.toFixed(6)), lng: Number(p.coords.longitude.toFixed(6)) }),
                    () => setGps(t('form.gpsIndisponivel')), { enableHighAccuracy: true, timeout: 15000 });
                }}>
                <LocateFixed className="h-4 w-4" aria-hidden /> {t('form.capturarLocalizacao')}
              </button>
            )}
            {gps && <p className="text-xs text-red-600">{gps}</p>}
          </div>
        );
      }
      case 'fotos': case 'documentos': {
        const lista = arquivos[c.chave] ?? [];
        const ehFoto = c.tipo === 'fotos';
        const cheio = c.max !== undefined && lista.length >= c.max;
        return (
          <div className="space-y-2">
            {lista.length > 0 && (
              <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                {lista.map((a) => (
                  <li key={a.id} className="relative overflow-hidden rounded-lg bg-slate-100 ring-1 ring-slate-200">
                    {a.mime.startsWith('image/') && a.bytes
                      ? <Miniatura bytes={a.bytes} mime={a.mime} />
                      : a.mime.startsWith('image/') && a.url
                      ? <img src={a.url} alt="" className="aspect-square w-full object-cover" />
                      : <div className="flex aspect-square items-center justify-center text-slate-500"><FileText className="h-8 w-8" aria-label="PDF" /></div>}
                    {a.pendente && <span className="absolute left-1 top-1 rounded bg-amber-400 px-1 text-[10px] font-bold text-marinho">{t('sync.naFila')}</span>}
                    {!dis && aoRemoverArquivo && (
                      <button type="button" aria-label={t('form.removerArquivo')} onClick={() => aoRemoverArquivo(c, a.id)}
                        className="absolute right-1 top-1 rounded-full bg-white/90 p-1 text-red-600 shadow"><Trash2 className="h-4 w-4" /></button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {!dis && !cheio && aoAdicionarArquivo && (
              <>
                {([...(ehFoto ? ['camera'] : []), 'galeria'] as const).map((origem) => {
                  const chave = `${c.chave}:${origem}`;
                  return (
                    <input key={chave} ref={(el) => { entradas.current[chave] = el; }} type="file" className="sr-only" tabIndex={-1} aria-hidden
                      data-testid={origem === 'camera' || !ehFoto ? `arquivo-${c.chave}` : `galeria-${c.chave}`}
                      accept={ehFoto ? 'image/*' : 'application/pdf'} {...(origem === 'camera' ? { capture: 'environment' as const } : { multiple: true })}
                      onChange={async (e) => {
                        const fs = [...(e.target.files ?? [])].slice(0, c.max !== undefined ? Math.max(0, c.max - lista.length) : 30);
                        e.target.value = '';
                        if (!fs.length) return;
                        setOcupado(c.chave);
                        try { for (const f of fs) await aoAdicionarArquivo(c, f); } finally { setOcupado(null); }
                      }} />
                  );
                })}
                <div className="flex gap-2">
                  {ehFoto && (
                    <button type="button" disabled={ocupado === c.chave} onClick={() => entradas.current[`${c.chave}:camera`]?.click()}
                      className="inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-lg bg-marinho-50 px-3 text-sm font-semibold text-marinho ring-1 ring-inset ring-marinho/20 disabled:opacity-60">
                      <Camera className="h-5 w-5" aria-hidden />{ocupado === c.chave ? t('app.carregando') : t('form.tirarFoto')}
                    </button>
                  )}
                  <button type="button" disabled={ocupado === c.chave} onClick={() => entradas.current[`${c.chave}:galeria`]?.click()}
                    className="inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-lg px-3 text-sm font-medium text-marinho ring-1 ring-inset ring-slate-300 disabled:opacity-60">
                    {ehFoto ? <Images className="h-5 w-5" aria-hidden /> : <FileText className="h-5 w-5" aria-hidden />}
                    {ehFoto ? t('form.galeria') : ocupado === c.chave ? t('app.carregando') : t('form.adicionarDocumento')}
                  </button>
                </div>
              </>
            )}
            {lista.length === 0 && dis && <p className="text-sm text-slate-500">—</p>}
          </div>
        );
      }
    }
  }

  return (
    <div className="space-y-6">
      {esquema.secoes.map((s) => {
        const visiveis = s.campos.filter((c) => visivel(c, dados));
        if (!visiveis.length) return null;
        return (
          <fieldset key={s.chave} className="space-y-4">
            <legend className="mb-2 text-sm font-bold uppercase tracking-wide text-marinho-600">{textoI18n(s.titulo, lng)}</legend>
            {visiveis.map((c) => (
              <div key={c.chave} className="space-y-1.5" data-campo={c.chave}>
                <label id={`campo-${c.chave}-rotulo`} htmlFor={ehGrupo(c) ? undefined : `campo-${c.chave}`}
                  className="block text-sm font-medium text-slate-800">
                  {textoI18n(c.rotulo, lng)}{c.obrigatorio && <span className="text-red-600" aria-hidden> *</span>}
                </label>
                {widget(c)}
                {erros[c.chave] && <p role="alert" className="text-xs text-red-600">{erros[c.chave]}</p>}
              </div>
            ))}
          </fieldset>
        );
      })}
    </div>
  );
}
