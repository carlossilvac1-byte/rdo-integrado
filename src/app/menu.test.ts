import { describe, expect, it } from 'vitest';
import type { Contexto } from '@/lib/permissions';
import { menuVisivel } from './menu';

const ctx = (permissoes: string[], vinculo: string[] = []): Contexto => ({
  usuario: { id: 'u', email: 'u@x', nome: 'U', idioma: 'pt-BR', superadmin: false, status: 'ativo' },
  organizacoes: [{ id: 'o', slug: 'o', nome: 'O', logo_path: null, idiomas: ['pt-BR'], status: 'ativo', permissoes }],
  vinculos: vinculo.length ? [{ organizacao_id: 'o', obra_id: 'ob', area_id: null, permissoes: vinculo }] : [],
});

describe('menu por permissão', () => {
  it('técnico vê Início, RDOs, Ocorrências, Documentos, Produção e Configurações', () => {
    expect(menuVisivel(ctx([], ['obra.ver', 'registro.ver', 'registro.preencher']), 'o').map((i) => i.id))
      .toEqual(['inicio', 'rdos', 'ocorrencias', 'documentos', 'producao', 'configuracoes']);
  });
  it('barra do celular nunca passa de 6 itens', () => {
    const tudo = ctx(['admin.obras'], ['obra.ver', 'registro.ver']);
    expect(menuVisivel(tudo, 'o').filter((i) => !i.foraDaBarra).length).toBeLessThanOrEqual(6);
  });
  it('sem registro.ver não vê Ocorrências', () => {
    expect(menuVisivel(ctx([], ['obra.ver']), 'o').map((i) => i.id)).not.toContain('ocorrencias');
  });
  it('sem vínculo de obra não vê RDOs', () => {
    expect(menuVisivel(ctx([]), 'o').map((i) => i.id)).toEqual(['inicio', 'configuracoes']);
  });
  it('quem tem admin.* vê Administração', () => {
    expect(menuVisivel(ctx(['admin.obras']), 'o').map((i) => i.id)).toContain('admin');
  });
});
