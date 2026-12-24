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
