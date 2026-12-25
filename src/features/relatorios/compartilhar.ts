/** Junta os dados do dia, gera o PDF e entrega pelo aparelho (pré-visualizar, baixar, compartilhar). */
import i18n, { textoI18n } from '@/i18n';
import { dataBr, numeroRdo, obterEmpresas, obterVersao, ok, redeOuCache, urlsAssinadas } from '@/lib/dados';
import { obterLogo } from '@/lib/logo';
import { pessoasDaObra } from '@/lib/ocorrencias';
import { supabase } from '@/lib/supabase';
import { bancoLocal } from '@/offline/db';
import type { RdoCompleto } from '@/features/rdo/useRdoCompleto';
import type { ModeloRdo, Textos } from './modelo';
import { montarModelo, type Alvo, type EntradaDocumento } from './montar';
import type { ImagemRel } from './pdf';

export function textos(idioma: string): Textos {
  const t = i18n.getFixedT(idioma);
  return { sim: t('form.sim'), nao: t('form.nao'), t: (k, o) => String(t(k, (o ?? {}) as any)) };
}

/** O que a tela já tem + versões de formulário, nomes, evidências das ocorrências e logomarcas. */
export async function entradaDocumento(rc: RdoCompleto, idioma: string): Promise<EntradaDocumento> {
  if (!rc.obra || !rc.org) throw new Error(i18n.t('app.semConexaoCache'));
  const org = rc.contexto.organizacoes.find((o) => o.id === rc.org);
  const versoes: EntradaDocumento['versoes'] = {};
  for (const id of new Set(rc.registros.map((r) => r.versao))) {
    const f = rc.formularios.find((x) => x.versao?.id === id);
    const v = f?.versao ?? await obterVersao(id).catch(() => undefined);
    if (v) versoes[id] = { numero: v.numero, esquema: v.esquema, formulario: f?.nome_i18n };
  }
  const idsOc = rc.ocorrencias.filter((o) => o.revisao > 0).map((o) => o.id);
  const [pessoas, participantes, anexosOcorrencias, empresas] = await Promise.all([
    pessoasDaObra(rc.obraId).catch(() => []),
    rc.rdo ? redeOuCache(`participantes:${rc.rdo.id}`, async () => ok(await supabase.rpc('participantes_rdo', { p_rdo: rc.rdo!.id })) as { id: string; nome: string }[]).catch(() => []) : [],
    idsOc.length ? redeOuCache(`oc_anexos:${rc.obraId}:${rc.data}`, async () => ok(await supabase.from('ocorrencia_anexos').select('id,ocorrencia_id,storage_path,mime')
      .in('ocorrencia_id', idsOc).is('excluido_em', null).order('criado_em')) as EntradaDocumento['anexosOcorrencias']).catch(() => []) : [],
    obterEmpresas(rc.org).catch(() => []),
  ]);
  const naFila = rc.registros.filter((r) => r.local && r.local.status !== 'sincronizado').length + rc.fotos.filter((f) => rc.registros.some((r) => r.id === f.registro_id)).length;
  return {
    idioma, emitidoEm: new Date().toLocaleString(idioma, { dateStyle: 'short', timeStyle: 'short' }), organizacao: org?.nome ?? '', projeto: null,
    obra: rc.obra, data: rc.data, dataTexto: dataBr(rc.data, idioma), numero: rc.rdo ? numeroRdo(rc.obra.codigo, rc.rdo.numero) : null,
    rdo: rc.rdo, rdoAreas: rc.rdoAreas, areas: rc.areasVisiveis, dia: rc.dia, efetivo: rc.efetivo, registros: rc.registros, producaoAntiga: rc.producaoAntiga,
    anexos: rc.anexos, fotosLocais: rc.fotos, anexosOcorrencias, ocorrencias: rc.ocorrencias, trechos: rc.trechos, estruturas: rc.estruturas, atividades: rc.atividades, versoes,
    pessoas: [...pessoas, ...participantes], usuario: { id: rc.eu, nome: rc.contexto.usuario?.nome || rc.contexto.usuario?.email || '' }, naFila, config: rc.config,
    logos: { organizacao: org?.logo_path ?? null, construtora: empresas.find((x) => x.id === rc.obra!.construtora_id)?.logo_path ?? null },
  };
}

/** Reduz a foto (padrão: lado maior 1000 px para o PDF), em JPEG. */
async function reduzir(blob: Blob, lado = 1000): Promise<ImagemRel> {
  const bmp = await createImageBitmap(blob);
  const k = Math.min(1, lado / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  return { dataUrl: c.toDataURL('image/jpeg', 0.72), w: c.width, h: c.height };
}

/**
 * Fotos para o PDF: "local:<id>" vem do aparelho (funciona sem internet);
 * as demais vêm do servidor. Foto que falhar vira aviso no PDF, sem travar.
 */
async function carregarImagens(paths: string[]): Promise<Record<string, ImagemRel>> {
  const out: Record<string, ImagemRel> = {};
  const locais = paths.filter((p) => p.startsWith('local:'));
  const remotos = paths.filter((p) => !p.startsWith('local:'));
  await Promise.all(locais.map(async (p) => {
    try {
      const f = await bancoLocal.fotos.get(p.slice(6));
      if (f) out[p] = await reduzir(new Blob([f.bytes], { type: f.mime }));
    } catch { /* indisponível */ }
  }));
  if (remotos.length && navigator.onLine) {
    const urls = await urlsAssinadas(remotos).catch(() => ({} as Record<string, string>));
    await Promise.all(remotos.map(async (p) => {
      try { if (urls[p]) out[p] = await reduzir(await (await fetch(urls[p]!)).blob()); } catch { /* indisponível */ }
    }));
  }
  return out;
}

/** Carrega o gerador de PDF com internet, para o relatório sair depois mesmo sem conexão. */
export function precarregarPdf() { void import('./pdf').catch(() => undefined); }

const nomeArquivo = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
export interface PdfPronto { arquivo: File; titulo: string; modelo: ModeloRdo; fotosFaltando: number; paginas: number }

export async function gerarDocumento(rc: RdoCompleto, alvo: Alvo, idioma: string): Promise<PdfPronto> {
  const tx = textos(idioma);
  const m = montarModelo(await entradaDocumento(rc, idioma), alvo, tx);
  const usaFotos = m.config!.secoes.fotos;
  const fotos = usaFotos ? [...(m.config!.secoes.registros || m.config!.layout === 'construtora' ? m.areas.flatMap((a) => a.registros.flatMap((r) => r.fotos)) : []),
    ...(m.config!.secoes.ocorrencias ? (m.ocorrencias ?? []).flatMap((o) => o.fotos ?? []) : [])].map((f) => f.path) : [];
  const imagens = await carregarImagens(fotos);
  const faltando = fotos.filter((p) => !imagens[p]).length;
  for (const p of [m.logos?.esquerda, m.logos?.direita]) if (p) { const l = await obterLogo(p).catch(() => null); if (l) imagens[p] = l; }
  const { gerarPdf } = await import('./pdf');
  const pdf = gerarPdf(m, imagens, tx);
  const parte = alvo.area ? rc.areasVisiveis.find((a) => a.id === alvo.area)?.nome_i18n : null;
  const rotulo = parte ? textoI18n(parte, idioma) : tx.t('rdo.geral');
  return { modelo: m, titulo: `${m.numero || m.obraCodigo} - ${rotulo} - ${m.data}`, fotosFaltando: faltando, paginas: pdf.getNumberOfPages(),
    arquivo: new File([pdf.output('blob')], `RDO_${nomeArquivo(`${m.numero || m.obraCodigo}_${rc.data}_${rotulo}`)}.pdf`, { type: 'application/pdf' }) };
}

export function baixarArquivo(arquivo: File) {
  const url = URL.createObjectURL(arquivo);
  const a = document.createElement('a');
  a.href = url; a.download = arquivo.name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Menu de compartilhar do aparelho; sem suporte a arquivos, baixa. Cancelar não baixa nada. */
export async function compartilharArquivo(arquivo: File, titulo: string): Promise<'compartilhado' | 'cancelado' | 'baixado'> {
  if (navigator.canShare?.({ files: [arquivo] })) {
    try { await navigator.share({ files: [arquivo], title: titulo }); return 'compartilhado'; } catch (e) { if ((e as { name?: string })?.name === 'AbortError') return 'cancelado'; }
  }
  baixarArquivo(arquivo);
  return 'baixado';
}

/**
 * Fotos como arquivos para anexar no compartilhamento (lado maior 1600 px).
 * Do aparelho funciona sem internet; as do servidor precisam de conexão.
 */
export async function arquivosDasFotos(paths: string[], limite = 10): Promise<{ arquivos: File[]; faltando: number }> {
  const lista = paths.slice(0, limite);
  const arquivos: (File | null)[] = new Array(lista.length).fill(null);
  const remotos = lista.filter((p) => !p.startsWith('local:'));
  const urls = remotos.length && navigator.onLine ? await urlsAssinadas(remotos).catch(() => ({} as Record<string, string>)) : {};
  await Promise.all(lista.map(async (p, i) => {
    try {
      let blob: Blob | null = null;
      if (p.startsWith('local:')) { const f = await bancoLocal.fotos.get(p.slice(6)); if (f) blob = new Blob([f.bytes], { type: f.mime }); }
      else if (urls[p]) blob = await (await fetch(urls[p]!)).blob();
      if (!blob) return;
      const im = await reduzir(blob, 1600);
      const bin = await (await fetch(im.dataUrl)).blob();
      arquivos[i] = new File([bin], `foto_${String(i + 1).padStart(2, '0')}.jpg`, { type: 'image/jpeg' });
    } catch { /* indisponível */ }
  }));
  const ok = arquivos.filter((x): x is File => x !== null);
  return { arquivos: ok, faltando: paths.length - ok.length };
}

/** Compartilha texto + fotos (WhatsApp escolhido no menu do aparelho); sem suporte a arquivos, só o texto. */
export async function compartilharTextoEFotos(texto: string, arquivos: File[], titulo: string): Promise<'arquivos' | 'texto' | 'link'> {
  if (arquivos.length && navigator.canShare?.({ files: arquivos, text: texto })) {
    await navigator.share({ files: arquivos, text: texto, title: titulo });
    return 'arquivos';
  }
  if (navigator.share) { await navigator.share({ text: texto, title: titulo }); return 'texto'; }
  window.open(`https://wa.me/?text=${encodeURIComponent(texto)}`, '_blank', 'noopener');
  return 'link';
}
