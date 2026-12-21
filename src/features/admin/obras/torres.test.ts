import { describe, expect, it } from 'vitest';
import { interpretarTorres } from './torres';

describe('importação de torres colada da planilha', () => {
  it('aceita tab, ponto e vírgula, vírgula decimal e ignora cabeçalho', () => {
    const r = interpretarTorres('Número\tTipo\tLat\tLng\nT-001\tAncoragem\t-7,5512\t-45,2401\nT-002;Suspensão;;\n\n');
    expect(r.erros).toEqual([]);
    expect(r.torres).toEqual([
      { numero: 'T-001', tipo: 'Ancoragem', latitude: -7.5512, longitude: -45.2401 },
      { numero: 'T-002', tipo: 'Suspensão', latitude: null, longitude: null },
    ]);
  });
  it('aponta repetidas (inclusive já cadastradas) e coordenadas inválidas', () => {
    const r = interpretarTorres('T-001\nT-003;x;95;10\nt-001', ['T-001']);
    expect(r.torres).toHaveLength(0);
    expect(r.erros).toEqual(['linha 1: T-001 repetida', 'linha 2: coordenada inválida', 'linha 3: t-001 repetida']);
  });
});
