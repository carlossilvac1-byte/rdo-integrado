import { useEffect, useMemo } from 'react';

/** Foto guardada no aparelho: cria a URL temporária e a libera ao sair. */
export function Miniatura({ bytes, mime }: { bytes: ArrayBuffer; mime: string }) {
  const url = useMemo(() => URL.createObjectURL(new Blob([bytes], { type: mime })), [bytes, mime]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  return <img src={url} alt="" className="aspect-square w-full object-cover" />;
}
