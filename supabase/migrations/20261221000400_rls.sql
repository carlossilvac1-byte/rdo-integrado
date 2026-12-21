-- =====================================================================
-- RDO INTEGRADO — Migration 0400: Row Level Security
-- Princípios:
--  * RLS ligada em TODAS as tabelas do schema public.
--  * anon não acessa nada.
--  * Nenhuma política de DELETE: exclusão é lógica (excluido_em).
--  * Status de acesso só muda pelas RPCs (sem INSERT/UPDATE direto em
--    membros_organizacao e solicitacoes_acesso).
-- =====================================================================

do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, public', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;

-- Escrita concedida só onde há política correspondente
grant insert, update on public.organizacoes, public.empresas, public.projetos, public.obras, public.trechos,
  public.estruturas, public.areas, public.perfis_acesso, public.vinculos_obra to authenticated;
grant insert, delete on public.obra_municipios, public.perfil_permissoes to authenticated;
grant update (nome, idioma) on public.usuarios to authenticated;
grant all on all tables in schema public to service_role;

-- Remove políticas antigas desta migration (idempotência)
do $$
declare r record;
begin
  for r in select policyname, tablename from pg_policies where schemaname = 'public' and policyname like 'rdo_%' loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

-- ORGANIZAÇÕES ----------------------------------------------------------
create policy rdo_org_sel on public.organizacoes for select to authenticated
  using (privado.membro_ativo(id));
create policy rdo_org_ins on public.organizacoes for insert to authenticated
  with check (privado.eh_superadmin());
create policy rdo_org_upd on public.organizacoes for update to authenticated
  using (privado.pode_org('admin.organizacao', id))
  with check (privado.pode_org('admin.organizacao', id));

-- EMPRESAS / PROJETOS ---------------------------------------------------
create policy rdo_emp_sel on public.empresas for select to authenticated
  using (privado.membro_ativo(organizacao_id));
create policy rdo_emp_ins on public.empresas for insert to authenticated
  with check (privado.pode_org('admin.obras', organizacao_id));
create policy rdo_emp_upd on public.empresas for update to authenticated
  using (privado.pode_org('admin.obras', organizacao_id)) with check (privado.pode_org('admin.obras', organizacao_id));

create policy rdo_proj_sel on public.projetos for select to authenticated
  using (privado.membro_ativo(organizacao_id));
create policy rdo_proj_ins on public.projetos for insert to authenticated
  with check (privado.pode_org('admin.obras', organizacao_id));
create policy rdo_proj_upd on public.projetos for update to authenticated
  using (privado.pode_org('admin.obras', organizacao_id)) with check (privado.pode_org('admin.obras', organizacao_id));

-- OBRAS: vê quem administra obras ou tem vínculo com a obra ---------------
create policy rdo_obra_sel on public.obras for select to authenticated
  using (privado.ver_obra(id, organizacao_id));
create policy rdo_obra_ins on public.obras for insert to authenticated
  with check (privado.pode_org('admin.obras', organizacao_id));
create policy rdo_obra_upd on public.obras for update to authenticated
  using (privado.pode_org('admin.obras', organizacao_id)) with check (privado.pode_org('admin.obras', organizacao_id));

-- TRECHOS / ESTRUTURAS / MUNICÍPIOS DA OBRA --------------------------------
create policy rdo_trecho_sel on public.trechos for select to authenticated
  using (privado.ver_obra(obra_id, organizacao_id));
create policy rdo_trecho_ins on public.trechos for insert to authenticated
  with check (privado.pode_org('admin.obras', organizacao_id));
create policy rdo_trecho_upd on public.trechos for update to authenticated
  using (privado.pode_org('admin.obras', organizacao_id)) with check (privado.pode_org('admin.obras', organizacao_id));

create policy rdo_estr_sel on public.estruturas for select to authenticated
  using (privado.ver_obra(obra_id, organizacao_id));
create policy rdo_estr_ins on public.estruturas for insert to authenticated
  with check (privado.pode_org('admin.obras', organizacao_id));
create policy rdo_estr_upd on public.estruturas for update to authenticated
  using (privado.pode_org('admin.obras', organizacao_id)) with check (privado.pode_org('admin.obras', organizacao_id));

create policy rdo_om_sel on public.obra_municipios for select to authenticated
  using (privado.ver_obra(obra_id, organizacao_id));
create policy rdo_om_ins on public.obra_municipios for insert to authenticated
  with check (privado.pode_org('admin.obras', organizacao_id));
create policy rdo_om_del on public.obra_municipios for delete to authenticated
  using (privado.pode_org('admin.obras', organizacao_id));  -- tabela de associação, sem histórico próprio

create policy rdo_mun_sel on public.municipios for select to authenticated using (true);

-- ÁREAS -------------------------------------------------------------------
create policy rdo_area_sel on public.areas for select to authenticated
  using (privado.membro_ativo(organizacao_id));
create policy rdo_area_ins on public.areas for insert to authenticated
  with check (privado.pode_org('admin.areas', organizacao_id));
create policy rdo_area_upd on public.areas for update to authenticated
  using (privado.pode_org('admin.areas', organizacao_id)) with check (privado.pode_org('admin.areas', organizacao_id));

-- USUÁRIOS: o próprio, ou administradores de uma organização em comum -------
create policy rdo_usu_sel on public.usuarios for select to authenticated
  using (id = auth.uid() or privado.eh_superadmin() or exists (
    select 1 from public.membros_organizacao m
     where m.usuario_id = usuarios.id and privado.pode_org('admin.usuarios', m.organizacao_id)));
create policy rdo_usu_upd on public.usuarios for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- PERMISSÕES (catálogo) -----------------------------------------------------
create policy rdo_perm_sel on public.permissoes for select to authenticated using (true);

-- PERFIS ----------------------------------------------------------------------
create policy rdo_perfil_sel on public.perfis_acesso for select to authenticated
  using (privado.membro_ativo(organizacao_id));
create policy rdo_perfil_ins on public.perfis_acesso for insert to authenticated
  with check (privado.pode_org('admin.usuarios', organizacao_id) and not sistema);
create policy rdo_perfil_upd on public.perfis_acesso for update to authenticated
  using (privado.pode_org('admin.usuarios', organizacao_id)) with check (privado.pode_org('admin.usuarios', organizacao_id));

create policy rdo_pp_sel on public.perfil_permissoes for select to authenticated
  using (privado.membro_ativo(organizacao_id));
create policy rdo_pp_ins on public.perfil_permissoes for insert to authenticated
  with check (privado.pode_org('admin.usuarios', organizacao_id));
create policy rdo_pp_del on public.perfil_permissoes for delete to authenticated
  using (privado.pode_org('admin.usuarios', organizacao_id));  -- associação; mudanças ficam na auditoria

-- MEMBROS: leitura do próprio vínculo ou pelo administrador; escrita só por RPC
create policy rdo_mem_sel on public.membros_organizacao for select to authenticated
  using (usuario_id = auth.uid() or privado.pode_org('admin.usuarios', organizacao_id));

-- VÍNCULOS ---------------------------------------------------------------------
create policy rdo_vin_sel on public.vinculos_obra for select to authenticated
  using (privado.pode_org('admin.usuarios', organizacao_id) or exists (
    select 1 from public.membros_organizacao m where m.id = vinculos_obra.membro_id and m.usuario_id = auth.uid()));
create policy rdo_vin_ins on public.vinculos_obra for insert to authenticated
  with check (privado.pode_org('admin.usuarios', organizacao_id));
create policy rdo_vin_upd on public.vinculos_obra for update to authenticated
  using (privado.pode_org('admin.usuarios', organizacao_id)) with check (privado.pode_org('admin.usuarios', organizacao_id));

-- CONVITES e SOLICITAÇÕES ---------------------------------------------------------
create policy rdo_conv_sel on public.convites for select to authenticated
  using (privado.pode_org('admin.usuarios', organizacao_id));
create policy rdo_sol_sel on public.solicitacoes_acesso for select to authenticated
  using (usuario_id = auth.uid() or privado.pode_org('admin.usuarios', organizacao_id));
