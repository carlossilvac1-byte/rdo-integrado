/**
 * Relatório individual do fiscal (ou da área, para quem trata a área).
 * Montado só com o que já está no aparelho (fila + cópia do servidor):
 * funciona sem internet e não depende do andamento das outras áreas.
 */
import type { Esquema } from '@/lib/esquema';
import { campos } from '@/lib/esquema';
import type { Atividade, LinhaProducao } from '@/lib/producao';
import type { Ocorrencia } from '@/lib/ocorrencias';
import type { CondicoesDados } from '@/offline/db';
import { configEfetiva, type ConfigRelatorio } from './config';
import { dadosDoc } from './construtora';
import { aplicarConfig, linhasDoRegistro, type CondicaoRel, type ModeloRdo, type Textos } from './modelo';

type I18n = Record<string, string> | null | undefined;
const texto = (v: I18n, idioma: string) => (v ? v[idioma] ?? v['pt-BR'] ?? Object.values(v)[0] ?? '' : '');

export interface RegistroInd { id: string; versao: string; dados: Record<string, unknown>; autorId: string | null }
export interface FotoInd { registroId: string; chave: string; campo: string; mime: string }
export interface CondicaoInd extends CondicoesDados { autorId: string | null }

export interface EntradaIndividual {
  idioma: string;
  organizacao: string;
  obra: { codigo: string; nome: string };
  numero: string | null;           // "TN13-0001" ou null se o RDO ainda não abriu no servidor
  data: string;                    // AAAA-MM-DD
  dataTexto: string;               // dd/mm/aaaa
  area: { chave: string; nome: I18n };
  status: string;
  semOcorrencia: boolean;
  observacao: string | null;
  usuario: { id: string; nome: string };
  escopo: 'meus' | 'area';
  registros: RegistroInd[];
  versoes: Record<string, { numero: number; esquema: Esquema; formulario: I18n }>;
  fotos: FotoInd[];                // chave = "local:<id>" (no aparelho) ou caminho no servidor
  producao: LinhaProducao[];
  atividades: Atividade[];
  estruturas: { id: string; numero: string }[];
  ocorrencias: Ocorrencia[];
  condicoes: CondicaoInd[];
  pessoas: { id: string; nome: string }[];
  naFila: number;
  config?: ConfigRelatorio | null;
  emitidoEm: string;
  obraDoc?: Parameters<typeof dadosDoc>[0];
}

/** Do escopo "meus": item sem autor é do aparelho (ainda não subiu), logo é do próprio fiscal. */
const meu = (autor: string | null | undefined, eu: string) => !autor || autor === eu;

export function textoCondicoes(c: CondicoesDados, tx: Textos) {
  return {
    manha: c.clima_manha ? tx.t(`cond.clima.${c.clima_manha}`) : '',
    tarde: c.clima_tarde ? tx.t(`cond.clima.${c.clima_tarde}`) : '',
    condicao: c.condicao ? tx.t(`cond.condicaoOp.${c.condicao}`) : '',
    efetivo: c.efetivo !== null && c.efetivo !== undefined ? String(c.efetivo) : '',
    pluviometria: c.pluviometria_mm !== null && c.pluviometria_mm !== undefined ? `${String(c.pluviometria_mm).replace('.', ',')} mm` : '',
    observacao: c.observacao?.trim() || null,
  };
}

export function montarModeloIndividual(e: EntradaIndividual, tx: Textos): ModeloRdo {
  const eu = e.usuario.id;
  const filtra = <T>(lista: T[], autor: (x: T) => string | null | undefined) => (e.escopo === 'meus' ? lista.filter((x) => meu(autor(x), eu)) : lista);
  const nomePessoa = (id: string | null | undefined) => (!id || id === eu ? e.usuario.nome : e.pessoas.find((p) => p.id === id)?.nome ?? '-');
  const nomeArea = texto(e.area.nome, e.idioma);
  const registros = filtra(e.registros, (r) => r.autorId).filter((r) => e.versoes[r.versao]).map((r) => {
    const v = e.versoes[r.versao]!;
    return {
      id: r.id, formulario: texto(v.formulario, e.idioma), versao: v.numero, autor: nomePessoa(r.autorId),
      linhas: linhasDoRegistro(v.esquema, r.dados, (c) => texto(c.rotulo, e.idioma), tx, e.estruturas),
      fotos: e.fotos.filter((f) => f.registroId === r.id).map((f) => ({
        path: f.chave, mime: f.mime, legenda: texto(campos(v.esquema).find((c) => c.chave === f.campo)?.rotulo, e.idioma),
      })),
    };
  });
  const atv = (id: string) => e.atividades.find((a) => a.id === id);
  const condicoes: CondicaoRel[] = filtra(e.condicoes, (c) => c.autorId)
    .filter((c) => c.clima_manha || c.clima_tarde || c.condicao || c.efetivo !== null || (c.pluviometria_mm ?? null) !== null || c.observacao?.trim())
    .map((c) => ({ area: nomeArea, fiscal: nomePessoa(c.autorId), ...textoCondicoes(c, tx) }));
  const ocorrencias = filtra(e.ocorrencias, (o) => o.autor_id).filter((o) => o.data_ocorrencia === e.data);
  const modelo: ModeloRdo = {
    config: configEfetiva(e.config), idioma: e.idioma,
    organizacao: e.organizacao, obraCodigo: e.obra.codigo, obraNome: e.obra.nome,
    numero: e.numero ?? '', data: e.dataTexto,
    status: e.status, statusTexto: tx.t(`area.status.${e.status}`), parcial: false, justificativa: null, versao: 0,
    emitidoEm: e.emitidoEm,
    areas: [{
      chave: e.area.chave, nome: nomeArea, status: e.status, statusTexto: tx.t(`area.status.${e.status}`),
      semOcorrencia: e.semOcorrencia, observacao: e.observacao, motivoDevolucao: null, registros,
    }],
    historico: [],
    producao: filtra(e.producao, (p) => (p.local ? null : p.autor_id)).map((p) => {
      const a = atv(p.atividade_id);
      return { area: nomeArea, atividade: texto(a?.nome_i18n, e.idioma), unidade: a?.unidade ?? '',
        torre: e.estruturas.find((x) => x.id === p.estrutura_id)?.numero ?? null, quantidade: p.quantidade,
        quantidadeTexto: p.quantidade.toLocaleString(e.idioma, { maximumFractionDigits: 3 }), observacao: p.observacao };
    }),
    ocorrencias: ocorrencias.map((o) => ({
      tipo: tx.t(`oc.tipo.${o.tipo}`), titulo: o.titulo, categoria: tx.t(`oc.categoria.${o.categoria}`), gravidade: tx.t(`oc.gravidade.${o.gravidade}`),
      gravidadeChave: o.gravidade, status: tx.t(`oc.status.${o.status}`), area: nomeArea, prazo: o.prazo ? o.prazo.split('-').reverse().join('/') : null,
      responsavel: o.responsavel_nome ?? (o.responsavel_id ? nomePessoa(o.responsavel_id) : null),
    })),
    condicoes,
    individual: { fiscal: e.usuario.nome, area: nomeArea, escopo: e.escopo, naFila: e.naFila },
    doc: dadosDoc(e.obraDoc, e.data, e.idioma, filtra(e.condicoes, (c) => c.autorId)),
  };
  // O relatório individual não filtra áreas pelo modelo: é sempre a área do fiscal
  const cfg = modelo.config!;
  return { ...aplicarConfig({ ...modelo, config: { ...cfg, areas: null } }), config: cfg };
}
