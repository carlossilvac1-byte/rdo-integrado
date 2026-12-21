import { describe, expect, it } from 'vitest';
import type { Contexto } from '@/lib/permissions';
import { menuVisivel } from './menu';

const ctx = (permissoes: string[]): Contexto => ({
  usuario: { id: 'u', email: 'u@x', nome: 'U', idioma: 'pt-BR', superadmin: false, status: 'ativo' },
  organizacoes: [{ id: 'o', slug: 'o', nome: 'O', logo_path: null, idiomas: ['pt-BR'], status: 'ativo', permissoes }],
  vinculos: [],
});

describe('menu por permissão', () => {
  it('técnico não vê Acessos', () => {
    expect(menuVisivel(ctx([]), 'o').map((i) => i.id)).toEqual(['inicio', 'configuracoes']);
  });
  it('administrador de usuários vê Acessos', () => {
    expect(menuVisivel(ctx(['admin.usuarios']), 'o').map((i) => i.id)).toContain('acessos');
  });
  it('admin de outra área administrativa não vê Acessos', () => {
    expect(menuVisivel(ctx(['admin.obras']), 'o').map((i) => i.id)).not.toContain('acessos');
  });
});
