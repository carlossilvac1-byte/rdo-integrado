-- =====================================================================
-- RDO INTEGRADO — Migration 0500: auditoria e Storage
-- =====================================================================

-- ---------------------------------------------------------------------
-- AUDITORIA: gatilho genérico; somente leitura para quem tem admin.auditoria
-- ---------------------------------------------------------------------
create table if not exists public.auditoria (
  id bigint generated always as identity primary key,
  organizacao_id uuid,
  tabela text not null,
  registro_id text not null,
  acao text not null check (acao in ('INSERT','UPDATE','DELETE')),
  antes jsonb,
  depois jsonb,
  alterados text[],
  ator_id uuid,
  em timestamptz not null default now()
);
create index if not exists auditoria_org_em on public.auditoria(organizacao_id, em desc);
create index if not exists auditoria_registro on public.auditoria(tabela, registro_id);

alter table public.auditoria enable row level security;
revoke all on public.auditoria from anon, public;
grant select on public.auditoria to authenticated;
grant all on public.auditoria to service_role;
drop policy if exists rdo_aud_sel on public.auditoria;
create policy rdo_aud_sel on public.auditoria for select to authenticated
  using (organizacao_id is not null and privado.pode_org('admin.auditoria', organizacao_id));

create or replace function privado.auditar() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_antes jsonb := case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) end;
  v_depois jsonb := case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) end;
  v_reg jsonb := coalesce(v_depois, v_antes);
  v_alterados text[];
begin
  if tg_op = 'UPDATE' then
    select array_agg(k) into v_alterados
      from jsonb_object_keys(v_depois) k
     where k not in ('atualizado_em','recebido_em') and v_depois -> k is distinct from v_antes -> k;
    if v_alterados is null then return new; end if;   -- nada relevante mudou
  end if;
  insert into auditoria (organizacao_id, tabela, registro_id, acao, antes, depois, alterados, ator_id)
  values (
    case when tg_table_name = 'organizacoes' then (v_reg->>'id')::uuid else (v_reg->>'organizacao_id')::uuid end,
    tg_table_name,
    coalesce(v_reg->>'id', v_reg->>'perfil_id', v_reg->>'obra_id'),
    tg_op, v_antes, v_depois, v_alterados, auth.uid());
  return coalesce(new, old);
end $$;

do $$
declare t text;
begin
  foreach t in array array['organizacoes','empresas','projetos','obras','trechos','estruturas','areas',
                           'perfis_acesso','perfil_permissoes','membros_organizacao','vinculos_obra',
                           'convites','solicitacoes_acesso','obra_municipios'] loop
    execute format('drop trigger if exists t_auditar on public.%I', t);
    execute format('create trigger t_auditar after insert or update or delete on public.%I for each row execute function privado.auditar()', t);
  end loop;
end $$;

-- Alterações no perfil do próprio usuário também ficam registradas
drop trigger if exists t_auditar on public.usuarios;
create trigger t_auditar after update on public.usuarios for each row execute function privado.auditar();

-- ---------------------------------------------------------------------
-- STORAGE: bucket privado "evidencias"
-- Caminho: org/<organizacao_id>/obra/<obra_id>/<...>/arquivo
-- Ids comparados como TEXTO (sem ::uuid) para não quebrar outros caminhos.
-- Nesta etapa: leitura por quem vê a obra; gravação por quem preenche
-- registros na obra. Logos ficam em org/<organizacao_id>/marca/.
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('evidencias', 'evidencias', false, 15728640,
        array['image/jpeg','image/png','image/webp','application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create or replace function privado.storage_pode(p_nome text, p_acao text) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when split_part(p_nome, '/', 1) <> 'org' then false
    when split_part(p_nome, '/', 3) = 'marca' then
      case when p_acao = 'ler' then exists (select 1 from organizacoes o where o.id::text = split_part(p_nome, '/', 2) and privado.membro_ativo(o.id))
           else exists (select 1 from organizacoes o where o.id::text = split_part(p_nome, '/', 2) and privado.pode_org('admin.organizacao', o.id)) end
    when split_part(p_nome, '/', 3) = 'obra' then exists (
      select 1 from obras ob
       where ob.organizacao_id::text = split_part(p_nome, '/', 2)
         and ob.id::text = split_part(p_nome, '/', 4)
         and case when p_acao = 'ler' then privado.ver_obra(ob.id, ob.organizacao_id)
                  else privado.pode('registro.preencher', ob.id) end)
    else false end
$$;
grant execute on function privado.storage_pode(text, text) to authenticated;

drop policy if exists rdo_evid_sel on storage.objects;
drop policy if exists rdo_evid_ins on storage.objects;
create policy rdo_evid_sel on storage.objects for select to authenticated
  using (bucket_id = 'evidencias' and privado.storage_pode(name, 'ler'));
create policy rdo_evid_ins on storage.objects for insert to authenticated
  with check (bucket_id = 'evidencias' and privado.storage_pode(name, 'gravar'));
-- Sem UPDATE/DELETE: evidência enviada não é sobrescrita nem apagada pelo app.
