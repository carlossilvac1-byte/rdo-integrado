import { describe, expect, it } from 'vitest';
import en from './locales/en.json';
import es from './locales/es.json';
import ptBR from './locales/pt-BR.json';
import { textoI18n } from './index';

function chaves(obj: Record<string, unknown>, prefixo = ''): string[] {
  return Object.entries(obj).flatMap(([k, v]) =>
    v && typeof v === 'object' ? chaves(v as Record<string, unknown>, `${prefixo}${k}.`) : [`${prefixo}${k}`]);
}

describe('traduções', () => {
  it('es e en têm exatamente as mesmas chaves que pt-BR', () => {
    const base = chaves(ptBR).sort();
    expect(chaves(es).sort()).toEqual(base);
    expect(chaves(en).sort()).toEqual(base);
  });
  it('nenhum texto vazio', () => {
    for (const arquivo of [ptBR, es, en]) {
      const vazios = chaves(arquivo).filter((k) => {
        const v = k.split('.').reduce<any>((o, p) => o[p], arquivo);
        return typeof v !== 'string' || v.trim() === '';
      });
      expect(vazios).toEqual([]);
    }
  });
  it('texto configurável cai para pt-BR quando falta o idioma', () => {
    expect(textoI18n({ 'pt-BR': 'Engenharia', es: 'Ingeniería' }, 'es')).toBe('Ingeniería');
    expect(textoI18n({ 'pt-BR': 'Engenharia' }, 'en')).toBe('Engenharia');
    expect(textoI18n(null)).toBe('');
  });
});
