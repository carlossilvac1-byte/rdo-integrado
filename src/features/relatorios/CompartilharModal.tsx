import { Copy, ImageIcon, MessageCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Aviso, Botao, Modal } from '@/components/ui';
import { arquivosDasFotos, compartilharTextoEFotos } from './compartilhar';

export interface Envio { titulo: string; texto: string; fotos: string[] }

/**
 * Prévia do informativo antes de enviar. As fotos são preparadas ao abrir,
 * para que o toque em "Compartilhar" chame o menu do aparelho na hora
 * (no iPhone o compartilhamento precisa partir direto do toque).
 */
export function CompartilharModal({ envio, aoFechar }: { envio: Envio | null; aoFechar: () => void }) {
  if (!envio) return null;
  return <Conteudo key={envio.texto} envio={envio} aoFechar={aoFechar} />;
}

function Conteudo({ envio, aoFechar }: { envio: Envio; aoFechar: () => void }) {
  const { t } = useTranslation();
  const [preparo, setPreparo] = useState<{ arquivos: File[]; faltando: number } | null>(null);
  const [aviso, setAviso] = useState('');
  const [erro, setErro] = useState('');

  useEffect(() => {
    let vivo = true;
    void arquivosDasFotos(envio.fotos).then((r) => { if (vivo) setPreparo(r); });
    return () => { vivo = false; };
  }, [envio.fotos]);

  async function copiar(silencioso = false) {
    try { await navigator.clipboard.writeText(envio.texto); if (!silencioso) setAviso(t('comp.copiado')); return true; } catch { return false; }
  }

  async function compartilhar() {
    setErro(''); setAviso('');
    const arquivos = preparo?.arquivos ?? [];
    // O WhatsApp às vezes não traz o texto junto com as fotos: deixa copiado para colar na legenda.
    // Cópia e menu de compartilhar são disparados no mesmo toque, sem espera entre eles (exigência do iPhone).
    const copia = arquivos.length && navigator.clipboard ? navigator.clipboard.writeText(envio.texto).then(() => true, () => false) : Promise.resolve(false);
    try {
      const como = await compartilharTextoEFotos(envio.texto, arquivos, envio.titulo);
      if (como === 'arquivos' && await copia) setAviso(t('comp.textoCopiadoJunto'));
      if (como !== 'arquivos' && arquivos.length) setAviso(t('comp.semArquivos'));
    } catch (e) {
      if ((e as { name?: string })?.name !== 'AbortError') setErro(t('comp.falhou'));
    }
  }

  const n = envio.fotos.length;
  return (
    <Modal aberto titulo={t('comp.titulo')} aoFechar={aoFechar}
      rodape={<>
        <Botao variante="secundario" icone={<Copy className="h-4 w-4" />} onClick={() => void copiar()}>{t('comp.copiar')}</Botao>
        <Botao icone={<MessageCircle className="h-4 w-4" />} carregando={n > 0 && !preparo} onClick={() => void compartilhar()}>{t('comp.compartilhar')}</Botao>
      </>}>
      <pre className="max-h-[45vh] overflow-auto whitespace-pre-wrap rounded-lg bg-fundo p-3 font-sans text-sm text-slate-800" data-testid="previa-informativo">{envio.texto}</pre>
      {n > 0 && (
        <p className="mt-2 flex items-center gap-1 text-xs text-slate-600" data-testid="fotos-informativo">
          <ImageIcon className="h-4 w-4" aria-hidden />
          {!preparo ? t('comp.preparando') : t('comp.fotos', { count: preparo.arquivos.length })}
          {preparo && preparo.faltando > 0 && ` · ${t('comp.fotosFaltando', { count: preparo.faltando })}`}
        </p>
      )}
      {aviso && <div className="mt-2"><Aviso tipo="sucesso">{aviso}</Aviso></div>}
      {erro && <div className="mt-2"><Aviso tipo="erro">{erro}</Aviso></div>}
    </Modal>
  );
}
