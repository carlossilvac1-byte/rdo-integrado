import { describe, expect, it } from 'vitest';
import { ehAdministrador, organizacoesAtivas, podeEmAlgumaObra, podeNaOrganizacao, type Contexto } from './permissions';

const base: Contexto = {
  usuario: { id: 'u1', email: 'a@b.c', nome: 'A', idioma: 'pt-BR', superadmin: false, status: 'ativo' },
  organizacoes: [
    { id: 'o1', slug: 'o1', nome: 'Org 1', logo_path: null, idiomas: ['pt-BR'], status: 'ativo', permissoes: ['admin.usuarios'] },
    { id: 'o2', slug: 'o2', nome: 'Org 2', logo_path: null, idiomas: ['pt-BR'], status: 'bloqueado', permissoes: ['admin.usuarios'] },
  ],
  vinculos: [
    { organizacao_id: 'o1', obra_id: 'ob1', area_id: null, permissoes: ['registro.preencher'] },
    { organizacao_id: 'o2', obra_id: 'ob2', area_id: null, permissoes: ['rdo.fechar'] },
  ],
};

describe('permissões do menu', () => {
  it('considera só organizações ativas', () => {
    expect(organizacoesAtivas(base).map((o) => o.id)).toEqual(['o1']);
  });
  it('permissão de organização exige vínculo ativo', () => {
    expect(podeNaOrganizacao(base, 'o1', 'admin.usuarios')).toBe(true);
    expect(podeNaOrganizacao(base, 'o2', 'admin.usuarios')).toBe(false);
    expect(podeNaOrganizacao(base, null, 'admin.usuarios')).toBe(false);
  });
  it('permissão de obra respeita a organização e o status', () => {
    expect(podeEmAlgumaObra(base, 'o1', 'registro.preencher')).toBe(true);
    expect(podeEmAlgumaObra(base, 'o1', 'rdo.fechar')).toBe(false);
    expect(podeEmAlgumaObra(base, 'o2', 'rdo.fechar')).toBe(false);
  });
  it('administrador é quem tem alguma permissão admin.*', () => {
    expect(ehAdministrador(base, 'o1')).toBe(true);
    expect(ehAdministrador(base, 'o2')).toBe(false);
  });
  it('superadmin pode tudo', () => {
    const s = { ...base, usuario: { ...base.usuario!, superadmin: true } };
    expect(podeNaOrganizacao(s, 'o2', 'qualquer.coisa')).toBe(true);
    expect(ehAdministrador(s, null)).toBe(true);
  });
});
