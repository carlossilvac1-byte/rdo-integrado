import type { Campo } from './esquema';

/** Texto curto de um valor para listas, PDF e WhatsApp. */
export function valorTexto(c: Campo, v: unknown, sim: string, nao: string, estruturas: { id: string; numero: string }[] = []): string {
  if (v === undefined || v === null || v === '') return '';
  if (c.tipo === 'sim_nao' || c.tipo === 'checkbox') return v ? sim : nao;
  if (c.tipo === 'selecao_multipla' && Array.isArray(v)) return v.join(', ');
  if (c.tipo === 'estrutura') return estruturas.find((e) => e.id === v)?.numero ?? '';
  if (c.tipo === 'localizacao' && typeof v === 'object') { const l = v as { lat: number; lng: number }; return `${l.lat}, ${l.lng}`; }
  if (c.tipo === 'data' && typeof v === 'string') { const [a, m, d] = v.split('-'); return `${d}/${m}/${a}`; }
  if (c.tipo === 'numero' && typeof v === 'number') return `${v.toLocaleString('pt-BR')}${c.unidade ? ` ${c.unidade}` : ''}`;
  return String(v);
}
