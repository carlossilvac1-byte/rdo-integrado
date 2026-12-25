import { ImagePlus, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Aviso, Botao } from './ui';
import { mensagemDeErro } from '@/lib/erros';
import { enviarLogo, prepararLogo, useLogo, type Logo } from '@/lib/logo';

/** Escolher, conferir a pré-visualização, enviar, substituir ou remover uma logomarca. `aoSalvar` grava a referência. */
export function CampoLogo({ rotulo, org, caminho, aoSalvar, id }: { rotulo: string; org: string; caminho: string | null | undefined; aoSalvar: (caminho: string | null) => Promise<void>; id: string }) {
  const { t } = useTranslation();
  const atual = useLogo(caminho);
  const entrada = useRef<HTMLInputElement>(null);
  const [nova, setNova] = useState<{ bytes: Uint8Array; logo: Logo } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [msg, setMsg] = useState<{ tipo: 'erro' | 'sucesso'; texto: string } | null>(null);
  const mostrada = nova?.logo ?? atual;

  async function escolher(f: File | undefined) {
    if (!f) return;
    setMsg(null);
    try { setNova(await prepararLogo(f)); } catch (e) {
      const m = e instanceof Error ? e.message : '';
      setMsg({ tipo: 'erro', texto: ['logoGrande', 'logoInvalido', 'logoPequeno'].includes(m) ? t(`marca.erro.${m}`) : mensagemDeErro(e) });
    }
  }
  async function gravar(remover = false) {
    setOcupado(true); setMsg(null);
    try {
      await aoSalvar(remover ? null : await enviarLogo(org, nova!));
      setNova(null); setMsg({ tipo: 'sucesso', texto: t(remover ? 'marca.removida' : 'marca.salva') });
    } catch (e) { setMsg({ tipo: 'erro', texto: mensagemDeErro(e) }); }
    setOcupado(false);
  }
  return (
    <div className="space-y-2" data-testid={`logo-${id}`}>
      <span className="block text-sm font-medium text-slate-700">{rotulo}</span>
      <div className="flex h-24 items-center justify-center rounded-lg bg-white p-3 ring-1 ring-inset ring-slate-300">
        {mostrada ? <img src={mostrada.dataUrl} alt={rotulo} className="max-h-full max-w-full object-contain" /> : <span className="text-sm text-slate-500">{caminho ? t('app.carregando') : t('marca.nenhuma')}</span>}
      </div>
      <input ref={entrada} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" tabIndex={-1} aria-hidden data-testid={`arquivo-logo-${id}`} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void escolher(f); }} />
      <div className="flex flex-wrap gap-2">
        {nova ? <><Botao type="button" carregando={ocupado} onClick={() => void gravar()}>{t('marca.usarEsta')}</Botao><Botao type="button" variante="secundario" disabled={ocupado} onClick={() => setNova(null)}>{t('app.cancelar')}</Botao></>
          : <><Botao type="button" variante="secundario" icone={<ImagePlus className="h-4 w-4" />} onClick={() => entrada.current?.click()}>{t(caminho ? 'marca.substituir' : 'marca.enviar')}</Botao>
            {caminho && <Botao type="button" variante="fantasma" className="text-red-700" icone={<Trash2 className="h-4 w-4" />} carregando={ocupado} onClick={() => void gravar(true)}>{t('admin.remover')}</Botao>}</>}
      </div>
      <p className="text-xs text-slate-500">{t('marca.formatos')}</p>
      {msg && <Aviso tipo={msg.tipo}>{msg.texto}</Aviso>}
    </div>
  );
}
