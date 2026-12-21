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
