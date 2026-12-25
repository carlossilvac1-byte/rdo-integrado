/** Logomarcas: arquivo permanente no Storage; o aparelho guarda os bytes pelo caminho (nunca um endereço que expira). */
import { useQuery } from '@tanstack/react-query';
import { tipoPelaAssinatura } from '@/offline/fotos';
import { gravarCache, lerCache } from '@/offline/db';
import { supabase } from './supabase';

export const LIMITE_LOGO = 2 * 1024 * 1024;
export interface Logo { dataUrl: string; w: number; h: number; formato?: 'PNG' }

async function carregarImagem(url: string) {
  const img = new Image();
  img.src = url;
  await img.decode();
  return img;
}
const paraDataUrl = (blob: Blob) => new Promise<string>((ok, falha) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => falha(r.error); r.readAsDataURL(blob); });

/** Confere tamanho e conteúdo real (PNG, JPG ou WebP) e converte para PNG de até 800 px. */
export async function prepararLogo(arquivo: File): Promise<{ bytes: Uint8Array; logo: Logo }> {
  if (arquivo.size > LIMITE_LOGO) throw new Error('logoGrande');
  const tipo = tipoPelaAssinatura(await arquivo.arrayBuffer());
  if (!tipo || tipo === 'application/pdf') throw new Error('logoInvalido');
  const url = URL.createObjectURL(arquivo);
  try {
    const img = await carregarImagem(url).catch(() => { throw new Error('logoInvalido'); });
    if (img.naturalWidth < 60 || img.naturalHeight < 20) throw new Error('logoPequeno');
    const k = Math.min(1, 800 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    const dataUrl = c.toDataURL('image/png');
    const bin = atob(dataUrl.split(',')[1]!);
    const bytes = Uint8Array.from(bin, (x) => x.charCodeAt(0));
    return { bytes, logo: { dataUrl, w: c.width, h: c.height, formato: 'PNG' } };
  } finally { URL.revokeObjectURL(url); }
}

/** Sobe a logo num arquivo novo (a troca nunca reaproveita o caminho, então nenhum aparelho fica com a antiga). */
export async function enviarLogo(org: string, p: { bytes: Uint8Array; logo: Logo }): Promise<string> {
  const caminho = `org/${org}/marca/${crypto.randomUUID()}.png`;
  const r = await supabase.storage.from('evidencias').upload(caminho, p.bytes, { contentType: 'image/png', upsert: false });
  if (r.error) throw r.error;
  await gravarCache(`logo:${caminho}`, p.logo);
  return caminho;
}

export async function obterLogo(caminho: string): Promise<Logo | null> {
  const guardada = await lerCache<Logo>(`logo:${caminho}`);
  if (guardada) return guardada;
  if (!navigator.onLine) return null;
  const r = await supabase.storage.from('evidencias').download(caminho);
  if (r.error || !r.data) return null;
  const dataUrl = await paraDataUrl(new Blob([await r.data.arrayBuffer()], { type: 'image/png' }));
  const img = await carregarImagem(dataUrl);
  const logo: Logo = { dataUrl, w: img.naturalWidth, h: img.naturalHeight, formato: 'PNG' };
  await gravarCache(`logo:${caminho}`, logo);
  return logo;
}

export function useLogo(caminho: string | null | undefined) {
  return useQuery({ queryKey: ['logo', caminho], queryFn: () => obterLogo(caminho!), enabled: Boolean(caminho), staleTime: Infinity }).data ?? null;
}
