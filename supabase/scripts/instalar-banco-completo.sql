-- =====================================================================
-- RDO INTEGRADO — instalação completa do banco
-- Colar no SQL Editor do Supabase e executar. Para projeto novo (pode ser reexecutado).
-- Gerado a partir de supabase/migrations/ (não editar à mão).
-- =====================================================================

-- >>> 20261221000100_base_e_estrutura.sql
-- =====================================================================
-- RDO INTEGRADO — Migration 0100: utilitários e estrutura multiempresa
-- Tabelas: organizacoes, empresas, projetos, obras, trechos, municipios,
--          obra_municipios, estruturas, areas
-- Regras: UUID gerável no cliente; exclusão lógica (excluido_em);
--         organizacao_id em toda tabela de cliente, com FK composta que
--         impede um filho apontar para pai de outra organização.
-- =====================================================================

create extension if not exists pgcrypto;

-- Schema privado para funções internas (não exposto pela API)
create schema if not exists privado;
revoke all on schema privado from public;
grant usage on schema privado to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Gatilho padrão de carimbo: atualizado_em e recebido_em sempre do servidor
-- ---------------------------------------------------------------------
create or replace function privado.carimbar() returns trigger
language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    new.criado_em := coalesce(new.criado_em, now());
    new.criado_por := coalesce(new.criado_por, auth.uid());
  else
    new.criado_em := old.criado_em;          -- imutável
    new.criado_por := old.criado_por;        -- imutável
  end if;
  new.atualizado_em := now();
  new.recebido_em := clock_timestamp();
  return new;
end $$;

-- Macro para colunas padrão (documentação): id, criado_em, criado_por,
-- atualizado_em, recebido_em, excluido_em

-- ---------------------------------------------------------------------
-- ORGANIZAÇÕES (tenant)
-- ---------------------------------------------------------------------
create table if not exists public.organizacoes (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{2,40}$'),
  nome text not null check (length(trim(nome)) between 2 and 200),
  nome_exibicao text,
  logo_path text,
  idiomas text[] not null default array['pt-BR','es','en']
    check (idiomas <@ array['pt-BR','es','en'] and cardinality(idiomas) >= 1),
  idioma_padrao text not null default 'pt-BR' check (idioma_padrao in ('pt-BR','es','en')),
  configuracoes jsonb not null default '{}'::jsonb,
  ativa boolean not null default true,
  criado_em timestamptz not null default now(),
  criado_por uuid,
  atualizado_em timestamptz not null default now(),
  recebido_em timestamptz not null default now(),
  excluido_em timestamptz,
  constraint idioma_padrao_disponivel check (idioma_padrao = any(idiomas))
);
comment on column public.organizacoes.slug is 'Código público usado para solicitar acesso (ex.: edp-transmissao).';

-- ---------------------------------------------------------------------
-- EMPRESAS (concessionárias e construtoras)
-- ---------------------------------------------------------------------
create table if not exists public.empresas (
  id uuid primary key default gen_random_uuid(),
  organizacao_id uuid not null references public.organizacoes(id),
  tipo text not null check (tipo in ('concessionaria','construtora','outra')),
  razao_social text not null check (length(trim(razao_social)) >= 2),
  nome_fantasia text,
  cnpj text check (cnpj is null or cnpj ~ '^\d{14}$'),
  ativa boolean not null default true,
  criado_em timestamptz not null default now(), criado_por uuid,
  atualizado_em timestamptz not null default now(), recebido_em timestamptz not null default now(),
  excluido_em timestamptz,
  unique (id, organizacao_id)
);
create unique index if not exists empresas_cnpj_org on public.empresas(organizacao_id, cnpj) where cnpj is not null and excluido_em is null;

-- ---------------------------------------------------------------------
-- PROJETOS
-- ---------------------------------------------------------------------
create table if not exists public.projetos (
  id uuid primary key default gen_random_uuid(),
  organizacao_id uuid not null references public.organizacoes(id),
  concessionaria_id uuid,
  codigo text not null check (length(trim(codigo)) >= 1),
  nome text not null,
  tensao_kv numeric(6,1) check (tensao_kv is null or tensao_kv > 0),
  descricao text,
  status text not null default 'ativo' check (status in ('ativo','arquivado')),
  criado_em timestamptz not null default now(), criado_por uuid,
  atualizado_em timestamptz not null default now(), recebido_em timestamptz not null default now(),
  excluido_em timestamptz,
  unique (id, organizacao_id),
  foreign key (concessionaria_id, organizacao_id) references public.empresas(id, organizacao_id)
);
create unique index if not exists projetos_codigo_org on public.projetos(organizacao_id, codigo) where excluido_em is null;

-- ---------------------------------------------------------------------
-- OBRAS (lotes) — unidade do RDO diário
-- ---------------------------------------------------------------------
create table if not exists public.obras (
  id uuid primary key default gen_random_uuid(),
  organizacao_id uuid not null,
  projeto_id uuid not null,
  construtora_id uuid,
  codigo text not null check (length(trim(codigo)) >= 1),
  nome text not null,
  tensao_kv numeric(6,1) check (tensao_kv is null or tensao_kv > 0),
  inicio_previsto date,
  termino_previsto date,
  status text not null default 'ativa' check (status in ('ativa','arquivada')),
  criado_em timestamptz not null default now(), criado_por uuid,
  atualizado_em timestamptz not null default now(), recebido_em timestamptz not null default now(),
  excluido_em timestamptz,
  unique (id, organizacao_id),
  foreign key (projeto_id, organizacao_id) references public.projetos(id, organizacao_id),
  foreign key (construtora_id, organizacao_id) references public.empresas(id, organizacao_id),
  constraint obra_datas check (termino_previsto is null or inicio_previsto is null or termino_previsto >= inicio_previsto)
);
create unique index if not exists obras_codigo_org on public.obras(organizacao_id, codigo) where excluido_em is null;
create index if not exists obras_projeto on public.obras(projeto_id);

-- ---------------------------------------------------------------------
-- TRECHOS
-- ---------------------------------------------------------------------
create table if not exists public.trechos (
  id uuid primary key default gen_random_uuid(),
  organizacao_id uuid not null,
  obra_id uuid not null,
  nome text not null,
  km_inicial numeric(9,3),
  km_final numeric(9,3),
  ordem int not null default 0,
  criado_em timestamptz not null default now(), criado_por uuid,
  atualizado_em timestamptz not null default now(), recebido_em timestamptz not null default now(),
  excluido_em timestamptz,
  unique (id, organizacao_id),
  foreign key (obra_id, organizacao_id) references public.obras(id, organizacao_id),
  constraint trecho_km check (km_final is null or km_inicial is null or km_final >= km_inicial)
);
create index if not exists trechos_obra on public.trechos(obra_id);

-- ---------------------------------------------------------------------
-- MUNICÍPIOS (catálogo global IBGE, somente leitura)
-- ---------------------------------------------------------------------
create table if not exists public.municipios (
  id uuid primary key default gen_random_uuid(),
  codigo_ibge text not null unique check (codigo_ibge ~ '^\d{7}$'),
  nome text not null,
  uf char(2) not null
);

create table if not exists public.obra_municipios (
  organizacao_id uuid not null,
  obra_id uuid not null,
  municipio_id uuid not null references public.municipios(id),
  criado_em timestamptz not null default now(),
  primary key (obra_id, municipio_id),
  foreign key (obra_id, organizacao_id) references public.obras(id, organizacao_id)
);

-- ---------------------------------------------------------------------
-- ESTRUTURAS (torres)
-- ---------------------------------------------------------------------
create table if not exists public.estruturas (
  id uuid primary key default gen_random_uuid(),
  organizacao_id uuid not null,
  obra_id uuid not null,
  trecho_id uuid,
  numero text not null,
  tipo text,
  latitude numeric(9,6) check (latitude is null or latitude between -90 and 90),
  longitude numeric(9,6) check (longitude is null or longitude between -180 and 180),
  ordem int not null default 0,
  criado_em timestamptz not null default now(), criado_por uuid,
  atualizado_em timestamptz not null default now(), recebido_em timestamptz not null default now(),
  excluido_em timestamptz,
  foreign key (obra_id, organizacao_id) references public.obras(id, organizacao_id),
  foreign key (trecho_id, organizacao_id) references public.trechos(id, organizacao_id)
);
create unique index if not exists estruturas_numero_obra on public.estruturas(obra_id, numero) where excluido_em is null;

-- ---------------------------------------------------------------------
-- ÁREAS (departamentos) — não limitadas às seis iniciais
-- ---------------------------------------------------------------------
create table if not exists public.areas (
  id uuid primary key default gen_random_uuid(),
  organizacao_id uuid not null references public.organizacoes(id),
  chave text not null check (chave ~ '^[a-z][a-z0-9_]{1,40}$'),
  nome_i18n jsonb not null check (nome_i18n ? 'pt-BR'),
  descricao_i18n jsonb not null default '{}'::jsonb,
  icone text not null default 'folder',
  cor text,
  ordem int not null default 0,
  ativa boolean not null default true,
  criado_em timestamptz not null default now(), criado_por uuid,
  atualizado_em timestamptz not null default now(), recebido_em timestamptz not null default now(),
  excluido_em timestamptz,
  unique (id, organizacao_id),
  unique (organizacao_id, chave)
);

-- ---------------------------------------------------------------------
-- Preenche organizacao_id a partir do pai quando o cliente não envia
-- ---------------------------------------------------------------------
create or replace function privado.herdar_organizacao() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.organizacao_id is null then
    if tg_table_name = 'obras' then
      select organizacao_id into new.organizacao_id from projetos where id = new.projeto_id;
    elsif tg_table_name in ('trechos','estruturas','obra_municipios') then
      select organizacao_id into new.organizacao_id from obras where id = new.obra_id;
    end if;
  end if;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['obras','trechos','estruturas','obra_municipios'] loop
    execute format('drop trigger if exists t_herdar_org on public.%I', t);
    execute format('create trigger t_herdar_org before insert on public.%I for each row execute function privado.herdar_organizacao()', t);
  end loop;
  foreach t in array array['organizacoes','empresas','projetos','obras','trechos','estruturas','areas'] loop
    execute format('drop trigger if exists t_carimbar on public.%I', t);
    execute format('create trigger t_carimbar before insert or update on public.%I for each row execute function privado.carimbar()', t);
  end loop;
end $$;

-- Índices para recebimento incremental por cursor
create index if not exists obras_recebido on public.obras(organizacao_id, recebido_em);
create index if not exists trechos_recebido on public.trechos(organizacao_id, recebido_em);
create index if not exists estruturas_recebido on public.estruturas(organizacao_id, recebido_em);
create index if not exists areas_recebido on public.areas(organizacao_id, recebido_em);

-- >>> 20261221000200_identidade_e_acesso.sql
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

-- >>> 20261221000300_funcoes_de_acesso.sql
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

-- >>> 20261221000400_rls.sql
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

-- >>> 20261221000500_auditoria_e_storage.sql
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

-- >>> 20261221000600_formularios.sql
-- =====================================================================
-- RDO INTEGRADO — Migration 0600: formulários configuráveis e versionados
-- * formularios.rascunho  = esquema em edição (livre)
-- * formulario_versoes    = esquemas publicados, IMUTÁVEIS
-- * privado.validar_esquema  confere o esquema antes de publicar
-- * privado.validar_dados    confere os dados de um registro contra a versão
-- =====================================================================

create table if not exists public.formularios (
  id uuid primary key default gen_random_uuid(),
  organizacao_id uuid not null,
  area_id uuid not null,
  chave text not null check (chave ~ '^[a-z][a-z0-9_]{1,60}$'),
  nome_i18n jsonb not null check (nome_i18n ? 'pt-BR'),
  descricao_i18n jsonb not null default '{}'::jsonb,
  rascunho jsonb not null default '{"secoes":[]}'::jsonb,
  versao_publicada_id uuid,
  ordem int not null default 0,
  ativo boolean not null default true,
  criado_em timestamptz not null default now(), criado_por uuid,
  atualizado_em timestamptz not null default now(), recebido_em timestamptz not null default now(),
  excluido_em timestamptz,
  unique (id, organizacao_id),
  unique (organizacao_id, chave),
  foreign key (area_id, organizacao_id) references public.areas(id, organizacao_id)
);

create table if not exists public.formulario_versoes (
  id uuid primary key default gen_random_uuid(),
  organizacao_id uuid not null,
  formulario_id uuid not null,
  numero int not null check (numero >= 1),
  esquema jsonb not null,
  notas text,
  publicado_em timestamptz not null default now(),
  publicado_por uuid,
  unique (formulario_id, numero),
  unique (id, organizacao_id),
  foreign key (formulario_id, organizacao_id) references public.formularios(id, organizacao_id)
);

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'formularios_versao_publicada_fk') then
    alter table public.formularios add constraint formularios_versao_publicada_fk
      foreign key (versao_publicada_id) references public.formulario_versoes(id);
  end if;
end $$;

drop trigger if exists t_carimbar on public.formularios;
create trigger t_carimbar before insert or update on public.formularios for each row execute function privado.carimbar();
drop trigger if exists t_auditar on public.formularios;
create trigger t_auditar after insert or update on public.formularios for each row execute function privado.auditar();

-- Versão publicada nunca muda nem some
create or replace function privado.imutavel() returns trigger language plpgsql as $$
begin
  raise exception 'Registro imutável: crie uma nova versão' using errcode = '42501';
end $$;
drop trigger if exists t_imutavel on public.formulario_versoes;
create trigger t_imutavel before update or delete on public.formulario_versoes for each row execute function privado.imutavel();

-- ---------------------------------------------------------------------
-- Validação do ESQUEMA (antes de publicar)
-- ---------------------------------------------------------------------
create or replace function privado.tipos_de_campo() returns text[] language sql immutable as $$
  select array['texto','texto_longo','numero','data','hora','selecao','selecao_multipla','sim_nao',
               'checkbox','fotos','documentos','observacoes','localizacao','estrutura']
$$;

create or replace function privado.validar_esquema(p_esquema jsonb, p_formulario uuid default null) returns text[]
language plpgsql stable security definer set search_path = public as $$
declare
  erros text[] := '{}';
  sec jsonb; campo jsonb; chaves text[] := '{}'; ch text; tipo text; cond text; tipo_antigo text;
begin
  if jsonb_typeof(p_esquema -> 'secoes') <> 'array' or jsonb_array_length(p_esquema -> 'secoes') = 0 then
    return array['O formulário precisa de ao menos uma seção'];
  end if;
  for sec in select * from jsonb_array_elements(p_esquema -> 'secoes') loop
    if coalesce(sec -> 'titulo' ->> 'pt-BR', '') = '' then erros := erros || 'Seção sem título em português'; end if;
    if jsonb_typeof(sec -> 'campos') <> 'array' or jsonb_array_length(sec -> 'campos') = 0 then
      erros := erros || format('Seção "%s" sem campos', sec -> 'titulo' ->> 'pt-BR'); continue;
    end if;
    for campo in select * from jsonb_array_elements(sec -> 'campos') loop
      ch := campo ->> 'chave'; tipo := campo ->> 'tipo';
      if ch is null or ch !~ '^[a-z][a-z0-9_]{0,60}$' then
        erros := erros || format('Chave de campo inválida: "%s" (use minúsculas, números e _)', coalesce(ch, '')); continue;
      end if;
      if ch = any(chaves) then erros := erros || format('Chave repetida: %s', ch); end if;
      if tipo is null or not (tipo = any(privado.tipos_de_campo())) then
        erros := erros || format('Tipo inválido no campo %s', ch);
      end if;
      if coalesce(campo -> 'rotulo' ->> 'pt-BR', '') = '' then erros := erros || format('Campo %s sem rótulo em português', ch); end if;
      if tipo in ('selecao','selecao_multipla') and (jsonb_typeof(campo -> 'opcoes') <> 'array' or jsonb_array_length(campo -> 'opcoes') = 0) then
        erros := erros || format('Campo %s precisa de opções', ch);
      end if;
      cond := campo -> 'visivel_se' ->> 'campo';
      if cond is not null and not (cond = any(chaves)) then
        erros := erros || format('Campo %s depende de "%s", que precisa vir antes dele', ch, cond);
      end if;
      -- Chave já publicada não pode mudar de tipo (protege o histórico)
      if p_formulario is not null then
        select c ->> 'tipo' into tipo_antigo
          from formulario_versoes v, jsonb_array_elements(v.esquema -> 'secoes') s, jsonb_array_elements(s -> 'campos') c
         where v.formulario_id = p_formulario and c ->> 'chave' = ch
         order by v.numero desc limit 1;
        if tipo_antigo is not null and tipo_antigo <> tipo then
          erros := erros || format('Campo %s já foi publicado como "%s" e não pode virar "%s"; crie um campo novo', ch, tipo_antigo, tipo);
        end if;
      end if;
      chaves := chaves || ch;
    end loop;
  end loop;
  return erros;
end $$;

-- ---------------------------------------------------------------------
-- Validação dos DADOS de um registro contra a versão do esquema
-- p_anexos: {"campo_chave": quantidade} para campos de fotos/documentos
-- ---------------------------------------------------------------------
create or replace function privado.validar_dados(p_esquema jsonb, p_dados jsonb, p_obra uuid, p_anexos jsonb default '{}'::jsonb)
returns text[] language plpgsql stable security definer set search_path = public as $$
declare
  erros text[] := '{}';
  campo jsonb; ch text; tipo text; v jsonb; rot text; visivel boolean; cond jsonb; n numeric; qtd int;
  conhecidas text[] := '{}';
begin
  if p_dados is null or jsonb_typeof(p_dados) <> 'object' then return array['Dados inválidos']; end if;

  for campo in select c from jsonb_array_elements(p_esquema -> 'secoes') s, jsonb_array_elements(s -> 'campos') c loop
    ch := campo ->> 'chave'; tipo := campo ->> 'tipo'; v := p_dados -> ch;
    rot := coalesce(campo -> 'rotulo' ->> 'pt-BR', ch);
    conhecidas := conhecidas || ch;

    cond := campo -> 'visivel_se';
    visivel := cond is null or (p_dados -> (cond ->> 'campo')) = (cond -> 'igual')
               or (jsonb_typeof(p_dados -> (cond ->> 'campo')) = 'array' and (p_dados -> (cond ->> 'campo')) @> jsonb_build_array(cond -> 'igual'));
    if not visivel then
      if v is not null and v <> 'null'::jsonb then erros := erros || format('%s: campo oculto não deve ter valor', rot); end if;
      continue;
    end if;

    if tipo in ('fotos','documentos') then
      qtd := coalesce((p_anexos ->> ch)::int, 0);
      if coalesce((campo ->> 'obrigatorio')::boolean, false) and qtd < greatest(coalesce((campo ->> 'min')::int, 1), 1) then
        erros := erros || format('%s: anexe ao menos %s arquivo(s)', rot, greatest(coalesce((campo ->> 'min')::int, 1), 1));
      end if;
      if campo ? 'max' and qtd > (campo ->> 'max')::int then erros := erros || format('%s: máximo de %s arquivo(s)', rot, campo ->> 'max'); end if;
      continue;
    end if;

    if v is null or v = 'null'::jsonb or v = '""'::jsonb or v = '[]'::jsonb then
      if coalesce((campo ->> 'obrigatorio')::boolean, false) then erros := erros || format('%s: obrigatório', rot); end if;
      continue;
    end if;

    case tipo
      when 'texto', 'texto_longo', 'observacoes' then
        if jsonb_typeof(v) <> 'string' then erros := erros || format('%s: texto inválido', rot);
        elsif length(v #>> '{}') > 5000 or (tipo = 'texto' and length(v #>> '{}') > 500) then erros := erros || format('%s: texto muito longo', rot); end if;
      when 'numero' then
        if jsonb_typeof(v) <> 'number' then erros := erros || format('%s: número inválido', rot);
        else
          n := (v #>> '{}')::numeric;
          if campo ? 'min' and n < (campo ->> 'min')::numeric then erros := erros || format('%s: mínimo %s', rot, campo ->> 'min'); end if;
          if campo ? 'max' and n > (campo ->> 'max')::numeric then erros := erros || format('%s: máximo %s', rot, campo ->> 'max'); end if;
        end if;
      when 'data' then
        if jsonb_typeof(v) <> 'string' or (v #>> '{}') !~ '^\d{4}-\d{2}-\d{2}$' then erros := erros || format('%s: data inválida', rot); end if;
      when 'hora' then
        if jsonb_typeof(v) <> 'string' or (v #>> '{}') !~ '^([01]\d|2[0-3]):[0-5]\d$' then erros := erros || format('%s: horário inválido', rot); end if;
      when 'selecao' then
        if not (campo -> 'opcoes') @> jsonb_build_array(v) then erros := erros || format('%s: opção inválida', rot); end if;
      when 'selecao_multipla' then
        if jsonb_typeof(v) <> 'array' or not (campo -> 'opcoes') @> v then erros := erros || format('%s: opções inválidas', rot); end if;
      when 'sim_nao', 'checkbox' then
        if jsonb_typeof(v) <> 'boolean' then erros := erros || format('%s: valor inválido', rot); end if;
      when 'localizacao' then
        if jsonb_typeof(v -> 'lat') <> 'number' or jsonb_typeof(v -> 'lng') <> 'number'
           or abs((v ->> 'lat')::numeric) > 90 or abs((v ->> 'lng')::numeric) > 180 then
          erros := erros || format('%s: localização inválida', rot);
        end if;
      when 'estrutura' then
        if jsonb_typeof(v) <> 'string' or (v #>> '{}') !~ '^[0-9a-f-]{36}$'
           or not exists (select 1 from estruturas e where e.id = (v #>> '{}')::uuid and e.obra_id = p_obra and e.excluido_em is null) then
          erros := erros || format('%s: torre não pertence a esta obra', rot);
        end if;
      else null;
    end case;
  end loop;

  select erros || array_agg(format('Campo desconhecido: %s', k)) into erros
    from jsonb_object_keys(p_dados) k where not (k = any(conhecidas));
  return coalesce(erros, '{}');
end $$;

-- ---------------------------------------------------------------------
-- RPC: publicar formulário (cria versão imutável)
-- ---------------------------------------------------------------------
create or replace function public.publicar_formulario(p_formulario uuid, p_notas text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare f formularios; erros text[]; v_num int; v_id uuid;
begin
  select * into f from formularios where id = p_formulario and excluido_em is null for update;
  if not found then raise exception 'Formulário não encontrado' using errcode = 'P0002'; end if;
  if not privado.pode_org('admin.formularios', f.organizacao_id) then
    raise exception 'Sem permissão para publicar formulários' using errcode = '42501';
  end if;
  erros := privado.validar_esquema(f.rascunho, f.id);
  if cardinality(erros) > 0 then
    raise exception '%', array_to_string(erros, '; ') using errcode = '22023';
  end if;
  if f.versao_publicada_id is not null and
     (select esquema from formulario_versoes where id = f.versao_publicada_id) = f.rascunho then
    raise exception 'Nada mudou desde a última publicação' using errcode = '22023';
  end if;
  select coalesce(max(numero), 0) + 1 into v_num from formulario_versoes where formulario_id = f.id;
  insert into formulario_versoes (organizacao_id, formulario_id, numero, esquema, notas, publicado_por)
  values (f.organizacao_id, f.id, v_num, f.rascunho, p_notas, auth.uid()) returning id into v_id;
  update formularios set versao_publicada_id = v_id where id = f.id;
  return v_id;
end $$;

-- ---------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------
alter table public.formularios enable row level security;
alter table public.formulario_versoes enable row level security;
revoke all on public.formularios, public.formulario_versoes from anon, public;
grant select, insert, update on public.formularios to authenticated;
grant select on public.formulario_versoes to authenticated;
grant all on public.formularios, public.formulario_versoes to service_role;

drop policy if exists rdo_form_sel on public.formularios;
drop policy if exists rdo_form_ins on public.formularios;
drop policy if exists rdo_form_upd on public.formularios;
drop policy if exists rdo_fv_sel on public.formulario_versoes;
create policy rdo_form_sel on public.formularios for select to authenticated using (privado.membro_ativo(organizacao_id));
create policy rdo_form_ins on public.formularios for insert to authenticated
  with check (privado.pode_org('admin.formularios', organizacao_id) and versao_publicada_id is null);
create policy rdo_form_upd on public.formularios for update to authenticated
  using (privado.pode_org('admin.formularios', organizacao_id)) with check (privado.pode_org('admin.formularios', organizacao_id));
create policy rdo_fv_sel on public.formulario_versoes for select to authenticated using (privado.membro_ativo(organizacao_id));

-- versao_publicada_id só muda pela RPC de publicação
create or replace function privado.proteger_versao_publicada() returns trigger language plpgsql as $$
begin
  if new.versao_publicada_id is distinct from old.versao_publicada_id and current_user = 'authenticated' then
    raise exception 'Use publicar_formulario para publicar' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists t_proteger_publicada on public.formularios;
create trigger t_proteger_publicada before update on public.formularios for each row execute function privado.proteger_versao_publicada();

revoke execute on function public.publicar_formulario(uuid, text) from public, anon;
grant execute on function public.publicar_formulario(uuid, text) to authenticated;
grant execute on all functions in schema privado to authenticated;

-- >>> 20261221000700_rdo.sql
-- =====================================================================
-- RDO INTEGRADO — Migration 0700: RDO diário, áreas, registros, anexos
-- Toda escrita operacional passa por RPC (sem INSERT/UPDATE direto):
-- o servidor valida dados, permissões e o estado do fluxo.
--
-- Status da área: nao_iniciado → em_preenchimento → pendente_validacao
--                 → aprovado | devolvido (→ em_preenchimento)
-- Área sem registro NUNCA é "sem ocorrência": isso exige declaração.
-- Status do RDO:  em_preenchimento → consolidado → fechado
--                 (reabrir volta a em_preenchimento e gera nova versão)
-- =====================================================================

create table if not exists public.rdos (
  id uuid primary key default gen_random_uuid(),
  organizacao_id uuid not null,
  obra_id uuid not null,
  data date not null,
  numero int not null,
  status text not null default 'em_preenchimento' check (status in ('em_preenchimento','consolidado','fechado')),
  parcial boolean not null default false,
  justificativa text,
  versao_atual int not null default 0,
  consolidado_por uuid, consolidado_em timestamptz,
  fechado_por uuid, fechado_em timestamptz,
  criado_em timestamptz not null default now(), criado_por uuid,
  atualizado_em timestamptz not null default now(), recebido_em timestamptz not null default now(),
  excluido_em timestamptz,
  unique (obra_id, data),
  unique (obra_id, numero),
  unique (id, organizacao_id),
  foreign key (obra_id, organizacao_id) references public.obras(id, organizacao_id)
);
create index if not exists rdos_org_data on public.rdos(organizacao_id, data desc);
create index if not exists rdos_recebido on public.rdos(organizacao_id, recebido_em);

create table if not exists public.rdo_areas (
  id uuid primary key default gen_random_uuid(),
  organizacao_id uuid not null,
  rdo_id uuid not null,
  obra_id uuid not null,
  area_id uuid not null,
  status text not null default 'nao_iniciado'
    check (status in ('nao_iniciado','em_preenchimento','pendente_validacao','aprovado','devolvido')),
  sem_ocorrencia boolean not null default false,
  observacao text,
  motivo_devolucao text,
  enviado_por uuid, enviado_em timestamptz,
  aprovado_por uuid, aprovado_em timestamptz,
  criado_em timestamptz not null default now(), criado_por uuid,
  atualizado_em timestamptz not null default now(), recebido_em timestamptz not null default now(),
  excluido_em timestamptz,
  unique (rdo_id, area_id),
  unique (id, organizacao_id),
  foreign key (rdo_id, organizacao_id) references public.rdos(id, organizacao_id),
  foreign key (area_id, organizacao_id) references public.areas(id, organizacao_id)
);
create index if not exists rdo_areas_recebido on public.rdo_areas(organizacao_id, recebido_em);

create table if not exists public.registros (
  id uuid primary key,                       -- gerado no aparelho (idempotência)
  organizacao_id uuid not null,
  obra_id uuid not null,
  rdo_id uuid not null,
  rdo_area_id uuid not null,
  area_id uuid not null,
  formulario_versao_id uuid not null,
  dados jsonb not null default '{}'::jsonb,
  revisao int not null default 1,
  autor_id uuid,
  atualizado_por uuid,
  criado_no_aparelho_em timestamptz,
  criado_em timestamptz not null default now(), criado_por uuid,
  atualizado_em timestamptz not null default now(), recebido_em timestamptz not null default now(),
  excluido_em timestamptz,
  unique (id, organizacao_id),
  foreign key (rdo_area_id, organizacao_id) references public.rdo_areas(id, organizacao_id),
  foreign key (formulario_versao_id, organizacao_id) references public.formulario_versoes(id, organizacao_id)
);
create index if not exists registros_area on public.registros(rdo_area_id) where excluido_em is null;
create index if not exists registros_recebido on public.registros(organizacao_id, recebido_em);

create table if not exists public.anexos (
  id uuid primary key,                       -- gerado no aparelho
  organizacao_id uuid not null,
  obra_id uuid not null,
  registro_id uuid not null,
  campo_chave text not null,
  storage_path text not null unique,
  mime text not null check (mime in ('image/jpeg','image/png','image/webp','application/pdf')),
  bytes int not null check (bytes > 0 and bytes <= 15728640),
  sha256 text check (sha256 is null or sha256 ~ '^[0-9a-f]{64}$'),
  latitude numeric(9,6), longitude numeric(9,6),
  capturado_em timestamptz,
  autor_id uuid,
  criado_em timestamptz not null default now(), criado_por uuid,
  atualizado_em timestamptz not null default now(), recebido_em timestamptz not null default now(),
  excluido_em timestamptz,
  foreign key (registro_id, organizacao_id) references public.registros(id, organizacao_id)
);
create index if not exists anexos_registro on public.anexos(registro_id) where excluido_em is null;

create table if not exists public.transicoes (
  id bigint generated always as identity primary key,
  organizacao_id uuid not null,
  obra_id uuid not null,
  entidade text not null check (entidade in ('rdo','rdo_area')),
  entidade_id uuid not null,
  de text, para text not null,
  justificativa text,
  ator_id uuid,
  em timestamptz not null default now()
);
create index if not exists transicoes_entidade on public.transicoes(entidade_id, em);

create table if not exists public.rdo_versoes (
  id uuid primary key default gen_random_uuid(),
  organizacao_id uuid not null,
  rdo_id uuid not null,
  numero int not null,
  motivo text not null,
  snapshot jsonb not null,
  criado_por uuid,
  criado_em timestamptz not null default now(),
  unique (rdo_id, numero),
  foreign key (rdo_id, organizacao_id) references public.rdos(id, organizacao_id)
);
drop trigger if exists t_imutavel on public.rdo_versoes;
create trigger t_imutavel before update or delete on public.rdo_versoes for each row execute function privado.imutavel();
drop trigger if exists t_imutavel on public.transicoes;
create trigger t_imutavel before update or delete on public.transicoes for each row execute function privado.imutavel();

create table if not exists public.sync_operacoes (
  client_op_id uuid primary key,
  usuario_id uuid not null,
  tipo text not null,
  resultado jsonb,
  processado_em timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['rdos','rdo_areas','registros','anexos'] loop
    execute format('drop trigger if exists t_carimbar on public.%I', t);
    execute format('create trigger t_carimbar before insert or update on public.%I for each row execute function privado.carimbar()', t);
    execute format('drop trigger if exists t_auditar on public.%I', t);
    execute format('create trigger t_auditar after insert or update on public.%I for each row execute function privado.auditar()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Auxiliares
-- ---------------------------------------------------------------------
create or replace function privado.hoje() returns date language sql stable as $$
  select (now() at time zone 'America/Sao_Paulo')::date
$$;

create or replace function privado.transicao(p_org uuid, p_obra uuid, p_ent text, p_id uuid, p_de text, p_para text, p_just text)
returns void language sql security definer set search_path = public as $$
  insert into transicoes (organizacao_id, obra_id, entidade, entidade_id, de, para, justificativa, ator_id)
  values (p_org, p_obra, p_ent, p_id, p_de, p_para, p_just, auth.uid())
$$;

-- RDO aberto para edição e área em status editável?
create or replace function privado.area_editavel(p_rdo_area uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from rdo_areas ra join rdos r on r.id = ra.rdo_id
                  where ra.id = p_rdo_area and r.status = 'em_preenchimento'
                    and ra.status in ('nao_iniciado','em_preenchimento','devolvido'))
$$;

-- ---------------------------------------------------------------------
-- abrir_rdo: idempotente; cria o RDO do dia e uma linha por área ativa
-- ---------------------------------------------------------------------
create or replace function public.abrir_rdo(p_obra uuid, p_data date) returns uuid
language plpgsql security definer set search_path = public as $$
declare o obras; v_id uuid; v_num int;
begin
  select * into o from obras where id = p_obra and excluido_em is null;
  if not found then raise exception 'Obra não encontrada' using errcode = 'P0002'; end if;
  if not (privado.pode('rdo.abrir', p_obra) or privado.pode('registro.preencher', p_obra)) then
    raise exception 'Sem permissão para abrir RDO nesta obra' using errcode = '42501';
  end if;
  if o.status <> 'ativa' then raise exception 'Obra arquivada não recebe RDO' using errcode = '22023'; end if;
  if p_data > privado.hoje() then raise exception 'Não é possível abrir RDO de data futura' using errcode = '22023'; end if;

  select id into v_id from rdos where obra_id = p_obra and data = p_data;
  if v_id is not null then return v_id; end if;

  perform pg_advisory_xact_lock(hashtext('rdo:' || p_obra::text));
  select id into v_id from rdos where obra_id = p_obra and data = p_data;
  if v_id is not null then return v_id; end if;

  select coalesce(max(numero), 0) + 1 into v_num from rdos where obra_id = p_obra;
  insert into rdos (organizacao_id, obra_id, data, numero) values (o.organizacao_id, p_obra, p_data, v_num) returning id into v_id;
  insert into rdo_areas (organizacao_id, rdo_id, obra_id, area_id)
  select o.organizacao_id, v_id, p_obra, a.id from areas a
   where a.organizacao_id = o.organizacao_id and a.ativa and a.excluido_em is null;
  perform privado.transicao(o.organizacao_id, p_obra, 'rdo', v_id, null, 'em_preenchimento', null);
  return v_id;
end $$;

-- ---------------------------------------------------------------------
-- salvar_registro: grava rascunho (idempotente por client_op_id)
-- p_revisao_base = revisão que o aparelho editou (0 para registro novo)
-- ---------------------------------------------------------------------
create or replace function public.salvar_registro(
  p_id uuid, p_obra uuid, p_data date, p_area uuid, p_formulario_versao uuid,
  p_dados jsonb, p_revisao_base int, p_client_op uuid, p_criado_no_aparelho_em timestamptz default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_ja jsonb; v_rdo uuid; ra rdo_areas; atual registros; fv formulario_versoes; f formularios; v_res jsonb;
begin
  select resultado into v_ja from sync_operacoes where client_op_id = p_client_op and usuario_id = auth.uid();
  if found then return v_ja; end if;

  if not privado.pode('registro.preencher', p_obra, p_area) then
    raise exception 'Sem permissão para preencher esta área nesta obra' using errcode = '42501';
  end if;
  if jsonb_typeof(p_dados) <> 'object' or pg_column_size(p_dados) > 200000 then
    raise exception 'Dados inválidos ou grandes demais' using errcode = '22023';
  end if;

  select * into fv from formulario_versoes where id = p_formulario_versao;
  select * into f from formularios where id = fv.formulario_id;
  if fv.id is null or f.area_id <> p_area then
    raise exception 'Formulário não pertence a esta área' using errcode = '22023';
  end if;

  v_rdo := public.abrir_rdo(p_obra, p_data);
  select * into ra from rdo_areas where rdo_id = v_rdo and area_id = p_area;
  if not found then raise exception 'Área não habilitada neste RDO' using errcode = '22023'; end if;
  if ra.organizacao_id <> fv.organizacao_id then raise exception 'Formulário de outra organização' using errcode = '42501'; end if;

  select * into atual from registros where id = p_id for update;
  if found then
    if atual.rdo_area_id <> ra.id or atual.excluido_em is not null then
      raise exception 'Registro não pode ser movido nem recuperado' using errcode = '22023';
    end if;
    if atual.revisao <> p_revisao_base then
      v_res := jsonb_build_object('situacao', 'conflito', 'id', p_id, 'revisao', atual.revisao, 'dados', atual.dados);
      return v_res;   -- não registra a operação: o aparelho decide e reenvia
    end if;
  end if;
  if not privado.area_editavel(ra.id) then
    raise exception 'Esta área não aceita alterações no momento (enviada, aprovada ou RDO fechado)' using errcode = '22023';
  end if;

  if atual.id is null then
    insert into registros (id, organizacao_id, obra_id, rdo_id, rdo_area_id, area_id, formulario_versao_id, dados,
                           revisao, autor_id, atualizado_por, criado_no_aparelho_em)
    values (p_id, ra.organizacao_id, p_obra, v_rdo, ra.id, p_area, p_formulario_versao, p_dados, 1, auth.uid(), auth.uid(),
            p_criado_no_aparelho_em);
  else
    update registros set dados = p_dados, formulario_versao_id = p_formulario_versao, revisao = revisao + 1,
                         atualizado_por = auth.uid()
     where id = p_id;
  end if;

  if ra.status in ('nao_iniciado','devolvido') then
    update rdo_areas set status = 'em_preenchimento', sem_ocorrencia = false where id = ra.id;
    perform privado.transicao(ra.organizacao_id, p_obra, 'rdo_area', ra.id, ra.status, 'em_preenchimento', null);
  end if;

  select jsonb_build_object('situacao', 'ok', 'id', id, 'revisao', revisao, 'rdo_id', rdo_id, 'rdo_area_id', rdo_area_id)
    into v_res from registros where id = p_id;
  insert into sync_operacoes (client_op_id, usuario_id, tipo, resultado) values (p_client_op, auth.uid(), 'salvar_registro', v_res);
  return v_res;
end $$;

create or replace function public.excluir_registro(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r registros;
begin
  select * into r from registros where id = p_id and excluido_em is null for update;
  if not found then return; end if;   -- idempotente
  if not privado.pode('registro.preencher', r.obra_id, r.area_id) then raise exception 'Sem permissão' using errcode = '42501'; end if;
  if not privado.area_editavel(r.rdo_area_id) then raise exception 'Esta área não aceita alterações no momento' using errcode = '22023'; end if;
  update registros set excluido_em = now(), atualizado_por = auth.uid() where id = p_id;
end $$;

-- ---------------------------------------------------------------------
-- registrar_anexo: chamado após o upload ao Storage (idempotente)
-- ---------------------------------------------------------------------
create or replace function public.registrar_anexo(
  p_id uuid, p_registro uuid, p_campo text, p_path text, p_mime text, p_bytes int,
  p_sha256 text default null, p_lat numeric default null, p_lng numeric default null, p_capturado_em timestamptz default null)
returns void language plpgsql security definer set search_path = public as $$
declare r registros;
begin
  if exists (select 1 from anexos where id = p_id) then return; end if;
  select * into r from registros where id = p_registro and excluido_em is null;
  if not found then raise exception 'Registro não encontrado' using errcode = 'P0002'; end if;
  if not privado.pode('registro.preencher', r.obra_id, r.area_id) then raise exception 'Sem permissão' using errcode = '42501'; end if;
  if not privado.area_editavel(r.rdo_area_id) then raise exception 'Esta área não aceita alterações no momento' using errcode = '22023'; end if;
  if p_path is null or p_path !~ ('^' || format('org/%s/obra/%s/registro/%s/%s', r.organizacao_id, r.obra_id, r.id, p_id) || '\.(jpg|jpeg|png|webp|pdf)$') then
    raise exception 'Caminho do arquivo não confere com o registro' using errcode = '22023';
  end if;
  if not exists (select 1 from storage.objects where bucket_id = 'evidencias' and name = p_path) then
    raise exception 'Arquivo ainda não foi enviado' using errcode = 'P0002';
  end if;
  insert into anexos (id, organizacao_id, obra_id, registro_id, campo_chave, storage_path, mime, bytes, sha256, latitude, longitude, capturado_em, autor_id)
  values (p_id, r.organizacao_id, r.obra_id, r.id, p_campo, p_path, p_mime, p_bytes, p_sha256, p_lat, p_lng, p_capturado_em, auth.uid());
end $$;

create or replace function public.excluir_anexo(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare a anexos; r registros;
begin
  select * into a from anexos where id = p_id and excluido_em is null;
  if not found then return; end if;
  select * into r from registros where id = a.registro_id;
  if not privado.pode('registro.preencher', r.obra_id, r.area_id) then raise exception 'Sem permissão' using errcode = '42501'; end if;
  if not privado.area_editavel(r.rdo_area_id) then raise exception 'Esta área não aceita alterações no momento' using errcode = '22023'; end if;
  update anexos set excluido_em = now() where id = p_id;   -- arquivo permanece no Storage (histórico)
end $$;

-- ---------------------------------------------------------------------
-- Fluxo da área
-- ---------------------------------------------------------------------
create or replace function public.enviar_area(p_rdo_area uuid) returns void
language plpgsql security definer set search_path = public as $$
declare ra rdo_areas; reg record; erros text[] := '{}'; e text[]; n int := 0; v_anexos jsonb;
begin
  select * into ra from rdo_areas where id = p_rdo_area for update;
  if not found then raise exception 'Área não encontrada' using errcode = 'P0002'; end if;
  if not privado.pode('registro.preencher', ra.obra_id, ra.area_id) then raise exception 'Sem permissão' using errcode = '42501'; end if;
  if not privado.area_editavel(ra.id) or ra.status = 'nao_iniciado' then
    raise exception 'Nada para enviar nesta área' using errcode = '22023';
  end if;
  for reg in select r.*, v.esquema from registros r join formulario_versoes v on v.id = r.formulario_versao_id
              where r.rdo_area_id = ra.id and r.excluido_em is null order by r.criado_em loop
    n := n + 1;
    select coalesce(jsonb_object_agg(campo_chave, qtd), '{}'::jsonb) into v_anexos
      from (select campo_chave, count(*) qtd from anexos where registro_id = reg.id and excluido_em is null group by 1) x;
    e := privado.validar_dados(reg.esquema, reg.dados, ra.obra_id, v_anexos);
    if cardinality(e) > 0 then erros := erros || (format('Registro %s: ', n) || array_to_string(e, ', ')); end if;
  end loop;
  if n = 0 then raise exception 'Inclua ao menos um registro ou declare "sem ocorrência"' using errcode = '22023'; end if;
  if cardinality(erros) > 0 then raise exception '%', array_to_string(erros, ' | ') using errcode = '22023'; end if;
  update rdo_areas set status = 'pendente_validacao', enviado_por = auth.uid(), enviado_em = now(), motivo_devolucao = null where id = ra.id;
  perform privado.transicao(ra.organizacao_id, ra.obra_id, 'rdo_area', ra.id, ra.status, 'pendente_validacao', null);
end $$;

create or replace function public.declarar_sem_ocorrencia(p_rdo_area uuid, p_observacao text default null) returns void
language plpgsql security definer set search_path = public as $$
declare ra rdo_areas;
begin
  select * into ra from rdo_areas where id = p_rdo_area for update;
  if not found then raise exception 'Área não encontrada' using errcode = 'P0002'; end if;
  if not privado.pode('registro.preencher', ra.obra_id, ra.area_id) then raise exception 'Sem permissão' using errcode = '42501'; end if;
  if not privado.area_editavel(ra.id) then raise exception 'Esta área não aceita alterações no momento' using errcode = '22023'; end if;
  if exists (select 1 from registros where rdo_area_id = ra.id and excluido_em is null) then
    raise exception 'Há registros nesta área: exclua-os antes de declarar "sem ocorrência"' using errcode = '22023';
  end if;
  update rdo_areas set status = 'pendente_validacao', sem_ocorrencia = true, observacao = left(p_observacao, 1000),
                       enviado_por = auth.uid(), enviado_em = now(), motivo_devolucao = null where id = ra.id;
  perform privado.transicao(ra.organizacao_id, ra.obra_id, 'rdo_area', ra.id, ra.status, 'pendente_validacao', 'Sem ocorrência declarada');
end $$;

create or replace function public.aprovar_area(p_rdo_area uuid) returns void
language plpgsql security definer set search_path = public as $$
declare ra rdo_areas; r rdos;
begin
  select * into ra from rdo_areas where id = p_rdo_area for update;
  if not found then raise exception 'Área não encontrada' using errcode = 'P0002'; end if;
  if not privado.pode('registro.aprovar', ra.obra_id, ra.area_id) then raise exception 'Sem permissão para aprovar' using errcode = '42501'; end if;
  select * into r from rdos where id = ra.rdo_id;
  if r.status <> 'em_preenchimento' then raise exception 'RDO já consolidado ou fechado' using errcode = '22023'; end if;
  if ra.status <> 'pendente_validacao' then raise exception 'A área não está aguardando validação' using errcode = '22023'; end if;
  update rdo_areas set status = 'aprovado', aprovado_por = auth.uid(), aprovado_em = now() where id = ra.id;
  perform privado.transicao(ra.organizacao_id, ra.obra_id, 'rdo_area', ra.id, ra.status, 'aprovado', null);
end $$;

create or replace function public.devolver_area(p_rdo_area uuid, p_motivo text) returns void
language plpgsql security definer set search_path = public as $$
declare ra rdo_areas; r rdos;
begin
  select * into ra from rdo_areas where id = p_rdo_area for update;
  if not found then raise exception 'Área não encontrada' using errcode = 'P0002'; end if;
  if not privado.pode('registro.devolver', ra.obra_id, ra.area_id) then raise exception 'Sem permissão para devolver' using errcode = '42501'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Informe o motivo da devolução' using errcode = '22023'; end if;
  select * into r from rdos where id = ra.rdo_id;
  if r.status <> 'em_preenchimento' then raise exception 'RDO já consolidado ou fechado: reabra antes' using errcode = '22023'; end if;
  if ra.status not in ('pendente_validacao','aprovado') then raise exception 'A área não foi enviada' using errcode = '22023'; end if;
  update rdo_areas set status = 'devolvido', motivo_devolucao = p_motivo, aprovado_por = null, aprovado_em = null where id = ra.id;
  perform privado.transicao(ra.organizacao_id, ra.obra_id, 'rdo_area', ra.id, ra.status, 'devolvido', p_motivo);
end $$;

-- ---------------------------------------------------------------------
-- Consolidação, fechamento e reabertura do RDO Geral
-- ---------------------------------------------------------------------
create or replace function privado.snapshot_rdo(p_rdo uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'rdo', to_jsonb(r) - 'excluido_em',
    'obra', (select jsonb_build_object('id', o.id, 'codigo', o.codigo, 'nome', o.nome) from obras o where o.id = r.obra_id),
    'areas', (select coalesce(jsonb_agg(jsonb_build_object(
        'rdo_area', to_jsonb(ra), 'area', jsonb_build_object('chave', a.chave, 'nome', a.nome_i18n),
        'registros', (select coalesce(jsonb_agg(jsonb_build_object(
            'id', g.id, 'dados', g.dados, 'revisao', g.revisao, 'autor_id', g.autor_id,
            'formulario_versao_id', g.formulario_versao_id,
            'anexos', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'campo', x.campo_chave, 'path', x.storage_path, 'sha256', x.sha256)), '[]')
                         from anexos x where x.registro_id = g.id and x.excluido_em is null)) order by g.criado_em), '[]')
          from registros g where g.rdo_area_id = ra.id and g.excluido_em is null)
      ) order by a.ordem), '[]')
      from rdo_areas ra join areas a on a.id = ra.area_id where ra.rdo_id = r.id),
    'gerado_em', now())
  from rdos r where r.id = p_rdo
$$;

create or replace function public.consolidar_rdo(p_rdo uuid, p_justificativa text default null) returns int
language plpgsql security definer set search_path = public as $$
declare r rdos; pendentes text[]; v_ver int;
begin
  select * into r from rdos where id = p_rdo for update;
  if not found then raise exception 'RDO não encontrado' using errcode = 'P0002'; end if;
  if not privado.pode('rdo.consolidar', r.obra_id) then raise exception 'Sem permissão para consolidar' using errcode = '42501'; end if;
  if r.status <> 'em_preenchimento' then raise exception 'RDO não está em preenchimento' using errcode = '22023'; end if;
  select array_agg(a.chave order by a.ordem) into pendentes
    from rdo_areas ra join areas a on a.id = ra.area_id where ra.rdo_id = r.id and ra.status <> 'aprovado';
  if pendentes is not null and coalesce(trim(p_justificativa), '') = '' then
    raise exception 'Áreas pendentes (%): informe a justificativa para consolidar parcialmente', array_to_string(pendentes, ', ')
      using errcode = '22023';
  end if;
  v_ver := r.versao_atual + 1;
  update rdos set status = 'consolidado', parcial = pendentes is not null, justificativa = nullif(trim(p_justificativa), ''),
                  versao_atual = v_ver, consolidado_por = auth.uid(), consolidado_em = now() where id = r.id;
  insert into rdo_versoes (organizacao_id, rdo_id, numero, motivo, snapshot, criado_por)
  values (r.organizacao_id, r.id, v_ver, case when pendentes is null then 'Consolidação' else 'Consolidação parcial: ' || p_justificativa end,
          privado.snapshot_rdo(r.id), auth.uid());
  perform privado.transicao(r.organizacao_id, r.obra_id, 'rdo', r.id, r.status, 'consolidado', p_justificativa);
  return v_ver;
end $$;

create or replace function public.fechar_rdo(p_rdo uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r rdos;
begin
  select * into r from rdos where id = p_rdo for update;
  if not found then raise exception 'RDO não encontrado' using errcode = 'P0002'; end if;
  if not privado.pode('rdo.fechar', r.obra_id) then raise exception 'Sem permissão para fechar' using errcode = '42501'; end if;
  if r.status <> 'consolidado' then raise exception 'Consolide o RDO antes de fechar' using errcode = '22023'; end if;
  update rdos set status = 'fechado', fechado_por = auth.uid(), fechado_em = now() where id = r.id;
  perform privado.transicao(r.organizacao_id, r.obra_id, 'rdo', r.id, r.status, 'fechado', null);
end $$;

create or replace function public.reabrir_rdo(p_rdo uuid, p_motivo text) returns void
language plpgsql security definer set search_path = public as $$
declare r rdos;
begin
  select * into r from rdos where id = p_rdo for update;
  if not found then raise exception 'RDO não encontrado' using errcode = 'P0002'; end if;
  if not privado.pode('rdo.reabrir', r.obra_id) then raise exception 'Sem permissão para reabrir' using errcode = '42501'; end if;
  if r.status = 'em_preenchimento' then raise exception 'RDO já está aberto' using errcode = '22023'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Informe o motivo da reabertura' using errcode = '22023'; end if;
  -- A versão consolidada anterior permanece em rdo_versoes; nada é apagado.
  update rdos set status = 'em_preenchimento', fechado_por = null, fechado_em = null where id = r.id;
  perform privado.transicao(r.organizacao_id, r.obra_id, 'rdo', r.id, r.status, 'em_preenchimento', 'Reaberto: ' || p_motivo);
end $$;

-- ---------------------------------------------------------------------
-- RLS: leitura por permissão; escrita apenas pelas RPCs acima
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['rdos','rdo_areas','registros','anexos','transicoes','rdo_versoes','sync_operacoes'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, public', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;
grant select on public.rdos, public.rdo_areas, public.registros, public.anexos, public.transicoes, public.rdo_versoes to authenticated;

drop policy if exists rdo_rdos_sel on public.rdos;
drop policy if exists rdo_ra_sel on public.rdo_areas;
drop policy if exists rdo_reg_sel on public.registros;
drop policy if exists rdo_anx_sel on public.anexos;
drop policy if exists rdo_tr_sel on public.transicoes;
drop policy if exists rdo_rv_sel on public.rdo_versoes;
create policy rdo_rdos_sel on public.rdos for select to authenticated using (privado.pode('obra.ver', obra_id));
create policy rdo_ra_sel on public.rdo_areas for select to authenticated using (privado.pode('obra.ver', obra_id));
create policy rdo_reg_sel on public.registros for select to authenticated using (privado.pode('registro.ver', obra_id, area_id));
create policy rdo_anx_sel on public.anexos for select to authenticated using (exists (
  select 1 from public.registros g where g.id = anexos.registro_id and privado.pode('registro.ver', g.obra_id, g.area_id)));
create policy rdo_tr_sel on public.transicoes for select to authenticated using (privado.pode('obra.ver', obra_id));
create policy rdo_rv_sel on public.rdo_versoes for select to authenticated using (exists (
  select 1 from public.rdos r where r.id = rdo_versoes.rdo_id and privado.pode('obra.ver', r.obra_id)));

do $$
declare f text;
begin
  foreach f in array array[
    'public.abrir_rdo(uuid, date)',
    'public.salvar_registro(uuid, uuid, date, uuid, uuid, jsonb, int, uuid, timestamptz)',
    'public.excluir_registro(uuid)',
    'public.registrar_anexo(uuid, uuid, text, text, text, int, text, numeric, numeric, timestamptz)',
    'public.excluir_anexo(uuid)',
    'public.enviar_area(uuid)', 'public.declarar_sem_ocorrencia(uuid, text)',
    'public.aprovar_area(uuid)', 'public.devolver_area(uuid, text)',
    'public.consolidar_rdo(uuid, text)', 'public.fechar_rdo(uuid)', 'public.reabrir_rdo(uuid, text)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
grant execute on all functions in schema privado to authenticated;

-- >>> 20261221000800_formularios_padrao.sql
-- =====================================================================
-- RDO INTEGRADO — Migration 0800: formulários padrão das seis áreas
-- São DADOS (não código): o administrador edita, cria versões novas ou
-- desativa pelo construtor de formulários.
-- =====================================================================

create or replace function privado.cf(p_chave text, p_tipo text, p_pt text, p_es text, p_en text, p_extra jsonb default '{}'::jsonb)
returns jsonb language sql immutable as $$
  select jsonb_build_object('chave', p_chave, 'tipo', p_tipo,
    'rotulo', jsonb_build_object('pt-BR', p_pt, 'es', p_es, 'en', p_en)) || p_extra
$$;

create or replace function privado.secao(p_chave text, p_pt text, p_es text, p_en text, variadic p_campos jsonb[])
returns jsonb language sql immutable as $$
  select jsonb_build_object('chave', p_chave, 'titulo', jsonb_build_object('pt-BR', p_pt, 'es', p_es, 'en', p_en),
                            'campos', to_jsonb(p_campos))
$$;

create or replace function privado.esquemas_padrao() returns table (area_chave text, chave text, nome jsonb, esquema jsonb)
language sql immutable as $$
  select 'engenharia', 'producao_diaria', '{"pt-BR":"Produção diária","es":"Producción diaria","en":"Daily production"}'::jsonb,
    jsonb_build_object('secoes', jsonb_build_array(
      privado.secao('frente', 'Frente de serviço', 'Frente de trabajo', 'Work front',
        privado.cf('atividade', 'selecao', 'Atividade', 'Actividad', 'Activity', '{"obrigatorio":true,"opcoes":["Supressão vegetal","Abertura de acesso","Topografia","Escavação","Fundação","Concretagem","Montagem de torres","Lançamento de cabos","Comissionamento"]}'),
        privado.cf('torre', 'estrutura', 'Torre / estrutura', 'Torre / estructura', 'Tower / structure'),
        privado.cf('quantidade_planejada', 'numero', 'Quantidade planejada', 'Cantidad planificada', 'Planned quantity', '{"min":0}'),
        privado.cf('quantidade_executada', 'numero', 'Quantidade executada', 'Cantidad ejecutada', 'Executed quantity', '{"obrigatorio":true,"min":0,"indicador":"qtd_executada"}'),
        privado.cf('unidade', 'selecao', 'Unidade', 'Unidad', 'Unit', '{"obrigatorio":true,"opcoes":["un","m","m²","m³","km","t","torre"]}')),
      privado.secao('recursos', 'Recursos', 'Recursos', 'Resources',
        privado.cf('efetivo', 'numero', 'Efetivo (pessoas)', 'Personal (personas)', 'Workforce (people)', '{"obrigatorio":true,"min":0,"indicador":"efetivo"}'),
        privado.cf('equipamentos', 'texto_longo', 'Equipamentos', 'Equipos', 'Equipment'),
        privado.cf('horas_trabalhadas', 'numero', 'Horas trabalhadas', 'Horas trabajadas', 'Hours worked', '{"min":0,"max":24}')),
      privado.secao('ocorrencias', 'Paralisações', 'Paralizaciones', 'Stoppages',
        privado.cf('houve_paralisacao', 'sim_nao', 'Houve paralisação?', '¿Hubo paralización?', 'Was there a stoppage?', '{"obrigatorio":true}'),
        privado.cf('motivo_paralisacao', 'texto_longo', 'Motivo da paralisação', 'Motivo de la paralización', 'Stoppage reason', '{"obrigatorio":true,"visivel_se":{"campo":"houve_paralisacao","igual":true}}'),
        privado.cf('horas_paralisadas', 'numero', 'Horas paralisadas', 'Horas paralizadas', 'Hours stopped', '{"min":0,"max":24,"visivel_se":{"campo":"houve_paralisacao","igual":true}}'),
        privado.cf('fotos', 'fotos', 'Fotografias', 'Fotografías', 'Photos', '{"obrigatorio":true,"min":1,"max":10}'),
        privado.cf('observacoes', 'observacoes', 'Observações', 'Observaciones', 'Notes'))))
  union all
  select 'sso', 'registro_sso', '{"pt-BR":"Registro diário de SSO","es":"Registro diario de SSO","en":"Daily OHS record"}'::jsonb,
    jsonb_build_object('secoes', jsonb_build_array(
      privado.secao('dds', 'DDS', 'Charla de seguridad', 'Toolbox talk',
        privado.cf('dds_realizado', 'sim_nao', 'DDS realizado?', '¿Charla realizada?', 'Toolbox talk held?', '{"obrigatorio":true}'),
        privado.cf('dds_tema', 'texto', 'Tema do DDS', 'Tema', 'Topic', '{"obrigatorio":true,"visivel_se":{"campo":"dds_realizado","igual":true}}'),
        privado.cf('dds_participantes', 'numero', 'Participantes', 'Participantes', 'Attendees', '{"min":0,"visivel_se":{"campo":"dds_realizado","igual":true}}')),
      privado.secao('inspecoes', 'Inspeções e desvios', 'Inspecciones y desvíos', 'Inspections and deviations',
        privado.cf('inspecoes_realizadas', 'numero', 'Inspeções realizadas', 'Inspecciones realizadas', 'Inspections done', '{"min":0}'),
        privado.cf('desvios', 'texto_longo', 'Desvios e condições inseguras', 'Desvíos y condiciones inseguras', 'Deviations and unsafe conditions'),
        privado.cf('houve_incidente', 'sim_nao', 'Houve incidente?', '¿Hubo incidente?', 'Was there an incident?', '{"obrigatorio":true}'),
        privado.cf('descricao_incidente', 'texto_longo', 'Descrição do incidente', 'Descripción del incidente', 'Incident description', '{"obrigatorio":true,"visivel_se":{"campo":"houve_incidente","igual":true}}'),
        privado.cf('acoes', 'texto_longo', 'Ações preventivas e corretivas', 'Acciones preventivas y correctivas', 'Preventive and corrective actions'),
        privado.cf('efetivo_envolvido', 'numero', 'Efetivo envolvido', 'Personal involucrado', 'Workforce involved', '{"min":0}'),
        privado.cf('fotos', 'fotos', 'Evidências', 'Evidencias', 'Evidence', '{"max":10}'))))
  union all
  select 'meio_ambiente', 'registro_ambiental', '{"pt-BR":"Registro ambiental","es":"Registro ambiental","en":"Environmental record"}'::jsonb,
    jsonb_build_object('secoes', jsonb_build_array(
      privado.secao('atividade', 'Atividade', 'Actividad', 'Activity',
        privado.cf('tipo', 'selecao', 'Tipo', 'Tipo', 'Type', '{"obrigatorio":true,"opcoes":["Supressão","Resíduos","Condicionantes","Licenças","Inspeção ambiental","Recuperação de áreas"]}'),
        privado.cf('torre', 'estrutura', 'Torre / estrutura', 'Torre / estructura', 'Tower / structure'),
        privado.cf('descricao', 'texto_longo', 'Descrição', 'Descripción', 'Description', '{"obrigatorio":true}'),
        privado.cf('houve_ocorrencia', 'sim_nao', 'Houve ocorrência ambiental?', '¿Hubo ocurrencia ambiental?', 'Environmental occurrence?', '{"obrigatorio":true}'),
        privado.cf('descricao_ocorrencia', 'texto_longo', 'Descrição da ocorrência', 'Descripción de la ocurrencia', 'Occurrence description', '{"obrigatorio":true,"visivel_se":{"campo":"houve_ocorrencia","igual":true}}'),
        privado.cf('localizacao', 'localizacao', 'Localização', 'Ubicación', 'Location'),
        privado.cf('fotos', 'fotos', 'Fotografias', 'Fotografías', 'Photos', '{"obrigatorio":true,"min":1,"max":10}'))))
  union all
  select 'infraestrutura', 'condicoes_infra', '{"pt-BR":"Condições de infraestrutura","es":"Condiciones de infraestructura","en":"Infrastructure conditions"}'::jsonb,
    jsonb_build_object('secoes', jsonb_build_array(
      privado.secao('local', 'Local', 'Lugar', 'Place',
        privado.cf('local', 'selecao', 'Local', 'Lugar', 'Place', '{"obrigatorio":true,"opcoes":["Canteiro","Alojamento","Cozinha / refeitório","Escritório","Acesso"]}'),
        privado.cf('itens', 'selecao_multipla', 'Itens verificados', 'Ítems verificados', 'Items checked', '{"opcoes":["Energia","Água","Saneamento","Limpeza","Manutenção","Segurança patrimonial"]}'),
        privado.cf('condicao', 'selecao', 'Condição geral', 'Condición general', 'Overall condition', '{"obrigatorio":true,"opcoes":["Boa","Regular","Ruim"]}'),
        privado.cf('manutencoes', 'texto_longo', 'Manutenções e pendências', 'Mantenimientos y pendientes', 'Maintenance and open items'),
        privado.cf('fotos', 'fotos', 'Fotografias', 'Fotografías', 'Photos', '{"max":10}'))))
  union all
  select 'qualidade', 'registro_qualidade', '{"pt-BR":"Registro de qualidade","es":"Registro de calidad","en":"Quality record"}'::jsonb,
    jsonb_build_object('secoes', jsonb_build_array(
      privado.secao('inspecao', 'Inspeção', 'Inspección', 'Inspection',
        privado.cf('tipo', 'selecao', 'Tipo', 'Tipo', 'Type', '{"obrigatorio":true,"opcoes":["Inspeção","Ensaio","Liberação","Não conformidade"]}'),
        privado.cf('torre', 'estrutura', 'Torre / estrutura', 'Torre / estructura', 'Tower / structure'),
        privado.cf('resultado', 'selecao', 'Resultado', 'Resultado', 'Result', '{"obrigatorio":true,"opcoes":["Conforme","Não conforme","Liberado com ressalva"]}'),
        privado.cf('descricao', 'texto_longo', 'Descrição', 'Descripción', 'Description', '{"obrigatorio":true}'),
        privado.cf('acao_corretiva', 'texto_longo', 'Ação corretiva', 'Acción correctiva', 'Corrective action', '{"obrigatorio":true,"visivel_se":{"campo":"resultado","igual":"Não conforme"}}'),
        privado.cf('fotos', 'fotos', 'Evidências', 'Evidencias', 'Evidence', '{"max":10}'),
        privado.cf('documentos', 'documentos', 'Documentos (PDF)', 'Documentos (PDF)', 'Documents (PDF)', '{"max":5}'))))
  union all
  select 'logistica', 'recebimento', '{"pt-BR":"Recebimento e movimentação","es":"Recepción y movimiento","en":"Receiving and handling"}'::jsonb,
    jsonb_build_object('secoes', jsonb_build_array(
      privado.secao('documento', 'Documento', 'Documento', 'Document',
        privado.cf('tipo', 'selecao', 'Tipo', 'Tipo', 'Type', '{"obrigatorio":true,"opcoes":["Recebimento","Expedição","Transferência","Transporte"]}'),
        privado.cf('nf', 'texto', 'Nota fiscal', 'Factura', 'Invoice', '{"obrigatorio":true}'),
        privado.cf('pedido', 'texto', 'Pedido', 'Pedido', 'Purchase order'),
        privado.cf('fornecedor', 'texto', 'Fornecedor', 'Proveedor', 'Supplier')),
      privado.secao('material', 'Material', 'Material', 'Material',
        privado.cf('material', 'texto', 'Material', 'Material', 'Material', '{"obrigatorio":true}'),
        privado.cf('quantidade', 'numero', 'Quantidade', 'Cantidad', 'Quantity', '{"obrigatorio":true,"min":0}'),
        privado.cf('peso_kg', 'numero', 'Peso (kg)', 'Peso (kg)', 'Weight (kg)', '{"min":0}'),
        privado.cf('pendencias', 'texto_longo', 'Pendências', 'Pendientes', 'Open items'),
        privado.cf('fotos', 'fotos', 'Fotografias', 'Fotografías', 'Photos', '{"max":10}'))))
$$;

create or replace function privado.criar_formularios_padrao(p_org uuid) returns void
language plpgsql security definer set search_path = public as $$
declare e record; v_area uuid; v_form uuid; v_ver uuid;
begin
  for e in select * from privado.esquemas_padrao() loop
    select id into v_area from areas where organizacao_id = p_org and chave = e.area_chave;
    if v_area is null or exists (select 1 from formularios where organizacao_id = p_org and chave = e.chave) then continue; end if;
    insert into formularios (organizacao_id, area_id, chave, nome_i18n, rascunho) values (p_org, v_area, e.chave, e.nome, e.esquema)
      returning id into v_form;
    insert into formulario_versoes (organizacao_id, formulario_id, numero, esquema, notas)
      values (p_org, v_form, 1, e.esquema, 'Versão inicial padrão') returning id into v_ver;
    update formularios set versao_publicada_id = v_ver where id = v_form;
  end loop;
end $$;

-- Gatilho com nome posterior a t_preparar (gatilhos disparam em ordem alfabética): áreas já existem
create or replace function privado.t_formularios_padrao() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform privado.criar_formularios_padrao(new.id);
  return new;
end $$;
drop trigger if exists t_z_formularios_padrao on public.organizacoes;
create trigger t_z_formularios_padrao after insert on public.organizacoes for each row execute function privado.t_formularios_padrao();

-- Organizações já existentes recebem os formulários (idempotente)
do $$ declare o record; begin
  for o in select id from public.organizacoes loop perform privado.criar_formularios_padrao(o.id); end loop;
end $$;

-- Os esquemas padrão precisam passar na mesma validação do construtor
do $$ declare e record; erros text[]; begin
  for e in select * from privado.esquemas_padrao() loop
    erros := privado.validar_esquema(e.esquema);
    if cardinality(erros) > 0 then raise exception 'Esquema padrão % inválido: %', e.chave, erros; end if;
  end loop;
end $$;

-- >>> 20261221000900_central_usuarios.sql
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

-- >>> 20261221001000_participantes_rdo.sql
-- =====================================================================
-- RDO INTEGRADO — Migration 1000: nomes dos participantes de um RDO
-- O cadastro de usuários é restrito (RLS). Para o relatório mostrar quem
-- registrou, enviou, aprovou e fechou, esta função devolve SOMENTE nome
-- (sem e-mail) de quem participou do RDO, a quem pode ver a obra.
-- =====================================================================
create or replace function public.participantes_rdo(p_rdo uuid) returns table (id uuid, nome text)
language sql stable security definer set search_path = public as $$
  select u.id, coalesce(nullif(u.nome, ''), split_part(u.email, '@', 1))
    from usuarios u
   where exists (select 1 from rdos r where r.id = p_rdo and privado.pode('obra.ver', r.obra_id))
     and u.id in (
       select ator_id from transicoes t where t.entidade_id = p_rdo
          or t.entidade_id in (select ra.id from rdo_areas ra where ra.rdo_id = p_rdo)
       union select autor_id from registros where rdo_id = p_rdo
       union select atualizado_por from registros where rdo_id = p_rdo)
$$;
revoke execute on function public.participantes_rdo(uuid) from public, anon;
grant execute on function public.participantes_rdo(uuid) to authenticated;

-- >>> 20261224000100_fluxos_aprovacao.sql
-- =====================================================================
-- RDO INTEGRADO — Migration 1100: fluxos de aprovação configuráveis
-- Por área (padrão da organização) e, se preciso, por obra:
--   automatico : o envio da área já a aprova
--   aprovacao  : técnico envia → coordenador aprova (padrão, igual à v0.3)
--   dupla      : técnico envia → revisor revisa → aprovador aprova
--                (quem revisou não aprova a mesma área)
-- prazo_envio: horário limite do envio no dia (alerta no painel).
-- =====================================================================

create table if not exists public.fluxos_area (
  id uuid primary key default gen_random_uuid(),
  organizacao_id uuid not null references public.organizacoes(id),
  area_id uuid not null,
  obra_id uuid,                                   -- nulo = padrão da organização
  modo text not null default 'aprovacao' check (modo in ('automatico','aprovacao','dupla')),
  prazo_envio time,
  exige_observacao_sem_ocorrencia boolean not null default false,
  criado_em timestamptz not null default now(), criado_por uuid,
  atualizado_em timestamptz not null default now(), recebido_em timestamptz not null default now(),
  excluido_em timestamptz,
  unique (id, organizacao_id),
  foreign key (area_id, organizacao_id) references public.areas(id, organizacao_id),
  foreign key (obra_id, organizacao_id) references public.obras(id, organizacao_id)
);
create unique index if not exists fluxos_unicos on public.fluxos_area
  (area_id, coalesce(obra_id, '00000000-0000-0000-0000-000000000000'::uuid)) where excluido_em is null;

drop trigger if exists t_carimbar on public.fluxos_area;
create trigger t_carimbar before insert or update on public.fluxos_area for each row execute function privado.carimbar();
drop trigger if exists t_auditar on public.fluxos_area;
create trigger t_auditar after insert or update or delete on public.fluxos_area for each row execute function privado.auditar();

alter table public.fluxos_area enable row level security;
revoke all on public.fluxos_area from anon, public;
grant select, insert, update on public.fluxos_area to authenticated;
grant all on public.fluxos_area to service_role;
drop policy if exists fluxo_sel on public.fluxos_area;
drop policy if exists fluxo_ins on public.fluxos_area;
drop policy if exists fluxo_upd on public.fluxos_area;
create policy fluxo_sel on public.fluxos_area for select to authenticated using (privado.membro_ativo(organizacao_id));
create policy fluxo_ins on public.fluxos_area for insert to authenticated with check (privado.pode_org('admin.fluxos', organizacao_id));
create policy fluxo_upd on public.fluxos_area for update to authenticated
  using (privado.pode_org('admin.fluxos', organizacao_id)) with check (privado.pode_org('admin.fluxos', organizacao_id));

-- Regra vigente: a da obra vence a da organização; sem regra, "aprovacao".
create or replace function privado.fluxo(p_obra uuid, p_area uuid) returns public.fluxos_area
language sql stable security definer set search_path = public as $$
  select f.* from fluxos_area f
   where f.area_id = p_area and f.excluido_em is null and (f.obra_id = p_obra or f.obra_id is null)
   order by (f.obra_id is null) limit 1
$$;

create or replace function privado.modo_fluxo(p_obra uuid, p_area uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce((privado.fluxo(p_obra, p_area)).modo, 'aprovacao')
$$;

-- ---------------------------------------------------------------------
-- Novo status "revisado" (fluxo duplo)
-- ---------------------------------------------------------------------
alter table public.rdo_areas add column if not exists revisado_por uuid;
alter table public.rdo_areas add column if not exists revisado_em timestamptz;
alter table public.rdo_areas drop constraint if exists rdo_areas_status_check;
alter table public.rdo_areas add constraint rdo_areas_status_check
  check (status in ('nao_iniciado','em_preenchimento','pendente_validacao','revisado','aprovado','devolvido'));

-- Conteúdo da área: registros de formulário ou lançamentos de produção
-- (a tabela de produção nasce na migration 1200; até lá conta só registros).
create or replace function privado.qtd_conteudo_area(p_rdo_area uuid) returns int
language plpgsql stable security definer set search_path = public as $$
declare n int;
begin
  select count(*) into n from registros where rdo_area_id = p_rdo_area and excluido_em is null;
  if to_regclass('public.producao') is not null then
    execute 'select $1 + count(*) from producao where rdo_area_id = $2 and excluido_em is null' into n using n, p_rdo_area;
  end if;
  return n;
end $$;

-- Após envio/declaração: automático aprova na hora.
create or replace function privado.apos_envio(ra public.rdo_areas, p_de text, p_obs text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform privado.transicao(ra.organizacao_id, ra.obra_id, 'rdo_area', ra.id, p_de, 'pendente_validacao', p_obs);
  if privado.modo_fluxo(ra.obra_id, ra.area_id) = 'automatico' then
    update rdo_areas set status = 'aprovado', aprovado_por = auth.uid(), aprovado_em = now() where id = ra.id;
    perform privado.transicao(ra.organizacao_id, ra.obra_id, 'rdo_area', ra.id, 'pendente_validacao', 'aprovado',
                              'Aprovação automática (fluxo da área)');
  end if;
end $$;

create or replace function public.enviar_area(p_rdo_area uuid) returns void
language plpgsql security definer set search_path = public as $$
declare ra rdo_areas; reg record; erros text[] := '{}'; e text[]; n int := 0; v_anexos jsonb;
begin
  select * into ra from rdo_areas where id = p_rdo_area for update;
  if not found then raise exception 'Área não encontrada' using errcode = 'P0002'; end if;
  if not privado.pode('registro.preencher', ra.obra_id, ra.area_id) then raise exception 'Sem permissão' using errcode = '42501'; end if;
  if not privado.area_editavel(ra.id) or ra.status = 'nao_iniciado' then
    raise exception 'Nada para enviar nesta área' using errcode = '22023';
  end if;
  for reg in select r.*, v.esquema from registros r join formulario_versoes v on v.id = r.formulario_versao_id
              where r.rdo_area_id = ra.id and r.excluido_em is null order by r.criado_em loop
    n := n + 1;
    select coalesce(jsonb_object_agg(campo_chave, qtd), '{}'::jsonb) into v_anexos
      from (select campo_chave, count(*) qtd from anexos where registro_id = reg.id and excluido_em is null group by 1) x;
    e := privado.validar_dados(reg.esquema, reg.dados, ra.obra_id, v_anexos);
    if cardinality(e) > 0 then erros := erros || (format('Registro %s: ', n) || array_to_string(e, ', ')); end if;
  end loop;
  if privado.qtd_conteudo_area(ra.id) = 0 then
    raise exception 'Inclua ao menos um registro ou declare "sem ocorrência"' using errcode = '22023';
  end if;
  if cardinality(erros) > 0 then raise exception '%', array_to_string(erros, ' | ') using errcode = '22023'; end if;
  update rdo_areas set status = 'pendente_validacao', enviado_por = auth.uid(), enviado_em = now(), motivo_devolucao = null,
                       revisado_por = null, revisado_em = null where id = ra.id;
  perform privado.apos_envio(ra, ra.status, null);
end $$;

create or replace function public.declarar_sem_ocorrencia(p_rdo_area uuid, p_observacao text default null) returns void
language plpgsql security definer set search_path = public as $$
declare ra rdo_areas;
begin
  select * into ra from rdo_areas where id = p_rdo_area for update;
  if not found then raise exception 'Área não encontrada' using errcode = 'P0002'; end if;
  if not privado.pode('registro.preencher', ra.obra_id, ra.area_id) then raise exception 'Sem permissão' using errcode = '42501'; end if;
  if not privado.area_editavel(ra.id) then raise exception 'Esta área não aceita alterações no momento' using errcode = '22023'; end if;
  if privado.qtd_conteudo_area(ra.id) > 0 then
    raise exception 'Há registros nesta área: exclua-os antes de declarar "sem ocorrência"' using errcode = '22023';
  end if;
  if coalesce((privado.fluxo(ra.obra_id, ra.area_id)).exige_observacao_sem_ocorrencia, false)
     and coalesce(trim(p_observacao), '') = '' then
    raise exception 'Esta área exige observação ao declarar "sem ocorrência"' using errcode = '22023';
  end if;
  update rdo_areas set status = 'pendente_validacao', sem_ocorrencia = true, observacao = left(p_observacao, 1000),
                       enviado_por = auth.uid(), enviado_em = now(), motivo_devolucao = null,
                       revisado_por = null, revisado_em = null where id = ra.id;
  perform privado.apos_envio(ra, ra.status, 'Sem ocorrência declarada');
end $$;

create or replace function public.revisar_area(p_rdo_area uuid) returns void
language plpgsql security definer set search_path = public as $$
declare ra rdo_areas; r rdos;
begin
  select * into ra from rdo_areas where id = p_rdo_area for update;
  if not found then raise exception 'Área não encontrada' using errcode = 'P0002'; end if;
  if not privado.pode('registro.revisar', ra.obra_id, ra.area_id) then raise exception 'Sem permissão para revisar' using errcode = '42501'; end if;
  if privado.modo_fluxo(ra.obra_id, ra.area_id) <> 'dupla' then
    raise exception 'O fluxo desta área não tem etapa de revisão' using errcode = '22023';
  end if;
  select * into r from rdos where id = ra.rdo_id;
  if r.status <> 'em_preenchimento' then raise exception 'RDO já consolidado ou fechado' using errcode = '22023'; end if;
  if ra.status <> 'pendente_validacao' then raise exception 'A área não está aguardando revisão' using errcode = '22023'; end if;
  update rdo_areas set status = 'revisado', revisado_por = auth.uid(), revisado_em = now() where id = ra.id;
  perform privado.transicao(ra.organizacao_id, ra.obra_id, 'rdo_area', ra.id, ra.status, 'revisado', null);
end $$;

create or replace function public.aprovar_area(p_rdo_area uuid) returns void
language plpgsql security definer set search_path = public as $$
declare ra rdo_areas; r rdos; v_modo text;
begin
  select * into ra from rdo_areas where id = p_rdo_area for update;
  if not found then raise exception 'Área não encontrada' using errcode = 'P0002'; end if;
  if not privado.pode('registro.aprovar', ra.obra_id, ra.area_id) then raise exception 'Sem permissão para aprovar' using errcode = '42501'; end if;
  select * into r from rdos where id = ra.rdo_id;
  if r.status <> 'em_preenchimento' then raise exception 'RDO já consolidado ou fechado' using errcode = '22023'; end if;
  v_modo := privado.modo_fluxo(ra.obra_id, ra.area_id);
  if v_modo = 'dupla' then
    if ra.status <> 'revisado' then raise exception 'A área precisa ser revisada antes da aprovação' using errcode = '22023'; end if;
    if ra.revisado_por = auth.uid() and not privado.eh_superadmin() then
      raise exception 'Quem revisou não pode aprovar a mesma área' using errcode = '42501';
    end if;
  elsif ra.status not in ('pendente_validacao','revisado') then
    raise exception 'A área não está aguardando validação' using errcode = '22023';
  end if;
  update rdo_areas set status = 'aprovado', aprovado_por = auth.uid(), aprovado_em = now() where id = ra.id;
  perform privado.transicao(ra.organizacao_id, ra.obra_id, 'rdo_area', ra.id, ra.status, 'aprovado', null);
end $$;

create or replace function public.devolver_area(p_rdo_area uuid, p_motivo text) returns void
language plpgsql security definer set search_path = public as $$
declare ra rdo_areas; r rdos;
begin
  select * into ra from rdo_areas where id = p_rdo_area for update;
  if not found then raise exception 'Área não encontrada' using errcode = 'P0002'; end if;
  if not (privado.pode('registro.devolver', ra.obra_id, ra.area_id)
          or (ra.status = 'pendente_validacao' and privado.pode('registro.revisar', ra.obra_id, ra.area_id))) then
    raise exception 'Sem permissão para devolver' using errcode = '42501';
  end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Informe o motivo da devolução' using errcode = '22023'; end if;
  select * into r from rdos where id = ra.rdo_id;
  if r.status <> 'em_preenchimento' then raise exception 'RDO já consolidado ou fechado: reabra antes' using errcode = '22023'; end if;
  if ra.status not in ('pendente_validacao','revisado','aprovado') then raise exception 'A área não foi enviada' using errcode = '22023'; end if;
  update rdo_areas set status = 'devolvido', motivo_devolucao = p_motivo, aprovado_por = null, aprovado_em = null,
                       revisado_por = null, revisado_em = null where id = ra.id;
  perform privado.transicao(ra.organizacao_id, ra.obra_id, 'rdo_area', ra.id, ra.status, 'devolvido', p_motivo);
end $$;

revoke execute on function public.revisar_area(uuid) from public, anon;
grant execute on function public.revisar_area(uuid) to authenticated;
grant execute on all functions in schema privado to authenticated;

-- >>> 20261224000200_producao.sql
-- =====================================================================
-- RDO INTEGRADO — Migration 1200: atividades, metas e produção diária
-- atividades      : catálogo por área (unidade; "por torre" ou quantidade)
-- metas_producao  : quantidade prevista por obra e atividade (+ período)
-- producao        : lançamentos do dia dentro da área do RDO (via RPC)
-- Regra: atividade "por torre" só pode ser lançada uma vez por torre.
-- =====================================================================

create table if not exists public.atividades (
  id uuid primary key default gen_random_uuid(),
  organizacao_id uuid not null references public.organizacoes(id),
  area_id uuid not null,
  chave text not null check (chave ~ '^[a-z][a-z0-9_]{1,40}$'),
  nome_i18n jsonb not null check (nome_i18n ? 'pt-BR'),
  unidade text not null check (length(trim(unidade)) between 1 and 20),
  por_estrutura boolean not null default false,
  ordem int not null default 0,
  ativa boolean not null default true,
  criado_em timestamptz not null default now(), criado_por uuid,
  atualizado_em timestamptz not null default now(), recebido_em timestamptz not null default now(),
  excluido_em timestamptz,
  unique (id, organizacao_id),
  unique (organizacao_id, chave),
  foreign key (area_id, organizacao_id) references public.areas(id, organizacao_id)
);

create table if not exists public.metas_producao (
  id uuid primary key default gen_random_uuid(),
  organizacao_id uuid not null,
  obra_id uuid not null,
  atividade_id uuid not null,
  quantidade_prevista numeric(14,3) not null check (quantidade_prevista > 0),
  inicio date,
  termino date,
  criado_em timestamptz not null default now(), criado_por uuid,
  atualizado_em timestamptz not null default now(), recebido_em timestamptz not null default now(),
  excluido_em timestamptz,
  foreign key (obra_id, organizacao_id) references public.obras(id, organizacao_id),
  foreign key (atividade_id, organizacao_id) references public.atividades(id, organizacao_id),
  constraint meta_datas check (termino is null or inicio is null or termino >= inicio)
);
create unique index if not exists metas_unicas on public.metas_producao(obra_id, atividade_id) where excluido_em is null;

create table if not exists public.producao (
  id uuid primary key,                       -- gerado no aparelho (idempotência)
  organizacao_id uuid not null,
  obra_id uuid not null,
  rdo_id uuid not null,
  rdo_area_id uuid not null,
  area_id uuid not null,
  atividade_id uuid not null,
  estrutura_id uuid references public.estruturas(id),
  quantidade numeric(14,3) not null check (quantidade > 0 and quantidade < 100000000),
  observacao text check (observacao is null or length(observacao) <= 500),
  autor_id uuid,
  atualizado_por uuid,
  criado_em timestamptz not null default now(), criado_por uuid,
  atualizado_em timestamptz not null default now(), recebido_em timestamptz not null default now(),
  excluido_em timestamptz,
  foreign key (rdo_area_id, organizacao_id) references public.rdo_areas(id, organizacao_id),
  foreign key (atividade_id, organizacao_id) references public.atividades(id, organizacao_id)
);
create index if not exists producao_area on public.producao(rdo_area_id) where excluido_em is null;
create index if not exists producao_obra on public.producao(obra_id, atividade_id) where excluido_em is null;
create unique index if not exists producao_torre_unica on public.producao(atividade_id, estrutura_id)
  where excluido_em is null and estrutura_id is not null;

do $$
declare t text;
begin
  foreach t in array array['atividades','metas_producao','producao'] loop
    execute format('drop trigger if exists t_carimbar on public.%I', t);
    execute format('create trigger t_carimbar before insert or update on public.%I for each row execute function privado.carimbar()', t);
    execute format('drop trigger if exists t_auditar on public.%I', t);
    execute format('create trigger t_auditar after insert or update or delete on public.%I for each row execute function privado.auditar()', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, public', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;
grant select, insert, update on public.atividades, public.metas_producao to authenticated;
grant select on public.producao to authenticated;

drop policy if exists ativ_sel on public.atividades;
drop policy if exists ativ_ins on public.atividades;
drop policy if exists ativ_upd on public.atividades;
create policy ativ_sel on public.atividades for select to authenticated using (privado.membro_ativo(organizacao_id));
create policy ativ_ins on public.atividades for insert to authenticated with check (privado.pode_org('admin.atividades', organizacao_id));
create policy ativ_upd on public.atividades for update to authenticated
  using (privado.pode_org('admin.atividades', organizacao_id)) with check (privado.pode_org('admin.atividades', organizacao_id));

drop policy if exists meta_sel on public.metas_producao;
drop policy if exists meta_ins on public.metas_producao;
drop policy if exists meta_upd on public.metas_producao;
create policy meta_sel on public.metas_producao for select to authenticated using (privado.ver_obra(obra_id, organizacao_id));
create policy meta_ins on public.metas_producao for insert to authenticated with check (privado.pode_org('admin.atividades', organizacao_id));
create policy meta_upd on public.metas_producao for update to authenticated
  using (privado.pode_org('admin.atividades', organizacao_id)) with check (privado.pode_org('admin.atividades', organizacao_id));

drop policy if exists prod_sel on public.producao;
create policy prod_sel on public.producao for select to authenticated using (privado.pode('registro.ver', obra_id, area_id));

-- ---------------------------------------------------------------------
-- salvar_producao: idempotente por client_op_id; só em área editável
-- ---------------------------------------------------------------------
create or replace function public.salvar_producao(
  p_id uuid, p_obra uuid, p_data date, p_atividade uuid, p_estrutura uuid,
  p_quantidade numeric, p_observacao text, p_client_op uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_ja jsonb; v_at atividades; o obras; v_rdo uuid; ra rdo_areas; atual producao; v_qtd numeric; v_dup record; v_res jsonb;
begin
  select resultado into v_ja from sync_operacoes where client_op_id = p_client_op and usuario_id = auth.uid();
  if found then return v_ja; end if;

  select * into o from obras where id = p_obra and excluido_em is null;
  select * into v_at from atividades where id = p_atividade and excluido_em is null;
  if o.id is null or v_at.id is null or v_at.organizacao_id <> o.organizacao_id then
    raise exception 'Atividade ou obra inválida' using errcode = '22023';
  end if;
  if not privado.pode('registro.preencher', p_obra, v_at.area_id) then
    raise exception 'Sem permissão para lançar produção nesta área' using errcode = '42501';
  end if;
  v_qtd := p_quantidade;
  if v_at.por_estrutura then
    if p_estrutura is null then raise exception 'Informe a torre desta atividade' using errcode = '22023'; end if;
    v_qtd := coalesce(v_qtd, 1);
  end if;
  if p_estrutura is not null and not exists (select 1 from estruturas where id = p_estrutura and obra_id = p_obra and excluido_em is null) then
    raise exception 'Torre não pertence a esta obra' using errcode = '22023';
  end if;
  if v_qtd is null or v_qtd <= 0 then raise exception 'Informe uma quantidade maior que zero' using errcode = '22023'; end if;

  v_rdo := public.abrir_rdo(p_obra, p_data);
  select * into ra from rdo_areas where rdo_id = v_rdo and area_id = v_at.area_id;
  if not found then raise exception 'Área da atividade não está habilitada neste RDO' using errcode = '22023'; end if;

  select * into atual from producao where id = p_id for update;
  if found and (atual.rdo_area_id <> ra.id or atual.excluido_em is not null) then
    raise exception 'Lançamento não pode ser movido nem recuperado' using errcode = '22023';
  end if;
  if not privado.area_editavel(ra.id) then
    raise exception 'Esta área não aceita alterações no momento (enviada, aprovada ou RDO fechado)' using errcode = '22023';
  end if;
  if v_at.por_estrutura then
    select p.id, r.data, e.numero into v_dup from producao p join rdos r on r.id = p.rdo_id join estruturas e on e.id = p.estrutura_id
     where p.atividade_id = v_at.id and p.estrutura_id = p_estrutura and p.excluido_em is null and p.id <> p_id;
    if found then
      raise exception 'A torre % já tem esta atividade lançada em %', v_dup.numero, to_char(v_dup.data, 'DD/MM/YYYY')
        using errcode = '23505';
    end if;
  end if;

  if atual.id is null then
    insert into producao (id, organizacao_id, obra_id, rdo_id, rdo_area_id, area_id, atividade_id, estrutura_id, quantidade, observacao, autor_id, atualizado_por)
    values (p_id, o.organizacao_id, p_obra, v_rdo, ra.id, v_at.area_id, v_at.id, p_estrutura, v_qtd, nullif(left(trim(p_observacao), 500), ''), auth.uid(), auth.uid());
  else
    update producao set atividade_id = v_at.id, estrutura_id = p_estrutura, quantidade = v_qtd,
                        observacao = nullif(left(trim(p_observacao), 500), ''), atualizado_por = auth.uid()
     where id = p_id;
  end if;

  if ra.status in ('nao_iniciado','devolvido') then
    update rdo_areas set status = 'em_preenchimento', sem_ocorrencia = false where id = ra.id;
    perform privado.transicao(ra.organizacao_id, p_obra, 'rdo_area', ra.id, ra.status, 'em_preenchimento', null);
  end if;

  v_res := jsonb_build_object('situacao', 'ok', 'id', p_id, 'rdo_id', v_rdo, 'rdo_area_id', ra.id);
  insert into sync_operacoes (client_op_id, usuario_id, tipo, resultado) values (p_client_op, auth.uid(), 'salvar_producao', v_res);
  return v_res;
end $$;

create or replace function public.excluir_producao(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare p producao;
begin
  select * into p from producao where id = p_id and excluido_em is null for update;
  if not found then return; end if;   -- idempotente
  if not privado.pode('registro.preencher', p.obra_id, p.area_id) then raise exception 'Sem permissão' using errcode = '42501'; end if;
  if not privado.area_editavel(p.rdo_area_id) then raise exception 'Esta área não aceita alterações no momento' using errcode = '22023'; end if;
  update producao set excluido_em = now(), atualizado_por = auth.uid() where id = p_id;
end $$;

-- ---------------------------------------------------------------------
-- indicadores_producao: previsto x realizado por atividade + série diária
-- previsto: meta da obra; sem meta e "por torre", o nº de torres da obra.
-- previsto_ate_data: linear entre início e término da meta.
-- aprovado: só lançamentos de áreas aprovadas ou RDO consolidado/fechado.
-- ---------------------------------------------------------------------
create or replace function public.indicadores_producao(p_obra uuid, p_inicio date, p_fim date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare o obras; v_torres int; v_res jsonb;
begin
  select * into o from obras where id = p_obra and excluido_em is null;
  if not found then raise exception 'Obra não encontrada' using errcode = 'P0002'; end if;
  if not privado.ver_obra(p_obra, o.organizacao_id) then raise exception 'Sem permissão' using errcode = '42501'; end if;
  if p_inicio is null or p_fim is null or p_fim < p_inicio or p_fim - p_inicio > 400 then
    raise exception 'Período inválido (máximo de 400 dias)' using errcode = '22023';
  end if;
  select count(*) into v_torres from estruturas where obra_id = p_obra and excluido_em is null;

  with lanc as (
    select p.atividade_id, r.data, p.quantidade,
           (ra.status = 'aprovado' or r.status in ('consolidado','fechado')) as aprovado
      from producao p join rdos r on r.id = p.rdo_id join rdo_areas ra on ra.id = p.rdo_area_id
     where p.obra_id = p_obra and p.excluido_em is null and r.data <= p_fim
  ), ativ as (
    select a.*, m.quantidade_prevista, m.inicio, m.termino
      from atividades a left join metas_producao m on m.atividade_id = a.id and m.obra_id = p_obra and m.excluido_em is null
     where a.organizacao_id = o.organizacao_id and a.excluido_em is null
       and (a.ativa or exists (select 1 from lanc l where l.atividade_id = a.id))
  )
  select jsonb_build_object(
    'torres', v_torres,
    'atividades', coalesce((select jsonb_agg(jsonb_build_object(
        'id', a.id, 'chave', a.chave, 'nome_i18n', a.nome_i18n, 'unidade', a.unidade, 'area_id', a.area_id,
        'por_estrutura', a.por_estrutura, 'inicio', a.inicio, 'termino', a.termino,
        'previsto', coalesce(a.quantidade_prevista, case when a.por_estrutura and v_torres > 0 then v_torres end),
        'previsto_ate_data', case when a.quantidade_prevista is not null and a.inicio is not null and a.termino is not null then
            round(a.quantidade_prevista * least(1, greatest(0, (p_fim - a.inicio + 1)::numeric / (a.termino - a.inicio + 1))), 3) end,
        'realizado_total', coalesce((select sum(quantidade) from lanc l where l.atividade_id = a.id), 0),
        'realizado_periodo', coalesce((select sum(quantidade) from lanc l where l.atividade_id = a.id and l.data >= p_inicio), 0),
        'aprovado_total', coalesce((select sum(quantidade) from lanc l where l.atividade_id = a.id and l.aprovado), 0)
      ) order by a.ordem, a.chave) from ativ a), '[]'::jsonb),
    'serie', coalesce((select jsonb_agg(jsonb_build_object('data', d, 'atividade_id', atividade_id, 'quantidade', q) order by d)
        from (select l.data d, l.atividade_id, sum(l.quantidade) q from lanc l where l.data >= p_inicio group by 1, 2) s), '[]'::jsonb)
  ) into v_res;
  return v_res;
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.salvar_producao(uuid, uuid, date, uuid, uuid, numeric, text, uuid)',
    'public.excluir_producao(uuid)',
    'public.indicadores_producao(uuid, date, date)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Catálogo inicial de atividades de LT (Engenharia), editável pelo admin.
-- Criado para organizações novas e para as já existentes.
-- ---------------------------------------------------------------------
create or replace function privado.atividades_padrao(p_org uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_area uuid;
begin
  select id into v_area from areas where organizacao_id = p_org and chave = 'engenharia' and excluido_em is null;
  if v_area is null then return; end if;
  insert into atividades (organizacao_id, area_id, chave, nome_i18n, unidade, por_estrutura, ordem) values
    (p_org, v_area, 'supressao_vegetal', '{"pt-BR":"Supressão de vegetação","es":"Supresión de vegetación","en":"Vegetation clearing"}', 'ha', false, 1),
    (p_org, v_area, 'abertura_acessos', '{"pt-BR":"Abertura de acessos","es":"Apertura de accesos","en":"Access roads"}', 'km', false, 2),
    (p_org, v_area, 'escavacao_fundacao', '{"pt-BR":"Escavação de fundações","es":"Excavación de fundaciones","en":"Foundation excavation"}', 'torre', true, 3),
    (p_org, v_area, 'concretagem_fundacao', '{"pt-BR":"Concretagem de fundações","es":"Hormigonado de fundaciones","en":"Foundation concreting"}', 'torre', true, 4),
    (p_org, v_area, 'aterramento', '{"pt-BR":"Instalação de aterramento","es":"Instalación de puesta a tierra","en":"Grounding installation"}', 'torre', true, 5),
    (p_org, v_area, 'montagem_estrutura', '{"pt-BR":"Montagem de estruturas","es":"Montaje de estructuras","en":"Tower erection"}', 'torre', true, 6),
    (p_org, v_area, 'lancamento_cabos', '{"pt-BR":"Lançamento de cabos","es":"Tendido de cables","en":"Conductor stringing"}', 'km', false, 7),
    (p_org, v_area, 'grampeacao', '{"pt-BR":"Grampeação","es":"Engrapado","en":"Clipping-in"}', 'torre', true, 8)
  on conflict (organizacao_id, chave) do nothing;
end $$;

create or replace function privado.t_atividades_padrao() returns trigger
language plpgsql security definer set search_path = public as $$
begin perform privado.atividades_padrao(new.id); return new; end $$;
-- "t_zz": roda depois do gatilho que cria as áreas da organização
drop trigger if exists t_zz_atividades_padrao on public.organizacoes;
create trigger t_zz_atividades_padrao after insert on public.organizacoes for each row execute function privado.t_atividades_padrao();

do $$
declare o record;
begin
  for o in select id from organizacoes where excluido_em is null loop
    perform privado.atividades_padrao(o.id);
  end loop;
end $$;

grant execute on all functions in schema privado to authenticated;

-- >>> 20261224000300_ocorrencias.sql
-- =====================================================================
-- RDO INTEGRADO — Migration 1300: Ocorrências e Pendências
-- Ciclo: aberta → em_andamento → concluida  (cancelada por aprovador)
-- Conclusão exige retorno, data real e ao menos uma foto de conclusão.
-- Toda mudança gera evento imutável. Escrita só por RPC (offline,
-- idempotente por client_op_id, com conferência de revisão).
-- Fotos: org/<org>/obra/<obra>/ocorrencia/<id>/<anexo>.<ext>
-- =====================================================================

create table if not exists public.ocorrencias (
  id uuid primary key,                          -- gerado no aparelho
  organizacao_id uuid not null,
  obra_id uuid not null,
  area_id uuid not null,
  rdo_id uuid,
  estrutura_id uuid references public.estruturas(id),
  tipo text not null check (tipo in ('ocorrencia','pendencia')),
  categoria text not null check (categoria in ('seguranca','meio_ambiente','qualidade','material','equipamento','clima','interferencia','projeto','outra')),
  gravidade text not null check (gravidade in ('baixa','media','alta','critica')),
  titulo text not null check (length(trim(titulo)) between 3 and 160),
  descricao text check (descricao is null or length(descricao) <= 4000),
  data_ocorrencia date not null,
  responsavel_id uuid references public.usuarios(id),
  responsavel_nome text check (responsavel_nome is null or length(responsavel_nome) <= 120),
  prazo date,
  status text not null default 'aberta' check (status in ('aberta','em_andamento','concluida','cancelada')),
  retorno text check (retorno is null or length(retorno) <= 4000),
  concluida_em date,
  motivo_cancelamento text check (motivo_cancelamento is null or length(motivo_cancelamento) <= 1000),
  revisao int not null default 1,
  autor_id uuid,
  atualizado_por uuid,
  criado_em timestamptz not null default now(), criado_por uuid,
  atualizado_em timestamptz not null default now(), recebido_em timestamptz not null default now(),
  excluido_em timestamptz,
  unique (id, organizacao_id),
  foreign key (obra_id, organizacao_id) references public.obras(id, organizacao_id),
  foreign key (area_id, organizacao_id) references public.areas(id, organizacao_id),
  foreign key (rdo_id, organizacao_id) references public.rdos(id, organizacao_id),
  constraint ocorrencia_prazo check (prazo is null or prazo >= data_ocorrencia),
  constraint ocorrencia_conclusao check (status <> 'concluida' or (concluida_em is not null and coalesce(trim(retorno), '') <> ''))
);
create index if not exists ocorrencias_obra on public.ocorrencias(obra_id, status) where excluido_em is null;
create index if not exists ocorrencias_resp on public.ocorrencias(responsavel_id) where excluido_em is null and status in ('aberta','em_andamento');
create index if not exists ocorrencias_recebido on public.ocorrencias(organizacao_id, recebido_em);

create table if not exists public.ocorrencia_anexos (
  id uuid primary key,                          -- gerado no aparelho
  organizacao_id uuid not null,
  obra_id uuid not null,
  ocorrencia_id uuid not null,
  fase text not null check (fase in ('registro','tratativa','conclusao')),
  storage_path text not null unique,
  mime text not null check (mime in ('image/jpeg','image/png','image/webp','application/pdf')),
  bytes int not null check (bytes > 0 and bytes <= 15728640),
  sha256 text check (sha256 is null or sha256 ~ '^[0-9a-f]{64}$'),
  latitude numeric(9,6), longitude numeric(9,6),
  capturado_em timestamptz,
  autor_id uuid,
  criado_em timestamptz not null default now(), criado_por uuid,
  atualizado_em timestamptz not null default now(), recebido_em timestamptz not null default now(),
  excluido_em timestamptz,
  foreign key (ocorrencia_id, organizacao_id) references public.ocorrencias(id, organizacao_id)
);
create index if not exists ocorrencia_anexos_oc on public.ocorrencia_anexos(ocorrencia_id) where excluido_em is null;

create table if not exists public.ocorrencia_eventos (
  id bigint generated always as identity primary key,
  organizacao_id uuid not null,
  ocorrencia_id uuid not null,
  tipo text not null check (tipo in ('criada','alterada','status','comentario','anexo')),
  de text, para text,
  texto text check (texto is null or length(texto) <= 4000),
  ator_id uuid,
  em timestamptz not null default now()
);
create index if not exists ocorrencia_eventos_oc on public.ocorrencia_eventos(ocorrencia_id, em);
drop trigger if exists t_imutavel on public.ocorrencia_eventos;
create trigger t_imutavel before update or delete on public.ocorrencia_eventos for each row execute function privado.imutavel();

do $$
declare t text;
begin
  foreach t in array array['ocorrencias','ocorrencia_anexos'] loop
    execute format('drop trigger if exists t_carimbar on public.%I', t);
    execute format('create trigger t_carimbar before insert or update on public.%I for each row execute function privado.carimbar()', t);
    execute format('drop trigger if exists t_auditar on public.%I', t);
    execute format('create trigger t_auditar after insert or update on public.%I for each row execute function privado.auditar()', t);
  end loop;
  foreach t in array array['ocorrencias','ocorrencia_anexos','ocorrencia_eventos'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, public', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;
grant select on public.ocorrencias, public.ocorrencia_anexos, public.ocorrencia_eventos to authenticated;

-- Quem vê: quem vê registros da área na obra, ou o responsável designado.
create or replace function privado.ver_ocorrencia(p_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from ocorrencias o where o.id = p_id and o.excluido_em is null
                   and (privado.pode('registro.ver', o.obra_id, o.area_id)
                        or (o.responsavel_id = auth.uid() and privado.membro_ativo(o.organizacao_id))))
$$;

drop policy if exists oc_sel on public.ocorrencias;
drop policy if exists oca_sel on public.ocorrencia_anexos;
drop policy if exists oce_sel on public.ocorrencia_eventos;
create policy oc_sel on public.ocorrencias for select to authenticated using (
  excluido_em is null and (privado.pode('registro.ver', obra_id, area_id)
    or (responsavel_id = auth.uid() and privado.membro_ativo(organizacao_id))));
create policy oca_sel on public.ocorrencia_anexos for select to authenticated using (privado.ver_ocorrencia(ocorrencia_id));
create policy oce_sel on public.ocorrencia_eventos for select to authenticated using (privado.ver_ocorrencia(ocorrencia_id));

-- Pessoas que podem ser designadas responsáveis numa obra (só id e nome).
create or replace function public.pessoas_da_obra(p_obra uuid) returns table (id uuid, nome text)
language sql stable security definer set search_path = public as $$
  select distinct u.id, coalesce(nullif(u.nome, ''), split_part(u.email, '@', 1))
    from obras ob
    join membros_organizacao m on m.organizacao_id = ob.organizacao_id and m.status = 'ativo' and m.excluido_em is null
    join usuarios u on u.id = m.usuario_id and u.status_global = 'ativo'
    join vinculos_obra v on v.membro_id = m.id and v.ativo and v.excluido_em is null and (v.obra_id is null or v.obra_id = ob.id)
   where ob.id = p_obra and privado.pode('obra.ver', p_obra)
   order by 2
$$;

-- ---------------------------------------------------------------------
-- salvar_ocorrencia
-- p_dados: tipo, categoria, gravidade, titulo, descricao, data_ocorrencia,
--          estrutura_id, responsavel_id, responsavel_nome, prazo, status,
--          retorno, concluida_em, motivo_cancelamento
-- p_anexos: fotos já enviadas ao Storage [{id,path,mime,bytes,sha256,fase,
--          latitude,longitude,capturado_em}] — gravadas na mesma transação,
--          antes da conferência de conclusão.
-- ---------------------------------------------------------------------
create or replace function public.salvar_ocorrencia(
  p_id uuid, p_obra uuid, p_area uuid, p_dados jsonb, p_revisao_base int, p_client_op uuid, p_anexos jsonb default '[]'::jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_ja jsonb; o obras; atual ocorrencias; novo ocorrencias; a jsonb; v_res jsonb;
  eh_autor boolean; eh_resp boolean; p_pre boolean; p_rev boolean; p_apr boolean;
  mudou_conteudo boolean; mudou_designacao boolean; alterados text[] := '{}'; k text; v_ext text;
begin
  select resultado into v_ja from sync_operacoes where client_op_id = p_client_op and usuario_id = auth.uid();
  if found then return v_ja; end if;
  if p_dados is null or jsonb_typeof(p_dados) <> 'object' then raise exception 'Dados inválidos' using errcode = '22023'; end if;
  if p_anexos is null or jsonb_typeof(p_anexos) <> 'array' or jsonb_array_length(p_anexos) > 30 then
    raise exception 'Lista de fotos inválida' using errcode = '22023';
  end if;

  select * into o from obras where id = p_obra and excluido_em is null;
  if not found then raise exception 'Obra não encontrada' using errcode = 'P0002'; end if;
  if not exists (select 1 from areas where id = p_area and organizacao_id = o.organizacao_id and excluido_em is null) then
    raise exception 'Área inválida' using errcode = '22023';
  end if;
  p_pre := privado.pode('registro.preencher', p_obra, p_area);
  p_rev := privado.pode('registro.revisar', p_obra, p_area);
  p_apr := privado.pode('registro.aprovar', p_obra, p_area);

  select * into atual from ocorrencias where id = p_id for update;
  if found then
    if atual.obra_id <> p_obra or atual.excluido_em is not null then
      raise exception 'Ocorrência não pode ser movida de obra' using errcode = '22023';
    end if;
    if atual.revisao <> p_revisao_base then
      return jsonb_build_object('situacao', 'conflito', 'id', p_id, 'revisao', atual.revisao, 'dados', to_jsonb(atual));
    end if;
  end if;

  -- Monta o novo estado a partir do atual (ou dos padrões) + p_dados
  if atual.id is null then
    novo := row(p_id, o.organizacao_id, p_obra, p_area, null, null, 'ocorrencia', 'outra', 'media', '', null,
                privado.hoje(), null, null, null, 'aberta', null, null, null, 0, auth.uid(), null,
                now(), auth.uid(), now(), now(), null)::ocorrencias;
  else
    novo := atual;
  end if;
  novo.area_id := p_area;
  if p_dados ? 'tipo' then novo.tipo := p_dados->>'tipo'; end if;
  if p_dados ? 'categoria' then novo.categoria := p_dados->>'categoria'; end if;
  if p_dados ? 'gravidade' then novo.gravidade := p_dados->>'gravidade'; end if;
  if p_dados ? 'titulo' then novo.titulo := trim(p_dados->>'titulo'); end if;
  if p_dados ? 'descricao' then novo.descricao := nullif(trim(p_dados->>'descricao'), ''); end if;
  if p_dados ? 'data_ocorrencia' then novo.data_ocorrencia := (p_dados->>'data_ocorrencia')::date; end if;
  if p_dados ? 'estrutura_id' then novo.estrutura_id := nullif(p_dados->>'estrutura_id', '')::uuid; end if;
  if p_dados ? 'responsavel_id' then novo.responsavel_id := nullif(p_dados->>'responsavel_id', '')::uuid; end if;
  if p_dados ? 'responsavel_nome' then novo.responsavel_nome := nullif(trim(p_dados->>'responsavel_nome'), ''); end if;
  if p_dados ? 'prazo' then novo.prazo := nullif(p_dados->>'prazo', '')::date; end if;
  if p_dados ? 'status' then novo.status := p_dados->>'status'; end if;
  if p_dados ? 'retorno' then novo.retorno := nullif(trim(p_dados->>'retorno'), ''); end if;
  if p_dados ? 'concluida_em' then novo.concluida_em := nullif(p_dados->>'concluida_em', '')::date; end if;
  if p_dados ? 'motivo_cancelamento' then novo.motivo_cancelamento := nullif(trim(p_dados->>'motivo_cancelamento'), ''); end if;

  if novo.data_ocorrencia > privado.hoje() then raise exception 'A data da ocorrência não pode ser futura' using errcode = '22023'; end if;
  if novo.estrutura_id is not null and not exists (select 1 from estruturas where id = novo.estrutura_id and obra_id = p_obra and excluido_em is null) then
    raise exception 'Torre não pertence a esta obra' using errcode = '22023';
  end if;
  if novo.responsavel_id is not null and (atual.id is null or novo.responsavel_id is distinct from atual.responsavel_id)
     and not exists (select 1 from public.pessoas_da_obra(p_obra) x where x.id = novo.responsavel_id) then
    raise exception 'Responsável sem acesso a esta obra' using errcode = '22023';
  end if;

  eh_autor := atual.id is null or atual.autor_id = auth.uid();
  eh_resp := atual.id is not null and atual.responsavel_id = auth.uid();

  -- Permissões por tipo de mudança
  if atual.id is null then
    if not p_pre then raise exception 'Sem permissão para registrar ocorrências nesta área' using errcode = '42501'; end if;
    if novo.status not in ('aberta','em_andamento','concluida') then
      raise exception 'Ocorrência nova não pode nascer cancelada' using errcode = '22023';
    end if;
    if novo.responsavel_id is not null and novo.responsavel_id <> auth.uid() and not p_rev then
      raise exception 'Somente coordenadores designam responsáveis' using errcode = '42501';
    end if;
  else
    mudou_conteudo := (novo.tipo, novo.categoria, novo.gravidade, novo.titulo, novo.descricao, novo.data_ocorrencia, novo.estrutura_id, novo.area_id)
          is distinct from (atual.tipo, atual.categoria, atual.gravidade, atual.titulo, atual.descricao, atual.data_ocorrencia, atual.estrutura_id, atual.area_id);
    mudou_designacao := (novo.responsavel_id, novo.responsavel_nome, novo.prazo)
          is distinct from (atual.responsavel_id, atual.responsavel_nome, atual.prazo);
    if atual.status in ('concluida','cancelada') and novo.status = atual.status and (mudou_conteudo or mudou_designacao) then
      raise exception 'Ocorrência encerrada: reabra antes de alterar' using errcode = '22023';
    end if;
    if mudou_conteudo and not (p_rev or (eh_autor and p_pre and atual.status = 'aberta')) then
      raise exception 'Sem permissão para alterar esta ocorrência' using errcode = '42501';
    end if;
    if mudou_designacao and not p_rev then
      raise exception 'Somente coordenadores alteram responsável e prazo' using errcode = '42501';
    end if;
    if novo.status is distinct from atual.status then
      if novo.status = 'cancelada' then
        if not p_apr then raise exception 'Somente aprovadores cancelam ocorrências' using errcode = '42501'; end if;
        if novo.motivo_cancelamento is null then raise exception 'Informe o motivo do cancelamento' using errcode = '22023'; end if;
      elsif atual.status in ('concluida','cancelada') then
        if not p_rev then raise exception 'Somente coordenadores reabrem ocorrências' using errcode = '42501'; end if;
        if novo.status = 'concluida' then raise exception 'Transição inválida' using errcode = '22023'; end if;
        novo.concluida_em := null;
      elsif not (p_rev or eh_resp or (eh_autor and p_pre)) then
        raise exception 'Somente o responsável ou o coordenador alteram o andamento' using errcode = '42501';
      end if;
    end if;
    if (novo.retorno is distinct from atual.retorno) and not (p_rev or eh_resp or (eh_autor and p_pre)) then
      raise exception 'Somente o responsável ou o coordenador registram a tratativa' using errcode = '42501';
    end if;
  end if;

  if novo.status = 'concluida' and (atual.id is null or atual.status <> 'concluida') then
    if novo.retorno is null then raise exception 'Descreva a tratativa (retorno) para concluir' using errcode = '22023'; end if;
    if novo.concluida_em is null or novo.concluida_em > privado.hoje() or novo.concluida_em < novo.data_ocorrencia then
      raise exception 'Informe a data real de conclusão (entre a data da ocorrência e hoje)' using errcode = '22023';
    end if;
  end if;

  -- Grava ou atualiza a ocorrência
  novo.rdo_id := (select id from rdos where obra_id = p_obra and data = novo.data_ocorrencia);
  if atual.id is null then
    novo.revisao := 1; novo.autor_id := auth.uid(); novo.atualizado_por := auth.uid();
    insert into ocorrencias select (novo).*;
    insert into ocorrencia_eventos (organizacao_id, ocorrencia_id, tipo, para, texto, ator_id)
    values (o.organizacao_id, p_id, 'criada', novo.status, novo.titulo, auth.uid());
  else
    foreach k in array array['tipo','categoria','gravidade','titulo','descricao','data_ocorrencia','estrutura_id',
                             'responsavel_id','responsavel_nome','prazo','retorno','area_id'] loop
      if to_jsonb(novo)->k is distinct from to_jsonb(atual)->k then alterados := alterados || k; end if;
    end loop;
    update ocorrencias set area_id = novo.area_id, rdo_id = novo.rdo_id, estrutura_id = novo.estrutura_id, tipo = novo.tipo,
      categoria = novo.categoria, gravidade = novo.gravidade, titulo = novo.titulo, descricao = novo.descricao,
      data_ocorrencia = novo.data_ocorrencia, responsavel_id = novo.responsavel_id, responsavel_nome = novo.responsavel_nome,
      prazo = novo.prazo, status = novo.status, retorno = novo.retorno, concluida_em = novo.concluida_em,
      motivo_cancelamento = novo.motivo_cancelamento, revisao = revisao + 1, atualizado_por = auth.uid()
     where id = p_id;
    if cardinality(alterados) > 0 then
      insert into ocorrencia_eventos (organizacao_id, ocorrencia_id, tipo, texto, ator_id)
      values (o.organizacao_id, p_id, 'alterada', array_to_string(alterados, ', '), auth.uid());
    end if;
    if novo.status is distinct from atual.status then
      insert into ocorrencia_eventos (organizacao_id, ocorrencia_id, tipo, de, para, texto, ator_id)
      values (o.organizacao_id, p_id, 'status', atual.status, novo.status,
              case novo.status when 'concluida' then novo.retorno when 'cancelada' then novo.motivo_cancelamento end, auth.uid());
    end if;
  end if;

  -- Fotos enviadas junto (idempotente por id)
  if jsonb_array_length(p_anexos) > 0 and not (p_pre or p_rev or eh_resp) then
    raise exception 'Sem permissão para anexar fotos' using errcode = '42501';
  end if;
  for a in select * from jsonb_array_elements(p_anexos) loop
    if exists (select 1 from ocorrencia_anexos where id = (a->>'id')::uuid) then continue; end if;
    v_ext := '\.(jpg|jpeg|png|webp|pdf)$';
    if coalesce(a->>'path', '') !~ ('^' || format('org/%s/obra/%s/ocorrencia/%s/%s', o.organizacao_id, p_obra, p_id, a->>'id') || v_ext) then
      raise exception 'Caminho do arquivo não confere com a ocorrência' using errcode = '22023';
    end if;
    if not exists (select 1 from storage.objects where bucket_id = 'evidencias' and name = a->>'path') then
      raise exception 'Arquivo ainda não foi enviado' using errcode = 'P0002';
    end if;
    insert into ocorrencia_anexos (id, organizacao_id, obra_id, ocorrencia_id, fase, storage_path, mime, bytes, sha256, latitude, longitude, capturado_em, autor_id)
    values ((a->>'id')::uuid, o.organizacao_id, p_obra, p_id, coalesce(a->>'fase', 'registro'), a->>'path', a->>'mime', (a->>'bytes')::int,
            nullif(a->>'sha256', ''), nullif(a->>'latitude', '')::numeric, nullif(a->>'longitude', '')::numeric,
            nullif(a->>'capturado_em', '')::timestamptz, auth.uid());
    insert into ocorrencia_eventos (organizacao_id, ocorrencia_id, tipo, para, ator_id)
    values (o.organizacao_id, p_id, 'anexo', coalesce(a->>'fase', 'registro'), auth.uid());
  end loop;

  -- Conclusão: retorno, data real e foto de conclusão
  if novo.status = 'concluida' and (atual.id is null or atual.status <> 'concluida') then
    if not exists (select 1 from ocorrencia_anexos where ocorrencia_id = p_id and fase = 'conclusao' and excluido_em is null) then
      raise exception 'Inclua ao menos uma foto da conclusão' using errcode = '22023';
    end if;
  end if;

  select jsonb_build_object('situacao', 'ok', 'id', id, 'revisao', revisao) into v_res from ocorrencias where id = p_id;
  insert into sync_operacoes (client_op_id, usuario_id, tipo, resultado) values (p_client_op, auth.uid(), 'salvar_ocorrencia', v_res);
  return v_res;
end $$;

create or replace function public.comentar_ocorrencia(p_id uuid, p_texto text, p_client_op uuid) returns void
language plpgsql security definer set search_path = public as $$
declare oc ocorrencias;
begin
  if exists (select 1 from sync_operacoes where client_op_id = p_client_op and usuario_id = auth.uid()) then return; end if;
  select * into oc from ocorrencias where id = p_id and excluido_em is null;
  if not found or not privado.ver_ocorrencia(p_id) then raise exception 'Ocorrência não encontrada' using errcode = 'P0002'; end if;
  if coalesce(trim(p_texto), '') = '' or length(p_texto) > 2000 then raise exception 'Comentário vazio ou longo demais' using errcode = '22023'; end if;
  insert into ocorrencia_eventos (organizacao_id, ocorrencia_id, tipo, texto, ator_id) values (oc.organizacao_id, p_id, 'comentario', trim(p_texto), auth.uid());
  insert into sync_operacoes (client_op_id, usuario_id, tipo, resultado) values (p_client_op, auth.uid(), 'comentar_ocorrencia', '{}'::jsonb);
end $$;

-- Nomes de quem aparece numa ocorrência (autor, responsável, eventos)
create or replace function public.pessoas_da_ocorrencia(p_id uuid) returns table (id uuid, nome text)
language sql stable security definer set search_path = public as $$
  select u.id, coalesce(nullif(u.nome, ''), split_part(u.email, '@', 1)) from usuarios u
   where privado.ver_ocorrencia(p_id) and u.id in (
     select autor_id from ocorrencias where id = p_id union select responsavel_id from ocorrencias where id = p_id
     union select ator_id from ocorrencia_eventos where ocorrencia_id = p_id)
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.salvar_ocorrencia(uuid, uuid, uuid, jsonb, int, uuid, jsonb)',
    'public.comentar_ocorrencia(uuid, text, uuid)',
    'public.pessoas_da_obra(uuid)', 'public.pessoas_da_ocorrencia(uuid)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
grant execute on all functions in schema privado to authenticated;

-- >>> 20261224000400_modelos_relatorio.sql
-- =====================================================================
-- RDO INTEGRADO — Migration 1400: modelos de relatório editáveis
-- Um modelo padrão por organização e, opcionalmente, um por obra.
-- config: {
--   titulo, subtitulo, rodape            (textos)
--   areas: ["engenharia", ...] | null    (null = todas as áreas)
--   secoes: { quadro_areas, registros, fotos, producao, ocorrencias,
--             historico, assinaturas }   (booleanos)
--   fotos_por_linha: 1 | 2 | 3
--   assinaturas: ["Fiscal EDP", "Construtora", ...] (até 4)
-- }
-- Também: a versão consolidada do RDO passa a guardar produção e ocorrências.
-- =====================================================================

create table if not exists public.modelos_relatorio (
  id uuid primary key default gen_random_uuid(),
  organizacao_id uuid not null references public.organizacoes(id),
  obra_id uuid,
  nome text not null check (length(trim(nome)) between 2 and 120),
  padrao boolean not null default false,
  config jsonb not null default '{}'::jsonb,
  ativo boolean not null default true,
  criado_em timestamptz not null default now(), criado_por uuid,
  atualizado_em timestamptz not null default now(), recebido_em timestamptz not null default now(),
  excluido_em timestamptz,
  unique (id, organizacao_id),
  foreign key (obra_id, organizacao_id) references public.obras(id, organizacao_id)
);
create unique index if not exists modelos_um_padrao on public.modelos_relatorio
  (organizacao_id, coalesce(obra_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where padrao and ativo and excluido_em is null;

create or replace function privado.validar_config_relatorio() returns trigger
language plpgsql as $$
declare c jsonb := new.config; k text; v jsonb;
begin
  if jsonb_typeof(c) <> 'object' then raise exception 'Configuração do modelo inválida' using errcode = '22023'; end if;
  for k in select jsonb_object_keys(c) loop
    if k not in ('titulo','subtitulo','rodape','areas','secoes','fotos_por_linha','assinaturas') then
      raise exception 'Item desconhecido na configuração: %', k using errcode = '22023';
    end if;
  end loop;
  if length(coalesce(c->>'titulo', '')) > 120 or length(coalesce(c->>'subtitulo', '')) > 200 or length(coalesce(c->>'rodape', '')) > 300 then
    raise exception 'Título, subtítulo ou rodapé longo demais' using errcode = '22023';
  end if;
  if c ? 'areas' and jsonb_typeof(c->'areas') not in ('array','null') then
    raise exception 'Áreas do modelo devem ser uma lista' using errcode = '22023';
  end if;
  if jsonb_typeof(c->'areas') = 'array' then
    for v in select * from jsonb_array_elements(c->'areas') loop
      if jsonb_typeof(v) <> 'string' or not exists (select 1 from areas where organizacao_id = new.organizacao_id and chave = v #>> '{}') then
        raise exception 'Área inexistente no modelo: %', v #>> '{}' using errcode = '22023';
      end if;
    end loop;
  end if;
  if c ? 'secoes' then
    if jsonb_typeof(c->'secoes') <> 'object' then raise exception 'Seções do modelo inválidas' using errcode = '22023'; end if;
    for k, v in select * from jsonb_each(c->'secoes') loop
      if k not in ('quadro_areas','registros','fotos','producao','ocorrencias','historico','assinaturas') or jsonb_typeof(v) <> 'boolean' then
        raise exception 'Seção inválida no modelo: %', k using errcode = '22023';
      end if;
    end loop;
  end if;
  if c ? 'fotos_por_linha' and (c->>'fotos_por_linha') not in ('1','2','3') then
    raise exception 'Fotos por linha deve ser 1, 2 ou 3' using errcode = '22023';
  end if;
  if c ? 'assinaturas' then
    if jsonb_typeof(c->'assinaturas') <> 'array' or jsonb_array_length(c->'assinaturas') > 4 then
      raise exception 'Informe até 4 campos de assinatura' using errcode = '22023';
    end if;
    for v in select * from jsonb_array_elements(c->'assinaturas') loop
      if jsonb_typeof(v) <> 'string' or length(v #>> '{}') not between 1 and 60 then
        raise exception 'Campo de assinatura inválido' using errcode = '22023';
      end if;
    end loop;
  end if;
  return new;
end $$;

drop trigger if exists t_validar on public.modelos_relatorio;
create trigger t_validar before insert or update on public.modelos_relatorio for each row execute function privado.validar_config_relatorio();
drop trigger if exists t_carimbar on public.modelos_relatorio;
create trigger t_carimbar before insert or update on public.modelos_relatorio for each row execute function privado.carimbar();
drop trigger if exists t_auditar on public.modelos_relatorio;
create trigger t_auditar after insert or update or delete on public.modelos_relatorio for each row execute function privado.auditar();

alter table public.modelos_relatorio enable row level security;
revoke all on public.modelos_relatorio from anon, public;
grant select, insert, update on public.modelos_relatorio to authenticated;
grant all on public.modelos_relatorio to service_role;
drop policy if exists modelo_sel on public.modelos_relatorio;
drop policy if exists modelo_ins on public.modelos_relatorio;
drop policy if exists modelo_upd on public.modelos_relatorio;
create policy modelo_sel on public.modelos_relatorio for select to authenticated using (privado.membro_ativo(organizacao_id));
create policy modelo_ins on public.modelos_relatorio for insert to authenticated with check (privado.pode_org('admin.relatorios', organizacao_id));
create policy modelo_upd on public.modelos_relatorio for update to authenticated
  using (privado.pode_org('admin.relatorios', organizacao_id)) with check (privado.pode_org('admin.relatorios', organizacao_id));

-- ---------------------------------------------------------------------
-- Versão consolidada do RDO: inclui produção do dia e ocorrências da data
-- ---------------------------------------------------------------------
create or replace function privado.snapshot_rdo(p_rdo uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'rdo', to_jsonb(r) - 'excluido_em',
    'obra', (select jsonb_build_object('id', o.id, 'codigo', o.codigo, 'nome', o.nome) from obras o where o.id = r.obra_id),
    'areas', (select coalesce(jsonb_agg(jsonb_build_object(
        'rdo_area', to_jsonb(ra), 'area', jsonb_build_object('chave', a.chave, 'nome', a.nome_i18n),
        'registros', (select coalesce(jsonb_agg(jsonb_build_object(
            'id', g.id, 'dados', g.dados, 'revisao', g.revisao, 'autor_id', g.autor_id,
            'formulario_versao_id', g.formulario_versao_id,
            'anexos', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'campo', x.campo_chave, 'path', x.storage_path, 'sha256', x.sha256)), '[]')
                         from anexos x where x.registro_id = g.id and x.excluido_em is null)) order by g.criado_em), '[]')
          from registros g where g.rdo_area_id = ra.id and g.excluido_em is null),
        'producao', (select coalesce(jsonb_agg(jsonb_build_object(
            'id', p.id, 'atividade', atv.chave, 'unidade', atv.unidade, 'estrutura', e.numero, 'quantidade', p.quantidade,
            'observacao', p.observacao, 'autor_id', p.autor_id) order by p.criado_em), '[]')
          from producao p join atividades atv on atv.id = p.atividade_id left join estruturas e on e.id = p.estrutura_id
         where p.rdo_area_id = ra.id and p.excluido_em is null)
      ) order by a.ordem), '[]')
      from rdo_areas ra join areas a on a.id = ra.area_id where ra.rdo_id = r.id),
    'ocorrencias', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', oc.id, 'tipo', oc.tipo, 'categoria', oc.categoria, 'gravidade', oc.gravidade, 'titulo', oc.titulo,
        'status', oc.status, 'prazo', oc.prazo, 'area_id', oc.area_id, 'revisao', oc.revisao) order by oc.criado_em), '[]')
      from ocorrencias oc where oc.obra_id = r.obra_id and oc.data_ocorrencia = r.data and oc.excluido_em is null),
    'gerado_em', now())
  from rdos r where r.id = p_rdo
$$;

-- Participantes do RDO também incluem quem lançou produção
create or replace function public.participantes_rdo(p_rdo uuid) returns table (id uuid, nome text)
language sql stable security definer set search_path = public as $$
  select u.id, coalesce(nullif(u.nome, ''), split_part(u.email, '@', 1))
    from usuarios u
   where exists (select 1 from rdos r where r.id = p_rdo and privado.pode('obra.ver', r.obra_id))
     and u.id in (
       select ator_id from transicoes t where t.entidade_id = p_rdo
          or t.entidade_id in (select ra.id from rdo_areas ra where ra.rdo_id = p_rdo)
       union select autor_id from registros where rdo_id = p_rdo
       union select atualizado_por from registros where rdo_id = p_rdo
       union select autor_id from producao where rdo_id = p_rdo
       union select autor_id from ocorrencias where rdo_id = p_rdo
       union select responsavel_id from ocorrencias where rdo_id = p_rdo)
$$;

grant execute on all functions in schema privado to authenticated;

-- >>> 20261224000500_lista_construcao.sql
-- =====================================================================
-- RDO INTEGRADO — Migration 1500: Lista de Construção nas estruturas
-- Dados técnicos de cada torre (progressiva, UTM, cota, vão, tipo, alturas)
-- e "dados" com as demais colunas da planilha (pernas, fundações, etc.).
-- importar_estruturas: insere as novas e atualiza as existentes pelo número,
-- numa transação; torres que não estão na planilha ficam como estão.
-- =====================================================================

alter table public.estruturas add column if not exists operacao text check (operacao is null or length(operacao) <= 40);
alter table public.estruturas add column if not exists progressiva_m numeric(12,3);
alter table public.estruturas add column if not exists utm_e numeric(12,3);
alter table public.estruturas add column if not exists utm_n numeric(12,3);
alter table public.estruturas add column if not exists utm_fuso text check (utm_fuso is null or utm_fuso ~ '^[0-9]{1,2}[NS]$');
alter table public.estruturas add column if not exists cota_m numeric(10,3);
alter table public.estruturas add column if not exists deflexao text check (deflexao is null or length(deflexao) <= 40);
alter table public.estruturas add column if not exists vao_vante_m numeric(10,3);
alter table public.estruturas add column if not exists altura_util_m numeric(7,2);
alter table public.estruturas add column if not exists altura_total_m numeric(7,2);
alter table public.estruturas add column if not exists extensao_m numeric(7,2);
alter table public.estruturas add column if not exists pe_referencia text check (pe_referencia is null or length(pe_referencia) <= 10);
alter table public.estruturas add column if not exists dados jsonb not null default '{}'::jsonb;
alter table public.estruturas drop constraint if exists estruturas_dados_objeto;
alter table public.estruturas add constraint estruturas_dados_objeto check (jsonb_typeof(dados) = 'object' and pg_column_size(dados) <= 32000);

-- Conversão tolerante: número ou nulo (texto não numérico vira nulo)
create or replace function privado.num(p jsonb) returns numeric
language plpgsql immutable as $$
begin
  if p is null or jsonb_typeof(p) = 'null' then return null; end if;
  if jsonb_typeof(p) = 'number' then return (p #>> '{}')::numeric; end if;
  return nullif(replace(trim(p #>> '{}'), ',', '.'), '')::numeric;
exception when others then return null;
end $$;

create or replace function public.importar_estruturas(p_obra uuid, p_estruturas jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o obras; x jsonb; i int := 0; v_num text; v_id uuid; v_ins int := 0; v_upd int := 0; v_lat numeric; v_lon numeric; v_dup text;
begin
  select * into o from obras where id = p_obra and excluido_em is null;
  if not found then raise exception 'Obra não encontrada' using errcode = 'P0002'; end if;
  if not privado.pode_org('admin.obras', o.organizacao_id) then raise exception 'Sem permissão para cadastrar torres' using errcode = '42501'; end if;
  if p_estruturas is null or jsonb_typeof(p_estruturas) <> 'array' or jsonb_array_length(p_estruturas) = 0 then
    raise exception 'Nenhuma estrutura para importar' using errcode = '22023';
  end if;
  if jsonb_array_length(p_estruturas) > 5000 then raise exception 'Máximo de 5.000 estruturas por importação' using errcode = '22023'; end if;
  select string_agg(n, ', ') into v_dup from (
    select upper(trim(e->>'numero')) n from jsonb_array_elements(p_estruturas) e group by 1 having count(*) > 1 limit 5) d;
  if v_dup is not null then raise exception 'Estruturas repetidas na planilha: %', v_dup using errcode = '22023'; end if;

  perform pg_advisory_xact_lock(hashtext('estruturas:' || p_obra::text));
  for x in select * from jsonb_array_elements(p_estruturas) loop
    i := i + 1;
    v_num := trim(x->>'numero');
    if coalesce(v_num, '') = '' or length(v_num) > 40 then raise exception 'Linha %: número da estrutura inválido', i using errcode = '22023'; end if;
    if jsonb_typeof(coalesce(x->'dados', '{}'::jsonb)) <> 'object' then raise exception 'Linha %: dados inválidos', i using errcode = '22023'; end if;
    v_lat := privado.num(x->'latitude'); v_lon := privado.num(x->'longitude');
    if (v_lat is not null and (v_lat < -90 or v_lat > 90)) or (v_lon is not null and (v_lon < -180 or v_lon > 180)) then
      raise exception 'Estrutura %: coordenada inválida', v_num using errcode = '22023';
    end if;
    select id into v_id from estruturas where obra_id = p_obra and upper(numero) = upper(v_num) and excluido_em is null;
    if v_id is null then
      insert into estruturas (organizacao_id, obra_id, numero, tipo, latitude, longitude, ordem, operacao, progressiva_m, utm_e, utm_n, utm_fuso,
                              cota_m, deflexao, vao_vante_m, altura_util_m, altura_total_m, extensao_m, pe_referencia, dados)
      values (o.organizacao_id, p_obra, v_num, nullif(left(trim(x->>'tipo'), 60), ''), v_lat, v_lon, i, nullif(left(trim(x->>'operacao'), 40), ''),
              privado.num(x->'progressiva_m'), privado.num(x->'utm_e'), privado.num(x->'utm_n'), nullif(x->>'utm_fuso', ''),
              privado.num(x->'cota_m'), nullif(left(trim(x->>'deflexao'), 40), ''), privado.num(x->'vao_vante_m'), privado.num(x->'altura_util_m'),
              privado.num(x->'altura_total_m'), privado.num(x->'extensao_m'), nullif(left(trim(x->>'pe_referencia'), 10), ''), coalesce(x->'dados', '{}'::jsonb));
      v_ins := v_ins + 1;
    else
      update estruturas set tipo = nullif(left(trim(x->>'tipo'), 60), ''), latitude = coalesce(v_lat, latitude), longitude = coalesce(v_lon, longitude),
             ordem = i, operacao = nullif(left(trim(x->>'operacao'), 40), ''), progressiva_m = privado.num(x->'progressiva_m'),
             utm_e = privado.num(x->'utm_e'), utm_n = privado.num(x->'utm_n'), utm_fuso = nullif(x->>'utm_fuso', ''), cota_m = privado.num(x->'cota_m'),
             deflexao = nullif(left(trim(x->>'deflexao'), 40), ''), vao_vante_m = privado.num(x->'vao_vante_m'), altura_util_m = privado.num(x->'altura_util_m'),
             altura_total_m = privado.num(x->'altura_total_m'), extensao_m = privado.num(x->'extensao_m'),
             pe_referencia = nullif(left(trim(x->>'pe_referencia'), 10), ''), dados = coalesce(x->'dados', '{}'::jsonb)
       where id = v_id;
      v_upd := v_upd + 1;
    end if;
  end loop;
  return jsonb_build_object('inseridas', v_ins, 'atualizadas', v_upd, 'total', i);
end $$;

revoke execute on function public.importar_estruturas(uuid, jsonb) from public, anon;
grant execute on function public.importar_estruturas(uuid, jsonb) to authenticated;
grant execute on all functions in schema privado to authenticated;

-- >>> 20261224000600_relatorio_individual.sql
-- =====================================================================
-- v1.2 — Relatório individual do fiscal, RDO Geral restrito e
-- consolidação que não trava por área sem atividade.
--  * Permissão rdo.ver_geral: ver o RDO Geral e os lançamentos de todos
--    os fiscais (padrão: administrador, gestor de obra e leitor).
--  * Fiscal sem essa permissão vê só os próprios lançamentos (registros,
--    fotos, produção, condições do dia); quem revisa/aprova a área vê a área.
--  * Condições do dia por fiscal (clima manhã/tarde, praticabilidade,
--    efetivo), gravadas no aparelho e enviadas pela fila.
--  * Área sem atividade no dia não exige justificativa para consolidar.
--  * Vários fiscais na mesma área: área enviada (ainda não aprovada)
--    continua aceitando lançamentos e volta a "em preenchimento".
-- Aditiva e reexecutável.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Permissão "Ver RDO Geral"
-- ---------------------------------------------------------------------
insert into public.permissoes (chave, modulo, escopo, descricao_i18n) values
  ('rdo.ver_geral','rdo','obra','{"pt-BR":"Ver RDO Geral e lançamentos de todos os fiscais","es":"Ver RDO General y registros de todos los fiscales","en":"View general report and all inspectors'' entries"}')
on conflict (chave) do update set modulo = excluded.modulo, escopo = excluded.escopo, descricao_i18n = excluded.descricao_i18n;

-- Perfis que já existem
insert into public.perfil_permissoes (organizacao_id, perfil_id, permissao_chave)
select p.organizacao_id, p.id, 'rdo.ver_geral' from public.perfis_acesso p
 where p.chave in ('admin_org','gestor_obra','leitor') and p.excluido_em is null
on conflict do nothing;

-- Organizações novas: os mesmos perfis recebem a permissão ao serem criados
create or replace function privado.perfil_ver_geral() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.chave in ('admin_org','gestor_obra','leitor') then
    insert into perfil_permissoes (organizacao_id, perfil_id, permissao_chave)
    values (new.organizacao_id, new.id, 'rdo.ver_geral') on conflict do nothing;
  end if;
  return new;
end $$;
drop trigger if exists t_zz_ver_geral on public.perfis_acesso;
create trigger t_zz_ver_geral after insert on public.perfis_acesso for each row execute function privado.perfil_ver_geral();

-- Quem pode ver um lançamento: o autor, quem trata a área ou quem vê o geral
create or replace function privado.ver_lancamento(p_obra uuid, p_area uuid, p_autor uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select privado.pode('registro.ver', p_obra, p_area) and (
       (p_autor is not null and p_autor = auth.uid())
    or privado.pode('rdo.ver_geral', p_obra)
    or privado.pode('registro.revisar', p_obra, p_area)
    or privado.pode('registro.aprovar', p_obra, p_area)
    or privado.pode('registro.devolver', p_obra, p_area))
$$;

drop policy if exists rdo_reg_sel on public.registros;
create policy rdo_reg_sel on public.registros for select to authenticated
  using (privado.ver_lancamento(obra_id, area_id, autor_id));
drop policy if exists rdo_anx_sel on public.anexos;
create policy rdo_anx_sel on public.anexos for select to authenticated using (exists (
  select 1 from public.registros g where g.id = anexos.registro_id and privado.ver_lancamento(g.obra_id, g.area_id, g.autor_id)));
drop policy if exists prod_sel on public.producao;
create policy prod_sel on public.producao for select to authenticated
  using (privado.ver_lancamento(obra_id, area_id, autor_id));
-- Versões consolidadas guardam o conteúdo de todas as áreas
drop policy if exists rdo_rv_sel on public.rdo_versoes;
create policy rdo_rv_sel on public.rdo_versoes for select to authenticated using (exists (
  select 1 from public.rdos r where r.id = rdo_versoes.rdo_id and privado.pode('rdo.ver_geral', r.obra_id)));

-- Torres já lançadas (evita lançar duas vezes) sem expor o lançamento alheio
create or replace function public.torres_lancadas(p_obra uuid) returns table (atividade_id uuid, estrutura_id uuid)
language sql stable security definer set search_path = public as $$
  select p.atividade_id, p.estrutura_id from producao p
   where p.obra_id = p_obra and p.excluido_em is null and p.estrutura_id is not null
     and privado.pode('obra.ver', p_obra)
$$;

-- ---------------------------------------------------------------------
-- 2. Condições do dia (por fiscal, área e data)
-- ---------------------------------------------------------------------
create table if not exists public.condicoes_dia (
  id uuid primary key,                       -- gerado no aparelho
  organizacao_id uuid not null references public.organizacoes(id),
  obra_id uuid not null references public.obras(id),
  data date not null,
  area_id uuid not null references public.areas(id),
  autor_id uuid not null,
  clima_manha text check (clima_manha in ('bom','nublado','chuva','chuva_forte')),
  clima_tarde text check (clima_tarde in ('bom','nublado','chuva','chuva_forte')),
  condicao text check (condicao in ('praticavel','parcial','impraticavel')),
  efetivo int check (efetivo is null or (efetivo >= 0 and efetivo <= 5000)),
  observacao text check (observacao is null or length(observacao) <= 500),
  atualizado_por uuid,
  criado_em timestamptz not null default now(), criado_por uuid,
  atualizado_em timestamptz not null default now(), recebido_em timestamptz not null default now(),
  excluido_em timestamptz
);
create unique index if not exists condicoes_unicas on public.condicoes_dia(obra_id, data, area_id, autor_id) where excluido_em is null;

do $$
begin
  execute 'drop trigger if exists t_carimbar on public.condicoes_dia';
  execute 'create trigger t_carimbar before insert or update on public.condicoes_dia for each row execute function privado.carimbar()';
  execute 'drop trigger if exists t_auditar on public.condicoes_dia';
  execute 'create trigger t_auditar after insert or update or delete on public.condicoes_dia for each row execute function privado.auditar()';
  execute 'alter table public.condicoes_dia enable row level security';
  execute 'revoke all on public.condicoes_dia from anon, public';
  execute 'grant all on public.condicoes_dia to service_role';
  execute 'grant select on public.condicoes_dia to authenticated';
end $$;
drop policy if exists cond_sel on public.condicoes_dia;
create policy cond_sel on public.condicoes_dia for select to authenticated
  using (privado.ver_lancamento(obra_id, area_id, autor_id));

-- Grava (ou atualiza) as condições do fiscal. Idempotente: a chave é
-- obra + data + área + autor; reenviar o mesmo conteúdo não duplica.
create or replace function public.salvar_condicoes(
  p_id uuid, p_obra uuid, p_data date, p_area uuid, p_dados jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o obras; v_rdo rdos; v_id uuid; v_ef int;
begin
  select * into o from obras where id = p_obra and excluido_em is null;
  if o.id is null or not exists (select 1 from areas where id = p_area and organizacao_id = o.organizacao_id) then
    raise exception 'Obra ou área inválida' using errcode = '22023';
  end if;
  if not privado.pode('registro.preencher', p_obra, p_area) then
    raise exception 'Sem permissão para registrar condições nesta área' using errcode = '42501';
  end if;
  if p_data > (now() at time zone 'America/Sao_Paulo')::date + 1 then
    raise exception 'Data no futuro' using errcode = '22023';
  end if;
  select * into v_rdo from rdos where obra_id = p_obra and data = p_data and excluido_em is null;
  if v_rdo.id is not null and v_rdo.status <> 'em_preenchimento' then
    raise exception 'O RDO deste dia já foi consolidado: peça a reabertura para alterar' using errcode = '22023';
  end if;
  v_ef := nullif(p_dados->>'efetivo', '')::int;
  select id into v_id from condicoes_dia
   where obra_id = p_obra and data = p_data and area_id = p_area and autor_id = auth.uid() and excluido_em is null for update;
  if v_id is null then
    insert into condicoes_dia (id, organizacao_id, obra_id, data, area_id, autor_id, clima_manha, clima_tarde, condicao, efetivo, observacao, atualizado_por)
    values (p_id, o.organizacao_id, p_obra, p_data, p_area, auth.uid(), nullif(p_dados->>'clima_manha', ''), nullif(p_dados->>'clima_tarde', ''),
            nullif(p_dados->>'condicao', ''), v_ef, nullif(left(trim(p_dados->>'observacao'), 500), ''), auth.uid())
    on conflict (id) do nothing;
    v_id := p_id;
  else
    update condicoes_dia set clima_manha = nullif(p_dados->>'clima_manha', ''), clima_tarde = nullif(p_dados->>'clima_tarde', ''),
                             condicao = nullif(p_dados->>'condicao', ''), efetivo = v_ef,
                             observacao = nullif(left(trim(p_dados->>'observacao'), 500), ''), atualizado_por = auth.uid()
     where id = v_id;
  end if;
  return jsonb_build_object('situacao', 'ok', 'id', v_id);
end $$;

-- ---------------------------------------------------------------------
-- 3. Vários fiscais na mesma área
-- Área enviada e ainda não aprovada continua aceitando lançamentos;
-- no fluxo automático, também a aprovada. O novo lançamento devolve a
-- área para "em preenchimento" (fica no histórico) e ela é enviada de novo.
-- ---------------------------------------------------------------------
create or replace function privado.area_editavel(p_rdo_area uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from rdo_areas ra join rdos r on r.id = ra.rdo_id
                  where ra.id = p_rdo_area and r.status = 'em_preenchimento'
                    and (ra.status in ('nao_iniciado','em_preenchimento','devolvido','pendente_validacao','revisado')
                         or (ra.status = 'aprovado' and privado.modo_fluxo(ra.obra_id, ra.area_id) = 'automatico')))
$$;

create or replace function privado.reabrir_area_por_lancamento() returns trigger
language plpgsql security definer set search_path = public as $$
declare ra rdo_areas;
begin
  if tg_op = 'UPDATE' and new.excluido_em is not null and old.excluido_em is not null then return new; end if;
  select * into ra from rdo_areas where id = new.rdo_area_id for update;
  if ra.status in ('pendente_validacao','revisado','aprovado') then
    update rdo_areas set status = 'em_preenchimento', sem_ocorrencia = false, revisado_por = null, revisado_em = null,
                         aprovado_por = null, aprovado_em = null
     where id = ra.id;
    perform privado.transicao(ra.organizacao_id, ra.obra_id, 'rdo_area', ra.id, ra.status, 'em_preenchimento',
                              'Novo lançamento após o envio: enviar a área de novo');
  end if;
  return new;
end $$;
drop trigger if exists t_zz_reabrir_area on public.registros;
create trigger t_zz_reabrir_area after insert or update of dados, excluido_em on public.registros
  for each row execute function privado.reabrir_area_por_lancamento();
drop trigger if exists t_zz_reabrir_area on public.producao;
create trigger t_zz_reabrir_area after insert or update of atividade_id, estrutura_id, quantidade, observacao, excluido_em on public.producao
  for each row execute function privado.reabrir_area_por_lancamento();

-- ---------------------------------------------------------------------
-- 4. Consolidação: área sem atividade não é pendência
-- Pendente = área com conteúdo (ou já enviada) e ainda não aprovada.
-- Sem nenhuma área aprovada, a consolidação continua exigindo justificativa.
-- ---------------------------------------------------------------------
create or replace function privado.area_sem_atividade(ra public.rdo_areas) returns boolean
language sql stable security definer set search_path = public as $$
  select ra.status = 'nao_iniciado' and not ra.sem_ocorrencia and privado.qtd_conteudo_area(ra.id) = 0
$$;

create or replace function public.consolidar_rdo(p_rdo uuid, p_justificativa text default null) returns int
language plpgsql security definer set search_path = public as $$
declare r rdos; pendentes text[]; v_ver int; v_aprov int;
begin
  select * into r from rdos where id = p_rdo for update;
  if not found then raise exception 'RDO não encontrado' using errcode = 'P0002'; end if;
  if not privado.pode('rdo.consolidar', r.obra_id) then raise exception 'Sem permissão para consolidar' using errcode = '42501'; end if;
  if r.status <> 'em_preenchimento' then raise exception 'RDO não está em preenchimento' using errcode = '22023'; end if;
  select array_agg(a.chave order by a.ordem) filter (where ra.status <> 'aprovado' and not privado.area_sem_atividade(ra)),
         count(*) filter (where ra.status = 'aprovado')
    into pendentes, v_aprov
    from rdo_areas ra join areas a on a.id = ra.area_id where ra.rdo_id = r.id;
  if v_aprov = 0 and pendentes is null then
    if coalesce(trim(p_justificativa), '') = '' then
      raise exception 'Nenhuma área com atividade aprovada: informe a justificativa para consolidar' using errcode = '22023';
    end if;
    pendentes := array['nenhuma_atividade'];
  end if;
  if pendentes is not null and coalesce(trim(p_justificativa), '') = '' then
    raise exception 'Áreas pendentes (%): informe a justificativa para consolidar parcialmente', array_to_string(pendentes, ', ')
      using errcode = '22023';
  end if;
  v_ver := r.versao_atual + 1;
  update rdos set status = 'consolidado', parcial = pendentes is not null, justificativa = nullif(trim(p_justificativa), ''),
                  versao_atual = v_ver, consolidado_por = auth.uid(), consolidado_em = now() where id = r.id;
  insert into rdo_versoes (organizacao_id, rdo_id, numero, motivo, snapshot, criado_por)
  values (r.organizacao_id, r.id, v_ver, case when pendentes is null then 'Consolidação' else 'Consolidação parcial: ' || p_justificativa end,
          privado.snapshot_rdo(r.id), auth.uid());
  perform privado.transicao(r.organizacao_id, r.obra_id, 'rdo', r.id, r.status, 'consolidado', p_justificativa);
  return v_ver;
end $$;

-- ---------------------------------------------------------------------
-- 5. Versão consolidada também guarda as condições do dia
-- ---------------------------------------------------------------------
create or replace function privado.snapshot_rdo(p_rdo uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'rdo', to_jsonb(r) - 'excluido_em',
    'obra', (select jsonb_build_object('id', o.id, 'codigo', o.codigo, 'nome', o.nome) from obras o where o.id = r.obra_id),
    'areas', (select coalesce(jsonb_agg(jsonb_build_object(
        'rdo_area', to_jsonb(ra), 'area', jsonb_build_object('chave', a.chave, 'nome', a.nome_i18n),
        'sem_atividade', privado.area_sem_atividade(ra),
        'registros', (select coalesce(jsonb_agg(jsonb_build_object(
            'id', g.id, 'dados', g.dados, 'revisao', g.revisao, 'autor_id', g.autor_id,
            'formulario_versao_id', g.formulario_versao_id,
            'anexos', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'campo', x.campo_chave, 'path', x.storage_path, 'sha256', x.sha256)), '[]')
                         from anexos x where x.registro_id = g.id and x.excluido_em is null)) order by g.criado_em), '[]')
          from registros g where g.rdo_area_id = ra.id and g.excluido_em is null),
        'producao', (select coalesce(jsonb_agg(jsonb_build_object(
            'id', p.id, 'atividade', atv.chave, 'unidade', atv.unidade, 'estrutura', e.numero, 'quantidade', p.quantidade,
            'observacao', p.observacao, 'autor_id', p.autor_id) order by p.criado_em), '[]')
          from producao p join atividades atv on atv.id = p.atividade_id left join estruturas e on e.id = p.estrutura_id
         where p.rdo_area_id = ra.id and p.excluido_em is null),
        'condicoes', (select coalesce(jsonb_agg(jsonb_build_object(
            'autor_id', c.autor_id, 'clima_manha', c.clima_manha, 'clima_tarde', c.clima_tarde, 'condicao', c.condicao,
            'efetivo', c.efetivo, 'observacao', c.observacao) order by c.criado_em), '[]')
          from condicoes_dia c where c.obra_id = r.obra_id and c.data = r.data and c.area_id = ra.area_id and c.excluido_em is null)
      ) order by a.ordem), '[]')
      from rdo_areas ra join areas a on a.id = ra.area_id where ra.rdo_id = r.id),
    'ocorrencias', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', oc.id, 'tipo', oc.tipo, 'categoria', oc.categoria, 'gravidade', oc.gravidade, 'titulo', oc.titulo,
        'status', oc.status, 'prazo', oc.prazo, 'area_id', oc.area_id, 'revisao', oc.revisao) order by oc.criado_em), '[]')
      from ocorrencias oc where oc.obra_id = r.obra_id and oc.data_ocorrencia = r.data and oc.excluido_em is null),
    'gerado_em', now())
  from rdos r where r.id = p_rdo
$$;

-- Participantes também incluem quem registrou condições do dia
create or replace function public.participantes_rdo(p_rdo uuid) returns table (id uuid, nome text)
language sql stable security definer set search_path = public as $$
  select u.id, coalesce(nullif(u.nome, ''), split_part(u.email, '@', 1))
    from usuarios u
   where exists (select 1 from rdos r where r.id = p_rdo and privado.pode('obra.ver', r.obra_id))
     and u.id in (
       select ator_id from transicoes t where t.entidade_id = p_rdo
          or t.entidade_id in (select ra.id from rdo_areas ra where ra.rdo_id = p_rdo)
       union select autor_id from registros where rdo_id = p_rdo
       union select atualizado_por from registros where rdo_id = p_rdo
       union select autor_id from producao where rdo_id = p_rdo
       union select autor_id from ocorrencias where rdo_id = p_rdo
       union select responsavel_id from ocorrencias where rdo_id = p_rdo
       union select c.autor_id from condicoes_dia c join rdos r on r.obra_id = c.obra_id and r.data = c.data where r.id = p_rdo)
$$;

revoke execute on function public.salvar_condicoes(uuid, uuid, date, uuid, jsonb), public.torres_lancadas(uuid) from anon, public;
grant execute on function public.salvar_condicoes(uuid, uuid, date, uuid, jsonb), public.torres_lancadas(uuid) to authenticated;
grant execute on all functions in schema privado to authenticated;

-- >>> 20261224000700_informativos_padrao.sql
-- =====================================================================
-- v1.3 — Formulários "Informativo" (modelo de campo para WhatsApp)
-- Baseados nos informativos que os fiscais já mandam nos grupos:
--  * SSO: atividade, empresa, local, checklist de inspeção, líder, fotos;
--  * Engenharia: torre/local, atividades (uma por linha, com %), situação,
--    equipe e empresa, fotos.
-- Formulários NOVOS (chaves próprias): os existentes não são alterados.
-- São dados: o administrador edita pelo construtor. Aditiva e reexecutável.
-- =====================================================================

create or replace function privado.esquemas_informativo() returns table (area_chave text, chave text, nome jsonb, esquema jsonb)
language sql immutable as $$
  select 'sso', 'informativo_sso', '{"pt-BR":"Informativo SSO (inspeção de frente)","es":"Informe SSO (inspección de frente)","en":"HSE bulletin (work front inspection)"}'::jsonb,
    jsonb_build_object('secoes', jsonb_build_array(
      privado.secao('frente', 'Frente de serviço', 'Frente de trabajo', 'Work front',
        privado.cf('atividade', 'texto', 'Atividade', 'Actividad', 'Activity', '{"obrigatorio":true}'),
        privado.cf('empresa', 'texto', 'Empresa', 'Empresa', 'Company', '{"obrigatorio":true}'),
        privado.cf('torre', 'estrutura', 'Torre / estrutura', 'Torre / estructura', 'Tower / structure'),
        privado.cf('local', 'texto', 'Local', 'Lugar', 'Place')),
      privado.secao('inspecao', 'Inspeção de SSO', 'Inspección de SSO', 'HSE inspection',
        privado.cf('inspecoes', 'selecao_multipla', 'Inspeção de SSO', 'Inspección de SSO', 'HSE inspection',
          '{"obrigatorio":true,"opcoes":["Verificação da APR","Verificação do DDS","Permissão de trabalho (PT)","Inspeção visual dos EPIs","Inspeção ferramental","Inspeção de máquinas e equipamentos","Isolamento e sinalização da área","Trabalho em altura (cinto e ancoragem)","Escavação com talude / escoramento contra soterramento","Verificação da área de vivência e condições sanitárias"]}'),
        privado.cf('outras_verificacoes', 'texto_longo', 'Outras verificações', 'Otras verificaciones', 'Other checks'),
        privado.cf('houve_desvio', 'sim_nao', 'Houve desvio?', '¿Hubo desvío?', 'Any deviation?', '{"obrigatorio":true}'),
        privado.cf('desvio', 'texto_longo', 'Desvio encontrado', 'Desvío encontrado', 'Deviation found', '{"obrigatorio":true,"visivel_se":{"campo":"houve_desvio","igual":true}}'),
        privado.cf('acao', 'texto_longo', 'Ação tomada', 'Acción tomada', 'Action taken', '{"obrigatorio":true,"visivel_se":{"campo":"houve_desvio","igual":true}}'),
        privado.cf('lider', 'texto', 'Líder de equipe da empresa', 'Líder de equipo de la empresa', 'Company team leader'),
        privado.cf('fotos', 'fotos', 'Fotografias', 'Fotografías', 'Photos', '{"obrigatorio":true,"min":1,"max":10}'))))
  union all
  select 'engenharia', 'informativo_frente', '{"pt-BR":"Informativo de frente (acompanhamento)","es":"Informe de frente (seguimiento)","en":"Work front bulletin (follow-up)"}'::jsonb,
    jsonb_build_object('secoes', jsonb_build_array(
      privado.secao('frente', 'Frente de serviço', 'Frente de trabajo', 'Work front',
        privado.cf('torre', 'estrutura', 'Torre / estrutura', 'Torre / estructura', 'Tower / structure'),
        privado.cf('local', 'texto', 'Local / vão / setor', 'Lugar / vano / sector', 'Place / span / sector'),
        privado.cf('atividades', 'texto_longo', 'Atividades (uma por linha, com % se em andamento)', 'Actividades (una por línea, con % si en curso)', 'Activities (one per line, with % if in progress)', '{"obrigatorio":true}'),
        privado.cf('situacao', 'selecao', 'Situação', 'Situación', 'Status', '{"obrigatorio":true,"opcoes":["Concluído","Em andamento","Paralisado"]}'),
        privado.cf('percentual', 'numero', 'Avanço (%)', 'Avance (%)', 'Progress (%)', '{"min":0,"max":100,"visivel_se":{"campo":"situacao","igual":"Em andamento"}}'),
        privado.cf('motivo', 'texto_longo', 'Motivo da paralisação', 'Motivo de la paralización', 'Stoppage reason', '{"obrigatorio":true,"visivel_se":{"campo":"situacao","igual":"Paralisado"}}'),
        privado.cf('equipe', 'texto', 'Equipe / encarregado', 'Equipo / encargado', 'Crew / foreman'),
        privado.cf('empresa', 'texto', 'Empresa', 'Empresa', 'Company'),
        privado.cf('fotos', 'fotos', 'Fotografias', 'Fotografías', 'Photos', '{"obrigatorio":true,"min":1,"max":10}'))))
$$;

create or replace function privado.criar_informativos(p_org uuid) returns void
language plpgsql security definer set search_path = public as $$
declare e record; v_area uuid; v_form uuid; v_ver uuid;
begin
  for e in select * from privado.esquemas_informativo() loop
    select id into v_area from areas where organizacao_id = p_org and chave = e.area_chave;
    if v_area is null or exists (select 1 from formularios where organizacao_id = p_org and chave = e.chave) then continue; end if;
    insert into formularios (organizacao_id, area_id, chave, nome_i18n, rascunho, ordem) values (p_org, v_area, e.chave, e.nome, e.esquema, -1)
      returning id into v_form;
    insert into formulario_versoes (organizacao_id, formulario_id, numero, esquema, notas)
      values (p_org, v_form, 1, e.esquema, 'Versão inicial padrão (informativo de campo)') returning id into v_ver;
    update formularios set versao_publicada_id = v_ver where id = v_form;
  end loop;
end $$;

create or replace function privado.t_informativos() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform privado.criar_informativos(new.id);
  return new;
end $$;
drop trigger if exists t_zz_informativos on public.organizacoes;
create trigger t_zz_informativos after insert on public.organizacoes for each row execute function privado.t_informativos();

do $$ declare e record; erros text[]; begin
  for e in select * from privado.esquemas_informativo() loop
    erros := privado.validar_esquema(e.esquema);
    if cardinality(erros) > 0 then raise exception 'Esquema padrão % inválido: %', e.chave, erros; end if;
  end loop;
end $$;

do $$ declare o record; begin
  for o in select id from public.organizacoes loop perform privado.criar_informativos(o.id); end loop;
end $$;

grant execute on all functions in schema privado to authenticated;

-- >>> 20261224000800_modelo_construtora.sql
-- =====================================================================
-- v1.4 — RDO Geral no layout do RDO da construtora
--  * Obra: contrato, cliente, data da ordem de serviço, horário de trabalho.
--  * Atividades: grupo e item (WBS) + catálogo padrão de LT importável.
--  * Estruturas: impedimento da construção por torre.
--  * RDO: comentários da contratada e da contratante.
--  * Condições do dia: pluviometria (mm).
--  * Efetivo do dia: mão de obra direta/indireta e equipamentos, por empresa.
--  * Modelos de relatório: layout "construtora", código e revisão do documento.
-- Aditiva e reexecutável.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Obra: dados do contrato
-- ---------------------------------------------------------------------
alter table public.obras add column if not exists contrato text;
alter table public.obras add column if not exists cliente text;
alter table public.obras add column if not exists data_ordem_servico date;
alter table public.obras add column if not exists horario_trabalho text;
do $$ begin
  alter table public.obras add constraint obras_contrato_tam check (length(coalesce(contrato, '')) <= 120 and length(coalesce(cliente, '')) <= 120
    and length(coalesce(horario_trabalho, '')) <= 40);
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------
-- 2. Atividades: grupo e item (WBS) + catálogo padrão de LT
-- ---------------------------------------------------------------------
alter table public.atividades add column if not exists grupo text;
alter table public.atividades add column if not exists codigo text;
do $$ begin
  alter table public.atividades add constraint atividades_wbs_tam check (length(coalesce(grupo, '')) <= 80 and length(coalesce(codigo, '')) <= 12);
exception when duplicate_object then null; end $$;

create or replace function privado.catalogo_lt() returns table (codigo text, grupo text, chave text, nome text, unidade text, por_estrutura boolean)
language sql immutable as $$
  values
  ('1.1','CANTEIRO DE OBRAS','lt_premoldados','Armação, forma e concretagem de pré-moldados','un',false),
  ('2.1','TOPOGRAFIA','lt_interferencias','Levantamento de interferências','km',false),
  ('2.2','TOPOGRAFIA','lt_conferencia_perfil','Conferência de perfil','km',false),
  ('3.1','ACESSO PARA CONSTRUÇÃO','lt_abertura_acesso','Abertura de acesso','km',false),
  ('3.2','ACESSO PARA CONSTRUÇÃO','lt_placas_acesso','Placas de acesso','torre',true),
  ('3.3','ACESSO PARA CONSTRUÇÃO','lt_manutencao_acessos','Manutenção de acessos','km',false),
  ('4.1','SUPRESSÃO VEGETAL','lt_supressao_torre','Área de torre','torre',true),
  ('4.2','SUPRESSÃO VEGETAL','lt_supressao_faixa','Faixa (vão da torre)','km',false),
  ('5.1','FUNDAÇÕES | ESTAIADAS','lt_est_escavacao','Escavação','torre',true),
  ('5.2','FUNDAÇÕES | ESTAIADAS','lt_est_reaterro','Nivelamento e reaterro pré-moldados','torre',true),
  ('5.3','FUNDAÇÕES | ESTAIADAS','lt_est_perfuracao','Perfuração','torre',true),
  ('5.4','FUNDAÇÕES | ESTAIADAS','lt_est_preparacao','Preparação','torre',true),
  ('5.5','FUNDAÇÕES | ESTAIADAS','lt_est_concretagem','Concretagem','torre',true),
  ('6.1','FUNDAÇÕES | AUTOPORTANTES','lt_aut_armacao','Corte | Dobra | Armação','torre',true),
  ('6.2','FUNDAÇÕES | AUTOPORTANTES','lt_aut_escavacao','Perfuração/escavação','torre',true),
  ('6.3','FUNDAÇÕES | AUTOPORTANTES','lt_aut_preparacao','Preparação','torre',true),
  ('6.4','FUNDAÇÕES | AUTOPORTANTES','lt_aut_concretagem','Concretagem','torre',true),
  ('7.1','ATERRAMENTO','lt_contrapeso','Instalação de contrapeso','torre',true),
  ('7.2','ATERRAMENTO','lt_resistividade','Medição de resistividade','torre',true),
  ('8.1','PÁTIO DE FERRAGENS','lt_corte_estais','Corte de estais','torre',true),
  ('8.2','PÁTIO DE FERRAGENS','lt_transporte_estruturas','Transporte de estruturas','torre',true),
  ('9.1','MONTAGEM ESTAIADA','lt_est_premontagem','Pré-montagem','torre',true),
  ('9.2','MONTAGEM ESTAIADA','lt_est_revisao_solo','Revisão no solo','torre',true),
  ('9.3','MONTAGEM ESTAIADA','lt_est_icamento','Içamento','torre',true),
  ('10.1','MONTAGEM AUTOPORTANTE','lt_aut_premontagem','Pré-montagem','torre',true),
  ('10.2','MONTAGEM AUTOPORTANTE','lt_aut_revisao_solo','Revisão no solo','torre',true),
  ('10.3','MONTAGEM AUTOPORTANTE','lt_aut_icamento','Içamento e montagem manual','torre',true),
  ('10.4','MONTAGEM AUTOPORTANTE','lt_aut_revisao','Revisão','torre',true),
  ('11.1.1','LANÇAMENTO | PREPARAÇÃO','lt_cavaletes','Instalação de cavaletes / proteção de cerca','torre',true),
  ('11.1.2','LANÇAMENTO | PREPARAÇÃO','lt_praca_lancamento','Praça de lançamento','torre',true),
  ('11.2.1','LANÇAMENTO | PARA-RAIOS','lt_pr_pilotinho','Pilotinho','km',false),
  ('11.2.2','LANÇAMENTO | PARA-RAIOS','lt_pr_lancamento','Lançamento','km',false),
  ('11.2.3','LANÇAMENTO | PARA-RAIOS','lt_pr_nivelamento','Nivelamento','km',false),
  ('11.2.4','LANÇAMENTO | PARA-RAIOS','lt_pr_grampeacao','Grampeação','torre',true),
  ('11.2.5','LANÇAMENTO | PARA-RAIOS','lt_pr_ancoragem','Ancoragem','torre',true),
  ('11.2.6','LANÇAMENTO | PARA-RAIOS','lt_pr_amortecedor','Amortecedor','torre',true),
  ('11.3.1','LANÇAMENTO | OPGW','lt_opgw_pilotinho','Pilotinho','km',false),
  ('11.3.2','LANÇAMENTO | OPGW','lt_opgw_lancamento','Lançamento','km',false),
  ('11.3.3','LANÇAMENTO | OPGW','lt_opgw_nivelamento','Nivelamento','km',false),
  ('11.3.4','LANÇAMENTO | OPGW','lt_opgw_ancoragem','Ancoragem','torre',true),
  ('11.3.5','LANÇAMENTO | OPGW','lt_opgw_grampeacao','Grampeação','torre',true),
  ('11.3.6','LANÇAMENTO | OPGW','lt_opgw_caixa_emenda','Caixa de emenda','torre',true),
  ('11.3.7','LANÇAMENTO | OPGW','lt_opgw_descida','Descida do cabo','torre',true),
  ('11.3.8','LANÇAMENTO | OPGW','lt_opgw_amortecedor','Amortecedor','torre',true),
  ('11.4.1','LANÇAMENTO | CONDUTOR','lt_cond_piloto','Cabo piloto','km',false),
  ('11.4.2','LANÇAMENTO | CONDUTOR','lt_cond_lancamento','Lançamento','km',false),
  ('11.4.3','LANÇAMENTO | CONDUTOR','lt_cond_nivelamento','Nivelamento','km',false),
  ('11.4.4','LANÇAMENTO | CONDUTOR','lt_cond_grampeacao','Grampeação','torre',true),
  ('11.4.5','LANÇAMENTO | CONDUTOR','lt_cond_ancoragem','Ancoragem','torre',true),
  ('11.4.6','LANÇAMENTO | CONDUTOR','lt_cond_amortecedor','Amortecedor','torre',true),
  ('11.4.7','LANÇAMENTO | CONDUTOR','lt_cond_espacador','Espaçador','km',false),
  ('11.4.8','LANÇAMENTO | CONDUTOR','lt_cond_jumper','Jumper','torre',true),
  ('12.1','SERVIÇOS FINAIS','lt_sinalizacao_aerea','Sinalização aérea - pintura de torre','torre',true),
  ('12.2','SERVIÇOS FINAIS','lt_esferas','Esferas / ave fauna','torre',true),
  ('12.3','SERVIÇOS FINAIS','lt_placas_sinalizacao','Placas de sinalização','torre',true),
  ('12.4','SERVIÇOS FINAIS','lt_revisao_cabos','Revisão final cabos','km',false),
  ('12.5','SERVIÇOS FINAIS','lt_revisao_torre','Revisão final torre','torre',true),
  ('13.1','ENTREGA DA LINHA','lt_revisao_solo_prad','Revisão final solo / PRAD','torre',true),
  ('13.2','ENTREGA DA LINHA','lt_comissionado','Comissionado','torre',true)
$$;

-- Importa o catálogo (só o que falta; não mexe no que o administrador já ajustou)
create or replace function public.importar_catalogo_lt(p_org uuid) returns int
language plpgsql security definer set search_path = public as $$
declare v_area uuid; n int;
begin
  if not privado.pode_org('admin.atividades', p_org) then raise exception 'Sem permissão' using errcode = '42501'; end if;
  select id into v_area from areas where organizacao_id = p_org and chave = 'engenharia' and excluido_em is null;
  if v_area is null then raise exception 'A organização não tem a área Engenharia' using errcode = '22023'; end if;
  insert into atividades (organizacao_id, area_id, chave, nome_i18n, unidade, por_estrutura, ordem, grupo, codigo)
  select p_org, v_area, c.chave, jsonb_build_object('pt-BR', c.nome), c.unidade, c.por_estrutura, 100 + row_number() over (), c.grupo, c.codigo
    from privado.catalogo_lt() c
  on conflict (organizacao_id, chave) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------------------------------------------------------------------
-- 3. Impedimento da construção por torre
-- ---------------------------------------------------------------------
alter table public.estruturas add column if not exists impedimento text;
do $$ begin
  alter table public.estruturas add constraint estruturas_impedimento check (impedimento is null or impedimento in
    ('projeto','fundiario','equipe_campo','situacao_combinada','ambiental'));
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------
-- 4. Comentários do RDO (contratada / contratante)
-- ---------------------------------------------------------------------
alter table public.rdos add column if not exists comentario_contratada text;
alter table public.rdos add column if not exists comentario_contratante text;

create or replace function public.salvar_comentarios_rdo(p_rdo uuid, p_contratada text, p_contratante text) returns void
language plpgsql security definer set search_path = public as $$
declare r rdos;
begin
  select * into r from rdos where id = p_rdo for update;
  if not found then raise exception 'RDO não encontrado' using errcode = 'P0002'; end if;
  if not (privado.pode('rdo.consolidar', r.obra_id) or privado.pode('rdo.ver_geral', r.obra_id)) then
    raise exception 'Sem permissão' using errcode = '42501';
  end if;
  if r.status <> 'em_preenchimento' then raise exception 'RDO não está em preenchimento' using errcode = '22023'; end if;
  update rdos set comentario_contratada = nullif(left(trim(p_contratada), 3000), ''),
                  comentario_contratante = nullif(left(trim(p_contratante), 3000), '') where id = r.id;
end $$;

-- ---------------------------------------------------------------------
-- 5. Pluviometria nas condições do dia
-- ---------------------------------------------------------------------
alter table public.condicoes_dia add column if not exists pluviometria_mm numeric(6,1);
do $$ begin
  alter table public.condicoes_dia add constraint condicoes_pluviometria check (pluviometria_mm is null or pluviometria_mm between 0 and 1000);
exception when duplicate_object then null; end $$;

create or replace function public.salvar_condicoes(
  p_id uuid, p_obra uuid, p_data date, p_area uuid, p_dados jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o obras; v_rdo rdos; v_id uuid; v_ef int; v_pl numeric;
begin
  select * into o from obras where id = p_obra and excluido_em is null;
  if o.id is null or not exists (select 1 from areas where id = p_area and organizacao_id = o.organizacao_id) then
    raise exception 'Obra ou área inválida' using errcode = '22023';
  end if;
  if not privado.pode('registro.preencher', p_obra, p_area) then
    raise exception 'Sem permissão para registrar condições nesta área' using errcode = '42501';
  end if;
  if p_data > (now() at time zone 'America/Sao_Paulo')::date + 1 then
    raise exception 'Data no futuro' using errcode = '22023';
  end if;
  select * into v_rdo from rdos where obra_id = p_obra and data = p_data and excluido_em is null;
  if v_rdo.id is not null and v_rdo.status <> 'em_preenchimento' then
    raise exception 'O RDO deste dia já foi consolidado: peça a reabertura para alterar' using errcode = '22023';
  end if;
  v_ef := nullif(p_dados->>'efetivo', '')::int;
  v_pl := nullif(p_dados->>'pluviometria_mm', '')::numeric;
  select id into v_id from condicoes_dia
   where obra_id = p_obra and data = p_data and area_id = p_area and autor_id = auth.uid() and excluido_em is null for update;
  if v_id is null then
    insert into condicoes_dia (id, organizacao_id, obra_id, data, area_id, autor_id, clima_manha, clima_tarde, condicao, efetivo, pluviometria_mm, observacao, atualizado_por)
    values (p_id, o.organizacao_id, p_obra, p_data, p_area, auth.uid(), nullif(p_dados->>'clima_manha', ''), nullif(p_dados->>'clima_tarde', ''),
            nullif(p_dados->>'condicao', ''), v_ef, v_pl, nullif(left(trim(p_dados->>'observacao'), 500), ''), auth.uid())
    on conflict (id) do nothing;
    v_id := p_id;
  else
    update condicoes_dia set clima_manha = nullif(p_dados->>'clima_manha', ''), clima_tarde = nullif(p_dados->>'clima_tarde', ''),
                             condicao = nullif(p_dados->>'condicao', ''), efetivo = v_ef, pluviometria_mm = v_pl,
                             observacao = nullif(left(trim(p_dados->>'observacao'), 500), ''), atualizado_por = auth.uid()
     where id = v_id;
  end if;
  return jsonb_build_object('situacao', 'ok', 'id', v_id);
end $$;

-- ---------------------------------------------------------------------
-- 6. Efetivo do dia: mão de obra (direta/indireta) e equipamentos
-- Cada pessoa informa a sua lista do dia; o RDO Geral soma por empresa + função.
-- ---------------------------------------------------------------------
create table if not exists public.efetivo_dia (
  id uuid primary key default gen_random_uuid(),
  organizacao_id uuid not null references public.organizacoes(id),
  obra_id uuid not null references public.obras(id),
  data date not null,
  autor_id uuid not null,
  categoria text not null check (categoria in ('indireta','direta','equipamento')),
  empresa text not null check (length(trim(empresa)) between 1 and 80),
  descricao text not null check (length(trim(descricao)) between 1 and 120),
  quantidade int not null check (quantidade between 1 and 5000),
  ordem int not null default 0,
  atualizado_por uuid,
  criado_em timestamptz not null default now(), criado_por uuid,
  atualizado_em timestamptz not null default now(), recebido_em timestamptz not null default now(),
  excluido_em timestamptz
);
create index if not exists efetivo_obra_data on public.efetivo_dia(obra_id, data) where excluido_em is null;

do $$
begin
  execute 'drop trigger if exists t_carimbar on public.efetivo_dia';
  execute 'create trigger t_carimbar before insert or update on public.efetivo_dia for each row execute function privado.carimbar()';
  execute 'drop trigger if exists t_auditar on public.efetivo_dia';
  execute 'create trigger t_auditar after insert or update or delete on public.efetivo_dia for each row execute function privado.auditar()';
  execute 'alter table public.efetivo_dia enable row level security';
  execute 'revoke all on public.efetivo_dia from anon, public';
  execute 'grant all on public.efetivo_dia to service_role';
  execute 'grant select on public.efetivo_dia to authenticated';
end $$;
drop policy if exists efet_sel on public.efetivo_dia;
create policy efet_sel on public.efetivo_dia for select to authenticated
  using (privado.ver_lancamento(obra_id, null, autor_id));

-- Substitui a lista do autor no dia (reenviar a mesma lista dá o mesmo resultado).
-- Linhas antigas ficam com exclusão lógica (histórico preservado).
create or replace function public.salvar_efetivo(p_obra uuid, p_data date, p_linhas jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare o obras; v_rdo rdos; l jsonb; i int := 0;
begin
  select * into o from obras where id = p_obra and excluido_em is null;
  if o.id is null then raise exception 'Obra inválida' using errcode = '22023'; end if;
  if not privado.pode('registro.preencher', p_obra) then raise exception 'Sem permissão para informar efetivo nesta obra' using errcode = '42501'; end if;
  if p_data > (now() at time zone 'America/Sao_Paulo')::date + 1 then raise exception 'Data no futuro' using errcode = '22023'; end if;
  if jsonb_typeof(p_linhas) <> 'array' or jsonb_array_length(p_linhas) > 200 then raise exception 'Lista de efetivo inválida' using errcode = '22023'; end if;
  select * into v_rdo from rdos where obra_id = p_obra and data = p_data and excluido_em is null;
  if v_rdo.id is not null and v_rdo.status <> 'em_preenchimento' then
    raise exception 'O RDO deste dia já foi consolidado: peça a reabertura para alterar' using errcode = '22023';
  end if;
  update efetivo_dia set excluido_em = now(), atualizado_por = auth.uid()
   where obra_id = p_obra and data = p_data and autor_id = auth.uid() and excluido_em is null;
  for l in select * from jsonb_array_elements(p_linhas) loop
    i := i + 1;
    insert into efetivo_dia (organizacao_id, obra_id, data, autor_id, categoria, empresa, descricao, quantidade, ordem, atualizado_por)
    values (o.organizacao_id, p_obra, p_data, auth.uid(), l->>'categoria', upper(trim(l->>'empresa')), upper(trim(l->>'descricao')),
            (l->>'quantidade')::int, i, auth.uid());
  end loop;
  return i;
end $$;

-- ---------------------------------------------------------------------
-- 7. Modelos de relatório: layout, código e revisão do documento
-- ---------------------------------------------------------------------
create or replace function privado.validar_config_relatorio() returns trigger
language plpgsql as $$
declare c jsonb := new.config; k text; v jsonb;
begin
  if jsonb_typeof(c) <> 'object' then raise exception 'Configuração do modelo inválida' using errcode = '22023'; end if;
  for k in select jsonb_object_keys(c) loop
    if k not in ('titulo','subtitulo','rodape','areas','secoes','fotos_por_linha','assinaturas','layout','codigo_documento','revisao_documento') then
      raise exception 'Item desconhecido na configuração: %', k using errcode = '22023';
    end if;
  end loop;
  if length(coalesce(c->>'titulo', '')) > 120 or length(coalesce(c->>'subtitulo', '')) > 200 or length(coalesce(c->>'rodape', '')) > 300 then
    raise exception 'Título, subtítulo ou rodapé longo demais' using errcode = '22023';
  end if;
  if c ? 'layout' and (c->>'layout') not in ('padrao','construtora') then
    raise exception 'Layout do relatório inválido' using errcode = '22023';
  end if;
  if length(coalesce(c->>'codigo_documento', '')) > 40 or length(coalesce(c->>'revisao_documento', '')) > 10 then
    raise exception 'Código ou revisão do documento longo demais' using errcode = '22023';
  end if;
  if c ? 'areas' and jsonb_typeof(c->'areas') not in ('array','null') then
    raise exception 'Áreas do modelo devem ser uma lista' using errcode = '22023';
  end if;
  if jsonb_typeof(c->'areas') = 'array' then
    for v in select * from jsonb_array_elements(c->'areas') loop
      if jsonb_typeof(v) <> 'string' or not exists (select 1 from areas where organizacao_id = new.organizacao_id and chave = v #>> '{}') then
        raise exception 'Área inexistente no modelo: %', v #>> '{}' using errcode = '22023';
      end if;
    end loop;
  end if;
  if c ? 'secoes' then
    if jsonb_typeof(c->'secoes') <> 'object' then raise exception 'Seções do modelo inválidas' using errcode = '22023'; end if;
    for k, v in select * from jsonb_each(c->'secoes') loop
      if k not in ('quadro_areas','registros','fotos','producao','ocorrencias','historico','assinaturas') or jsonb_typeof(v) <> 'boolean' then
        raise exception 'Seção inválida no modelo: %', k using errcode = '22023';
      end if;
    end loop;
  end if;
  if c ? 'fotos_por_linha' and (c->>'fotos_por_linha') not in ('1','2','3') then
    raise exception 'Fotos por linha deve ser 1, 2 ou 3' using errcode = '22023';
  end if;
  if c ? 'assinaturas' then
    if jsonb_typeof(c->'assinaturas') <> 'array' or jsonb_array_length(c->'assinaturas') > 4 then
      raise exception 'Informe até 4 campos de assinatura' using errcode = '22023';
    end if;
    for v in select * from jsonb_array_elements(c->'assinaturas') loop
      if jsonb_typeof(v) <> 'string' or length(v #>> '{}') not between 1 and 120 then
        raise exception 'Campo de assinatura inválido' using errcode = '22023';
      end if;
    end loop;
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------
-- 8. Versão consolidada guarda também efetivo e impedimentos
-- ---------------------------------------------------------------------
create or replace function privado.snapshot_rdo(p_rdo uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'rdo', to_jsonb(r) - 'excluido_em',
    'obra', (select jsonb_build_object('id', o.id, 'codigo', o.codigo, 'nome', o.nome, 'contrato', o.contrato, 'cliente', o.cliente,
                                       'data_ordem_servico', o.data_ordem_servico, 'inicio', o.inicio_previsto, 'termino', o.termino_previsto,
                                       'horario_trabalho', o.horario_trabalho) from obras o where o.id = r.obra_id),
    'areas', (select coalesce(jsonb_agg(jsonb_build_object(
        'rdo_area', to_jsonb(ra), 'area', jsonb_build_object('chave', a.chave, 'nome', a.nome_i18n),
        'sem_atividade', privado.area_sem_atividade(ra),
        'registros', (select coalesce(jsonb_agg(jsonb_build_object(
            'id', g.id, 'dados', g.dados, 'revisao', g.revisao, 'autor_id', g.autor_id,
            'formulario_versao_id', g.formulario_versao_id,
            'anexos', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'campo', x.campo_chave, 'path', x.storage_path, 'sha256', x.sha256)), '[]')
                         from anexos x where x.registro_id = g.id and x.excluido_em is null)) order by g.criado_em), '[]')
          from registros g where g.rdo_area_id = ra.id and g.excluido_em is null),
        'producao', (select coalesce(jsonb_agg(jsonb_build_object(
            'id', p.id, 'atividade', atv.chave, 'codigo', atv.codigo, 'unidade', atv.unidade, 'estrutura', e.numero, 'quantidade', p.quantidade,
            'observacao', p.observacao, 'autor_id', p.autor_id) order by p.criado_em), '[]')
          from producao p join atividades atv on atv.id = p.atividade_id left join estruturas e on e.id = p.estrutura_id
         where p.rdo_area_id = ra.id and p.excluido_em is null),
        'condicoes', (select coalesce(jsonb_agg(jsonb_build_object(
            'autor_id', c.autor_id, 'clima_manha', c.clima_manha, 'clima_tarde', c.clima_tarde, 'condicao', c.condicao,
            'efetivo', c.efetivo, 'pluviometria_mm', c.pluviometria_mm, 'observacao', c.observacao) order by c.criado_em), '[]')
          from condicoes_dia c where c.obra_id = r.obra_id and c.data = r.data and c.area_id = ra.area_id and c.excluido_em is null)
      ) order by a.ordem), '[]')
      from rdo_areas ra join areas a on a.id = ra.area_id where ra.rdo_id = r.id),
    'efetivo', (select coalesce(jsonb_agg(jsonb_build_object('categoria', f.categoria, 'empresa', f.empresa, 'descricao', f.descricao,
                                                             'quantidade', f.quantidade, 'autor_id', f.autor_id) order by f.categoria, f.empresa, f.descricao), '[]')
      from efetivo_dia f where f.obra_id = r.obra_id and f.data = r.data and f.excluido_em is null),
    'impedimentos', jsonb_build_object(
      'total', (select count(*) from estruturas where obra_id = r.obra_id and excluido_em is null),
      'por_tipo', coalesce((select jsonb_object_agg(t.impedimento, t.n) from (select impedimento, count(*) n from estruturas
                             where obra_id = r.obra_id and excluido_em is null and impedimento is not null group by 1) t), '{}'::jsonb)),
    'ocorrencias', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', oc.id, 'tipo', oc.tipo, 'categoria', oc.categoria, 'gravidade', oc.gravidade, 'titulo', oc.titulo,
        'status', oc.status, 'prazo', oc.prazo, 'area_id', oc.area_id, 'revisao', oc.revisao) order by oc.criado_em), '[]')
      from ocorrencias oc where oc.obra_id = r.obra_id and oc.data_ocorrencia = r.data and oc.excluido_em is null),
    'gerado_em', now())
  from rdos r where r.id = p_rdo
$$;

revoke execute on function public.importar_catalogo_lt(uuid), public.salvar_comentarios_rdo(uuid, text, text),
  public.salvar_efetivo(uuid, date, jsonb) from anon, public;
grant execute on function public.importar_catalogo_lt(uuid), public.salvar_comentarios_rdo(uuid, text, text),
  public.salvar_efetivo(uuid, date, jsonb) to authenticated;
grant execute on all functions in schema privado to authenticated;

-- >>> 20261224000900_area_sempre_aberta.sql
-- =====================================================================
-- v1.5 — Área nunca trava para novos lançamentos enquanto o RDO do dia
-- estiver em preenchimento (outra torre, outra frente, outro fiscal).
-- Lançamento novo numa área já aprovada devolve a área para
-- "em preenchimento" (fica no histórico) e ela é enviada/aprovada de novo.
-- Só a consolidação e o fechamento do RDO travam o dia.
-- Aditiva e reexecutável.
-- =====================================================================
create or replace function privado.area_editavel(p_rdo_area uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from rdo_areas ra join rdos r on r.id = ra.rdo_id
                  where ra.id = p_rdo_area and r.status = 'em_preenchimento')
$$;
grant execute on all functions in schema privado to authenticated;

-- Foto nova num registro de área já enviada/aprovada também devolve a área
create or replace function privado.reabrir_area_por_anexo() returns trigger
language plpgsql security definer set search_path = public as $$
declare ra rdo_areas;
begin
  select a.* into ra from rdo_areas a join registros g on g.rdo_area_id = a.id where g.id = new.registro_id for update of a;
  if ra.status in ('pendente_validacao','revisado','aprovado') then
    update rdo_areas set status = 'em_preenchimento', sem_ocorrencia = false, revisado_por = null, revisado_em = null,
                         aprovado_por = null, aprovado_em = null where id = ra.id;
    perform privado.transicao(ra.organizacao_id, ra.obra_id, 'rdo_area', ra.id, ra.status, 'em_preenchimento',
                              'Nova foto após o envio: enviar a área de novo');
  end if;
  return new;
end $$;
drop trigger if exists t_zz_reabrir_area on public.anexos;
create trigger t_zz_reabrir_area after insert on public.anexos for each row execute function privado.reabrir_area_por_anexo();
grant execute on all functions in schema privado to authenticated;

-- >>> 20261225000100_rdo_unico.sql
-- =====================================================================
-- v2.0 — RDO único do dia
--  1. rdos: condições do dia, observações gerais e comentários por bloco,
--     um por RDO, com controle de quem alterou cada campo.
--  2. Efetivo e equipamentos: uma lista única por RDO.
--  3. registros.nucleo: dados comuns de toda atividade (atividade, torre,
--     frente, quantidades, situação, recursos, paralisação). A produção é
--     calculada a partir deles; a mesma torre pode ter a atividade em vários
--     dias e só conta como produzida quando concluída.
--  4. Formulário complementar por área (campos próprios dentro da atividade).
--  5. Ocorrências: tipo "impedimento", quantidade de torres e frente.
--  6. Blocos da obra (tabela trechos) e catálogos de atividades por bloco.
--  7. Logomarcas: organização, construtora e modelo de relatório.
-- Aditiva e reexecutável: nenhum dado existente é apagado.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Condições do dia no RDO
-- ---------------------------------------------------------------------
alter table public.rdos add column if not exists clima_manha text;
alter table public.rdos add column if not exists clima_tarde text;
alter table public.rdos add column if not exists condicao text;
alter table public.rdos add column if not exists pluviometria_mm numeric(6,1);
alter table public.rdos add column if not exists horario_trabalho text;
alter table public.rdos add column if not exists observacoes_gerais text;
alter table public.rdos add column if not exists comentarios_blocos jsonb not null default '{}'::jsonb;
alter table public.rdos add column if not exists sem_ocorrencias jsonb not null default '{}'::jsonb;
alter table public.rdos add column if not exists dia_revisao int not null default 0;
alter table public.rdos add column if not exists dia_alteracoes jsonb not null default '{}'::jsonb;
alter table public.rdos add column if not exists efetivo_revisao int not null default 0;
alter table public.rdos add column if not exists efetivo_por uuid;
alter table public.rdos add column if not exists efetivo_em timestamptz;
do $$ begin
  alter table public.rdos add constraint rdos_dia_valores check (
    (clima_manha is null or clima_manha in ('bom','nublado','chuva','chuva_forte'))
    and (clima_tarde is null or clima_tarde in ('bom','nublado','chuva','chuva_forte'))
    and (condicao is null or condicao in ('praticavel','parcial','impraticavel'))
    and (pluviometria_mm is null or pluviometria_mm between 0 and 1000)
    and length(coalesce(horario_trabalho, '')) <= 40 and length(coalesce(observacoes_gerais, '')) <= 3000);
exception when duplicate_object then null; end $$;

-- Aproveita o que os fiscais já informaram por área (vale o pior clima e a maior chuva do dia)
update public.rdos r set
  clima_manha = coalesce(r.clima_manha, x.manha), clima_tarde = coalesce(r.clima_tarde, x.tarde),
  condicao = coalesce(r.condicao, x.cond), pluviometria_mm = coalesce(r.pluviometria_mm, x.pl),
  observacoes_gerais = coalesce(r.observacoes_gerais, x.obs)
from (select c.obra_id, c.data,
        (array_agg(c.clima_manha order by array_position(array['chuva_forte','chuva','nublado','bom'], c.clima_manha)) filter (where c.clima_manha is not null))[1] manha,
        (array_agg(c.clima_tarde order by array_position(array['chuva_forte','chuva','nublado','bom'], c.clima_tarde)) filter (where c.clima_tarde is not null))[1] tarde,
        (array_agg(c.condicao order by array_position(array['impraticavel','parcial','praticavel'], c.condicao)) filter (where c.condicao is not null))[1] cond,
        max(c.pluviometria_mm) pl, left(string_agg(c.observacao, E'\n' order by c.criado_em), 3000) obs
      from public.condicoes_dia c where c.excluido_em is null group by 1, 2) x
where x.obra_id = r.obra_id and x.data = r.data and r.dia_revisao = 0;

-- Grava só os campos enviados. Conflito: o campo foi alterado por outra pessoa
-- depois da versão que este aparelho conhecia.
create or replace function public.salvar_dia(p_obra uuid, p_data date, p_dados jsonb, p_base int, p_client_op uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_ja jsonb; v_id uuid; r rdos; k text; v jsonb; t text; v_area uuid; v_bloco uuid; v_lado text; conf jsonb := '{}'; v_res jsonb; v_rev int;
begin
  select resultado into v_ja from sync_operacoes where client_op_id = p_client_op and usuario_id = auth.uid();
  if found then return v_ja; end if;
  if jsonb_typeof(p_dados) <> 'object' or pg_column_size(p_dados) > 60000 then raise exception 'Dados inválidos' using errcode = '22023'; end if;
  if not privado.pode('registro.preencher', p_obra) and not privado.pode('rdo.consolidar', p_obra) and not privado.pode('rdo.ver_geral', p_obra) then
    raise exception 'Sem permissão para preencher o RDO desta obra' using errcode = '42501';
  end if;
  select id into v_id from rdos where obra_id = p_obra and data = p_data;
  if v_id is null then v_id := public.abrir_rdo(p_obra, p_data); end if;
  select * into r from rdos where id = v_id for update;
  if r.status <> 'em_preenchimento' then raise exception 'O RDO deste dia já foi consolidado: peça a reabertura para alterar' using errcode = '22023'; end if;

  for k in select jsonb_object_keys(p_dados) loop
    if coalesce((r.dia_alteracoes->k->>'rev')::int, 0) > p_base and (r.dia_alteracoes->k->>'por')::uuid is distinct from auth.uid() then
      conf := conf || jsonb_build_object(k, true);
    end if;
  end loop;
  if conf <> '{}' then return jsonb_build_object('situacao', 'conflito', 'revisao', r.dia_revisao, 'dados', privado.dia_json(r)); end if;

  v_rev := r.dia_revisao + 1;
  for k, v in select * from jsonb_each(p_dados) loop
    t := nullif(trim(v #>> '{}'), '');
    if k in ('clima_manha','clima_tarde','condicao','pluviometria_mm','horario_trabalho','observacoes_gerais') then
      if not privado.pode('registro.preencher', p_obra) then raise exception 'Sem permissão para preencher as condições do dia' using errcode = '42501'; end if;
      case k when 'clima_manha' then r.clima_manha := t; when 'clima_tarde' then r.clima_tarde := t; when 'condicao' then r.condicao := t;
             when 'pluviometria_mm' then r.pluviometria_mm := t::numeric; when 'horario_trabalho' then r.horario_trabalho := t;
             else r.observacoes_gerais := t; end case;
    elsif k in ('comentario_contratada','comentario_contratante') or k ~ '^comentario:[0-9a-f-]{36}:(contratada|contratante)$' then
      if not (privado.pode('rdo.consolidar', p_obra) or privado.pode('rdo.ver_geral', p_obra)) then
        raise exception 'Sem permissão para editar os comentários do RDO' using errcode = '42501';
      end if;
      t := left(t, 3000);
      if k = 'comentario_contratada' then r.comentario_contratada := t;
      elsif k = 'comentario_contratante' then r.comentario_contratante := t;
      else
        v_bloco := split_part(k, ':', 2)::uuid; v_lado := split_part(k, ':', 3);
        if not exists (select 1 from trechos where id = v_bloco and obra_id = p_obra) then raise exception 'Bloco de outra obra' using errcode = '22023'; end if;
        r.comentarios_blocos := jsonb_set(r.comentarios_blocos, array[v_bloco::text], coalesce(r.comentarios_blocos->v_bloco::text, '{}') || jsonb_build_object(v_lado, t));
      end if;
    elsif k ~ '^sem_ocorrencia:[0-9a-f-]{36}$' then
      v_area := split_part(k, ':', 2)::uuid;
      if not privado.pode('registro.preencher', p_obra, v_area) then raise exception 'Sem permissão nesta área' using errcode = '42501'; end if;
      if coalesce((v #>> '{}')::boolean, false) then
        if exists (select 1 from ocorrencias where obra_id = p_obra and area_id = v_area and data_ocorrencia = p_data and status <> 'cancelada' and excluido_em is null) then
          raise exception 'Há ocorrência registrada nesta área e data' using errcode = '22023';
        end if;
        r.sem_ocorrencias := r.sem_ocorrencias || jsonb_build_object(v_area, jsonb_build_object('por', auth.uid(), 'em', now()));
      else r.sem_ocorrencias := r.sem_ocorrencias - v_area::text; end if;
    else raise exception 'Campo desconhecido: %', k using errcode = '22023'; end if;
    r.dia_alteracoes := r.dia_alteracoes || jsonb_build_object(k, jsonb_build_object('rev', v_rev, 'por', auth.uid(), 'em', now()));
  end loop;
  update rdos set clima_manha = r.clima_manha, clima_tarde = r.clima_tarde, condicao = r.condicao, pluviometria_mm = r.pluviometria_mm,
    horario_trabalho = r.horario_trabalho, observacoes_gerais = r.observacoes_gerais, comentario_contratada = r.comentario_contratada,
    comentario_contratante = r.comentario_contratante, comentarios_blocos = r.comentarios_blocos, sem_ocorrencias = r.sem_ocorrencias,
    dia_alteracoes = r.dia_alteracoes, dia_revisao = v_rev where id = r.id;
  v_res := jsonb_build_object('situacao', 'ok', 'revisao', v_rev, 'rdo_id', r.id);
  insert into sync_operacoes (client_op_id, usuario_id, tipo, resultado) values (p_client_op, auth.uid(), 'salvar_dia', v_res);
  return v_res;
end $$;

create or replace function privado.dia_json(r public.rdos) returns jsonb language sql stable as $$
  select jsonb_strip_nulls(jsonb_build_object('clima_manha', r.clima_manha, 'clima_tarde', r.clima_tarde, 'condicao', r.condicao,
    'pluviometria_mm', r.pluviometria_mm, 'horario_trabalho', r.horario_trabalho, 'observacoes_gerais', r.observacoes_gerais,
    'comentario_contratada', r.comentario_contratada, 'comentario_contratante', r.comentario_contratante))
    || coalesce((select jsonb_object_agg('comentario:' || b.key || ':' || l.key, l.value) from jsonb_each(r.comentarios_blocos) b, jsonb_each(b.value) l), '{}')
    || coalesce((select jsonb_object_agg('sem_ocorrencia:' || s.key, true) from jsonb_each(r.sem_ocorrencias) s), '{}')
$$;

-- Ocorrência nova derruba a declaração "não houve ocorrência" da área no dia
create or replace function privado.ocorrencia_derruba_declaracao() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.excluido_em is null and new.status <> 'cancelada' then
    update rdos set sem_ocorrencias = sem_ocorrencias - new.area_id::text
     where obra_id = new.obra_id and data = new.data_ocorrencia and sem_ocorrencias ? new.area_id::text and status = 'em_preenchimento';
  end if;
  return new;
end $$;
drop trigger if exists t_zz_declaracao on public.ocorrencias;
create trigger t_zz_declaracao after insert or update on public.ocorrencias for each row execute function privado.ocorrencia_derruba_declaracao();

-- ---------------------------------------------------------------------
-- 2. Efetivo e equipamentos: lista única por RDO
-- ---------------------------------------------------------------------
drop policy if exists efet_sel on public.efetivo_dia;
create policy efet_sel on public.efetivo_dia for select to authenticated
  using (privado.pode('registro.ver', obra_id) or privado.pode('rdo.ver_geral', obra_id));

create or replace function public.salvar_efetivo_rdo(p_obra uuid, p_data date, p_linhas jsonb, p_base int, p_client_op uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_ja jsonb; v_id uuid; r rdos; o obras; l jsonb; i int := 0; v_res jsonb;
begin
  select resultado into v_ja from sync_operacoes where client_op_id = p_client_op and usuario_id = auth.uid();
  if found then return v_ja; end if;
  if not privado.pode('registro.preencher', p_obra) then raise exception 'Sem permissão para informar efetivo nesta obra' using errcode = '42501'; end if;
  if jsonb_typeof(p_linhas) <> 'array' or jsonb_array_length(p_linhas) > 300 then raise exception 'Lista de efetivo inválida' using errcode = '22023'; end if;
  v_id := public.abrir_rdo(p_obra, p_data);
  select * into r from rdos where id = v_id for update;
  if r.status <> 'em_preenchimento' then raise exception 'O RDO deste dia já foi consolidado: peça a reabertura para alterar' using errcode = '22023'; end if;
  if r.efetivo_revisao <> coalesce(p_base, r.efetivo_revisao) and r.efetivo_por is distinct from auth.uid() then
    return jsonb_build_object('situacao', 'conflito', 'revisao', r.efetivo_revisao);
  end if;
  if (select count(*) <> count(distinct (x->>'categoria', upper(trim(x->>'empresa')), upper(trim(x->>'descricao')))) from jsonb_array_elements(p_linhas) x) then
    raise exception 'Há linhas repetidas no efetivo (mesma empresa e função)' using errcode = '22023';
  end if;
  select * into o from obras where id = p_obra;
  update efetivo_dia set excluido_em = now(), atualizado_por = auth.uid() where obra_id = p_obra and data = p_data and excluido_em is null;
  for l in select * from jsonb_array_elements(p_linhas) loop
    i := i + 1;
    insert into efetivo_dia (organizacao_id, obra_id, data, autor_id, categoria, empresa, descricao, quantidade, ordem, atualizado_por)
    values (o.organizacao_id, p_obra, p_data, auth.uid(), l->>'categoria', upper(trim(l->>'empresa')), upper(trim(l->>'descricao')), (l->>'quantidade')::int, i, auth.uid());
  end loop;
  update rdos set efetivo_revisao = efetivo_revisao + 1, efetivo_por = auth.uid(), efetivo_em = now() where id = v_id returning * into r;
  v_res := jsonb_build_object('situacao', 'ok', 'revisao', r.efetivo_revisao);
  insert into sync_operacoes (client_op_id, usuario_id, tipo, resultado) values (p_client_op, auth.uid(), 'salvar_efetivo', v_res);
  return v_res;
end $$;

-- Aparelho ainda na versão anterior: grava na mesma lista única
create or replace function public.salvar_efetivo(p_obra uuid, p_data date, p_linhas jsonb) returns int
language plpgsql security definer set search_path = public as $$
begin
  perform public.salvar_efetivo_rdo(p_obra, p_data, p_linhas, null, gen_random_uuid());
  return jsonb_array_length(p_linhas);
end $$;

-- ---------------------------------------------------------------------
-- 3. Blocos da obra e catálogos de atividades
-- ---------------------------------------------------------------------
alter table public.trechos add column if not exists catalogo text;
alter table public.obras add column if not exists catalogo text;
alter table public.atividades add column if not exists catalogo text;

create or replace function privado.catalogo_construtora() returns table (catalogo text, codigo text, grupo text, nome text, unidade text, por_estrutura boolean)
language sql immutable as $$
  values
  ('construtora_lt','1.1','CANTEIRO DE OBRAS','Armação, forma e concretagem de pré-moldados','un',false),
  ('construtora_lt','2.1','TOPOGRAFIA','Levantamento de interferências','km',false),
  ('construtora_lt','2.2','TOPOGRAFIA','Conferência de perfil','km',false),
  ('construtora_lt','3.1','ACESSO PARA CONSTRUÇÃO','Abertura de acesso','km',false),
  ('construtora_lt','3.2','ACESSO PARA CONSTRUÇÃO','Placas de acesso','torre',true),
  ('construtora_lt','3.4','ACESSO PARA CONSTRUÇÃO','Manutenção de acessos','km',false),
  ('construtora_lt','4.1','SUPRESSÃO VEGETAL','Área de torre','torre',true),
  ('construtora_lt','4.2','SUPRESSÃO VEGETAL','Faixa (vão da torre)','km',false),
  ('construtora_lt','5.1','FUNDAÇÕES - ESTAIADAS','Escavação','torre',true),
  ('construtora_lt','5.2','FUNDAÇÕES - ESTAIADAS','Nivelamento e reaterro pré-moldados','torre',true),
  ('construtora_lt','5.3','FUNDAÇÕES - ESTAIADAS','Perfuração','torre',true),
  ('construtora_lt','5.4','FUNDAÇÕES - ESTAIADAS','Preparação','torre',true),
  ('construtora_lt','5.5','FUNDAÇÕES - ESTAIADAS','Concretagem','torre',true),
  ('construtora_lt','6.1','FUNDAÇÕES - AUTOPORTANTES','Corte, dobra e armação','torre',true),
  ('construtora_lt','6.2','FUNDAÇÕES - AUTOPORTANTES','Perfuração/escavação','torre',true),
  ('construtora_lt','6.3','FUNDAÇÕES - AUTOPORTANTES','Preparação','torre',true),
  ('construtora_lt','6.4','FUNDAÇÕES - AUTOPORTANTES','Concretagem','torre',true),
  ('construtora_lt','7.1','ATERRAMENTO','Instalação de contrapeso','torre',true),
  ('construtora_lt','7.3','ATERRAMENTO','Medição de resistividade','torre',true),
  ('construtora_lt','8.1','PÁTIO DE FERRAGENS','Corte de estais','torre',true),
  ('construtora_lt','8.2','PÁTIO DE FERRAGENS','Transporte de estruturas','torre',true),
  ('construtora_lt','9.1','MONTAGEM ESTAIADA','Pré-montagem','torre',true),
  ('construtora_lt','9.2','MONTAGEM ESTAIADA','Revisão no solo','torre',true),
  ('construtora_lt','9.3','MONTAGEM ESTAIADA','Içamento','torre',true),
  ('construtora_lt','10.1','MONTAGEM AUTOPORTANTE','Pré-montagem','torre',true),
  ('construtora_lt','10.2','MONTAGEM AUTOPORTANTE','Revisão no solo','torre',true),
  ('construtora_lt','10.3','MONTAGEM AUTOPORTANTE','Içamento e montagem manual','torre',true),
  ('construtora_lt','10.4','MONTAGEM AUTOPORTANTE','Revisão','torre',true),
  ('construtora_lt','11.1.1','LANÇAMENTO - PREPARAÇÃO','Instalação de cavaletes / proteção de cerca','torre',true),
  ('construtora_lt','11.1.2','LANÇAMENTO - PREPARAÇÃO','Praça de lançamento','torre',true),
  ('construtora_lt','11.2.1','LANÇAMENTO - CABO DOTTEREL','Pilotinho','km',false),
  ('construtora_lt','11.2.2','LANÇAMENTO - CABO DOTTEREL','Lançamento','km',false),
  ('construtora_lt','11.2.3','LANÇAMENTO - CABO DOTTEREL','Nivelamento','km',false),
  ('construtora_lt','11.2.4','LANÇAMENTO - CABO DOTTEREL','Grampeação','torre',true),
  ('construtora_lt','11.2.5','LANÇAMENTO - CABO DOTTEREL','Ancoragem','torre',true),
  ('construtora_lt','11.2.6','LANÇAMENTO - CABO DOTTEREL','Amortecedor','torre',true),
  ('construtora_lt','11.3.1','LANÇAMENTO - PARA-RAIOS EHS 3/8','Lançamento','km',false),
  ('construtora_lt','11.3.2','LANÇAMENTO - PARA-RAIOS EHS 3/8','Nivelamento','km',false),
  ('construtora_lt','11.3.3','LANÇAMENTO - PARA-RAIOS EHS 3/8','Grampeação','torre',true),
  ('construtora_lt','11.4.1','LANÇAMENTO - OPGW','Pilotinho','km',false),
  ('construtora_lt','11.4.2','LANÇAMENTO - OPGW','Lançamento','km',false),
  ('construtora_lt','11.4.3','LANÇAMENTO - OPGW','Nivelamento','km',false),
  ('construtora_lt','11.4.4','LANÇAMENTO - OPGW','Grampeação','torre',true),
  ('construtora_lt','11.4.5','LANÇAMENTO - OPGW','Ancoragem','torre',true),
  ('construtora_lt','11.4.6','LANÇAMENTO - OPGW','Amortecedor','torre',true),
  ('construtora_lt','11.4.7','LANÇAMENTO - OPGW','Descida do cabo','torre',true),
  ('construtora_lt','11.4.8','LANÇAMENTO - OPGW','Esferas / ave fauna','km',false),
  ('construtora_lt','11.4.9','LANÇAMENTO - OPGW','Caixa de emenda','torre',true),
  ('construtora_lt','11.5.1','LANÇAMENTO - CONDUTOR','Cabo piloto','km',false),
  ('construtora_lt','11.5.2','LANÇAMENTO - CONDUTOR','Lançamento','km',false),
  ('construtora_lt','11.5.3','LANÇAMENTO - CONDUTOR','Nivelamento','km',false),
  ('construtora_lt','11.5.4','LANÇAMENTO - CONDUTOR','Grampeação','torre',true),
  ('construtora_lt','11.5.5','LANÇAMENTO - CONDUTOR','Ancoragem','torre',true),
  ('construtora_lt','11.5.6','LANÇAMENTO - CONDUTOR','Amortecedor','torre',true),
  ('construtora_lt','11.5.7','LANÇAMENTO - CONDUTOR','Espaçador','km',false),
  ('construtora_lt','11.5.8','LANÇAMENTO - CONDUTOR','Jumper','torre',true),
  ('construtora_lt','12.1','SERVIÇOS FINAIS','Sinalização aérea - pintura de torre','torre',true),
  ('construtora_lt','12.2','SERVIÇOS FINAIS','Placas de sinalização','torre',true),
  ('construtora_lt','12.3','SERVIÇOS FINAIS','Revisão final torre','torre',true),
  ('construtora_lt','12.4','SERVIÇOS FINAIS','Revisão final cabos','km',false),
  ('construtora_lt','12.5','SERVIÇOS FINAIS','Revisão final solo / PRAD','torre',true),
  ('construtora_lt','13.1','ENTREGA DA LINHA','Comissionado','torre',true),
  ('construtora_lt','13.2','ENTREGA DA LINHA','Apontamentos O&M posteriores ao marco de conclusão','torre',true),
  ('construtora_secc','1.1','PÁTIO DE FERRAGENS','Transporte de estruturas','torre',true),
  ('construtora_secc','2.1','MONTAGEM AUTOPORTANTE','Pré-montagem','torre',true),
  ('construtora_secc','2.2','MONTAGEM AUTOPORTANTE','Revisão no solo','torre',true),
  ('construtora_secc','2.3','MONTAGEM AUTOPORTANTE','Içamento e montagem manual','torre',true),
  ('construtora_secc','2.4','MONTAGEM AUTOPORTANTE','Revisão','torre',true),
  ('construtora_secc','3.1','SERVIÇOS FINAIS','Revisão final solo','torre',true)
$$;

create or replace function public.importar_catalogo(p_org uuid, p_catalogo text) returns int
language plpgsql security definer set search_path = public as $$
declare v_area uuid; n int;
begin
  if not privado.pode_org('admin.atividades', p_org) then raise exception 'Sem permissão' using errcode = '42501'; end if;
  if p_catalogo not in ('construtora_lt','construtora_secc') then raise exception 'Catálogo desconhecido' using errcode = '22023'; end if;
  select id into v_area from areas where organizacao_id = p_org and chave = 'engenharia' and excluido_em is null;
  if v_area is null then raise exception 'A organização não tem a área Engenharia' using errcode = '22023'; end if;
  insert into atividades (organizacao_id, area_id, chave, nome_i18n, unidade, por_estrutura, ordem, grupo, codigo, catalogo)
  select p_org, v_area, case p_catalogo when 'construtora_lt' then 'cl_' else 'cs_' end || replace(c.codigo, '.', '_'), jsonb_build_object('pt-BR', c.nome),
         c.unidade, c.por_estrutura, 1000 + row_number() over (), c.grupo, c.codigo, p_catalogo
    from privado.catalogo_construtora() c where c.catalogo = p_catalogo
  on conflict (organizacao_id, chave) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------------------------------------------------------------------
-- 4. Núcleo da atividade
-- ---------------------------------------------------------------------
alter table public.registros add column if not exists nucleo jsonb;
alter table public.registros add column if not exists atividade_id uuid generated always as ((nucleo->>'atividade_id')::uuid) stored;
alter table public.registros add column if not exists estrutura_id uuid generated always as ((nucleo->>'estrutura_id')::uuid) stored;
create index if not exists registros_atividade on public.registros(obra_id, atividade_id) where excluido_em is null and atividade_id is not null;

create or replace function privado.validar_nucleo(n jsonb, p_obra uuid, p_area uuid, p_completo boolean) returns text[]
language plpgsql stable security definer set search_path = public as $$
declare e text[] := '{}'; k text; v jsonb; a atividades; org uuid; x numeric; sit text := n->>'situacao';
begin
  if jsonb_typeof(n) <> 'object' or pg_column_size(n) > 40000 then return array['Atividade inválida']; end if;
  select organizacao_id into org from obras where id = p_obra;
  for k, v in select * from jsonb_each(n) loop
    if v = 'null'::jsonb then continue; end if;
    if k in ('atividade_id','estrutura_id','trecho_id') then
      if (v #>> '{}') !~ '^[0-9a-f-]{36}$' then e := e || format('%s inválido', k); end if;
    elsif k in ('quantidade_planejada','quantidade_executada','efetivo','horas_trabalhadas','horas_paralisadas') then
      if jsonb_typeof(v) <> 'number' then e := e || format('%s deve ser número', k);
      else
        x := (v #>> '{}')::numeric;
        if x < 0 or x >= 100000000 or (k like 'horas%' and x > 24) or (k = 'efetivo' and (x > 5000 or x <> trunc(x))) then e := e || format('%s fora do limite', k); end if;
      end if;
    elsif k = 'houve_paralisacao' then
      if jsonb_typeof(v) <> 'boolean' then e := e || 'houve_paralisacao inválido'::text; end if;
    elsif k = 'situacao' then
      if sit not in ('concluida','em_andamento','paralisada') then e := e || 'Situação inválida'::text; end if;
    elsif k in ('atividade_texto','empresa','responsavel','frente','unidade') then
      if length(v #>> '{}') > 200 then e := e || format('%s longo demais', k); end if;
    elsif k in ('descricao','equipamentos','motivo_paralisacao','observacoes') then
      if length(v #>> '{}') > 4000 then e := e || format('%s longo demais', k); end if;
    else e := e || format('Campo desconhecido: %s', k); end if;
  end loop;
  if cardinality(e) > 0 then return e; end if;
  if n->>'atividade_id' is not null then
    select * into a from atividades where id = (n->>'atividade_id')::uuid and organizacao_id = org and excluido_em is null;
    if a.id is null then e := e || 'Atividade não encontrada'::text; end if;
  end if;
  if n->>'estrutura_id' is not null and not exists (select 1 from estruturas where id = (n->>'estrutura_id')::uuid and obra_id = p_obra and excluido_em is null) then
    e := e || 'Torre não pertence a esta obra'::text;
  end if;
  if n->>'trecho_id' is not null and not exists (select 1 from trechos where id = (n->>'trecho_id')::uuid and obra_id = p_obra) then
    e := e || 'Bloco não pertence a esta obra'::text;
  end if;
  if not p_completo then return e; end if;
  if a.id is null and coalesce(trim(n->>'atividade_texto'), '') = '' then e := e || 'informe a atividade'::text; end if;
  if sit is null then e := e || 'informe a situação'::text; end if;
  if a.id is not null and a.area_id = p_area then
    if a.por_estrutura and n->>'estrutura_id' is null then e := e || 'informe a torre'::text; end if;
    if not a.por_estrutura and sit in ('concluida','em_andamento') and n->>'quantidade_executada' is null then e := e || 'informe a quantidade executada'::text; end if;
  end if;
  if (sit = 'paralisada' or coalesce((n->>'houve_paralisacao')::boolean, false)) and coalesce(trim(n->>'motivo_paralisacao'), '') = '' then
    e := e || 'informe o motivo da paralisação'::text;
  end if;
  return e;
end $$;

drop function if exists public.salvar_registro(uuid, uuid, date, uuid, uuid, jsonb, int, uuid, timestamptz);
create or replace function public.salvar_registro(
  p_id uuid, p_obra uuid, p_data date, p_area uuid, p_formulario_versao uuid,
  p_dados jsonb, p_revisao_base int, p_client_op uuid, p_criado_no_aparelho_em timestamptz default null,
  p_nucleo jsonb default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_ja jsonb; v_rdo uuid; ra rdo_areas; atual registros; fv formulario_versoes; f formularios; v_res jsonb; v_erros text[];
begin
  select resultado into v_ja from sync_operacoes where client_op_id = p_client_op and usuario_id = auth.uid();
  if found then return v_ja; end if;

  if not privado.pode('registro.preencher', p_obra, p_area) then
    raise exception 'Sem permissão para preencher esta área nesta obra' using errcode = '42501';
  end if;
  if jsonb_typeof(p_dados) <> 'object' or pg_column_size(p_dados) > 200000 then
    raise exception 'Dados inválidos ou grandes demais' using errcode = '22023';
  end if;

  if p_nucleo is not null then
    v_erros := privado.validar_nucleo(p_nucleo, p_obra, p_area, false);
    if cardinality(v_erros) > 0 then raise exception '%', array_to_string(v_erros, ', ') using errcode = '22023'; end if;
  end if;

  select * into fv from formulario_versoes where id = p_formulario_versao;
  select * into f from formularios where id = fv.formulario_id;
  if fv.id is null or f.area_id <> p_area then
    raise exception 'Formulário não pertence a esta área' using errcode = '22023';
  end if;

  v_rdo := public.abrir_rdo(p_obra, p_data);
  select * into ra from rdo_areas where rdo_id = v_rdo and area_id = p_area;
  if not found then raise exception 'Área não habilitada neste RDO' using errcode = '22023'; end if;
  if ra.organizacao_id <> fv.organizacao_id then raise exception 'Formulário de outra organização' using errcode = '42501'; end if;

  select * into atual from registros where id = p_id for update;
  if found then
    if atual.rdo_area_id <> ra.id or atual.excluido_em is not null then
      raise exception 'Registro não pode ser movido nem recuperado' using errcode = '22023';
    end if;
    if atual.revisao <> p_revisao_base then
      v_res := jsonb_build_object('situacao', 'conflito', 'id', p_id, 'revisao', atual.revisao, 'dados', atual.dados, 'nucleo', atual.nucleo);
      return v_res;   -- não registra a operação: o aparelho decide e reenvia
    end if;
  end if;
  if not privado.area_editavel(ra.id) then
    raise exception 'Esta área não aceita alterações no momento (enviada, aprovada ou RDO fechado)' using errcode = '22023';
  end if;

  if atual.id is null then
    insert into registros (id, organizacao_id, obra_id, rdo_id, rdo_area_id, area_id, formulario_versao_id, dados,
                           revisao, autor_id, atualizado_por, criado_no_aparelho_em, nucleo)
    values (p_id, ra.organizacao_id, p_obra, v_rdo, ra.id, p_area, p_formulario_versao, p_dados, 1, auth.uid(), auth.uid(),
            p_criado_no_aparelho_em, p_nucleo);
  else
    update registros set dados = p_dados, nucleo = coalesce(p_nucleo, nucleo), formulario_versao_id = p_formulario_versao, revisao = revisao + 1,
                         atualizado_por = auth.uid()
     where id = p_id;
  end if;

  if ra.status in ('nao_iniciado','devolvido') then
    update rdo_areas set status = 'em_preenchimento', sem_ocorrencia = false where id = ra.id;
    perform privado.transicao(ra.organizacao_id, p_obra, 'rdo_area', ra.id, ra.status, 'em_preenchimento', null);
  end if;

  select jsonb_build_object('situacao', 'ok', 'id', id, 'revisao', revisao, 'rdo_id', rdo_id, 'rdo_area_id', rdo_area_id)
    into v_res from registros where id = p_id;
  insert into sync_operacoes (client_op_id, usuario_id, tipo, resultado) values (p_client_op, auth.uid(), 'salvar_registro', v_res);
  return v_res;
end $$;

create or replace function public.enviar_area(p_rdo_area uuid) returns void
language plpgsql security definer set search_path = public as $$
declare ra rdo_areas; reg record; erros text[] := '{}'; e text[]; n int := 0; v_anexos jsonb;
begin
  select * into ra from rdo_areas where id = p_rdo_area for update;
  if not found then raise exception 'Área não encontrada' using errcode = 'P0002'; end if;
  if not privado.pode('registro.preencher', ra.obra_id, ra.area_id) then raise exception 'Sem permissão' using errcode = '42501'; end if;
  if not privado.area_editavel(ra.id) or ra.status = 'nao_iniciado' then
    raise exception 'Nada para enviar nesta área' using errcode = '22023';
  end if;
  for reg in select r.*, v.esquema from registros r join formulario_versoes v on v.id = r.formulario_versao_id
              where r.rdo_area_id = ra.id and r.excluido_em is null order by r.criado_em loop
    n := n + 1;
    select coalesce(jsonb_object_agg(campo_chave, qtd), '{}'::jsonb) into v_anexos
      from (select campo_chave, count(*) qtd from anexos where registro_id = reg.id and excluido_em is null group by 1) x;
    e := privado.validar_dados(reg.esquema, reg.dados, ra.obra_id, v_anexos);
    if reg.nucleo is not null then e := privado.validar_nucleo(reg.nucleo, ra.obra_id, ra.area_id, true) || e; end if;
    if cardinality(e) > 0 then erros := erros || (format('Atividade %s: ', n) || array_to_string(e, ', ')); end if;
  end loop;
  if privado.qtd_conteudo_area(ra.id) = 0 then
    raise exception 'Inclua ao menos um registro ou declare que não houve atividade' using errcode = '22023';
  end if;
  if cardinality(erros) > 0 then raise exception '%', array_to_string(erros, ' | ') using errcode = '22023'; end if;
  update rdo_areas set status = 'pendente_validacao', enviado_por = auth.uid(), enviado_em = now(), motivo_devolucao = null,
                       revisado_por = null, revisado_em = null where id = ra.id;
  perform privado.apos_envio(ra, ra.status, null);
end $$;

drop trigger if exists t_zz_reabrir_area on public.registros;
create trigger t_zz_reabrir_area after insert or update of dados, nucleo, excluido_em on public.registros
  for each row execute function privado.reabrir_area_por_lancamento();

-- Produção da obra: lançamentos antigos + atividades do catálogo registradas pela área dona da atividade.
-- Por torre: conta uma vez por torre, no primeiro dia em que foi concluída.
create or replace function privado.producao_unificada(p_obra uuid)
returns table (atividade_id uuid, estrutura_id uuid, data date, quantidade numeric, aprovado boolean)
language sql stable security definer set search_path = public as $$
  with bruto as (
    select p.atividade_id, p.estrutura_id, r.data, p.quantidade, a.por_estrutura,
           (ra.status = 'aprovado' or r.status in ('consolidado','fechado')) aprovado
      from producao p join atividades a on a.id = p.atividade_id join rdos r on r.id = p.rdo_id join rdo_areas ra on ra.id = p.rdo_area_id
     where p.obra_id = p_obra and p.excluido_em is null
    union all
    select g.atividade_id, g.estrutura_id, r.data, case when a.por_estrutura then 1 else (g.nucleo->>'quantidade_executada')::numeric end, a.por_estrutura,
           (ra.status = 'aprovado' or r.status in ('consolidado','fechado'))
      from registros g join atividades a on a.id = g.atividade_id and a.area_id = g.area_id join rdos r on r.id = g.rdo_id join rdo_areas ra on ra.id = g.rdo_area_id
     where g.obra_id = p_obra and g.excluido_em is null
       and case when a.por_estrutura then g.nucleo->>'situacao' = 'concluida' and g.estrutura_id is not null else (g.nucleo->>'quantidade_executada')::numeric > 0 end
  )
  (select distinct on (b.atividade_id, b.estrutura_id) b.atividade_id, b.estrutura_id, b.data, b.quantidade, b.aprovado
     from bruto b where b.por_estrutura and b.estrutura_id is not null order by b.atividade_id, b.estrutura_id, b.data, b.aprovado desc)
  union all
  select b.atividade_id, b.estrutura_id, b.data, b.quantidade, b.aprovado from bruto b where not (b.por_estrutura and b.estrutura_id is not null)
$$;

create or replace function public.indicadores_producao(p_obra uuid, p_inicio date, p_fim date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare o obras; v_torres int; v_res jsonb;
begin
  select * into o from obras where id = p_obra and excluido_em is null;
  if not found then raise exception 'Obra não encontrada' using errcode = 'P0002'; end if;
  if not privado.ver_obra(p_obra, o.organizacao_id) then raise exception 'Sem permissão' using errcode = '42501'; end if;
  if p_inicio is null or p_fim is null or p_fim < p_inicio or p_fim - p_inicio > 400 then
    raise exception 'Período inválido (máximo de 400 dias)' using errcode = '22023';
  end if;
  select count(*) into v_torres from estruturas where obra_id = p_obra and excluido_em is null;

  with lanc as (
    select p.atividade_id, p.data, p.quantidade, p.aprovado from privado.producao_unificada(p_obra) p where p.data <= p_fim
  ), ativ as (
    select a.*, m.quantidade_prevista, m.inicio, m.termino
      from atividades a left join metas_producao m on m.atividade_id = a.id and m.obra_id = p_obra and m.excluido_em is null
     where a.organizacao_id = o.organizacao_id and a.excluido_em is null
       and (a.ativa or exists (select 1 from lanc l where l.atividade_id = a.id))
  )
  select jsonb_build_object(
    'torres', v_torres,
    'atividades', coalesce((select jsonb_agg(jsonb_build_object(
        'id', a.id, 'chave', a.chave, 'nome_i18n', a.nome_i18n, 'unidade', a.unidade, 'area_id', a.area_id,
        'por_estrutura', a.por_estrutura, 'inicio', a.inicio, 'termino', a.termino,
        'previsto', coalesce(a.quantidade_prevista, case when a.por_estrutura and v_torres > 0 then v_torres end),
        'previsto_ate_data', case when a.quantidade_prevista is not null and a.inicio is not null and a.termino is not null then
            round(a.quantidade_prevista * least(1, greatest(0, (p_fim - a.inicio + 1)::numeric / (a.termino - a.inicio + 1))), 3) end,
        'realizado_total', coalesce((select sum(quantidade) from lanc l where l.atividade_id = a.id), 0),
        'realizado_periodo', coalesce((select sum(quantidade) from lanc l where l.atividade_id = a.id and l.data >= p_inicio), 0),
        'aprovado_total', coalesce((select sum(quantidade) from lanc l where l.atividade_id = a.id and l.aprovado), 0)
      ) order by a.ordem, a.chave) from ativ a), '[]'::jsonb),
    'serie', coalesce((select jsonb_agg(jsonb_build_object('data', d, 'atividade_id', atividade_id, 'quantidade', q) order by d)
        from (select l.data d, l.atividade_id, sum(l.quantidade) q from lanc l where l.data >= p_inicio group by 1, 2) s), '[]'::jsonb)
  ) into v_res;
  return v_res;
end $$;

create or replace function public.torres_lancadas(p_obra uuid) returns table (atividade_id uuid, estrutura_id uuid)
language sql stable security definer set search_path = public as $$
  select p.atividade_id, p.estrutura_id from privado.producao_unificada(p_obra) p
   where p.estrutura_id is not null and privado.pode('obra.ver', p_obra)
$$;

-- ---------------------------------------------------------------------
-- 5. Formulário complementar por área
-- ---------------------------------------------------------------------
alter table public.formularios add column if not exists uso text not null default 'registro';
do $$ begin
  alter table public.formularios add constraint formularios_uso check (uso in ('registro','atividade'));
exception when duplicate_object then null; end $$;

create or replace function privado.esquemas_atividade() returns table (area_chave text, esquema jsonb)
language sql immutable as $$
  with anexos as (select privado.secao('anexos', 'Fotografias e documentos', 'Fotografías y documentos', 'Photos and documents',
    privado.cf('fotos', 'fotos', 'Fotografias', 'Fotografías', 'Photos', '{"max":20}'),
    privado.cf('documentos', 'documentos', 'Documentos (PDF)', 'Documentos (PDF)', 'Documents (PDF)', '{"max":5}')) s)
  select 'engenharia', jsonb_build_object('secoes', jsonb_build_array(anexos.s)) from anexos
  union all
  select 'sso', jsonb_build_object('secoes', jsonb_build_array(privado.secao('sso', 'Inspeção de SSO', 'Inspección de SSO', 'HSE inspection',
    privado.cf('inspecoes', 'selecao_multipla', 'Inspeção de SSO', 'Inspección de SSO', 'HSE inspection',
      '{"obrigatorio":true,"opcoes":["Verificação da APR","Verificação do DDS","Permissão de trabalho (PT)","Inspeção visual dos EPIs","Inspeção ferramental","Inspeção de máquinas e equipamentos","Isolamento e sinalização da área","Trabalho em altura (cinto e ancoragem)","Escavação com talude / escoramento contra soterramento","Verificação da área de vivência e condições sanitárias"]}'),
    privado.cf('dds_tema', 'texto', 'Tema do DDS', 'Tema de la charla', 'Toolbox talk topic'),
    privado.cf('dds_participantes', 'numero', 'Participantes do DDS', 'Participantes', 'Attendees', '{"min":0}'),
    privado.cf('houve_desvio', 'sim_nao', 'Houve desvio?', '¿Hubo desvío?', 'Any deviation?', '{"obrigatorio":true}'),
    privado.cf('desvio', 'texto_longo', 'Desvio encontrado', 'Desvío encontrado', 'Deviation found', '{"obrigatorio":true,"visivel_se":{"campo":"houve_desvio","igual":true}}'),
    privado.cf('acao', 'texto_longo', 'Ação tomada', 'Acción tomada', 'Action taken', '{"obrigatorio":true,"visivel_se":{"campo":"houve_desvio","igual":true}}')), anexos.s)) from anexos
  union all
  select 'meio_ambiente', jsonb_build_object('secoes', jsonb_build_array(privado.secao('ambiental', 'Meio Ambiente', 'Medio Ambiente', 'Environment',
    privado.cf('tipo', 'selecao', 'Tipo', 'Tipo', 'Type', '{"obrigatorio":true,"opcoes":["Supressão","Resíduos","Condicionantes","Licenças","Inspeção ambiental","Recuperação de áreas"]}'),
    privado.cf('localizacao', 'localizacao', 'Localização', 'Ubicación', 'Location')), anexos.s)) from anexos
  union all
  select 'infraestrutura', jsonb_build_object('secoes', jsonb_build_array(privado.secao('infra', 'Infraestrutura', 'Infraestructura', 'Infrastructure',
    privado.cf('local', 'selecao', 'Local', 'Lugar', 'Place', '{"obrigatorio":true,"opcoes":["Canteiro","Alojamento","Cozinha / refeitório","Escritório","Acesso"]}'),
    privado.cf('itens', 'selecao_multipla', 'Itens verificados', 'Ítems verificados', 'Items checked', '{"opcoes":["Energia","Água","Saneamento","Limpeza","Manutenção","Segurança patrimonial"]}'),
    privado.cf('condicao', 'selecao', 'Condição geral', 'Condición general', 'Overall condition', '{"obrigatorio":true,"opcoes":["Boa","Regular","Ruim"]}')), anexos.s)) from anexos
  union all
  select 'qualidade', jsonb_build_object('secoes', jsonb_build_array(privado.secao('qualidade', 'Qualidade', 'Calidad', 'Quality',
    privado.cf('tipo', 'selecao', 'Tipo', 'Tipo', 'Type', '{"obrigatorio":true,"opcoes":["Inspeção","Ensaio","Liberação","Não conformidade"]}'),
    privado.cf('resultado', 'selecao', 'Resultado', 'Resultado', 'Result', '{"obrigatorio":true,"opcoes":["Conforme","Não conforme","Liberado com ressalva"]}'),
    privado.cf('acao_corretiva', 'texto_longo', 'Ação corretiva', 'Acción correctiva', 'Corrective action', '{"obrigatorio":true,"visivel_se":{"campo":"resultado","igual":"Não conforme"}}')), anexos.s)) from anexos
  union all
  select 'logistica', jsonb_build_object('secoes', jsonb_build_array(privado.secao('logistica', 'Logística', 'Logística', 'Logistics',
    privado.cf('tipo', 'selecao', 'Tipo', 'Tipo', 'Type', '{"obrigatorio":true,"opcoes":["Recebimento","Expedição","Transferência","Transporte"]}'),
    privado.cf('material', 'texto', 'Material', 'Material', 'Material'),
    privado.cf('nf', 'texto', 'Nota fiscal', 'Factura', 'Invoice'),
    privado.cf('pedido', 'texto', 'Pedido', 'Pedido', 'Purchase order'),
    privado.cf('fornecedor', 'texto', 'Fornecedor', 'Proveedor', 'Supplier'),
    privado.cf('peso_kg', 'numero', 'Peso (kg)', 'Peso (kg)', 'Weight (kg)', '{"min":0}')), anexos.s)) from anexos
$$;

create or replace function privado.criar_formularios_atividade(p_org uuid) returns void
language plpgsql security definer set search_path = public as $$
declare a record; e jsonb; v_form uuid; v_ver uuid;
begin
  for a in select * from areas where organizacao_id = p_org and excluido_em is null loop
    if exists (select 1 from formularios where organizacao_id = p_org and area_id = a.id and uso = 'atividade') then continue; end if;
    -- Área criada pelo administrador: começa com fotos e documentos (igual à Engenharia)
    select x.esquema into e from privado.esquemas_atividade() x where x.area_chave = a.chave;
    if e is null then select x.esquema into e from privado.esquemas_atividade() x where x.area_chave = 'engenharia'; end if;
    insert into formularios (organizacao_id, area_id, chave, nome_i18n, rascunho, ordem, uso)
    values (p_org, a.id, left('atividade_' || a.chave, 60), '{"pt-BR":"Atividade","es":"Actividad","en":"Activity"}', e, -10, 'atividade') returning id into v_form;
    insert into formulario_versoes (organizacao_id, formulario_id, numero, esquema, notas) values (p_org, v_form, 1, e, 'Campos próprios da área dentro da atividade') returning id into v_ver;
    update formularios set versao_publicada_id = v_ver where id = v_form;
    -- Formulários padrão antigos saem da escolha de novos lançamentos; registros já feitos continuam abrindo.
    -- O administrador pode reativá-los em Formulários.
    update formularios set ativo = false where organizacao_id = p_org and area_id = a.id and uso = 'registro'
       and chave in ('producao_diaria','registro_sso','registro_ambiental','condicoes_infra','registro_qualidade','recebimento','informativo_sso','informativo_frente');
  end loop;
end $$;

create or replace function privado.t_formularios_atividade() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform privado.criar_formularios_atividade(case when tg_table_name = 'areas' then (to_jsonb(new)->>'organizacao_id')::uuid else (to_jsonb(new)->>'id')::uuid end);
  return new;
end $$;
drop trigger if exists t_zzz_form_atividade on public.organizacoes;
create trigger t_zzz_form_atividade after insert on public.organizacoes for each row execute function privado.t_formularios_atividade();

do $$ declare e record; erros text[]; o record; begin
  for e in select * from privado.esquemas_atividade() loop
    erros := privado.validar_esquema(e.esquema);
    if cardinality(erros) > 0 then raise exception 'Esquema de atividade % inválido: %', e.area_chave, erros; end if;
  end loop;
  for o in select id from public.organizacoes loop perform privado.criar_formularios_atividade(o.id); end loop;
end $$;

-- ---------------------------------------------------------------------
-- 6. Ocorrências: impedimento, torres afetadas e frente
-- ---------------------------------------------------------------------
alter table public.ocorrencias add column if not exists impedimento text;
alter table public.ocorrencias add column if not exists torres_afetadas int;
alter table public.ocorrencias add column if not exists frente text;
alter table public.ocorrencias drop constraint if exists ocorrencias_tipo_check;
alter table public.ocorrencias add constraint ocorrencias_tipo_check check (tipo in ('ocorrencia','pendencia','impedimento'));
do $$ begin
  alter table public.ocorrencias add constraint ocorrencias_impedimento check (
    (impedimento is null or impedimento in ('projeto','fundiario','equipe_campo','situacao_combinada','ambiental'))
    and (torres_afetadas is null or torres_afetadas between 0 and 100000) and length(coalesce(frente, '')) <= 200);
exception when duplicate_object then null; end $$;

create or replace function public.salvar_ocorrencia(
  p_id uuid, p_obra uuid, p_area uuid, p_dados jsonb, p_revisao_base int, p_client_op uuid, p_anexos jsonb default '[]'::jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_ja jsonb; o obras; atual ocorrencias; novo ocorrencias; a jsonb; v_res jsonb;
  eh_autor boolean; eh_resp boolean; p_pre boolean; p_rev boolean; p_apr boolean;
  mudou_conteudo boolean; mudou_designacao boolean; alterados text[] := '{}'; k text; v_ext text;
begin
  select resultado into v_ja from sync_operacoes where client_op_id = p_client_op and usuario_id = auth.uid();
  if found then return v_ja; end if;
  if p_dados is null or jsonb_typeof(p_dados) <> 'object' then raise exception 'Dados inválidos' using errcode = '22023'; end if;
  if p_anexos is null or jsonb_typeof(p_anexos) <> 'array' or jsonb_array_length(p_anexos) > 30 then
    raise exception 'Lista de fotos inválida' using errcode = '22023';
  end if;

  select * into o from obras where id = p_obra and excluido_em is null;
  if not found then raise exception 'Obra não encontrada' using errcode = 'P0002'; end if;
  if not exists (select 1 from areas where id = p_area and organizacao_id = o.organizacao_id and excluido_em is null) then
    raise exception 'Área inválida' using errcode = '22023';
  end if;
  p_pre := privado.pode('registro.preencher', p_obra, p_area);
  p_rev := privado.pode('registro.revisar', p_obra, p_area);
  p_apr := privado.pode('registro.aprovar', p_obra, p_area);

  select * into atual from ocorrencias where id = p_id for update;
  if found then
    if atual.obra_id <> p_obra or atual.excluido_em is not null then
      raise exception 'Ocorrência não pode ser movida de obra' using errcode = '22023';
    end if;
    if atual.revisao <> p_revisao_base then
      return jsonb_build_object('situacao', 'conflito', 'id', p_id, 'revisao', atual.revisao, 'dados', to_jsonb(atual));
    end if;
  end if;

  -- Monta o novo estado a partir do atual (ou dos padrões) + p_dados
  if atual.id is null then
    novo := row(p_id, o.organizacao_id, p_obra, p_area, null, null, 'ocorrencia', 'outra', 'media', '', null,
                privado.hoje(), null, null, null, 'aberta', null, null, null, 0, auth.uid(), null,
                now(), auth.uid(), now(), now(), null, null, null, null)::ocorrencias;
  else
    novo := atual;
  end if;
  novo.area_id := p_area;
  if p_dados ? 'tipo' then novo.tipo := p_dados->>'tipo'; end if;
  if p_dados ? 'impedimento' then novo.impedimento := nullif(p_dados->>'impedimento', ''); end if;
  if p_dados ? 'torres_afetadas' then novo.torres_afetadas := nullif(p_dados->>'torres_afetadas', '')::int; end if;
  if p_dados ? 'frente' then novo.frente := nullif(trim(p_dados->>'frente'), ''); end if;
  if p_dados ? 'categoria' then novo.categoria := p_dados->>'categoria'; end if;
  if p_dados ? 'gravidade' then novo.gravidade := p_dados->>'gravidade'; end if;
  if p_dados ? 'titulo' then novo.titulo := trim(p_dados->>'titulo'); end if;
  if p_dados ? 'descricao' then novo.descricao := nullif(trim(p_dados->>'descricao'), ''); end if;
  if p_dados ? 'data_ocorrencia' then novo.data_ocorrencia := (p_dados->>'data_ocorrencia')::date; end if;
  if p_dados ? 'estrutura_id' then novo.estrutura_id := nullif(p_dados->>'estrutura_id', '')::uuid; end if;
  if p_dados ? 'responsavel_id' then novo.responsavel_id := nullif(p_dados->>'responsavel_id', '')::uuid; end if;
  if p_dados ? 'responsavel_nome' then novo.responsavel_nome := nullif(trim(p_dados->>'responsavel_nome'), ''); end if;
  if p_dados ? 'prazo' then novo.prazo := nullif(p_dados->>'prazo', '')::date; end if;
  if p_dados ? 'status' then novo.status := p_dados->>'status'; end if;
  if p_dados ? 'retorno' then novo.retorno := nullif(trim(p_dados->>'retorno'), ''); end if;
  if p_dados ? 'concluida_em' then novo.concluida_em := nullif(p_dados->>'concluida_em', '')::date; end if;
  if p_dados ? 'motivo_cancelamento' then novo.motivo_cancelamento := nullif(trim(p_dados->>'motivo_cancelamento'), ''); end if;

  if novo.tipo = 'impedimento' and novo.impedimento is null then raise exception 'Informe o tipo de impedimento' using errcode = '22023'; end if;
  if novo.data_ocorrencia > privado.hoje() then raise exception 'A data da ocorrência não pode ser futura' using errcode = '22023'; end if;
  if novo.estrutura_id is not null and not exists (select 1 from estruturas where id = novo.estrutura_id and obra_id = p_obra and excluido_em is null) then
    raise exception 'Torre não pertence a esta obra' using errcode = '22023';
  end if;
  if novo.responsavel_id is not null and (atual.id is null or novo.responsavel_id is distinct from atual.responsavel_id)
     and not exists (select 1 from public.pessoas_da_obra(p_obra) x where x.id = novo.responsavel_id) then
    raise exception 'Responsável sem acesso a esta obra' using errcode = '22023';
  end if;

  eh_autor := atual.id is null or atual.autor_id = auth.uid();
  eh_resp := atual.id is not null and atual.responsavel_id = auth.uid();

  -- Permissões por tipo de mudança
  if atual.id is null then
    if not p_pre then raise exception 'Sem permissão para registrar ocorrências nesta área' using errcode = '42501'; end if;
    if novo.status not in ('aberta','em_andamento','concluida') then
      raise exception 'Ocorrência nova não pode nascer cancelada' using errcode = '22023';
    end if;
    if novo.responsavel_id is not null and novo.responsavel_id <> auth.uid() and not p_rev then
      raise exception 'Somente coordenadores designam responsáveis' using errcode = '42501';
    end if;
  else
    mudou_conteudo := (novo.tipo, novo.categoria, novo.gravidade, novo.titulo, novo.descricao, novo.data_ocorrencia, novo.estrutura_id, novo.area_id, novo.impedimento, novo.torres_afetadas, novo.frente)
          is distinct from (atual.tipo, atual.categoria, atual.gravidade, atual.titulo, atual.descricao, atual.data_ocorrencia, atual.estrutura_id, atual.area_id, atual.impedimento, atual.torres_afetadas, atual.frente);
    mudou_designacao := (novo.responsavel_id, novo.responsavel_nome, novo.prazo)
          is distinct from (atual.responsavel_id, atual.responsavel_nome, atual.prazo);
    if atual.status in ('concluida','cancelada') and novo.status = atual.status and (mudou_conteudo or mudou_designacao) then
      raise exception 'Ocorrência encerrada: reabra antes de alterar' using errcode = '22023';
    end if;
    if mudou_conteudo and not (p_rev or (eh_autor and p_pre and atual.status = 'aberta')) then
      raise exception 'Sem permissão para alterar esta ocorrência' using errcode = '42501';
    end if;
    if mudou_designacao and not p_rev then
      raise exception 'Somente coordenadores alteram responsável e prazo' using errcode = '42501';
    end if;
    if novo.status is distinct from atual.status then
      if novo.status = 'cancelada' then
        if not p_apr then raise exception 'Somente aprovadores cancelam ocorrências' using errcode = '42501'; end if;
        if novo.motivo_cancelamento is null then raise exception 'Informe o motivo do cancelamento' using errcode = '22023'; end if;
      elsif atual.status in ('concluida','cancelada') then
        if not p_rev then raise exception 'Somente coordenadores reabrem ocorrências' using errcode = '42501'; end if;
        if novo.status = 'concluida' then raise exception 'Transição inválida' using errcode = '22023'; end if;
        novo.concluida_em := null;
      elsif not (p_rev or eh_resp or (eh_autor and p_pre)) then
        raise exception 'Somente o responsável ou o coordenador alteram o andamento' using errcode = '42501';
      end if;
    end if;
    if (novo.retorno is distinct from atual.retorno) and not (p_rev or eh_resp or (eh_autor and p_pre)) then
      raise exception 'Somente o responsável ou o coordenador registram a tratativa' using errcode = '42501';
    end if;
  end if;

  if novo.status = 'concluida' and (atual.id is null or atual.status <> 'concluida') then
    if novo.retorno is null then raise exception 'Descreva a tratativa (retorno) para concluir' using errcode = '22023'; end if;
    if novo.concluida_em is null or novo.concluida_em > privado.hoje() or novo.concluida_em < novo.data_ocorrencia then
      raise exception 'Informe a data real de conclusão (entre a data da ocorrência e hoje)' using errcode = '22023';
    end if;
  end if;

  -- Grava ou atualiza a ocorrência
  novo.rdo_id := (select id from rdos where obra_id = p_obra and data = novo.data_ocorrencia);
  if atual.id is null then
    novo.revisao := 1; novo.autor_id := auth.uid(); novo.atualizado_por := auth.uid();
    insert into ocorrencias select (novo).*;
    insert into ocorrencia_eventos (organizacao_id, ocorrencia_id, tipo, para, texto, ator_id)
    values (o.organizacao_id, p_id, 'criada', novo.status, novo.titulo, auth.uid());
  else
    foreach k in array array['tipo','categoria','gravidade','titulo','descricao','data_ocorrencia','estrutura_id',
                             'responsavel_id','responsavel_nome','prazo','retorno','area_id','impedimento','torres_afetadas','frente'] loop
      if to_jsonb(novo)->k is distinct from to_jsonb(atual)->k then alterados := alterados || k; end if;
    end loop;
    update ocorrencias set impedimento = novo.impedimento, torres_afetadas = novo.torres_afetadas, frente = novo.frente, area_id = novo.area_id, rdo_id = novo.rdo_id, estrutura_id = novo.estrutura_id, tipo = novo.tipo,
      categoria = novo.categoria, gravidade = novo.gravidade, titulo = novo.titulo, descricao = novo.descricao,
      data_ocorrencia = novo.data_ocorrencia, responsavel_id = novo.responsavel_id, responsavel_nome = novo.responsavel_nome,
      prazo = novo.prazo, status = novo.status, retorno = novo.retorno, concluida_em = novo.concluida_em,
      motivo_cancelamento = novo.motivo_cancelamento, revisao = revisao + 1, atualizado_por = auth.uid()
     where id = p_id;
    if cardinality(alterados) > 0 then
      insert into ocorrencia_eventos (organizacao_id, ocorrencia_id, tipo, texto, ator_id)
      values (o.organizacao_id, p_id, 'alterada', array_to_string(alterados, ', '), auth.uid());
    end if;
    if novo.status is distinct from atual.status then
      insert into ocorrencia_eventos (organizacao_id, ocorrencia_id, tipo, de, para, texto, ator_id)
      values (o.organizacao_id, p_id, 'status', atual.status, novo.status,
              case novo.status when 'concluida' then novo.retorno when 'cancelada' then novo.motivo_cancelamento end, auth.uid());
    end if;
  end if;

  -- Fotos enviadas junto (idempotente por id)
  if jsonb_array_length(p_anexos) > 0 and not (p_pre or p_rev or eh_resp) then
    raise exception 'Sem permissão para anexar fotos' using errcode = '42501';
  end if;
  for a in select * from jsonb_array_elements(p_anexos) loop
    if exists (select 1 from ocorrencia_anexos where id = (a->>'id')::uuid) then continue; end if;
    v_ext := '\.(jpg|jpeg|png|webp|pdf)$';
    if coalesce(a->>'path', '') !~ ('^' || format('org/%s/obra/%s/ocorrencia/%s/%s', o.organizacao_id, p_obra, p_id, a->>'id') || v_ext) then
      raise exception 'Caminho do arquivo não confere com a ocorrência' using errcode = '22023';
    end if;
    if not exists (select 1 from storage.objects where bucket_id = 'evidencias' and name = a->>'path') then
      raise exception 'Arquivo ainda não foi enviado' using errcode = 'P0002';
    end if;
    insert into ocorrencia_anexos (id, organizacao_id, obra_id, ocorrencia_id, fase, storage_path, mime, bytes, sha256, latitude, longitude, capturado_em, autor_id)
    values ((a->>'id')::uuid, o.organizacao_id, p_obra, p_id, coalesce(a->>'fase', 'registro'), a->>'path', a->>'mime', (a->>'bytes')::int,
            nullif(a->>'sha256', ''), nullif(a->>'latitude', '')::numeric, nullif(a->>'longitude', '')::numeric,
            nullif(a->>'capturado_em', '')::timestamptz, auth.uid());
    insert into ocorrencia_eventos (organizacao_id, ocorrencia_id, tipo, para, ator_id)
    values (o.organizacao_id, p_id, 'anexo', coalesce(a->>'fase', 'registro'), auth.uid());
  end loop;

  -- Conclusão: retorno, data real e foto de conclusão
  if novo.status = 'concluida' and (atual.id is null or atual.status <> 'concluida') then
    if not exists (select 1 from ocorrencia_anexos where ocorrencia_id = p_id and fase = 'conclusao' and excluido_em is null) then
      raise exception 'Inclua ao menos uma foto da conclusão' using errcode = '22023';
    end if;
  end if;

  select jsonb_build_object('situacao', 'ok', 'id', id, 'revisao', revisao) into v_res from ocorrencias where id = p_id;
  insert into sync_operacoes (client_op_id, usuario_id, tipo, resultado) values (p_client_op, auth.uid(), 'salvar_ocorrencia', v_res);
  return v_res;
end $$;

-- ---------------------------------------------------------------------
-- 7. Logomarcas e modelos por construtora
-- ---------------------------------------------------------------------
alter table public.empresas add column if not exists logo_path text;
do $$ begin
  alter table public.empresas add constraint empresas_logo check (logo_path is null or logo_path like 'org/' || organizacao_id::text || '/marca/%');
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.organizacoes add constraint organizacoes_logo check (logo_path is null or logo_path like 'org/' || id::text || '/marca/%');
exception when duplicate_object then null; end $$;

create or replace function privado.storage_pode(p_nome text, p_acao text) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when split_part(p_nome, '/', 1) <> 'org' then false
    when split_part(p_nome, '/', 3) = 'marca' then exists (
      select 1 from organizacoes o where o.id::text = split_part(p_nome, '/', 2)
         and case when p_acao = 'ler' then privado.membro_ativo(o.id)
                  else privado.pode_org('admin.organizacao', o.id) or privado.pode_org('admin.obras', o.id) or privado.pode_org('admin.relatorios', o.id) end)
    when split_part(p_nome, '/', 3) = 'obra' then exists (
      select 1 from obras ob
       where ob.organizacao_id::text = split_part(p_nome, '/', 2)
         and ob.id::text = split_part(p_nome, '/', 4)
         and case when p_acao = 'ler' then privado.ver_obra(ob.id, ob.organizacao_id)
                  else privado.pode('registro.preencher', ob.id) end)
    else false end
$$;

alter table public.modelos_relatorio add column if not exists construtora_id uuid;
drop index if exists public.modelos_um_padrao;
create unique index if not exists modelos_um_padrao_v2 on public.modelos_relatorio
  (organizacao_id, coalesce(obra_id, construtora_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where padrao and ativo and excluido_em is null;

create or replace function privado.validar_config_relatorio() returns trigger
language plpgsql as $$
declare c jsonb := new.config; k text; v jsonb;
begin
  if jsonb_typeof(c) <> 'object' then raise exception 'Configuração do modelo inválida' using errcode = '22023'; end if;
  for k in select jsonb_object_keys(c) loop
    if k not in ('titulo','subtitulo','rodape','areas','secoes','fotos_por_linha','assinaturas','layout','codigo_documento','revisao_documento',
                 'logo_path','logo_construtora','campos_ocultos','catalogo_completo') then
      raise exception 'Item desconhecido na configuração: %', k using errcode = '22023';
    end if;
  end loop;
  if length(coalesce(c->>'titulo', '')) > 120 or length(coalesce(c->>'subtitulo', '')) > 200 or length(coalesce(c->>'rodape', '')) > 300 then
    raise exception 'Título, subtítulo ou rodapé longo demais' using errcode = '22023';
  end if;
  if coalesce(c->>'logo_path', '') <> '' and (c->>'logo_path') not like 'org/' || new.organizacao_id::text || '/marca/%' then
    raise exception 'Logomarca de outra organização' using errcode = '22023';
  end if;
  if (c ? 'logo_construtora' and jsonb_typeof(c->'logo_construtora') <> 'boolean') or (c ? 'catalogo_completo' and jsonb_typeof(c->'catalogo_completo') <> 'boolean') then
    raise exception 'Opção inválida no modelo' using errcode = '22023';
  end if;
  if c ? 'campos_ocultos' then
    if jsonb_typeof(c->'campos_ocultos') <> 'array' then raise exception 'Campos ocultos devem ser uma lista' using errcode = '22023'; end if;
    for v in select * from jsonb_array_elements(c->'campos_ocultos') loop
      if (v #>> '{}') not in ('empresa','responsavel','frente','quantidade_planejada','descricao','efetivo','equipamentos','horas_trabalhadas','paralisacao','observacoes','especificos') then
        raise exception 'Campo desconhecido no modelo: %', v #>> '{}' using errcode = '22023';
      end if;
    end loop;
  end if;
  if c ? 'layout' and (c->>'layout') not in ('padrao','construtora') then
    raise exception 'Layout do relatório inválido' using errcode = '22023';
  end if;
  if length(coalesce(c->>'codigo_documento', '')) > 40 or length(coalesce(c->>'revisao_documento', '')) > 10 then
    raise exception 'Código ou revisão do documento longo demais' using errcode = '22023';
  end if;
  if c ? 'areas' and jsonb_typeof(c->'areas') not in ('array','null') then
    raise exception 'Áreas do modelo devem ser uma lista' using errcode = '22023';
  end if;
  if jsonb_typeof(c->'areas') = 'array' then
    for v in select * from jsonb_array_elements(c->'areas') loop
      if jsonb_typeof(v) <> 'string' or not exists (select 1 from areas where organizacao_id = new.organizacao_id and chave = v #>> '{}') then
        raise exception 'Área inexistente no modelo: %', v #>> '{}' using errcode = '22023';
      end if;
    end loop;
  end if;
  if c ? 'secoes' then
    if jsonb_typeof(c->'secoes') <> 'object' then raise exception 'Seções do modelo inválidas' using errcode = '22023'; end if;
    for k, v in select * from jsonb_each(c->'secoes') loop
      if k not in ('quadro_areas','registros','fotos','producao','ocorrencias','historico','assinaturas',
                   'condicoes','efetivo','equipamentos','atividades','impedimentos','comentarios') or jsonb_typeof(v) <> 'boolean' then
        raise exception 'Seção inválida no modelo: %', k using errcode = '22023';
      end if;
    end loop;
  end if;
  if c ? 'fotos_por_linha' and (c->>'fotos_por_linha') not in ('1','2','3') then
    raise exception 'Fotos por linha deve ser 1, 2 ou 3' using errcode = '22023';
  end if;
  if c ? 'assinaturas' then
    if jsonb_typeof(c->'assinaturas') <> 'array' or jsonb_array_length(c->'assinaturas') > 4 then
      raise exception 'Informe até 4 campos de assinatura' using errcode = '22023';
    end if;
    for v in select * from jsonb_array_elements(c->'assinaturas') loop
      if jsonb_typeof(v) <> 'string' or length(v #>> '{}') not between 1 and 120 then
        raise exception 'Campo de assinatura inválido' using errcode = '22023';
      end if;
    end loop;
  end if;
  if new.construtora_id is not null and not exists (select 1 from empresas where id = new.construtora_id and organizacao_id = new.organizacao_id) then
    raise exception 'Construtora de outra organização' using errcode = '22023';
  end if;
  if new.construtora_id is not null and new.obra_id is not null then
    raise exception 'Escolha construtora ou obra, não as duas' using errcode = '22023';
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------
-- 8. Versão consolidada guarda também o núcleo das atividades
-- ---------------------------------------------------------------------
create or replace function privado.snapshot_rdo(p_rdo uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'rdo', to_jsonb(r) - 'excluido_em',
    'obra', (select jsonb_build_object('id', o.id, 'codigo', o.codigo, 'nome', o.nome, 'contrato', o.contrato, 'cliente', o.cliente,
                                       'data_ordem_servico', o.data_ordem_servico, 'inicio', o.inicio_previsto, 'termino', o.termino_previsto,
                                       'horario_trabalho', o.horario_trabalho) from obras o where o.id = r.obra_id),
    'areas', (select coalesce(jsonb_agg(jsonb_build_object(
        'rdo_area', to_jsonb(ra), 'area', jsonb_build_object('chave', a.chave, 'nome', a.nome_i18n),
        'sem_atividade', privado.area_sem_atividade(ra),
        'registros', (select coalesce(jsonb_agg(jsonb_build_object(
            'id', g.id, 'dados', g.dados, 'nucleo', g.nucleo, 'revisao', g.revisao, 'autor_id', g.autor_id,
            'formulario_versao_id', g.formulario_versao_id,
            'anexos', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'campo', x.campo_chave, 'path', x.storage_path, 'sha256', x.sha256)), '[]')
                         from anexos x where x.registro_id = g.id and x.excluido_em is null)) order by g.criado_em), '[]')
          from registros g where g.rdo_area_id = ra.id and g.excluido_em is null),
        'producao', (select coalesce(jsonb_agg(jsonb_build_object(
            'id', p.id, 'atividade', atv.chave, 'codigo', atv.codigo, 'unidade', atv.unidade, 'estrutura', e.numero, 'quantidade', p.quantidade,
            'observacao', p.observacao, 'autor_id', p.autor_id) order by p.criado_em), '[]')
          from producao p join atividades atv on atv.id = p.atividade_id left join estruturas e on e.id = p.estrutura_id
         where p.rdo_area_id = ra.id and p.excluido_em is null),
        'condicoes', (select coalesce(jsonb_agg(jsonb_build_object(
            'autor_id', c.autor_id, 'clima_manha', c.clima_manha, 'clima_tarde', c.clima_tarde, 'condicao', c.condicao,
            'efetivo', c.efetivo, 'pluviometria_mm', c.pluviometria_mm, 'observacao', c.observacao) order by c.criado_em), '[]')
          from condicoes_dia c where c.obra_id = r.obra_id and c.data = r.data and c.area_id = ra.area_id and c.excluido_em is null)
      ) order by a.ordem), '[]')
      from rdo_areas ra join areas a on a.id = ra.area_id where ra.rdo_id = r.id),
    'efetivo', (select coalesce(jsonb_agg(jsonb_build_object('categoria', f.categoria, 'empresa', f.empresa, 'descricao', f.descricao,
                                                             'quantidade', f.quantidade, 'autor_id', f.autor_id) order by f.categoria, f.empresa, f.descricao), '[]')
      from efetivo_dia f where f.obra_id = r.obra_id and f.data = r.data and f.excluido_em is null),
    'impedimentos', jsonb_build_object(
      'total', (select count(*) from estruturas where obra_id = r.obra_id and excluido_em is null),
      'por_tipo', coalesce((select jsonb_object_agg(t.impedimento, t.n) from (select impedimento, count(*) n from estruturas
                             where obra_id = r.obra_id and excluido_em is null and impedimento is not null group by 1) t), '{}'::jsonb)),
    'ocorrencias', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', oc.id, 'tipo', oc.tipo, 'impedimento', oc.impedimento, 'torres_afetadas', oc.torres_afetadas, 'categoria', oc.categoria, 'gravidade', oc.gravidade, 'titulo', oc.titulo,
        'status', oc.status, 'prazo', oc.prazo, 'area_id', oc.area_id, 'revisao', oc.revisao) order by oc.criado_em), '[]')
      from ocorrencias oc where oc.obra_id = r.obra_id and oc.data_ocorrencia = r.data and oc.excluido_em is null),
    'gerado_em', now())
  from rdos r where r.id = p_rdo
$$;

revoke execute on function public.salvar_dia(uuid, date, jsonb, int, uuid), public.salvar_efetivo_rdo(uuid, date, jsonb, int, uuid),
  public.importar_catalogo(uuid, text), public.salvar_registro(uuid, uuid, date, uuid, uuid, jsonb, int, uuid, timestamptz, jsonb) from anon, public;
grant execute on function public.salvar_dia(uuid, date, jsonb, int, uuid), public.salvar_efetivo_rdo(uuid, date, jsonb, int, uuid),
  public.importar_catalogo(uuid, text), public.salvar_registro(uuid, uuid, date, uuid, uuid, jsonb, int, uuid, timestamptz, jsonb) to authenticated;
grant execute on all functions in schema privado to authenticated;
