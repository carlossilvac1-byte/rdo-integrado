-- =====================================================================
-- RDO INTEGRADO — Migration 0900: operações da Central de Usuários
-- =====================================================================

-- Substitui os vínculos de um membro (vínculos removidos ficam com
-- excluido_em, preservando o histórico) e, opcionalmente, o papel administrativo.
create or replace function public.salvar_vinculos(p_membro uuid, p_vinculos jsonb, p_perfil_org uuid default null)
returns void language plpgsql security definer set search_path = public as $$
declare m membros_organizacao;
begin
  select * into m from membros_organizacao where id = p_membro for update;
  if not found then raise exception 'Membro não encontrado' using errcode = 'P0002'; end if;
  if not privado.pode_org('admin.usuarios', m.organizacao_id) then raise exception 'Sem permissão' using errcode = '42501'; end if;
  if m.usuario_id = auth.uid() then raise exception 'Você não pode alterar o próprio acesso' using errcode = '42501'; end if;
  if p_vinculos is null or jsonb_array_length(p_vinculos) = 0 then
    raise exception 'Mantenha ao menos um vínculo; para tirar o acesso, bloqueie o usuário' using errcode = '22023';
  end if;
  perform privado.validar_vinculos(m.organizacao_id, p_vinculos);
  if p_perfil_org is not null and not exists (select 1 from perfis_acesso where id = p_perfil_org and organizacao_id = m.organizacao_id) then
    raise exception 'Perfil inválido para esta organização' using errcode = '22023';
  end if;

  update vinculos_obra v set excluido_em = now(), ativo = false
   where v.membro_id = m.id and v.excluido_em is null
     and not exists (select 1 from jsonb_array_elements(p_vinculos) x
                      where coalesce(nullif(x->>'obra_id','')::uuid, '00000000-0000-0000-0000-000000000000') = coalesce(v.obra_id, '00000000-0000-0000-0000-000000000000')
                        and coalesce(nullif(x->>'area_id','')::uuid, '00000000-0000-0000-0000-000000000000') = coalesce(v.area_id, '00000000-0000-0000-0000-000000000000')
                        and (x->>'perfil_id')::uuid = v.perfil_id);
  perform privado.gravar_vinculos(m.organizacao_id, m.id,
    (select coalesce(jsonb_agg(x), '[]'::jsonb) from jsonb_array_elements(p_vinculos) x
      where not exists (select 1 from vinculos_obra v where v.membro_id = m.id and v.excluido_em is null
                          and coalesce(v.obra_id::text,'') = coalesce(x->>'obra_id','')
                          and coalesce(v.area_id::text,'') = coalesce(x->>'area_id','')
                          and v.perfil_id = (x->>'perfil_id')::uuid)));
  update membros_organizacao set perfil_org_id = p_perfil_org where id = m.id;
end $$;

-- Reenvio/cancelamento de convite pendente
create or replace function public.cancelar_convite(p_convite uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c convites;
begin
  select * into c from convites where id = p_convite for update;
  if not found then raise exception 'Convite não encontrado' using errcode = 'P0002'; end if;
  if not privado.pode_org('admin.usuarios', c.organizacao_id) then raise exception 'Sem permissão' using errcode = '42501'; end if;
  if c.status <> 'pendente' then return; end if;
  update convites set status = 'cancelado' where id = c.id;
end $$;

revoke execute on function public.salvar_vinculos(uuid, jsonb, uuid), public.cancelar_convite(uuid) from public, anon;
grant execute on function public.salvar_vinculos(uuid, jsonb, uuid), public.cancelar_convite(uuid) to authenticated;
