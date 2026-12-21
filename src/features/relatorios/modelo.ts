/** Modelo de dados do relatório (independente de PDF ou WhatsApp). */
import type { Campo, Esquema } from '@/lib/esquema';
import { campos, ehAnexo } from '@/lib/esquema';
import { valorTexto } from '@/lib/valores';

export interface LinhaRel { rotulo: string; valor: string }
export interface FotoRel { path: string; legenda: string; mime: string }
export interface RegistroRel { formulario: string; versao: number; autor: string; linhas: LinhaRel[]; fotos: FotoRel[] }
export interface AreaRel { nome: string; status: string; statusTexto: string; semOcorrencia: boolean; observacao: string | null; motivoDevolucao: string | null; registros: RegistroRel[] }
export interface TransicaoRel { em: string; alvo: string; de: string; para: string; ator: string; justificativa: string | null }

export interface ModeloRdo {
  organizacao: string;
  obraCodigo: string;
  obraNome: string;
  numero: string;
  data: string;            // dd/mm/aaaa
  status: string;
  statusTexto: string;
  parcial: boolean;
  justificativa: string | null;
  versao: number;
  emitidoEm: string;
  areas: AreaRel[];
  historico: TransicaoRel[];
}

export interface Textos { sim: string; nao: string; t: (chave: string, opcoes?: Record<string, unknown>) => string }

/** Linhas legíveis de um registro, na ordem do formulário. */
export function linhasDoRegistro(esquema: Esquema, dados: Record<string, unknown>, rotulo: (c: Campo) => string,
  tx: Textos, estruturas: { id: string; numero: string }[]): LinhaRel[] {
  return campos(esquema).filter((c) => !ehAnexo(c.tipo))
    .map((c) => ({ rotulo: rotulo(c), valor: valorTexto(c, dados[c.chave], tx.sim, tx.nao, estruturas) }))
    .filter((l) => l.valor !== '');
}

const ICONE: Record<string, string> = { aprovado: '✅', pendente_validacao: '⏳', em_preenchimento: '✏️', devolvido: '↩️', nao_iniciado: '⬜' };

/** Resumo em texto para WhatsApp (negrito com *asteriscos*). */
export function resumoWhatsApp(m: ModeloRdo, tx: Textos): string {
  const aprovadas = m.areas.filter((a) => a.status === 'aprovado').length;
  const linhas = [
    `*RDO ${m.numero}* - ${m.obraNome}`,
    `${tx.t('rel.data')}: ${m.data} - ${tx.t('rel.status')}: ${m.statusTexto}${m.parcial ? ` (${tx.t('rdo.parcial')})` : ''}`,
    `${tx.t('rel.areasAprovadas')}: ${aprovadas}/${m.areas.length}`,
    '',
    ...m.areas.map((a) => {
      const extra = a.semOcorrencia ? ` - ${tx.t('area.semOcorrencia')}` : a.registros.length ? ` - ${tx.t('rel.registrosN', { count: a.registros.length })}` : '';
      return `${ICONE[a.status] ?? '•'} ${a.nome}: ${a.statusTexto}${extra}`;
    }),
  ];
  const destaques = m.areas.flatMap((a) => a.registros.slice(0, 2).map((r) => `• ${a.nome}: ${r.linhas.slice(0, 3).map((l) => `${l.rotulo} ${l.valor}`).join('; ')}`));
  if (destaques.length) linhas.push('', `*${tx.t('rel.destaques')}*`, ...destaques.slice(0, 6));
  const pend = m.areas.filter((a) => a.status !== 'aprovado').map((a) => a.nome);
  if (pend.length) linhas.push('', `*${tx.t('rel.pendencias')}*: ${pend.join(', ')}`);
  if (m.justificativa) linhas.push(`${tx.t('rdo.justificativa')}: ${m.justificativa}`);
  linhas.push('', `_${tx.t('rel.geradoPor')} ${m.emitidoEm}_`);
  return linhas.join('\n');
}
