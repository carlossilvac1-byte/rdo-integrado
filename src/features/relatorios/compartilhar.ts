/** Monta o modelo a partir do Supabase e entrega PDF / resumo pelo compartilhamento nativo. */
import i18n, { textoI18n } from '@/i18n';
import { dataBr, numeroRdo, obterVersao, urlsAssinadas, type Anexo, type RdoArea, type RegistroServidor } from '@/lib/dados';
import { campos } from '@/lib/esquema';
import { supabase } from '@/lib/supabase';
import { aplicarConfig, linhasDoRegistro, resumoWhatsApp, type ModeloRdo, type Textos } from './modelo';
import { configEfetiva, modeloVigente, obterModelos } from './config';
import { obterAtividades } from '@/lib/producao';
import type { ImagemRel } from './pdf';

const ok = <T>(r: { data: T | null; error: unknown }): T => { if (r.error) throw r.error; return r.data as T; };

function textos(idioma: string): Textos {
  const t = i18n.getFixedT(idioma);
  return { sim: t('form.sim'), nao: t('form.nao'), t: (k, o) => String(t(k, (o ?? {}) as any)) };
}

export async function carregarModelo(rdoId: string, idioma: string): Promise<ModeloRdo> {
  const tx = textos(idioma);
  const rdo = ok(await supabase.from('rdos').select('*').eq('id', rdoId).single()) as any;
  const [obra, org, areas, ras, regs, est, pessoas] = await Promise.all([
    supabase.from('obras').select('codigo,nome').eq('id', rdo.obra_id).single().then(ok) as Promise<any>,
    supabase.from('organizacoes').select('nome,nome_exibicao').eq('id', rdo.organizacao_id).single().then(ok) as Promise<any>,
    supabase.from('areas').select('id,chave,nome_i18n,ordem,ativa').eq('organizacao_id', rdo.organizacao_id).order('ordem').then(ok) as Promise<any[]>,
    supabase.from('rdo_areas').select('*').eq('rdo_id', rdoId).then(ok) as Promise<RdoArea[]>,
    supabase.from('registros').select('id,rdo_area_id,area_id,formulario_versao_id,dados,revisao,autor_id,criado_em,atualizado_em').eq('rdo_id', rdoId).is('excluido_em', null).order('criado_em').then(ok) as Promise<RegistroServidor[]>,
    supabase.from('estruturas').select('id,numero').eq('obra_id', rdo.obra_id).then(ok) as Promise<{ id: string; numero: string }[]>,
    supabase.rpc('participantes_rdo', { p_rdo: rdoId }).then(ok) as Promise<{ id: string; nome: string }[]>,
  ]);
  const [modelos, atividades, producao, ocorrencias] = await Promise.all([
    obterModelos(rdo.organizacao_id).catch(() => []),
    obterAtividades(rdo.organizacao_id).catch(() => []),
    supabase.from('producao').select('area_id,atividade_id,estrutura_id,quantidade,observacao,criado_em').eq('rdo_id', rdoId).is('excluido_em', null).order('criado_em').then(ok) as Promise<any[]>,
    supabase.from('ocorrencias').select('tipo,titulo,categoria,gravidade,status,area_id,prazo,responsavel_id,responsavel_nome').eq('obra_id', rdo.obra_id)
      .eq('data_ocorrencia', rdo.data).is('excluido_em', null).order('criado_em').then(ok) as Promise<any[]>,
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
    status: rdo.status,
    statusTexto: tx.t(`rdo.status.${rdo.status}`),
    parcial: rdo.parcial,
    justificativa: rdo.justificativa,
    versao: rdo.versao_atual,
    emitidoEm: new Date().toLocaleString(idioma, { dateStyle: 'short', timeStyle: 'short' }),
    areas: ordemAreas.map((a) => {
      const ra = ras.find((r) => r.area_id === a.id);
      const status = ra?.status ?? 'nao_iniciado';
      return {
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
    ocorrencias: ocorrencias.map((o) => ({
      tipo: tx.t(`oc.tipo.${o.tipo}`), titulo: o.titulo, categoria: tx.t(`oc.categoria.${o.categoria}`), gravidade: tx.t(`oc.gravidade.${o.gravidade}`),
      gravidadeChave: o.gravidade, status: tx.t(`oc.status.${o.status}`), area: nomeArea(o.area_id), prazo: o.prazo ? dataBr(o.prazo, idioma) : null,
      responsavel: o.responsavel_nome ?? (o.responsavel_id ? nomePessoa(o.responsavel_id) : null),
    })),
  });
}

/** Baixa e reduz as fotos para o PDF (lado maior 1000 px). Foto que falhar vira aviso no PDF. */
async function carregarImagens(paths: string[]): Promise<Record<string, ImagemRel>> {
  const urls = await urlsAssinadas(paths);
  const out: Record<string, ImagemRel> = {};
  await Promise.all(paths.map(async (p) => {
    try {
      const blob = await (await fetch(urls[p]!)).blob();
      const bmp = await createImageBitmap(blob);
      const k = Math.min(1, 1000 / Math.max(bmp.width, bmp.height));
      const c = document.createElement('canvas');
      c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
      c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
      out[p] = { dataUrl: c.toDataURL('image/jpeg', 0.72), w: c.width, h: c.height };
    } catch { /* indisponível: o PDF informa */ }
  }));
  return out;
}

export async function gerarPdfRdo(rdoId: string, idioma: string) {
  const m = await carregarModelo(rdoId, idioma);
  const imagens = m.config?.secoes.fotos === false || m.config?.secoes.registros === false ? {}
    : await carregarImagens(m.areas.flatMap((a) => a.registros.flatMap((r) => r.fotos.map((f) => f.path))));
  // Gerador carregado sob demanda: o PDF já exige internet (fotos vêm do servidor)
  const { gerarPdf } = await import('./pdf');
  return { modelo: m, doc: gerarPdf(m, imagens, textos(idioma)) };
}

export async function baixarPdfRdo(rdoId: string, idioma: string) {
  const { modelo, doc } = await gerarPdfRdo(rdoId, idioma);
  const nome = `RDO_${modelo.numero}.pdf`;
  const arquivo = new File([doc.output('blob')], nome, { type: 'application/pdf' });
  if (navigator.canShare?.({ files: [arquivo] })) {
    try { await navigator.share({ files: [arquivo], title: `RDO ${modelo.numero}` }); return; } catch { /* cancelado: baixa */ }
  }
  doc.save(nome);
}

export async function compartilharResumoRdo(rdoId: string, idioma: string) {
  const m = await carregarModelo(rdoId, idioma);
  const texto = resumoWhatsApp(m, textos(idioma));
  // Compartilhamento nativo do aparelho; sem ele, abre o WhatsApp com o texto pronto (envio é do usuário).
  if (navigator.share) {
    try { await navigator.share({ text: texto, title: `RDO ${m.numero}` }); return; } catch { /* cancelado */ return; }
  }
  window.open(`https://wa.me/?text=${encodeURIComponent(texto)}`, '_blank', 'noopener');
}
