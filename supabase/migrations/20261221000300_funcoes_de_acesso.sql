-- =====================================================================
-- RDO INTEGRADO — Migration 0300: funções de acesso e operações de acesso
-- Funções privado.* são usadas pelas políticas RLS (security definer,
-- stable). Funções public.* são as RPCs chamadas pelo app; cada uma
-- confere a permissão no servidor antes de agir.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Funções de decisão de acesso
-- ---------------------------------------------------------------------
create or replace function privado.usuario_ativo() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from usuarios where id = auth.uid() and status_global = 'ativo')
$$;

create or replace function privado.eh_superadmin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from usuarios where id = auth.uid() and status_global = 'ativo' and eh_superadmin)
$$;

create or replace function privado.membro_ativo(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select privado.eh_superadmin() or exists (
    select 1
      from membros_organizacao m
      join usuarios u on u.id = m.usuario_id and u.status_global = 'ativo'
      join organizacoes o on o.id = m.organizacao_id and o.ativa and o.excluido_em is null
     where m.organizacao_id = p_org and m.usuario_id = auth.uid()
       and m.status = 'ativo' and m.excluido_em is null)
$$;

create or replace function privado.pode_org(p_acao text, p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select privado.eh_superadmin() or exists (
    select 1
      from membros_organizacao m
      join usuarios u on u.id = m.usuario_id and u.status_global = 'ativo'
      join organizacoes o on o.id = m.organizacao_id and o.ativa and o.excluido_em is null
      join perfis_acesso p on p.id = m.perfil_org_id and p.ativo and p.excluido_em is null
      join perfil_permissoes pp on pp.perfil_id = p.id and pp.permissao_chave = p_acao
     where m.organizacao_id = p_org and m.usuario_id = auth.uid()
       and m.status = 'ativo' and m.excluido_em is null)
$$;

-- Ação operacional numa obra (e opcionalmente numa área).
-- Vínculo com obra_id nulo vale para todas as obras; area_id nulo, todas as áreas.
create or replace function privado.pode(p_acao text, p_obra uuid, p_area uuid default null) returns boolean
language sql stable security definer set search_path = public as $$
  select privado.eh_superadmin() or exists (
    select 1
      from obras ob
      join membros_organizacao m on m.organizacao_id = ob.organizacao_id
      join usuarios u on u.id = m.usuario_id and u.status_global = 'ativo'
      join organizacoes o on o.id = m.organizacao_id and o.ativa and o.excluido_em is null
      join vinculos_obra v on v.membro_id = m.id and v.ativo and v.excluido_em is null
      join perfis_acesso p on p.id = v.perfil_id and p.ativo and p.excluido_em is null
      join perfil_permissoes pp on pp.perfil_id = p.id and pp.permissao_chave = p_acao
     where ob.id = p_obra and ob.excluido_em is null
       and m.usuario_id = auth.uid() and m.status = 'ativo' and m.excluido_em is null
       and (v.obra_id is null or v.obra_id = p_obra)
       and (p_area is null or v.area_id is null or v.area_id = p_area))
$$;

create or replace function privado.ver_obra(p_obra uuid, p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select privado.pode_org('admin.obras', p_org) or privado.pode('obra.ver', p_obra)
$$;

grant execute on all functions in schema privado to authenticated;

-- ---------------------------------------------------------------------
-- 2. Ao criar uma organização: papéis padrão e seis áreas iniciais
-- ---------------------------------------------------------------------
create or replace function privado.preparar_organizacao() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_perfil uuid;
begin
  -- Administrador da organização
  insert into perfis_acesso (organizacao_id, chave, nome_i18n, sistema)
  values (new.id, 'admin_org', '{"pt-BR":"Administrador da organização","es":"Administrador de la organización","en":"Organization administrator"}', true)
  returning id into v_perfil;
  insert into perfil_permissoes (organizacao_id, perfil_id, permissao_chave)
  select new.id, v_perfil, chave from permissoes where escopo = 'organizacao';

  -- Gestor de obra
  insert into perfis_acesso (organizacao_id, chave, nome_i18n, sistema)
  values (new.id, 'gestor_obra', '{"pt-BR":"Gestor de obra","es":"Gestor de obra","en":"Site manager"}', true)
  returning id into v_perfil;
  insert into perfil_permissoes (organizacao_id, perfil_id, permissao_chave)
  select new.id, v_perfil, unnest(array['obra.ver','dashboard.ver','registro.ver','registro.revisar','registro.aprovar',
    'registro.devolver','rdo.abrir','rdo.consolidar','rdo.fechar','rdo.reabrir','relatorio.gerar']);

  -- Coordenador de área
  insert into perfis_acesso (organizacao_id, chave, nome_i18n, sistema)
  values (new.id, 'coordenador_area', '{"pt-BR":"Coordenador de área","es":"Coordinador de área","en":"Area coordinator"}', true)
  returning id into v_perfil;
  insert into perfil_permissoes (organizacao_id, perfil_id, permissao_chave)
  select new.id, v_perfil, unnest(array['obra.ver','dashboard.ver','registro.ver','registro.preencher','registro.revisar',
    'registro.aprovar','registro.devolver','relatorio.gerar']);

  -- Técnico de campo
  insert into perfis_acesso (organizacao_id, chave, nome_i18n, sistema)
  values (new.id, 'tecnico_campo', '{"pt-BR":"Técnico de campo","es":"Técnico de campo","en":"Field technician"}', true)
  returning id into v_perfil;
  insert into perfil_permissoes (organizacao_id, perfil_id, permissao_chave)
  select new.id, v_perfil, unnest(array['obra.ver','registro.ver','registro.preencher','rdo.abrir']);

  -- Leitor
  insert into perfis_acesso (organizacao_id, chave, nome_i18n, sistema)
  values (new.id, 'leitor', '{"pt-BR":"Leitor","es":"Lector","en":"Viewer"}', true)
  returning id into v_perfil;
  insert into perfil_permissoes (organizacao_id, perfil_id, permissao_chave)
  select new.id, v_perfil, unnest(array['obra.ver','dashboard.ver','registro.ver','relatorio.gerar']);

  -- Seis áreas iniciais (editáveis e extensíveis pelo administrador)
  insert into areas (organizacao_id, chave, nome_i18n, icone, ordem) values
    (new.id, 'engenharia', '{"pt-BR":"Engenharia","es":"Ingeniería","en":"Engineering"}', 'hard-hat', 1),
    (new.id, 'sso', '{"pt-BR":"SSO — Segurança e Saúde Ocupacional","es":"SSO — Seguridad y Salud Ocupacional","en":"OHS — Occupational Health and Safety"}', 'shield-check', 2),
    (new.id, 'meio_ambiente', '{"pt-BR":"Meio Ambiente","es":"Medio Ambiente","en":"Environment"}', 'leaf', 3),
    (new.id, 'infraestrutura', '{"pt-BR":"Infraestrutura","es":"Infraestructura","en":"Infrastructure"}', 'building-2', 4),
    (new.id, 'qualidade', '{"pt-BR":"Qualidade","es":"Calidad","en":"Quality"}', 'badge-check', 5),
    (new.id, 'logistica', '{"pt-BR":"Logística","es":"Logística","en":"Logistics"}', 'truck', 6);
  return new;
end $$;
drop trigger if exists t_preparar on public.organizacoes;
create trigger t_preparar after insert on public.organizacoes for each row execute function privado.preparar_organizacao();

-- ---------------------------------------------------------------------
-- 3. Validação de vínculos recebidos em JSON
-- ---------------------------------------------------------------------
create or replace function privado.validar_vinculos(p_org uuid, p_vinculos jsonb) returns void
language plpgsql stable security definer set search_path = public as $$
declare v jsonb;
begin
  if p_vinculos is null or jsonb_typeof(p_vinculos) <> 'array' then
    raise exception 'Vínculos devem ser uma lista' using errcode = '22023';
  end if;
  for v in select * from jsonb_array_elements(p_vinculos) loop
    if not (v ? 'perfil_id') or not exists (
      select 1 from perfis_acesso where id = (v->>'perfil_id')::uuid and organizacao_id = p_org and ativo and excluido_em is null) then
      raise exception 'Perfil inválido para esta organização' using errcode = '22023';
    end if;
    if v->>'obra_id' is not null and not exists (
      select 1 from obras where id = (v->>'obra_id')::uuid and organizacao_id = p_org and excluido_em is null) then
      raise exception 'Obra inválida para esta organização' using errcode = '22023';
    end if;
    if v->>'area_id' is not null and not exists (
      select 1 from areas where id = (v->>'area_id')::uuid and organizacao_id = p_org and excluido_em is null) then
      raise exception 'Área inválida para esta organização' using errcode = '22023';
    end if;
  end loop;
end $$;

create or replace function privado.gravar_vinculos(p_org uuid, p_membro uuid, p_vinculos jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into vinculos_obra (organizacao_id, membro_id, obra_id, area_id, perfil_id)
  select p_org, p_membro, nullif(v->>'obra_id','')::uuid, nullif(v->>'area_id','')::uuid, (v->>'perfil_id')::uuid
    from jsonb_array_elements(p_vinculos) v
  on conflict do nothing;
end $$;

-- ---------------------------------------------------------------------
-- 4. RPCs
-- ---------------------------------------------------------------------

-- 4.1 Superadmin cria organização
create or replace function public.criar_organizacao(p_slug text, p_nome text, p_idioma text default 'pt-BR')
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not privado.eh_superadmin() then
    raise exception 'Somente o administrador da plataforma cria organizações' using errcode = '42501';
  end if;
  insert into organizacoes (slug, nome, nome_exibicao, idioma_padrao)
  values (lower(trim(p_slug)), trim(p_nome), trim(p_nome), p_idioma)
  returning id into v_id;
  return v_id;
end $$;

-- 4.2 Usuário cadastrado pede acesso a uma organização pelo código
create or replace function public.solicitar_acesso(p_slug text, p_mensagem text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_org uuid; v_membro membros_organizacao; v_id uuid;
begin
  if auth.uid() is null or not privado.usuario_ativo() then
    raise exception 'Sessão inválida' using errcode = '42501';
  end if;
  select id into v_org from organizacoes where slug = lower(trim(p_slug)) and ativa and excluido_em is null;
  if v_org is null then
    raise exception 'Código de organização não encontrado' using errcode = 'P0002';
  end if;
  select * into v_membro from membros_organizacao where organizacao_id = v_org and usuario_id = auth.uid();
  if found and v_membro.status in ('ativo','bloqueado','rejeitado') then
    raise exception 'Já existe um vínculo com esta organização (situação: %)', v_membro.status using errcode = '23505';
  end if;
  insert into membros_organizacao (organizacao_id, usuario_id, status)
  values (v_org, auth.uid(), 'aguardando')
  on conflict (organizacao_id, usuario_id) do nothing;
  insert into solicitacoes_acesso (organizacao_id, usuario_id, mensagem)
  values (v_org, auth.uid(), left(p_mensagem, 500))
  on conflict (organizacao_id, usuario_id) do update set mensagem = excluded.mensagem, atualizado_em = now()
  returning id into v_id;
  return v_id;
end $$;

-- 4.3 Administrador aprova ou rejeita uma solicitação
create or replace function public.decidir_solicitacao(
  p_solicitacao uuid, p_aprovar boolean, p_motivo text default null,
  p_perfil_org uuid default null, p_vinculos jsonb default '[]'::jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare s solicitacoes_acesso; v_membro uuid;
begin
  select * into s from solicitacoes_acesso where id = p_solicitacao for update;
  if not found then raise exception 'Solicitação não encontrada' using errcode = 'P0002'; end if;
  if not privado.pode_org('admin.usuarios', s.organizacao_id) then
    raise exception 'Sem permissão para decidir acessos' using errcode = '42501';
  end if;
  if s.status <> 'aguardando' then
    raise exception 'Solicitação já decidida' using errcode = '23505';
  end if;

  if p_aprovar then
    if p_vinculos is null or jsonb_array_length(p_vinculos) = 0 then
      raise exception 'Informe ao menos uma obra e um perfil para aprovar' using errcode = '22023';
    end if;
    perform privado.validar_vinculos(s.organizacao_id, p_vinculos);
    if p_perfil_org is not null and not exists (select 1 from perfis_acesso where id = p_perfil_org and organizacao_id = s.organizacao_id) then
      raise exception 'Perfil inválido para esta organização' using errcode = '22023';
    end if;
    update membros_organizacao
       set status = 'ativo', perfil_org_id = p_perfil_org, aprovado_por = auth.uid(), aprovado_em = now(), motivo_status = null
     where organizacao_id = s.organizacao_id and usuario_id = s.usuario_id
     returning id into v_membro;
    perform privado.gravar_vinculos(s.organizacao_id, v_membro, p_vinculos);
    update solicitacoes_acesso set status = 'aprovada', decidido_por = auth.uid(), decidido_em = now() where id = s.id;
  else
    if coalesce(trim(p_motivo), '') = '' then
      raise exception 'Informe o motivo da rejeição' using errcode = '22023';
    end if;
    update membros_organizacao set status = 'rejeitado', motivo_status = p_motivo
     where organizacao_id = s.organizacao_id and usuario_id = s.usuario_id;
    update solicitacoes_acesso set status = 'rejeitada', decidido_por = auth.uid(), decidido_em = now(), motivo_decisao = p_motivo where id = s.id;
  end if;
end $$;

-- 4.4 Administrador registra um convite (o e-mail é enviado pela Edge Function)
create or replace function public.registrar_convite(
  p_org uuid, p_email text, p_perfil_org uuid default null, p_vinculos jsonb default '[]'::jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not privado.pode_org('admin.usuarios', p_org) then
    raise exception 'Sem permissão para convidar' using errcode = '42501';
  end if;
  if p_vinculos is null or jsonb_array_length(p_vinculos) = 0 then
    raise exception 'Informe ao menos uma obra e um perfil' using errcode = '22023';
  end if;
  perform privado.validar_vinculos(p_org, p_vinculos);
  if p_perfil_org is not null and not exists (select 1 from perfis_acesso where id = p_perfil_org and organizacao_id = p_org) then
    raise exception 'Perfil inválido para esta organização' using errcode = '22023';
  end if;
  if exists (select 1 from membros_organizacao m join usuarios u on u.id = m.usuario_id
              where m.organizacao_id = p_org and lower(u.email) = lower(trim(p_email)) and m.status = 'ativo') then
    raise exception 'Usuário já está ativo nesta organização' using errcode = '23505';
  end if;
  update convites set status = 'cancelado'
   where organizacao_id = p_org and lower(email) = lower(trim(p_email)) and status = 'pendente';
  insert into convites (organizacao_id, email, perfil_org_id, vinculos)
  values (p_org, lower(trim(p_email)), p_perfil_org, p_vinculos)
  returning id into v_id;
  return v_id;
end $$;

-- 4.5 No login, o usuário aceita convites pendentes do seu e-mail confirmado
create or replace function public.aceitar_convites() returns int
language plpgsql security definer set search_path = public as $$
declare c convites; v_email text; v_membro uuid; n int := 0;
begin
  if auth.uid() is null or not privado.usuario_ativo() then return 0; end if;
  select email into v_email from auth.users where id = auth.uid() and email_confirmed_at is not null;
  if v_email is null then return 0; end if;

  for c in select * from convites
            where lower(email) = lower(v_email) and status = 'pendente' and expira_em > now()
            for update loop
    insert into membros_organizacao (organizacao_id, usuario_id, perfil_org_id, status, aprovado_por, aprovado_em)
    values (c.organizacao_id, auth.uid(), c.perfil_org_id, 'ativo', c.criado_por, now())
    on conflict (organizacao_id, usuario_id) do update
      set status = case when membros_organizacao.status = 'bloqueado' then 'bloqueado' else 'ativo' end,
          perfil_org_id = coalesce(excluded.perfil_org_id, membros_organizacao.perfil_org_id),
          aprovado_por = excluded.aprovado_por, aprovado_em = now()
    returning id into v_membro;
    perform privado.gravar_vinculos(c.organizacao_id, v_membro, c.vinculos);
    update convites set status = 'aceito', aceito_em = now() where id = c.id;
    update solicitacoes_acesso set status = 'aprovada', decidido_por = c.criado_por, decidido_em = now()
     where organizacao_id = c.organizacao_id and usuario_id = auth.uid() and status = 'aguardando';
    n := n + 1;
  end loop;
  update convites set status = 'expirado' where status = 'pendente' and expira_em <= now() and lower(email) = lower(v_email);
  return n;
end $$;

-- 4.6 Administrador bloqueia ou reativa um membro
create or replace function public.definir_status_membro(p_membro uuid, p_status text, p_motivo text default null)
returns void language plpgsql security definer set search_path = public as $$
declare m membros_organizacao;
begin
  select * into m from membros_organizacao where id = p_membro for update;
  if not found then raise exception 'Membro não encontrado' using errcode = 'P0002'; end if;
  if not privado.pode_org('admin.usuarios', m.organizacao_id) then
    raise exception 'Sem permissão' using errcode = '42501';
  end if;
  if m.usuario_id = auth.uid() then
    raise exception 'Você não pode alterar o próprio acesso' using errcode = '42501';
  end if;
  if p_status not in ('ativo','bloqueado') then
    raise exception 'Situação inválida' using errcode = '22023';
  end if;
  if p_status = 'bloqueado' and coalesce(trim(p_motivo), '') = '' then
    raise exception 'Informe o motivo do bloqueio' using errcode = '22023';
  end if;
  if p_status = 'ativo' and not exists (select 1 from vinculos_obra where membro_id = m.id and ativo and excluido_em is null) then
    raise exception 'Defina ao menos um vínculo de obra antes de ativar' using errcode = '22023';
  end if;
  update membros_organizacao set status = p_status, motivo_status = p_motivo where id = m.id;

  -- Bloqueio encerra as sessões se o usuário não tiver outra organização ativa
  if p_status = 'bloqueado' and not exists (
       select 1 from membros_organizacao where usuario_id = m.usuario_id and status = 'ativo' and id <> m.id) then
    delete from auth.sessions where user_id = m.usuario_id;
  end if;
end $$;

-- 4.7 Contexto do usuário logado (para montar menu e telas; não é segurança)
create or replace function public.meu_contexto() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'usuario', (select jsonb_build_object('id', u.id, 'email', u.email, 'nome', u.nome, 'idioma', u.idioma,
                 'superadmin', u.eh_superadmin, 'status', u.status_global) from usuarios u where u.id = auth.uid()),
    'organizacoes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', o.id, 'slug', o.slug, 'nome', coalesce(o.nome_exibicao, o.nome), 'logo_path', o.logo_path,
        'idiomas', o.idiomas, 'status', m.status,
        'permissoes', coalesce((select jsonb_agg(pp.permissao_chave order by pp.permissao_chave)
                                 from perfil_permissoes pp join perfis_acesso p on p.id = pp.perfil_id and p.ativo
                                where pp.perfil_id = m.perfil_org_id and m.status = 'ativo'), '[]'::jsonb)
      ) order by o.nome)
      from membros_organizacao m join organizacoes o on o.id = m.organizacao_id and o.ativa and o.excluido_em is null
      where m.usuario_id = auth.uid() and m.excluido_em is null), '[]'::jsonb),
    'vinculos', coalesce((
      select jsonb_agg(jsonb_build_object(
        'organizacao_id', v.organizacao_id, 'obra_id', v.obra_id, 'area_id', v.area_id,
        'permissoes', (select jsonb_agg(pp.permissao_chave order by pp.permissao_chave) from perfil_permissoes pp where pp.perfil_id = v.perfil_id)))
      from vinculos_obra v
      join membros_organizacao m on m.id = v.membro_id and m.usuario_id = auth.uid() and m.status = 'ativo'
      join perfis_acesso p on p.id = v.perfil_id and p.ativo
      where v.ativo and v.excluido_em is null), '[]'::jsonb)
  )
$$;

-- 4.8 Registro de último acesso
create or replace function public.registrar_acesso() returns void
language plpgsql security definer set search_path = public as $$
begin
  perform set_config('rdo.operacao_privilegiada', 'on', true);
  update usuarios set ultimo_acesso_em = now() where id = auth.uid();
  perform set_config('rdo.operacao_privilegiada', 'off', true);
end $$;

revoke execute on function public.criar_organizacao(text, text, text), public.solicitar_acesso(text, text),
  public.decidir_solicitacao(uuid, boolean, text, uuid, jsonb), public.registrar_convite(uuid, text, uuid, jsonb),
  public.aceitar_convites(), public.definir_status_membro(uuid, text, text), public.meu_contexto(),
  public.registrar_acesso() from public, anon;
grant execute on function public.criar_organizacao(text, text, text), public.solicitar_acesso(text, text),
  public.decidir_solicitacao(uuid, boolean, text, uuid, jsonb), public.registrar_convite(uuid, text, uuid, jsonb),
  public.aceitar_convites(), public.definir_status_membro(uuid, text, text), public.meu_contexto(),
  public.registrar_acesso() to authenticated;
