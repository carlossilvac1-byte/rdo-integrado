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
