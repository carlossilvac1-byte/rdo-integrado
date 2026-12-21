import { describe, expect, it } from 'vitest';
import { vinculosParaEnvio } from './vinculos';

describe('vinculosParaEnvio', () => {
  it('converte "todas" (vazio) em nulo e mantém o perfil', () => {
    expect(vinculosParaEnvio([{ obra_id: '', area_id: 'a1', perfil_id: 'p1' }]))
      .toEqual([{ obra_id: null, area_id: 'a1', perfil_id: 'p1' }]);
  });
});
