/** Regras da atividade no aparelho (espelha privado.validar_nucleo) e texto dos campos. */
import type { Nucleo } from '@/offline/db';
import type { Atividade } from './producao';

export const SITUACOES = ['concluida', 'em_andamento', 'paralisada'] as const;
export const UNIDADES = ['un', 'm', 'm²', 'm³', 'km', 't', 'kg', 'torre', 'vb'] as const;

export function limparNucleo(n: Nucleo): Nucleo {
  const out = Object.fromEntries(Object.entries(n).filter(([, v]) => v !== undefined && v !== null && v !== '')) as Nucleo;
  if (out.situacao !== 'paralisada' && !out.houve_paralisacao) { delete out.motivo_paralisacao; delete out.horas_paralisadas; }
  return out;
}

/** O que falta para enviar. Devolve chaves de i18n (atv.falta.*). */
export function faltasNucleo(n: Nucleo, atividade: Pick<Atividade, 'area_id' | 'por_estrutura'> | undefined, area: string): string[] {
  const f: string[] = [];
  if (!n.atividade_id && !n.atividade_texto?.trim()) f.push('atividade');
  if (!n.situacao) f.push('situacao');
  if (atividade && atividade.area_id === area) {
    if (atividade.por_estrutura && !n.estrutura_id) f.push('torre');
    if (!atividade.por_estrutura && (n.situacao === 'concluida' || n.situacao === 'em_andamento') && n.quantidade_executada === undefined) f.push('quantidade');
  }
  if ((n.situacao === 'paralisada' || n.houve_paralisacao) && !n.motivo_paralisacao?.trim()) f.push('motivo');
  return f;
}

/** Copia para outra torre: leva tudo, menos a torre, a quantidade e a situação de paralisação. */
export function duplicarNucleo(n: Nucleo): Nucleo {
  const resto = { ...n };
  for (const k of ['estrutura_id', 'quantidade_executada', 'houve_paralisacao', 'motivo_paralisacao', 'horas_paralisadas', 'observacoes'] as const) delete resto[k];
  return resto;
}

const semAcento = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** Busca por palavras em qualquer ordem, sem acento ("lanc cond" acha "Lançamento - Condutor"). */
export function casaBusca(texto: string, busca: string): boolean {
  const t = semAcento(texto);
  return semAcento(busca).split(/\s+/).filter(Boolean).every((p) => t.includes(p));
}

/** Atividades do bloco: catálogo do bloco, ou da obra; sem catálogo definido, todas as ativas. */
export function atividadesDoBloco<T extends Pick<Atividade, 'ativa' | 'catalogo'>>(lista: T[], catalogoBloco: string | null | undefined, catalogoObra: string | null | undefined): T[] {
  const cat = catalogoBloco || catalogoObra;
  const ativas = lista.filter((a) => a.ativa);
  return cat ? ativas.filter((a) => a.catalogo === cat) : ativas;
}
