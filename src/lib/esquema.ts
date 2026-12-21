/**
 * Motor de formulários: tipos do esquema e validação no aparelho.
 * Espelha privado.validar_dados (servidor), que continua sendo a palavra final.
 */
export type TipoCampo =
  | 'texto' | 'texto_longo' | 'numero' | 'data' | 'hora' | 'selecao' | 'selecao_multipla'
  | 'sim_nao' | 'checkbox' | 'fotos' | 'documentos' | 'observacoes' | 'localizacao' | 'estrutura';

export const TIPOS_CAMPO: TipoCampo[] = [
  'texto', 'texto_longo', 'numero', 'data', 'hora', 'selecao', 'selecao_multipla',
  'sim_nao', 'checkbox', 'fotos', 'documentos', 'observacoes', 'localizacao', 'estrutura',
];

export type Textos = Record<string, string>;

export interface Campo {
  chave: string;
  tipo: TipoCampo;
  rotulo: Textos;
  ajuda?: Textos;
  obrigatorio?: boolean;
  opcoes?: string[];
  min?: number;
  max?: number;
  unidade?: string;
  indicador?: string;
  visivel_se?: { campo: string; igual: unknown };
}

export interface Secao { chave: string; titulo: Textos; campos: Campo[] }
export interface Esquema { secoes: Secao[] }
export type Dados = Record<string, unknown>;

export const ehAnexo = (t: TipoCampo) => t === 'fotos' || t === 'documentos';

export function campos(esquema: Esquema): Campo[] {
  return esquema.secoes.flatMap((s) => s.campos);
}

export function visivel(campo: Campo, dados: Dados): boolean {
  const c = campo.visivel_se;
  if (!c) return true;
  const v = dados[c.campo];
  return Array.isArray(v) ? v.includes(c.igual) : v === c.igual;
}

const vazio = (v: unknown) => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);

/** Remove valores de campos ocultos (o servidor recusa valor em campo oculto). */
export function limparOcultos(esquema: Esquema, dados: Dados): Dados {
  const out: Dados = {};
  for (const c of campos(esquema)) {
    if (ehAnexo(c.tipo)) continue;
    if (visivel(c, dados) && !vazio(dados[c.chave])) out[c.chave] = dados[c.chave];
  }
  return out;
}

export interface ErroCampo { chave: string; mensagem: string }

/**
 * Valida para ENVIO. `anexos` = quantidade de arquivos por campo.
 * Mensagens em pt-BR por padrão; a tela traduz pelos códigos.
 */
export function validar(esquema: Esquema, dados: Dados, anexos: Record<string, number> = {}): ErroCampo[] {
  const erros: ErroCampo[] = [];
  for (const c of campos(esquema)) {
    if (!visivel(c, dados)) continue;
    const v = dados[c.chave];
    if (ehAnexo(c.tipo)) {
      const n = anexos[c.chave] ?? 0;
      const min = Math.max(c.min ?? 1, 1);
      if (c.obrigatorio && n < min) erros.push({ chave: c.chave, mensagem: `minAnexos:${min}` });
      if (c.max !== undefined && n > c.max) erros.push({ chave: c.chave, mensagem: `maxAnexos:${c.max}` });
      continue;
    }
    if (vazio(v)) {
      if (c.obrigatorio) erros.push({ chave: c.chave, mensagem: 'obrigatorio' });
      continue;
    }
    switch (c.tipo) {
      case 'numero':
        if (typeof v !== 'number' || Number.isNaN(v)) erros.push({ chave: c.chave, mensagem: 'numeroInvalido' });
        else if (c.min !== undefined && v < c.min) erros.push({ chave: c.chave, mensagem: `minimo:${c.min}` });
        else if (c.max !== undefined && v > c.max) erros.push({ chave: c.chave, mensagem: `maximo:${c.max}` });
        break;
      case 'selecao':
        if (!c.opcoes?.includes(String(v))) erros.push({ chave: c.chave, mensagem: 'opcaoInvalida' });
        break;
      case 'selecao_multipla':
        if (!Array.isArray(v) || v.some((x) => !c.opcoes?.includes(String(x)))) erros.push({ chave: c.chave, mensagem: 'opcaoInvalida' });
        break;
      case 'hora':
        if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(v))) erros.push({ chave: c.chave, mensagem: 'horaInvalida' });
        break;
      case 'data':
        if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v))) erros.push({ chave: c.chave, mensagem: 'dataInvalida' });
        break;
      case 'texto':
        if (String(v).length > 500) erros.push({ chave: c.chave, mensagem: 'textoLongo' });
        break;
      case 'texto_longo': case 'observacoes':
        if (String(v).length > 5000) erros.push({ chave: c.chave, mensagem: 'textoLongo' });
        break;
      default:
        break;
    }
  }
  return erros;
}

/** Erros de estrutura do esquema (espelha privado.validar_esquema). */
export function validarEsquema(esquema: Esquema): string[] {
  const erros: string[] = [];
  const chaves: string[] = [];
  if (!esquema.secoes?.length) return ['semSecoes'];
  for (const s of esquema.secoes) {
    if (!s.titulo?.['pt-BR']?.trim()) erros.push('secaoSemTitulo');
    if (!s.campos.length) erros.push(`secaoSemCampos:${s.titulo?.['pt-BR'] ?? ''}`);
    for (const c of s.campos) {
      if (!/^[a-z][a-z0-9_]{0,60}$/.test(c.chave)) erros.push(`chaveInvalida:${c.chave}`);
      if (chaves.includes(c.chave)) erros.push(`chaveRepetida:${c.chave}`);
      if (!c.rotulo?.['pt-BR']?.trim()) erros.push(`semRotulo:${c.chave}`);
      if ((c.tipo === 'selecao' || c.tipo === 'selecao_multipla') && !c.opcoes?.length) erros.push(`semOpcoes:${c.chave}`);
      if (c.visivel_se && !chaves.includes(c.visivel_se.campo)) erros.push(`condicaoInvalida:${c.chave}`);
      chaves.push(c.chave);
    }
  }
  return erros;
}

/** Gera chave a partir do rótulo: "Horas trabalhadas" → "horas_trabalhadas". */
export function chaveDoRotulo(rotulo: string): string {
  const base = rotulo.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 50);
  return /^[a-z]/.test(base) ? base : `campo_${base}`.replace(/_+$/, '');
}
