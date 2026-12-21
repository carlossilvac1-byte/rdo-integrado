import { describe, expect, it } from 'vitest';
import { dimensoes, extensao, tipoPelaAssinatura } from './fotos';

const buf = (...b: number[]) => new Uint8Array([...b, ...new Array(12).fill(0)]).buffer;

describe('arquivos de evidência', () => {
  it('reconhece o tipo pela assinatura, não pela extensão', () => {
    expect(tipoPelaAssinatura(buf(0xff, 0xd8, 0xff, 0xe0))).toBe('image/jpeg');
    expect(tipoPelaAssinatura(buf(0x89, 0x50, 0x4e, 0x47))).toBe('image/png');
    expect(tipoPelaAssinatura(buf(0x25, 0x50, 0x44, 0x46))).toBe('application/pdf');
    expect(tipoPelaAssinatura(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]).buffer)).toBe('image/webp');
    expect(tipoPelaAssinatura(buf(0x4d, 0x5a))).toBeNull(); // executável disfarçado
  });
  it('reduz para lado maior de 1600 px sem ampliar fotos pequenas', () => {
    expect(dimensoes(4000, 3000)).toEqual({ w: 1600, h: 1200 });
    expect(dimensoes(3000, 4000)).toEqual({ w: 1200, h: 1600 });
    expect(dimensoes(800, 600)).toEqual({ w: 800, h: 600 });
  });
  it('extensão coerente com o tipo', () => {
    expect(extensao('image/jpeg')).toBe('jpg');
    expect(extensao('application/pdf')).toBe('pdf');
  });
});
