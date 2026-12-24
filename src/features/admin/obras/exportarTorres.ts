/** Exporta as torres da obra para Excel (CSV com ; e BOM), com todas as colunas importadas. */
export interface TorreCompleta {
  id: string; numero: string; tipo: string | null; latitude: number | null; longitude: number | null; operacao: string | null; progressiva_m: number | null;
  utm_e: number | null; utm_n: number | null; utm_fuso: string | null; cota_m: number | null; deflexao: string | null; vao_vante_m: number | null;
  altura_util_m: number | null; altura_total_m: number | null; extensao_m: number | null; pe_referencia: string | null; dados: Record<string, unknown> | null;
}

const FIXAS = ['numero', 'operacao', 'tipo', 'progressiva_m', 'utm_e', 'utm_n', 'utm_fuso', 'latitude', 'longitude', 'cota_m', 'deflexao', 'vao_vante_m',
  'altura_util_m', 'altura_total_m', 'extensao_m', 'pe_referencia'] as const;

export function csvTorres(torres: TorreCompleta[], rotulo: (campo: string) => string): string {
  const extras = [...new Set(torres.flatMap((x) => Object.keys(x.dados ?? {})))];
  const esc = (v: unknown) => {
    if (v === null || v === undefined) return '';
    const s = typeof v === 'number' ? String(v).replace('.', ',') : String(v);
    return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const cab = [...FIXAS.map(rotulo), ...extras];
  const linhas = torres.map((x) => [...FIXAS.map((k) => {
    const v = x[k];
    return typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v) && k !== 'numero' ? Number(v) : v;
  }), ...extras.map((k) => x.dados?.[k])].map(esc).join(';'));
  return `\uFEFF${cab.map(esc).join(';')}\n${linhas.join('\n')}\n`;
}
