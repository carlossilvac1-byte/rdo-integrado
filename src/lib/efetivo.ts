import type { LinhaEfetivo } from '@/offline/db';

/** Soma por categoria + empresa + descrição (como no RDO da construtora). */
export function somarEfetivo(linhas: LinhaEfetivo[]): LinhaEfetivo[] {
  const m = new Map<string, LinhaEfetivo>();
  for (const l of linhas) {
    const empresa = l.empresa.trim().toUpperCase(); const descricao = l.descricao.trim().toUpperCase();
    const k = `${l.categoria}|${empresa}|${descricao}`;
    const g = m.get(k) ?? { categoria: l.categoria, empresa, descricao, quantidade: 0 };
    g.quantidade += l.quantidade;
    m.set(k, g);
  }
  return [...m.values()].sort((a, b) => a.empresa.localeCompare(b.empresa) || a.descricao.localeCompare(b.descricao));
}
