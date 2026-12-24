-- =====================================================================
-- RDO INTEGRADO — atualização para a v1.4 (RDO no layout da construtora)
-- Colar no SQL Editor do Supabase e executar. Para banco já na v1.3 (pode ser reexecutado).
-- Gerado a partir de supabase/migrations/ (não editar à mão).
-- =====================================================================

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
