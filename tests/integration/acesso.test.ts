/**
 * Testes de acesso e isolamento multiempresa (Etapa 2).
 * Rodam contra Postgres com as migrations aplicadas, usando o papel
 * `authenticated` e claims JWT — o mesmo mecanismo do Supabase.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asAdmin, asUser, criarUsuario, pool, sufixo } from './db';

type Cenario = Awaited<ReturnType<typeof montarCenario>>;
let C: Cenario;

async function montarCenario() {
  const s = sufixo();
  const superadmin = await criarUsuario('Super', { superadmin: true });
  const adminA = await criarUsuario('Admin A');
  const tecA = await criarUsuario('Tecnico A');
  const adminB = await criarUsuario('Admin B');
  const novato = await criarUsuario('Novato');

  // Superadmin cria as duas organizações pela RPC oficial
  const [{ criar_organizacao: orgA }] = await asUser(superadmin.id, `select public.criar_organizacao($1, 'Organização A')`, [`org-a-${s}`]);
  const [{ criar_organizacao: orgB }] = await asUser(superadmin.id, `select public.criar_organizacao($1, 'Organização B')`, [`org-b-${s}`]);

  const perfil = async (org: string, chave: string) =>
    (await asAdmin(`select id from perfis_acesso where organizacao_id = $1 and chave = $2`, [org, chave]))[0].id as string;
  const area = async (org: string, chave: string) =>
    (await asAdmin(`select id from areas where organizacao_id = $1 and chave = $2`, [org, chave]))[0].id as string;

  // Estrutura mínima: 1 projeto e 2 obras em A; 1 projeto e 1 obra em B
  const [{ id: projA }] = await asUser(superadmin.id, `insert into projetos (organizacao_id, codigo, nome, tensao_kv) values ($1, 'LT-A', 'LT 500 kV A', 500) returning id`, [orgA]);
  const [{ id: obraA1 }] = await asUser(superadmin.id, `insert into obras (projeto_id, codigo, nome) values ($1, 'TN13', 'Lote 13') returning id`, [projA]);
  const [{ id: obraA2 }] = await asUser(superadmin.id, `insert into obras (projeto_id, codigo, nome) values ($1, 'TN07', 'Lote 07') returning id`, [projA]);
  const [{ id: projB }] = await asUser(superadmin.id, `insert into projetos (organizacao_id, codigo, nome) values ($1, 'LT-B', 'LT B') returning id`, [orgB]);
  const [{ id: obraB1 }] = await asUser(superadmin.id, `insert into obras (projeto_id, codigo, nome) values ($1, 'B1', 'Obra B1') returning id`, [projB]);

  // Admins entram por convite (fluxo real): registrar_convite + aceitar_convites
  for (const [admin, org] of [[adminA, orgA], [adminB, orgB]] as const) {
    await asUser(superadmin.id, `select public.registrar_convite($1, $2, $3, $4)`,
      [org, admin.email, await perfil(org, 'admin_org'), JSON.stringify([{ obra_id: null, area_id: null, perfil_id: await perfil(org, 'gestor_obra') }])]);
    await asUser(admin.id, `select public.aceitar_convites()`);
  }

  // Técnico de A: só obra A1, só Engenharia
  await asUser(adminA.id, `select public.registrar_convite($1, $2, null, $3)`,
    [orgA, tecA.email, JSON.stringify([{ obra_id: obraA1, area_id: await area(orgA, 'engenharia'), perfil_id: await perfil(orgA, 'tecnico_campo') }])]);
  await asUser(tecA.id, `select public.aceitar_convites()`);

  return { s, superadmin, adminA, tecA, adminB, novato, orgA, orgB, projA, obraA1, obraA2, obraB1, perfil, area };
}

beforeAll(async () => { C = await montarCenario(); });
afterAll(async () => { await pool.end(); });

const count = async (uid: string | null, sql: string, params: unknown[] = []) =>
  Number((await asUser(uid, `select count(*)::int as n from (${sql}) x`, params))[0].n);

describe('cadastro público não concede acesso', () => {
  it('usuário recém-cadastrado não vê nenhuma organização, obra, área ou usuário além de si', async () => {
    expect(await count(C.novato.id, `select 1 from organizacoes`)).toBe(0);
    expect(await count(C.novato.id, `select 1 from obras`)).toBe(0);
    expect(await count(C.novato.id, `select 1 from areas`)).toBe(0);
    expect(await count(C.novato.id, `select 1 from usuarios`)).toBe(1);
  });

  it('a solicitação fica aguardando e continua sem acesso a dados', async () => {
    await asUser(C.novato.id, `select public.solicitar_acesso($1, 'Sou técnico da obra')`, [`org-a-${C.s}`]);
    const [m] = await asUser(C.novato.id, `select status from membros_organizacao where usuario_id = $1`, [C.novato.id]);
    expect(m.status).toBe('aguardando');
    expect(await count(C.novato.id, `select 1 from obras`)).toBe(0);
    expect(await count(C.novato.id, `select 1 from organizacoes`)).toBe(0);
  });

  it('código de organização inexistente é recusado', async () => {
    await expect(asUser(C.novato.id, `select public.solicitar_acesso('nao-existe-xyz')`)).rejects.toThrow(/não encontrado/);
  });

  it('usuário anônimo não lê nenhuma tabela', async () => {
    await expect(asUser(null, `select * from organizacoes`)).rejects.toThrow(/permission denied/);
    await expect(asUser(null, `select * from usuarios`)).rejects.toThrow(/permission denied/);
  });
});

describe('aprovação de acesso', () => {
  it('administrador de outra organização não decide a solicitação', async () => {
    const [sol] = await asAdmin(`select id from solicitacoes_acesso where usuario_id = $1`, [C.novato.id]);
    await expect(asUser(C.adminB.id, `select public.decidir_solicitacao($1, true, null, null, $2)`,
      [sol.id, JSON.stringify([{ obra_id: C.obraA1, perfil_id: await C.perfil(C.orgA, 'leitor') }])])).rejects.toThrow(/Sem permissão/);
  });

  it('aprovação exige obra e perfil', async () => {
    const [sol] = await asAdmin(`select id from solicitacoes_acesso where usuario_id = $1`, [C.novato.id]);
    await expect(asUser(C.adminA.id, `select public.decidir_solicitacao($1, true)`, [sol.id])).rejects.toThrow(/ao menos uma obra/);
  });

  it('não aceita vínculo com obra de outra organização', async () => {
    const [sol] = await asAdmin(`select id from solicitacoes_acesso where usuario_id = $1`, [C.novato.id]);
    await expect(asUser(C.adminA.id, `select public.decidir_solicitacao($1, true, null, null, $2)`,
      [sol.id, JSON.stringify([{ obra_id: C.obraB1, perfil_id: await C.perfil(C.orgA, 'leitor') }])])).rejects.toThrow(/Obra inválida/);
  });

  it('após aprovação, o usuário vê somente a obra vinculada', async () => {
    const [sol] = await asAdmin(`select id from solicitacoes_acesso where usuario_id = $1`, [C.novato.id]);
    await asUser(C.adminA.id, `select public.decidir_solicitacao($1, true, null, null, $2)`,
      [sol.id, JSON.stringify([{ obra_id: C.obraA2, perfil_id: await C.perfil(C.orgA, 'leitor') }])]);
    const obras = await asUser(C.novato.id, `select codigo from obras`);
    expect(obras.map((o) => o.codigo)).toEqual(['TN07']);
    expect(await count(C.novato.id, `select 1 from organizacoes`)).toBe(1);
  });

  it('solicitação já decidida não pode ser decidida de novo', async () => {
    const [sol] = await asAdmin(`select id from solicitacoes_acesso where usuario_id = $1`, [C.novato.id]);
    await expect(asUser(C.adminA.id, `select public.decidir_solicitacao($1, false, 'teste')`, [sol.id])).rejects.toThrow(/já decidida/);
  });

  it('rejeição exige motivo', async () => {
    const outro = await criarUsuario('Outro');
    await asUser(outro.id, `select public.solicitar_acesso($1)`, [`org-a-${C.s}`]);
    const [sol] = await asAdmin(`select id from solicitacoes_acesso where usuario_id = $1`, [outro.id]);
    await expect(asUser(C.adminA.id, `select public.decidir_solicitacao($1, false)`, [sol.id])).rejects.toThrow(/motivo/);
    await asUser(C.adminA.id, `select public.decidir_solicitacao($1, false, 'Não pertence ao projeto')`, [sol.id]);
    const [m] = await asAdmin(`select status from membros_organizacao where usuario_id = $1`, [outro.id]);
    expect(m.status).toBe('rejeitado');
    await expect(asUser(outro.id, `select public.solicitar_acesso($1)`, [`org-a-${C.s}`])).rejects.toThrow(/rejeitado/);
  });
});

describe('isolamento entre organizações', () => {
  it('admin B não vê nada da organização A', async () => {
    expect(await count(C.adminB.id, `select 1 from obras where organizacao_id = $1`, [C.orgA])).toBe(0);
    expect(await count(C.adminB.id, `select 1 from projetos where organizacao_id = $1`, [C.orgA])).toBe(0);
    expect(await count(C.adminB.id, `select 1 from areas where organizacao_id = $1`, [C.orgA])).toBe(0);
    expect(await count(C.adminB.id, `select 1 from usuarios where id = $1`, [C.tecA.id])).toBe(0);
    expect(await count(C.adminB.id, `select 1 from auditoria where organizacao_id = $1`, [C.orgA])).toBe(0);
  });

  it('admin B não grava na organização A', async () => {
    await expect(asUser(C.adminB.id, `insert into projetos (organizacao_id, codigo, nome) values ($1, 'X', 'Invasão')`, [C.orgA]))
      .rejects.toThrow(/row-level security/);
    const n = await asUser(C.adminB.id, `update obras set nome = 'Invadido' where id = $1 returning id`, [C.obraA1]);
    expect(n).toHaveLength(0);
  });

  it('filho não pode apontar para pai de outra organização', async () => {
    await expect(asUser(C.adminA.id, `insert into trechos (organizacao_id, obra_id, nome) values ($1, $2, 'T1')`, [C.orgA, C.obraB1]))
      .rejects.toThrow(/foreign key/);
  });

  it('organização nasce com 5 perfis e 6 áreas', async () => {
    expect(await count(C.adminA.id, `select 1 from perfis_acesso where organizacao_id = $1`, [C.orgA])).toBe(5);
    expect(await count(C.adminA.id, `select 1 from areas where organizacao_id = $1`, [C.orgA])).toBe(6);
  });
});

describe('permissões por perfil, obra e área', () => {
  it('técnico vê só a obra vinculada e não administra', async () => {
    expect((await asUser(C.tecA.id, `select codigo from obras`)).map((o) => o.codigo)).toEqual(['TN13']);
    await expect(asUser(C.tecA.id, `insert into obras (organizacao_id, projeto_id, codigo, nome) values ($1, $2, 'NOVA', 'Nova')`, [C.orgA, C.projA]))
      .rejects.toThrow(/row-level security/);
    expect(await count(C.tecA.id, `select 1 from auditoria`)).toBe(0);
  });

  it('técnico altera o próprio nome, mas não o próprio status ou papel de superadmin', async () => {
    await asUser(C.tecA.id, `update usuarios set nome = 'Técnico A Silva' where id = $1`, [C.tecA.id]);
    await expect(asUser(C.tecA.id, `update usuarios set eh_superadmin = true where id = $1`, [C.tecA.id])).rejects.toThrow(/permission denied/);
    await expect(asUser(C.tecA.id, `update usuarios set status_global = 'ativo' where id = $1`, [C.tecA.id])).rejects.toThrow(/permission denied/);
  });

  it('ninguém apaga fisicamente uma obra', async () => {
    await expect(asUser(C.adminA.id, `delete from obras where id = $1`, [C.obraA1])).rejects.toThrow(/permission denied/);
  });

  it('meu_contexto devolve permissões coerentes', async () => {
    const [{ meu_contexto: ctx }] = await asUser(C.tecA.id, `select public.meu_contexto()`);
    expect(ctx.organizacoes).toHaveLength(1);
    expect(ctx.organizacoes[0].permissoes).toEqual([]);
    expect(ctx.vinculos[0].obra_id).toBe(C.obraA1);
    expect(ctx.vinculos[0].permissoes).toContain('registro.preencher');
    const [{ meu_contexto: adm }] = await asUser(C.adminA.id, `select public.meu_contexto()`);
    expect(adm.organizacoes[0].permissoes).toContain('admin.usuarios');
  });
});

describe('Storage de evidências', () => {
  it('técnico grava evidência na própria obra e não em outra', async () => {
    const ok = `org/${C.orgA}/obra/${C.obraA1}/registro/r1/foto.jpg`;
    await asUser(C.tecA.id, `insert into storage.objects (bucket_id, name) values ('evidencias', $1)`, [ok]);
    await expect(asUser(C.tecA.id, `insert into storage.objects (bucket_id, name) values ('evidencias', $1)`,
      [`org/${C.orgA}/obra/${C.obraA2}/registro/r1/foto.jpg`])).rejects.toThrow(/row-level security/);
    await expect(asUser(C.tecA.id, `insert into storage.objects (bucket_id, name) values ('evidencias', $1)`,
      [`org/${C.orgB}/obra/${C.obraB1}/registro/r1/foto.jpg`])).rejects.toThrow(/row-level security/);
    await expect(asUser(C.tecA.id, `insert into storage.objects (bucket_id, name) values ('evidencias', 'qualquer/caminho.jpg')`))
      .rejects.toThrow(/row-level security/);
  });

  it('admin B não lê evidências de A', async () => {
    expect(await count(C.adminB.id, `select 1 from storage.objects where name like $1`, [`org/${C.orgA}/%`])).toBe(0);
    expect(await count(C.adminA.id, `select 1 from storage.objects where name like $1`, [`org/${C.orgA}/%`])).toBe(1);
  });
});

describe('bloqueio e auditoria', () => {
  it('bloqueio exige motivo, corta o acesso imediatamente e encerra sessões', async () => {
    await asAdmin(`insert into auth.sessions (user_id) values ($1)`, [C.tecA.id]);
    const [m] = await asAdmin(`select id from membros_organizacao where usuario_id = $1 and organizacao_id = $2`, [C.tecA.id, C.orgA]);
    await expect(asUser(C.adminA.id, `select public.definir_status_membro($1, 'bloqueado')`, [m.id])).rejects.toThrow(/motivo/);
    await asUser(C.adminA.id, `select public.definir_status_membro($1, 'bloqueado', 'Desmobilizado')`, [m.id]);
    expect(await count(C.tecA.id, `select 1 from obras`)).toBe(0);
    expect(Number((await asAdmin(`select count(*) from auth.sessions where user_id = $1`, [C.tecA.id]))[0].count)).toBe(0);
    await asUser(C.adminA.id, `select public.definir_status_membro($1, 'ativo')`, [m.id]);
    expect(await count(C.tecA.id, `select 1 from obras`)).toBe(1);
  });

  it('administrador não bloqueia a si mesmo', async () => {
    const [m] = await asAdmin(`select id from membros_organizacao where usuario_id = $1`, [C.adminA.id]);
    await expect(asUser(C.adminA.id, `select public.definir_status_membro($1, 'bloqueado', 'x')`, [m.id])).rejects.toThrow(/próprio acesso/);
  });

  it('alterações ficam na auditoria com autor', async () => {
    const linhas = await asUser(C.adminA.id,
      `select acao, ator_id, alterados from auditoria where tabela = 'membros_organizacao' and organizacao_id = $1 and 'status' = any(alterados) order by id`, [C.orgA]);
    expect(linhas.length).toBeGreaterThanOrEqual(2);
    expect(linhas.some((l) => l.ator_id === C.adminA.id)).toBe(true);
  });

  it('convite expira e não pode ser aceito depois do prazo', async () => {
    const x = await criarUsuario('Convidado atrasado');
    await asUser(C.adminA.id, `select public.registrar_convite($1, $2, null, $3)`,
      [C.orgA, x.email, JSON.stringify([{ obra_id: C.obraA1, perfil_id: await C.perfil(C.orgA, 'leitor') }])]);
    await asAdmin(`update convites set expira_em = now() - interval '1 minute' where lower(email) = lower($1)`, [x.email]);
    const [{ aceitar_convites: n }] = await asUser(x.id, `select public.aceitar_convites()`);
    expect(n).toBe(0);
    expect(await count(x.id, `select 1 from obras`)).toBe(0);
  });

  it('convite não é aceito por e-mail não confirmado', async () => {
    const y = await criarUsuario('Não confirmado', { confirmado: false });
    await asUser(C.adminA.id, `select public.registrar_convite($1, $2, null, $3)`,
      [C.orgA, y.email, JSON.stringify([{ obra_id: C.obraA1, perfil_id: await C.perfil(C.orgA, 'leitor') }])]);
    const [{ aceitar_convites: n }] = await asUser(y.id, `select public.aceitar_convites()`);
    expect(n).toBe(0);
  });
});
