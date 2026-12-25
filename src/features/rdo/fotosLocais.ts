/** Guarda a foto (ou PDF) no aparelho, com localização quando disponível, e confere a gravação. */
import i18n from '@/i18n';
import { mensagemDeErro } from '@/lib/erros';
import { agoraMs } from '@/lib/tempo';
import { bancoLocal, type FotoLocal } from '@/offline/db';
import { prepararArquivo } from '@/offline/fotos';

type Dono = Pick<FotoLocal, 'registro_id' | 'org' | 'obra_id' | 'campo'> & Partial<Pick<FotoLocal, 'alvo' | 'fase'>>;

const posicao = () => new Promise<GeolocationPosition | undefined>((r) => {
  if (!navigator.geolocation) return r(undefined);
  navigator.geolocation.getCurrentPosition(r, () => r(undefined), { timeout: 4000, maximumAge: 300000 });
});

export async function guardarArquivo(dono: Dono, arquivo: File, tipo: 'fotos' | 'documentos') {
  const { bytes, mime } = await prepararArquivo(arquivo, tipo);
  const id = crypto.randomUUID();
  await bancoLocal.fotos.put({ ...dono, id, bytes, mime, tamanho: bytes.byteLength, capturado_em: agoraMs(), status: 'pendente' });
  const lida = await bancoLocal.fotos.get(id);
  if (lida?.bytes.byteLength !== bytes.byteLength) throw new Error(i18n.t('registro.fotoNaoGravada'));
  // A localização chega depois, sem segurar a próxima foto
  if (tipo === 'fotos') void posicao().then((p) => p && bancoLocal.fotos.update(id, { latitude: p.coords.latitude, longitude: p.coords.longitude }));
}

export function erroDeArquivo(e: unknown): string {
  const m = e instanceof Error ? e.message : '';
  return m === 'arquivoInvalido' ? i18n.t('registro.arquivoInvalido') : m === 'arquivoGrande' ? i18n.t('registro.arquivoGrande') : mensagemDeErro(e);
}
