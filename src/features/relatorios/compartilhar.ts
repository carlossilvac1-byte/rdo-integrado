/** Monta o modelo a partir do Supabase e entrega PDF / resumo pelo compartilhamento nativo. */
import i18n, { textoI18n } from '@/i18n';
import { dataBr, numeroRdo, obterCondicoes, obterEfetivo, obterVersao, urlsAssinadas, type Anexo, type RdoArea, type RegistroServidor } from '@/lib/dados';
import { bancoLocal } from '@/offline/db';
import { somarEfetivo } from '@/lib/efetivo';
import { climaRdo, compararCodigo, dadosDoc, dataCurta, diasRestantes, unidadeRdo, type ModeloConstrutora } from './construtora';
import { montarModeloIndividual, textoCondicoes, type EntradaIndividual } from './individual';
import { campos } from '@/lib/esquema';
import { supabase } from '@/lib/supabase';
import { aplicarConfig, linhasDoRegistro, resumoWhatsApp, type ModeloRdo, type Textos } from './modelo';
import { configEfetiva, modeloVigente, obterModelos } from './config';
import { obterAtividades } from '@/lib/producao';
import type { ImagemRel } from './pdf';

const ok = <T>(r: { data: T | null; error: unknown }): T => { if (r.error) throw r.error; return r.data as T; };

export function textos(idioma: string): Textos {
  const t = i18n.getFixedT(idioma);
  return { sim: t('form.sim'), nao: t('form.nao'), t: (k, o) => String(t(k, (o ?? {}) as any)) };
}

export async function carregarModelo(rdoId: string, idioma: string): Promise<ModeloRdo> {
  const tx = textos(idioma);
  const rdo = ok(await supabase.from('rdos').select('*').eq('id', rdoId).single()) as any;
  const [obra, org, areas, ras, regs, est, pessoas] = await Promise.all([
    supabase.from('obras').select('*').eq('id', rdo.obra_id).single().then(ok) as Promise<any>,
    supabase.from('organizacoes').select('nome,nome_exibicao').eq('id', rdo.organizacao_id).single().then(ok) as Promise<any>,
    supabase.from('areas').select('id,chave,nome_i18n,ordem,ativa').eq('organizacao_id', rdo.organizacao_id).order('ordem').then(ok) as Promise<any[]>,
    supabase.from('rdo_areas').select('*').eq('rdo_id', rdoId).then(ok) as Promise<RdoArea[]>,
    supabase.from('registros').select('id,rdo_area_id,area_id,formulario_versao_id,dados,revisao,autor_id,criado_em,atualizado_em').eq('rdo_id', rdoId).is('excluido_em', null).order('criado_em').then(ok) as Promise<RegistroServidor[]>,
    supabase.from('estruturas').select('id,numero').eq('obra_id', rdo.obra_id).then(ok) as Promise<{ id: string; numero: string }[]>,
    supabase.rpc('participantes_rdo', { p_rdo: rdoId }).then(ok) as Promise<{ id: string; nome: string }[]>,
  ]);
  const [modelos, atividades, producao, ocorrencias, condicoes] = await Promise.all([
    obterModelos(rdo.organizacao_id).catch(() => []),
    obterAtividades(rdo.organizacao_id).catch(() => []),
    supabase.from('producao').select('area_id,atividade_id,estrutura_id,quantidade,observacao,criado_em').eq('rdo_id', rdoId).is('excluido_em', null).order('criado_em').then(ok) as Promise<any[]>,
    supabase.from('ocorrencias').select('tipo,titulo,categoria,gravidade,status,area_id,prazo,responsavel_id,responsavel_nome').eq('obra_id', rdo.obra_id)
      .eq('data_ocorrencia', rdo.data).is('excluido_em', null).order('criado_em').then(ok) as Promise<any[]>,
    obterCondicoes(rdo.obra_id, rdo.data).catch(() => []),
  ]);
  const idsTrans = [rdoId, ...ras.map((r) => r.id)];
  const transicoes = ok(await supabase.from('transicoes').select('entidade,entidade_id,de,para,justificativa,ator_id,em').in('entidade_id', idsTrans).order('em')) as any[];
  const anexos = regs.length ? ok(await supabase.from('anexos').select('id,registro_id,campo_chave,storage_path,mime,bytes').in('registro_id', regs.map((r) => r.id)).is('excluido_em', null).order('criado_em')) as Anexo[] : [];
  const versoes = Object.fromEntries(await Promise.all([...new Set(regs.map((r) => r.formulario_versao_id))].map(async (v) => [v, await obterVersao(v)] as const)));
  const forms = ok(await supabase.from('formularios').select('id,nome_i18n,versoes:formulario_versoes!formulario_versoes_formulario_id_organizacao_id_fkey(id)').eq('organizacao_id', rdo.organizacao_id)) as any[];
  const nomeForm = (versao: string) => textoI18n(forms.find((f) => f.versoes?.some((v: any) => v.id === versao))?.nome_i18n, idioma);
  const nomePessoa = (id: string | null) => pessoas.find((p) => p.id === id)?.nome ?? '-';
  const nomeArea = (id: string) => textoI18n(areas.find((a) => a.id === id)?.nome_i18n, idioma);
  const st = (s: string) => tx.t(`area.status.${s}`);
  const quando = (iso: string) => new Date(iso).toLocaleString(idioma, { dateStyle: 'short', timeStyle: 'short' });

  const ordemAreas = areas.filter((a) => a.ativa || ras.some((r) => r.area_id === a.id));
  const config = configEfetiva(modeloVigente(modelos, rdo.obra_id)?.config);
  const nomeTorre = (id: string | null) => est.find((e) => e.id === id)?.numero ?? null;
  return aplicarConfig({
    config, idioma,
    organizacao: org.nome_exibicao || org.nome,
    obraCodigo: obra.codigo,
    obraNome: obra.nome,
    numero: numeroRdo(obra.codigo, rdo.numero),
    data: dataBr(rdo.data, idioma),
    doc: dadosDoc(obra, rdo.data, idioma, condicoes),
    status: rdo.status,
    statusTexto: tx.t(`rdo.status.${rdo.status}`),
    parcial: rdo.parcial,
    justificativa: rdo.justificativa,
    versao: rdo.versao_atual,
    emitidoEm: new Date().toLocaleString(idioma, { dateStyle: 'short', timeStyle: 'short' }),
    areas: ordemAreas.map((a) => {
      const ra = ras.find((r) => r.area_id === a.id);
      const status = ra?.status ?? 'nao_iniciado';
      const semAtividade = status === 'nao_iniciado' && !ra?.sem_ocorrencia
        && !regs.some((r) => r.area_id === a.id) && !producao.some((p) => p.area_id === a.id);
      return {
        semAtividade,
        chave: a.chave, nome: textoI18n(a.nome_i18n, idioma), status, statusTexto: st(status),
        semOcorrencia: Boolean(ra?.sem_ocorrencia), observacao: ra?.observacao ?? null, motivoDevolucao: ra?.motivo_devolucao ?? null,
        registros: regs.filter((r) => r.area_id === a.id).map((r) => {
          const v = versoes[r.formulario_versao_id]!;
          const rotulo = (c: { rotulo: Record<string, string> }) => textoI18n(c.rotulo, idioma);
          return {
            formulario: nomeForm(r.formulario_versao_id), versao: v.numero, autor: nomePessoa(r.autor_id),
            linhas: linhasDoRegistro(v.esquema, r.dados, rotulo, tx, est),
            fotos: anexos.filter((x) => x.registro_id === r.id && x.mime.startsWith('image/')).map((x) => ({
              path: x.storage_path, mime: x.mime,
              legenda: textoI18n(campos(v.esquema).find((c) => c.chave === x.campo_chave)?.rotulo, idioma),
            })),
          };
        }),
      };
    }),
    historico: transicoes.map((h) => ({
      em: quando(h.em),
      alvo: h.entidade === 'rdo' ? 'RDO' : nomeArea(ras.find((r) => r.id === h.entidade_id)?.area_id ?? ''),
      de: h.de ? (h.entidade === 'rdo' ? tx.t(`rdo.status.${h.de}`) : st(h.de)) : '',
      para: h.entidade === 'rdo' ? tx.t(`rdo.status.${h.para}`) : st(h.para),
      ator: nomePessoa(h.ator_id), justificativa: h.justificativa,
    })),
    producao: producao.map((p) => {
      const atv = atividades.find((x) => x.id === p.atividade_id);
      const q = Number(p.quantidade);
      return { area: nomeArea(p.area_id), atividade: textoI18n(atv?.nome_i18n, idioma), unidade: atv?.unidade ?? '', torre: nomeTorre(p.estrutura_id),
        quantidade: q, quantidadeTexto: q.toLocaleString(idioma, { maximumFractionDigits: 3 }), observacao: p.observacao };
    }),
    condicoes: condicoes.map((c) => ({ area: nomeArea(c.area_id), fiscal: nomePessoa(c.autor_id),
      ...textoCondicoes({ clima_manha: (c.clima_manha ?? '') as never, clima_tarde: (c.clima_tarde ?? '') as never, condicao: (c.condicao ?? '') as never,
        efetivo: c.efetivo, pluviometria_mm: c.pluviometria_mm != null ? Number(c.pluviometria_mm) : null, observacao: c.observacao ?? '' }, tx) })),
    ocorrencias: ocorrencias.map((o) => ({
      tipo: tx.t(`oc.tipo.${o.tipo}`), titulo: o.titulo, categoria: tx.t(`oc.categoria.${o.categoria}`), gravidade: tx.t(`oc.gravidade.${o.gravidade}`),
      gravidadeChave: o.gravidade, status: tx.t(`oc.status.${o.status}`), area: nomeArea(o.area_id), prazo: o.prazo ? dataBr(o.prazo, idioma) : null,
      responsavel: o.responsavel_nome ?? (o.responsavel_id ? nomePessoa(o.responsavel_id) : null),
    })),
  });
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

// ------------------------------------------------------------------ layout da construtora (v1.4)
const IMPEDIMENTOS = ['projeto', 'fundiario', 'equipe_campo', 'situacao_combinada', 'ambiental'] as const;

export async function carregarConstrutora(rdoId: string, idioma: string, base?: ModeloRdo): Promise<ModeloConstrutora> {
  const tx = textos(idioma);
  const m = base ?? await carregarModelo(rdoId, idioma);
  const rdo = ok(await supabase.from('rdos').select('*').eq('id', rdoId).single()) as any;
  const obra = ok(await supabase.from('obras').select('*').eq('id', rdo.obra_id).single()) as any;
  const [projeto, atividades, producao, estruturas, efetivo, condicoes] = await Promise.all([
    supabase.from('projetos').select('nome').eq('id', obra.projeto_id).maybeSingle().then((r) => (r.data as any)?.nome ?? ''),
    obterAtividades(rdo.organizacao_id).catch(() => []),
    supabase.from('producao').select('atividade_id,estrutura_id,quantidade,observacao').eq('rdo_id', rdoId).is('excluido_em', null).order('criado_em').then(ok) as Promise<any[]>,
    supabase.from('estruturas').select('*').eq('obra_id', rdo.obra_id).is('excluido_em', null).then(ok) as Promise<any[]>,
    obterEfetivo(rdo.obra_id, rdo.data).catch(() => []),
    obterCondicoes(rdo.obra_id, rdo.data).catch(() => []),
  ]);
  const usadas = new Set(producao.map((p) => p.atividade_id));
  const lista = atividades.filter((a) => a.ativa || usadas.has(a.id)).sort((a, b) =>
    (a.codigo && b.codigo ? compararCodigo(a.codigo, b.codigo) : a.codigo ? -1 : b.codigo ? 1 : 0) || a.ordem - b.ordem);
  const fmt = (v: number) => v.toLocaleString(idioma, { maximumFractionDigits: 3 });
  const pl = condicoes.map((c) => (c.pluviometria_mm != null ? Number(c.pluviometria_mm) : null)).filter((x): x is number => x !== null);
  const impedidas = IMPEDIMENTOS.map((k) => ({ k, n: estruturas.filter((e) => e.impedimento === k).length }));
  const totalTorres = estruturas.length;
  const totalImp = impedidas.reduce((a, b) => a + b.n, 0);
  const pct = (n: number) => (totalTorres ? `${((n / totalTorres) * 100).toFixed(1).replace('.', ',')}%` : '0,0%');
  const data = new Date(`${rdo.data}T12:00:00Z`);
  return {
    organizacao: m.organizacao, numero: String(rdo.numero), data: dataCurta(rdo.data),
    diaSemana: data.toLocaleDateString(idioma, { weekday: 'long', timeZone: 'UTC' }),
    contrato: obra.contrato ?? '--', dataOs: dataCurta(obra.data_ordem_servico), projeto: projeto || obra.nome, inicio: dataCurta(obra.inicio_previsto),
    cliente: obra.cliente ?? '--', termino: dataCurta(obra.termino_previsto), duracaoRestante: diasRestantes(rdo.data, obra.termino_previsto),
    linha: `${obra.codigo} - ${obra.nome}`,
    clima: {
      manha: climaRdo(condicoes.map((c) => c.clima_manha)), tarde: climaRdo(condicoes.map((c) => c.clima_tarde)),
      pluviometria: pl.length ? `${fmt(Math.max(...pl))} mm` : '--', horario: obra.horario_trabalho || '--',
    },
    efetivo: somarEfetivo(efetivo.map((x) => ({ categoria: x.categoria, empresa: x.empresa, descricao: x.descricao, quantidade: x.quantidade }))),
    atividades: lista.map((a) => {
      const ps = producao.filter((p) => p.atividade_id === a.id);
      const q = a.por_estrutura ? ps.length : ps.reduce((s2, p) => s2 + Number(p.quantidade), 0);
      const torres = ps.map((p) => estruturas.find((e) => e.id === p.estrutura_id)?.numero).filter(Boolean);
      const obs = ps.map((p) => p.observacao).filter(Boolean);
      return { codigo: a.codigo ?? '', grupo: a.grupo ?? '', nome: textoI18n(a.nome_i18n, idioma), unidade: unidadeRdo(a.unidade),
        quantidade: q ? fmt(q) : '--', descricao: [torres.join(', '), obs.join('; ')].filter(Boolean).join(' - ') };
    }),
    impedimentos: impedidas.map((i) => ({ rotulo: tx.t(`imp.tipo.${i.k}`), torres: i.n, pct: pct(i.n) })),
    totalImpedidas: totalImp, totalLiberadas: totalTorres - totalImp, totalTorres,
    comentarioContratada: rdo.comentario_contratada ?? '', comentarioContratante: rdo.comentario_contratante ?? '',
    fiscalizacao: m.areas.flatMap((a) => (a.semOcorrencia ? [`${a.nome}: ${tx.t('area.semOcorrencia')}`]
      : a.registros.map((r) => `${a.nome} - ${r.formulario} (${r.autor}): ${r.linhas.slice(0, 4).map((l) => `${l.rotulo}: ${l.valor}`).join('; ')}`))),
    ocorrencias: (m.ocorrencias ?? []).map((o) => ({ titulo: `${o.tipo}: ${o.titulo}`, area: o.area, gravidade: o.gravidade, status: o.status, prazo: o.prazo ?? '-' })),
    assinaturas: (m.config?.assinaturas ?? []).map((x) => { const [nome, ...cargo] = x.split('|'); return { nome: nome!.trim(), cargo: cargo.join('|').trim() }; }),
    fotos: m.areas.flatMap((a) => a.registros.flatMap((r) => r.fotos.map((f) => ({ path: f.path, legenda: `${a.nome} - ${r.linhas[0]?.valor ?? r.formulario}` })))),
    codigo: m.config?.codigo_documento ?? null, revisao: m.config?.revisao_documento ?? null,
    status: `${m.statusTexto}${m.versao ? ` - v${m.versao}` : ''}${m.parcial ? ` (${tx.t('rdo.parcial')})` : ''}`,
  };
}

export async function gerarPdfRdo(rdoId: string, idioma: string) {
  const m = await carregarModelo(rdoId, idioma);
  if (m.config?.layout === 'construtora') {
    const c = await carregarConstrutora(rdoId, idioma, m);
    const imagens = m.config.secoes.fotos === false ? {} : await carregarImagens(c.fotos.map((f) => f.path));
    if (m.config.secoes.fotos === false) c.fotos = [];
    const { gerarPdfConstrutora } = await import('./pdfConstrutora');
    return { modelo: m, doc: gerarPdfConstrutora(c, imagens, textos(idioma)) };
  }
  const imagens = m.config?.secoes.fotos === false || m.config?.secoes.registros === false ? {}
    : await carregarImagens(m.areas.flatMap((a) => a.registros.flatMap((r) => r.fotos.map((f) => f.path))));
  // Gerador carregado sob demanda: o PDF já exige internet (fotos vêm do servidor)
  const { gerarPdf } = await import('./pdf');
  return { modelo: m, doc: gerarPdf(m, imagens, textos(idioma)) };
}

/** Entrega o PDF pelo compartilhamento do aparelho; sem ele (ou cancelado), baixa o arquivo. */
async function entregarPdf(doc: { output(t: 'blob'): Blob; save(n: string): unknown }, nome: string, titulo: string) {
  const arquivo = new File([doc.output('blob')], nome, { type: 'application/pdf' });
  if (navigator.canShare?.({ files: [arquivo] })) {
    try { await navigator.share({ files: [arquivo], title: titulo }); return; } catch { /* cancelado: baixa */ }
  }
  doc.save(nome);
}

/** Compartilhamento nativo do aparelho; sem ele, abre o WhatsApp com o texto pronto (o envio é do usuário). */
async function entregarTexto(texto: string, titulo: string) {
  if (navigator.share) {
    try { await navigator.share({ text: texto, title: titulo }); return; } catch { /* cancelado */ return; }
  }
  window.open(`https://wa.me/?text=${encodeURIComponent(texto)}`, '_blank', 'noopener');
}

export async function baixarPdfRdo(rdoId: string, idioma: string) {
  const { modelo, doc } = await gerarPdfRdo(rdoId, idioma);
  await entregarPdf(doc, `RDO_${modelo.numero}.pdf`, `RDO ${modelo.numero}`);
}

export async function compartilharResumoRdo(rdoId: string, idioma: string) {
  const m = await carregarModelo(rdoId, idioma);
  await entregarTexto(resumoWhatsApp(m, textos(idioma)), `RDO ${m.numero}`);
}

// ------------------------------------------------------------------ relatório individual (v1.2)
/** Carrega o gerador de PDF com internet, para o relatório sair depois mesmo sem conexão. */
export function precarregarPdf() { void import('./pdf').catch(() => undefined); }

const nomeArquivo = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');

export async function gerarPdfIndividual(e: EntradaIndividual) {
  const tx = textos(e.idioma);
  const m = montarModeloIndividual(e, tx);
  const imagens = m.config?.secoes.fotos === false ? {} : await carregarImagens(m.areas.flatMap((a) => a.registros.flatMap((r) => r.fotos.map((f) => f.path))));
  const { gerarPdf } = await import('./pdf');
  return { modelo: m, doc: gerarPdf(m, imagens, tx) };
}

export async function baixarPdfIndividual(e: EntradaIndividual) {
  const { modelo, doc } = await gerarPdfIndividual(e);
  const quem = e.escopo === 'meus' ? e.usuario.nome : 'Area';
  const nome = `RDO_${nomeArquivo(`${e.obra.codigo}_${e.data}_${modelo.individual!.area}_${quem}`)}.pdf`;
  await entregarPdf(doc, nome, `${modelo.individual!.area} - ${modelo.data}`);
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
