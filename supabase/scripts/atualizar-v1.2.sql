-- =====================================================================
-- RDO INTEGRADO — atualização para a v1.2 (relatório individual do fiscal)
-- Colar no SQL Editor do Supabase e executar. Para banco já na v1.1 (pode ser reexecutado).
-- Gerado a partir de supabase/migrations/ (não editar à mão).
-- =====================================================================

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
