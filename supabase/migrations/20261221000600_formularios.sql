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
