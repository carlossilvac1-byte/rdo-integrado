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
