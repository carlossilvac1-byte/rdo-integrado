import { readFileSync } from 'node:fs';
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { detectar, extrair, normalizar, numeroBr, sugerirAba } from './mapear';
import { utmParaLatLon } from './utm';
import { ErroPlanilha, lerXlsx, referencia } from './xlsx';

const arquivo = readFileSync('tests/fixtures/lista-construcao.xlsx');

describe('leitor de .xlsx', () => {
  it('lê as abas, valores e células mescladas', () => {
    const abas = lerXlsx(arquivo);
    expect(abas.map((a) => a.nome)).toEqual(['CRL', 'DADOS', 'LISTA DE CONSTRUÇÃO 0T']);
    const lista = abas[2]!;
    expect(lista.grade[10]![0]).toBe('1/1');
    expect(lista.grade[10]![3]).toBe(1000.5);
    expect(lista.mescladas).toContainEqual({ r1: 6, c1: 0, r2: 6, c2: 1 });
  });
  it('recusa arquivo que não é .xlsx e zip sem pasta de trabalho', () => {
    expect(() => lerXlsx(new TextEncoder().encode('a;b;c'))).toThrow(ErroPlanilha);
    expect(() => lerXlsx(zipSync({ 'leia.txt': strToU8('x') }))).toThrow(/sem pasta de trabalho/);
  });
  it('converte referências de célula', () => {
    expect(referencia('A1')).toEqual({ r: 0, c: 0 });
    expect(referencia('AH12')).toEqual({ r: 11, c: 33 });
  });
});

describe('reconhecimento da Lista de Construção', () => {
  const abas = lerXlsx(arquivo);
  const aba = abas.find((a) => a.nome === sugerirAba(abas))!;
  const det = detectar(aba)!;

  it('sugere a aba certa e acha cabeçalho e primeira linha de dados', () => {
    expect(aba.nome).toBe('LISTA DE CONSTRUÇÃO 0T');
    expect(det.linhaCabecalho).toBe(5);
    expect(det.primeiraLinha).toBe(10);
  });

  it('mapeia as colunas principais pelo nome, ignorando os pontos críticos', () => {
    const letra = (i: number | null) => det.colunas.find((c) => c.indice === i)?.letra;
    expect(Object.fromEntries(Object.entries(det.mapa).map(([k, v]) => [k, letra(v)]))).toEqual({
      numero: 'A', operacao: 'B', progressiva_m: 'D', utm_e: 'E', utm_n: 'F', latitude: undefined, longitude: undefined, cota_m: 'G',
      deflexao: 'H', vao_vante_m: 'I', tipo: 'P', altura_util_m: 'Q', altura_total_m: 'R', extensao_m: 'U', pe_referencia: 'W',
    });
  });

  it('extrai uma linha por torre, com números no formato brasileiro e o resto em "dados"', () => {
    const { estruturas, avisos } = extrair(aba, det, det.mapa, '23S');
    expect(avisos).toEqual([]);
    expect(estruturas.map((e) => e.numero)).toEqual(['1/1', '2/1', '3/1', '4/1', '4/2', '5/1', '6/1', '7/1']);
    const t = estruturas[0]!;
    expect(t).toMatchObject({ tipo: 'S1', progressiva_m: 1000.5, utm_e: 500100.25, utm_n: 9200000.5, utm_fuso: '23S', cota_m: 300.1,
      vao_vante_m: 450.25, altura_util_m: 40.5, altura_total_m: 50.5, extensao_m: 12, pe_referencia: 'C' });
    expect(t.latitude).toBeCloseTo(-7.23, 1);
    expect(t.longitude).toBeCloseTo(-45.0, 1);
    expect(estruturas[2]!.deflexao).toBe('1° 10\' 20.00" D');
    expect(estruturas[7]!.progressiva_m).toBe(4531.25);
    const dados = Object.entries(t.dados);
    expect(dados.find(([k]) => /PERNAS.*\/ A$/.test(k))?.[1]).toBe(7.5);
    expect(dados.find(([k]) => /TIPO DE FUNDAÇÃO.*\/ C$/.test(k))?.[1]).toBe('TB-2');
    expect(dados.find(([k]) => /DELTA H/.test(k))?.[1]).toBe(0.3);
    expect(Object.keys(estruturas[2]!.dados).find((k) => /PERNAS.*\/ A$/.test(k))).toBeDefined();
    expect(Object.values(estruturas[2]!.dados)).toContain('10,50');
  });

  it('fuso errado: coordenadas fora do Brasil não são gravadas e geram aviso', () => {
    const { estruturas, avisos } = extrair(aba, det, det.mapa, '23N');
    expect(estruturas.every((e) => e.latitude === null)).toBe(true);
    expect(avisos.join()).toMatch(/fora do Brasil/);
  });

  it('mapa ajustado pela pessoa é respeitado', () => {
    const { estruturas } = extrair(aba, det, { ...det.mapa, tipo: null, altura_util_m: null }, null);
    expect(estruturas[0]).toMatchObject({ tipo: null, altura_util_m: null, latitude: null, utm_fuso: null });
    expect(Object.keys(estruturas[0]!.dados).some((k) => /^ESTRUTURAS \/ TIPO$/.test(k))).toBe(true);
  });
});

describe('auxiliares', () => {
  it('números no formato brasileiro', () => {
    expect(numeroBr('261.538,37')).toBe(261538.37);
    expect(numeroBr('10,50')).toBe(10.5);
    expect(numeroBr(7.5)).toBe(7.5);
    expect(numeroBr('SP5')).toBeNull();
  });
  it('normaliza rótulos', () => {
    expect(normalizar('ALTURA ÚTIL (m)  (VER NOTA 1)')).toBe('ALTURA UTIL (M)');
  });
  it('UTM → latitude/longitude (ponto conhecido em Teresina, 23S)', () => {
    const p = utmParaLatLon(742000, 9437000, 23, 'S');
    expect(p.latitude).toBeCloseTo(-5.08, 1);
    expect(p.longitude).toBeCloseTo(-42.81, 1);
  });
});
