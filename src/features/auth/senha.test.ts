import { describe, expect, it } from 'vitest';
import { senhaValida } from './senha';

describe('senhaValida', () => {
  it('exige 10 caracteres com letras e números', () => {
    expect(senhaValida('abc123')).toBe(false);
    expect(senhaValida('abcdefghij')).toBe(false);
    expect(senhaValida('1234567890')).toBe(false);
    expect(senhaValida('obra2026segura')).toBe(true);
  });
});
