-- =====================================================================
-- RDO INTEGRADO — Migration 0200: identidade, papéis e vínculos
-- Tabelas: usuarios, permissoes, perfis_acesso, perfil_permissoes,
--          membros_organizacao, vinculos_obra, convites, solicitacoes_acesso
-- Cadastro público NÃO concede acesso: cria apenas usuarios + solicitação.
-- =====================================================================

-- ---------------------------------------------------------------------
-- USUÁRIOS (perfil de auth.users)
-- ---------------------------------------------------------------------
create table if not exists public.usuarios (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  nome text not null default '',
  idioma text not null default 'pt-BR' check (idioma in ('pt-BR','es','en')),
  status_global text not null default 'ativo' check (status_global in ('ativo','bloqueado')),
  eh_superadmin boolean not null default false,
  ultimo_acesso_em timestamptz,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create unique index if not exists usuarios_email on public.usuarios(lower(email));

-- ---------------------------------------------------------------------
-- CATÁLOGO DE PERMISSÕES (fixo, definido pelo sistema)
-- ---------------------------------------------------------------------
create table if not exists public.permissoes (
  chave text primary key check (chave ~ '^[a-z_]+\.[a-z_]+$'),
  modulo text not null,
  escopo text not null check (escopo in ('organizacao','obra')),
  descricao_i18n jsonb not null
);

insert into public.permissoes (chave, modulo, escopo, descricao_i18n) values
  ('admin.organizacao','admin','organizacao','{"pt-BR":"Editar dados da organização","es":"Editar datos de la organización","en":"Edit organization settings"}'),
  ('admin.obras','admin','organizacao','{"pt-BR":"Gerenciar projetos, obras, trechos e torres","es":"Gestionar proyectos, obras, tramos y torres","en":"Manage projects, sites, sections and towers"}'),
  ('admin.usuarios','admin','organizacao','{"pt-BR":"Gerenciar usuários e acessos","es":"Gestionar usuarios y accesos","en":"Manage users and access"}'),
  ('admin.areas','admin','organizacao','{"pt-BR":"Gerenciar áreas","es":"Gestionar áreas","en":"Manage areas"}'),
  ('admin.atividades','admin','organizacao','{"pt-BR":"Gerenciar atividades","es":"Gestionar actividades","en":"Manage activities"}'),
  ('admin.formularios','admin','organizacao','{"pt-BR":"Construir e publicar formulários","es":"Construir y publicar formularios","en":"Build and publish forms"}'),
  ('admin.relatorios','admin','organizacao','{"pt-BR":"Configurar modelos de relatório","es":"Configurar plantillas de informe","en":"Configure report templates"}'),
  ('admin.fluxos','admin','organizacao','{"pt-BR":"Configurar fluxos de aprovação","es":"Configurar flujos de aprobación","en":"Configure approval workflows"}'),
  ('admin.auditoria','admin','organizacao','{"pt-BR":"Consultar auditoria","es":"Consultar auditoría","en":"View audit log"}'),
  ('obra.ver','obra','obra','{"pt-BR":"Ver a obra","es":"Ver la obra","en":"View the site"}'),
  ('dashboard.ver','obra','obra','{"pt-BR":"Ver o dashboard","es":"Ver el panel","en":"View the dashboard"}'),
  ('registro.ver','registro','obra','{"pt-BR":"Ver registros","es":"Ver registros","en":"View records"}'),
  ('registro.preencher','registro','obra','{"pt-BR":"Preencher registros","es":"Completar registros","en":"Fill in records"}'),
  ('registro.revisar','registro','obra','{"pt-BR":"Revisar registros","es":"Revisar registros","en":"Review records"}'),
  ('registro.aprovar','registro','obra','{"pt-BR":"Aprovar registros","es":"Aprobar registros","en":"Approve records"}'),
  ('registro.devolver','registro','obra','{"pt-BR":"Devolver registros","es":"Devolver registros","en":"Return records"}'),
  ('rdo.abrir','rdo','obra','{"pt-BR":"Abrir RDO do dia","es":"Abrir RDO del día","en":"Open daily report"}'),
  ('rdo.consolidar','rdo','obra','{"pt-BR":"Consolidar RDO Geral","es":"Consolidar RDO General","en":"Consolidate general report"}'),
  ('rdo.fechar','rdo','obra','{"pt-BR":"Fechar RDO Geral","es":"Cerrar RDO General","en":"Close general report"}'),
  ('rdo.reabrir','rdo','obra','{"pt-BR":"Reabrir RDO fechado","es":"Reabrir RDO cerrado","en":"Reopen closed report"}'),
  ('relatorio.gerar','relatorio','obra','{"pt-BR":"Gerar e compartilhar relatórios","es":"Generar y compartir informes","en":"Generate and share reports"}')
on conflict (chave) do update set modulo = excluded.modulo, escopo = excluded.escopo, descricao_i18n = excluded.descricao_i18n;

-- ---------------------------------------------------------------------
-- PERFIS DE ACESSO (papéis configuráveis por organização)
-- ---------------------------------------------------------------------
create table if not exists public.perfis_acesso (
  id uuid primary key default gen_random_uuid(),
  organizacao_id uuid not null references public.organizacoes(id),
  chave text not null check (chave ~ '^[a-z][a-z0-9_]{1,40}$'),
  nome_i18n jsonb not null check (nome_i18n ? 'pt-BR'),
  descricao_i18n jsonb not null default '{}'::jsonb,
  sistema boolean not null default false,
  ativo boolean not null default true,
  criado_em timestamptz not null default now(), criado_por uuid,
  atualizado_em timestamptz not null default now(), recebido_em timestamptz not null default now(),
  excluido_em timestamptz,
  unique (id, organizacao_id),
  unique (organizacao_id, chave)
);

create table if not exists public.perfil_permissoes (
  organizacao_id uuid not null,
  perfil_id uuid not null,
  permissao_chave text not null references public.permissoes(chave),
  primary key (perfil_id, permissao_chave),
  foreign key (perfil_id, organizacao_id) references public.perfis_acesso(id, organizacao_id) on delete cascade
);

-- ---------------------------------------------------------------------
-- MEMBROS DA ORGANIZAÇÃO (status do acesso)
-- ---------------------------------------------------------------------
create table if not exists public.membros_organizacao (
  id uuid primary key default gen_random_uuid(),
  organizacao_id uuid not null references public.organizacoes(id),
  usuario_id uuid not null references public.usuarios(id),
  perfil_org_id uuid,   -- papel de nível organização (permissões admin.*)
  status text not null check (status in ('aguardando','convite_enviado','ativo','bloqueado','rejeitado')),
  motivo_status text,
  aprovado_por uuid references public.usuarios(id),
  aprovado_em timestamptz,
  criado_em timestamptz not null default now(), criado_por uuid,
  atualizado_em timestamptz not null default now(), recebido_em timestamptz not null default now(),
  excluido_em timestamptz,
  unique (organizacao_id, usuario_id),
  unique (id, organizacao_id),
  foreign key (perfil_org_id, organizacao_id) references public.perfis_acesso(id, organizacao_id)
);
create index if not exists membros_usuario on public.membros_organizacao(usuario_id) where status = 'ativo';

-- ---------------------------------------------------------------------
-- VÍNCULOS DE OBRA (escopo: obra + área + papel)
-- obra_id nulo = todas as obras da organização; area_id nulo = todas as áreas
-- ---------------------------------------------------------------------
create table if not exists public.vinculos_obra (
  id uuid primary key default gen_random_uuid(),
  organizacao_id uuid not null,
  membro_id uuid not null,
  obra_id uuid,
  area_id uuid,
  perfil_id uuid not null,
  ativo boolean not null default true,
  criado_em timestamptz not null default now(), criado_por uuid,
  atualizado_em timestamptz not null default now(), recebido_em timestamptz not null default now(),
  excluido_em timestamptz,
  foreign key (membro_id, organizacao_id) references public.membros_organizacao(id, organizacao_id),
  foreign key (obra_id, organizacao_id) references public.obras(id, organizacao_id),
  foreign key (area_id, organizacao_id) references public.areas(id, organizacao_id),
  foreign key (perfil_id, organizacao_id) references public.perfis_acesso(id, organizacao_id)
);
create unique index if not exists vinculos_unicos on public.vinculos_obra
  (membro_id, coalesce(obra_id, '00000000-0000-0000-0000-000000000000'::uuid),
   coalesce(area_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where excluido_em is null;
create index if not exists vinculos_membro on public.vinculos_obra(membro_id) where ativo and excluido_em is null;

-- ---------------------------------------------------------------------
-- CONVITES
-- ---------------------------------------------------------------------
create table if not exists public.convites (
  id uuid primary key default gen_random_uuid(),
  organizacao_id uuid not null references public.organizacoes(id),
  email text not null check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  perfil_org_id uuid,
  vinculos jsonb not null default '[]'::jsonb,   -- [{obra_id, area_id, perfil_id}]
  status text not null default 'pendente' check (status in ('pendente','aceito','cancelado','expirado')),
  expira_em timestamptz not null default now() + interval '7 days',
  aceito_em timestamptz,
  criado_em timestamptz not null default now(), criado_por uuid,
  atualizado_em timestamptz not null default now(), recebido_em timestamptz not null default now(),
  excluido_em timestamptz,
  foreign key (perfil_org_id, organizacao_id) references public.perfis_acesso(id, organizacao_id),
  constraint vinculos_array check (jsonb_typeof(vinculos) = 'array')
);
create unique index if not exists convites_pendentes on public.convites(organizacao_id, lower(email)) where status = 'pendente';

-- ---------------------------------------------------------------------
-- SOLICITAÇÕES DE ACESSO (cadastro público)
-- ---------------------------------------------------------------------
create table if not exists public.solicitacoes_acesso (
  id uuid primary key default gen_random_uuid(),
  organizacao_id uuid not null references public.organizacoes(id),
  usuario_id uuid not null references public.usuarios(id),
  mensagem text check (mensagem is null or length(mensagem) <= 500),
  status text not null default 'aguardando' check (status in ('aguardando','aprovada','rejeitada')),
  decidido_por uuid references public.usuarios(id),
  decidido_em timestamptz,
  motivo_decisao text,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (organizacao_id, usuario_id)
);

do $$
declare t text;
begin
  foreach t in array array['perfis_acesso','membros_organizacao','vinculos_obra','convites'] loop
    execute format('drop trigger if exists t_carimbar on public.%I', t);
    execute format('create trigger t_carimbar before insert or update on public.%I for each row execute function privado.carimbar()', t);
  end loop;
end $$;

create or replace function privado.tocar_atualizado() returns trigger language plpgsql as $$
begin new.atualizado_em := now(); return new; end $$;
drop trigger if exists t_tocar on public.usuarios;
create trigger t_tocar before update on public.usuarios for each row execute function privado.tocar_atualizado();
drop trigger if exists t_tocar on public.solicitacoes_acesso;
create trigger t_tocar before update on public.solicitacoes_acesso for each row execute function privado.tocar_atualizado();

-- ---------------------------------------------------------------------
-- Novo usuário em auth.users → linha em usuarios (sem nenhum acesso)
-- ---------------------------------------------------------------------
create or replace function privado.novo_usuario_auth() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.usuarios (id, email, nome, idioma)
  values (
    new.id,
    new.email,
    coalesce(left(new.raw_user_meta_data ->> 'nome', 200), ''),
    case when new.raw_user_meta_data ->> 'idioma' in ('pt-BR','es','en')
         then new.raw_user_meta_data ->> 'idioma' else 'pt-BR' end
  )
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists t_novo_usuario on auth.users;
create trigger t_novo_usuario after insert on auth.users for each row execute function privado.novo_usuario_auth();

-- ---------------------------------------------------------------------
-- Usuário comum só altera nome e idioma do próprio perfil
-- ---------------------------------------------------------------------
create or replace function privado.proteger_usuarios() returns trigger
language plpgsql as $$
begin
  if current_setting('rdo.operacao_privilegiada', true) = 'on' then return new; end if;
  if new.id <> old.id or new.email <> old.email or new.status_global <> old.status_global
     or new.eh_superadmin <> old.eh_superadmin or new.criado_em <> old.criado_em then
    raise exception 'Somente nome e idioma podem ser alterados pelo próprio usuário'
      using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists t_proteger on public.usuarios;
create trigger t_proteger before update on public.usuarios for each row execute function privado.proteger_usuarios();

-- Perfis de sistema não podem ser renomeados de chave nem desativados
create or replace function privado.proteger_perfil_sistema() returns trigger
language plpgsql as $$
begin
  if old.sistema and (new.chave <> old.chave or not new.ativo or new.excluido_em is not null or not new.sistema) then
    raise exception 'Perfil de sistema não pode ser removido, desativado ou ter a chave alterada'
      using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists t_proteger_sistema on public.perfis_acesso;
create trigger t_proteger_sistema before update on public.perfis_acesso for each row execute function privado.proteger_perfil_sistema();
