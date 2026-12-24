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
