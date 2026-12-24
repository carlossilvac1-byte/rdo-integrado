-- =====================================================================
-- RDO INTEGRADO — atualização para a v1.1 (Lista de Construção)
-- Colar no SQL Editor do Supabase e executar. Para banco já na v1.0 (pode ser reexecutado).
-- Gerado a partir de supabase/migrations/ (não editar à mão).
-- =====================================================================

-- >>> 20261224000500_lista_construcao.sql
-- =====================================================================
-- RDO INTEGRADO — Migration 1500: Lista de Construção nas estruturas
-- Dados técnicos de cada torre (progressiva, UTM, cota, vão, tipo, alturas)
-- e "dados" com as demais colunas da planilha (pernas, fundações, etc.).
-- importar_estruturas: insere as novas e atualiza as existentes pelo número,
-- numa transação; torres que não estão na planilha ficam como estão.
-- =====================================================================

alter table public.estruturas add column if not exists operacao text check (operacao is null or length(operacao) <= 40);
alter table public.estruturas add column if not exists progressiva_m numeric(12,3);
alter table public.estruturas add column if not exists utm_e numeric(12,3);
alter table public.estruturas add column if not exists utm_n numeric(12,3);
alter table public.estruturas add column if not exists utm_fuso text check (utm_fuso is null or utm_fuso ~ '^[0-9]{1,2}[NS]$');
alter table public.estruturas add column if not exists cota_m numeric(10,3);
alter table public.estruturas add column if not exists deflexao text check (deflexao is null or length(deflexao) <= 40);
alter table public.estruturas add column if not exists vao_vante_m numeric(10,3);
alter table public.estruturas add column if not exists altura_util_m numeric(7,2);
alter table public.estruturas add column if not exists altura_total_m numeric(7,2);
alter table public.estruturas add column if not exists extensao_m numeric(7,2);
alter table public.estruturas add column if not exists pe_referencia text check (pe_referencia is null or length(pe_referencia) <= 10);
alter table public.estruturas add column if not exists dados jsonb not null default '{}'::jsonb;
alter table public.estruturas drop constraint if exists estruturas_dados_objeto;
alter table public.estruturas add constraint estruturas_dados_objeto check (jsonb_typeof(dados) = 'object' and pg_column_size(dados) <= 32000);

-- Conversão tolerante: número ou nulo (texto não numérico vira nulo)
create or replace function privado.num(p jsonb) returns numeric
language plpgsql immutable as $$
begin
  if p is null or jsonb_typeof(p) = 'null' then return null; end if;
  if jsonb_typeof(p) = 'number' then return (p #>> '{}')::numeric; end if;
  return nullif(replace(trim(p #>> '{}'), ',', '.'), '')::numeric;
exception when others then return null;
end $$;

create or replace function public.importar_estruturas(p_obra uuid, p_estruturas jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o obras; x jsonb; i int := 0; v_num text; v_id uuid; v_ins int := 0; v_upd int := 0; v_lat numeric; v_lon numeric; v_dup text;
begin
  select * into o from obras where id = p_obra and excluido_em is null;
  if not found then raise exception 'Obra não encontrada' using errcode = 'P0002'; end if;
  if not privado.pode_org('admin.obras', o.organizacao_id) then raise exception 'Sem permissão para cadastrar torres' using errcode = '42501'; end if;
  if p_estruturas is null or jsonb_typeof(p_estruturas) <> 'array' or jsonb_array_length(p_estruturas) = 0 then
    raise exception 'Nenhuma estrutura para importar' using errcode = '22023';
  end if;
  if jsonb_array_length(p_estruturas) > 5000 then raise exception 'Máximo de 5.000 estruturas por importação' using errcode = '22023'; end if;
  select string_agg(n, ', ') into v_dup from (
    select upper(trim(e->>'numero')) n from jsonb_array_elements(p_estruturas) e group by 1 having count(*) > 1 limit 5) d;
  if v_dup is not null then raise exception 'Estruturas repetidas na planilha: %', v_dup using errcode = '22023'; end if;

  perform pg_advisory_xact_lock(hashtext('estruturas:' || p_obra::text));
  for x in select * from jsonb_array_elements(p_estruturas) loop
    i := i + 1;
    v_num := trim(x->>'numero');
    if coalesce(v_num, '') = '' or length(v_num) > 40 then raise exception 'Linha %: número da estrutura inválido', i using errcode = '22023'; end if;
    if jsonb_typeof(coalesce(x->'dados', '{}'::jsonb)) <> 'object' then raise exception 'Linha %: dados inválidos', i using errcode = '22023'; end if;
    v_lat := privado.num(x->'latitude'); v_lon := privado.num(x->'longitude');
    if (v_lat is not null and (v_lat < -90 or v_lat > 90)) or (v_lon is not null and (v_lon < -180 or v_lon > 180)) then
      raise exception 'Estrutura %: coordenada inválida', v_num using errcode = '22023';
    end if;
    select id into v_id from estruturas where obra_id = p_obra and upper(numero) = upper(v_num) and excluido_em is null;
    if v_id is null then
      insert into estruturas (organizacao_id, obra_id, numero, tipo, latitude, longitude, ordem, operacao, progressiva_m, utm_e, utm_n, utm_fuso,
                              cota_m, deflexao, vao_vante_m, altura_util_m, altura_total_m, extensao_m, pe_referencia, dados)
      values (o.organizacao_id, p_obra, v_num, nullif(left(trim(x->>'tipo'), 60), ''), v_lat, v_lon, i, nullif(left(trim(x->>'operacao'), 40), ''),
              privado.num(x->'progressiva_m'), privado.num(x->'utm_e'), privado.num(x->'utm_n'), nullif(x->>'utm_fuso', ''),
              privado.num(x->'cota_m'), nullif(left(trim(x->>'deflexao'), 40), ''), privado.num(x->'vao_vante_m'), privado.num(x->'altura_util_m'),
              privado.num(x->'altura_total_m'), privado.num(x->'extensao_m'), nullif(left(trim(x->>'pe_referencia'), 10), ''), coalesce(x->'dados', '{}'::jsonb));
      v_ins := v_ins + 1;
    else
      update estruturas set tipo = nullif(left(trim(x->>'tipo'), 60), ''), latitude = coalesce(v_lat, latitude), longitude = coalesce(v_lon, longitude),
             ordem = i, operacao = nullif(left(trim(x->>'operacao'), 40), ''), progressiva_m = privado.num(x->'progressiva_m'),
             utm_e = privado.num(x->'utm_e'), utm_n = privado.num(x->'utm_n'), utm_fuso = nullif(x->>'utm_fuso', ''), cota_m = privado.num(x->'cota_m'),
             deflexao = nullif(left(trim(x->>'deflexao'), 40), ''), vao_vante_m = privado.num(x->'vao_vante_m'), altura_util_m = privado.num(x->'altura_util_m'),
             altura_total_m = privado.num(x->'altura_total_m'), extensao_m = privado.num(x->'extensao_m'),
             pe_referencia = nullif(left(trim(x->>'pe_referencia'), 10), ''), dados = coalesce(x->'dados', '{}'::jsonb)
       where id = v_id;
      v_upd := v_upd + 1;
    end if;
  end loop;
  return jsonb_build_object('inseridas', v_ins, 'atualizadas', v_upd, 'total', i);
end $$;

revoke execute on function public.importar_estruturas(uuid, jsonb) from public, anon;
grant execute on function public.importar_estruturas(uuid, jsonb) to authenticated;
grant execute on all functions in schema privado to authenticated;
