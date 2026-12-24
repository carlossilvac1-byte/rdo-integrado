-- =====================================================================
-- RDO INTEGRADO — atualização para a v1.0
-- Colar no SQL Editor do Supabase e executar. Para banco já instalado com a v0.3 (pode ser reexecutado).
-- Gerado a partir de supabase/migrations/ (não editar à mão).
-- =====================================================================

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
