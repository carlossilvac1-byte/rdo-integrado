import { describe, expect, it } from 'vitest';
import type { Contexto } from '@/lib/permissions';
import { menuVisivel } from './menu';

const ctx = (permissoes: string[], vinculo: string[] = []): Contexto => ({
  usuario: { id: 'u', email: 'u@x', nome: 'U', idioma: 'pt-BR', superadmin: false, status: 'ativo' },
  organizacoes: [{ id: 'o', slug: 'o', nome: 'O', logo_path: null, idiomas: ['pt-BR'], status: 'ativo', permissoes }],
  vinculos: vinculo.length ? [{ organizacao_id: 'o', obra_id: 'ob', area_id: null, permissoes: vinculo }] : [],
});

describe('menu por permissão', () => {
  it('técnico vê Início, RDOs e Configurações', () => {
    expect(menuVisivel(ctx([], ['obra.ver', 'registro.preencher']), 'o').map((i) => i.id)).toEqual(['inicio', 'rdos', 'configuracoes']);
  });
  it('sem vínculo de obra não vê RDOs', () => {
    expect(menuVisivel(ctx([]), 'o').map((i) => i.id)).toEqual(['inicio', 'configuracoes']);
  });
  it('quem tem admin.* vê Administração', () => {
    expect(menuVisivel(ctx(['admin.obras']), 'o').map((i) => i.id)).toContain('admin');
  });
});
