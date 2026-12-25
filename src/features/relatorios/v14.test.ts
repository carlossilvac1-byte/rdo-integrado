import { describe, expect, it } from 'vitest';
import { somarEfetivo } from '@/lib/efetivo';
import { climaRdo, compararCodigo, dataCurta, diasRestantes, unidadeRdo } from './construtora';


describe('RDO no layout da construtora (v1.4)', () => {
  it('clima: vale o pior do dia nas caixas Bom/Parcial/Chuva', () => {
    expect(climaRdo(['bom', 'bom'])).toBe('bom');
    expect(climaRdo(['bom', 'nublado'])).toBe('parcial');
    expect(climaRdo(['nublado', 'chuva_forte', null])).toBe('chuva');
    expect(climaRdo([null, ''])).toBeNull();
  });
  it('itens em ordem numérica; unidades e datas como no RDO', () => {
    expect(['11.4.2', '2.1', '10.1', '1.1', '11.1.1'].sort(compararCodigo)).toEqual(['1.1', '2.1', '10.1', '11.1.1', '11.4.2']);
    expect([unidadeRdo('torre'), unidadeRdo('km'), unidadeRdo('un')]).toEqual(['Tr', 'Km', '--']);
    expect(dataCurta('2026-08-14')).toBe('14/08/26');
    expect(diasRestantes('2026-08-14', '2026-08-31')).toBe('17');
    expect(diasRestantes('2026-09-14', '2026-08-31')).toBe('0');
    expect(diasRestantes('2026-08-14', null)).toBe('--');
  });
  it('efetivo somado por empresa + função (maiúsculas, sem espaços)', () => {
    const e = somarEfetivo([{ categoria: 'direta', empresa: 'Empresa X', descricao: 'Ajudante geral', quantidade: 11 }, { categoria: 'direta', empresa: 'empresa x ', descricao: 'ajudante geral', quantidade: 3 }]);
    expect(e).toEqual([{ categoria: 'direta', empresa: 'EMPRESA X', descricao: 'AJUDANTE GERAL', quantidade: 14 }]);
  });
});
