-- =====================================================================
-- RDO INTEGRADO — atualização para a v2.0 (tela única do RDO)
-- Colar no SQL Editor do Supabase e executar. Para banco já na v1.5 (pode ser reexecutado).
-- Gerado a partir de supabase/migrations/ (não editar à mão).
-- =====================================================================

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
