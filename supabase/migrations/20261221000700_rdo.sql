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
