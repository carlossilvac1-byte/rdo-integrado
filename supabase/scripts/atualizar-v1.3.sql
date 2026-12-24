-- =====================================================================
-- RDO INTEGRADO — atualização para a v1.3 (informativos de campo)
-- Colar no SQL Editor do Supabase e executar. Para banco já na v1.2 (pode ser reexecutado).
-- Gerado a partir de supabase/migrations/ (não editar à mão).
-- =====================================================================

-- >>> 20261224000700_informativos_padrao.sql
-- =====================================================================
-- v1.3 — Formulários "Informativo" (modelo de campo para WhatsApp)
-- Baseados nos informativos que os fiscais já mandam nos grupos:
--  * SSO: atividade, empresa, local, checklist de inspeção, líder, fotos;
--  * Engenharia: torre/local, atividades (uma por linha, com %), situação,
--    equipe e empresa, fotos.
-- Formulários NOVOS (chaves próprias): os existentes não são alterados.
-- São dados: o administrador edita pelo construtor. Aditiva e reexecutável.
-- =====================================================================

create or replace function privado.esquemas_informativo() returns table (area_chave text, chave text, nome jsonb, esquema jsonb)
language sql immutable as $$
  select 'sso', 'informativo_sso', '{"pt-BR":"Informativo SSO (inspeção de frente)","es":"Informe SSO (inspección de frente)","en":"HSE bulletin (work front inspection)"}'::jsonb,
    jsonb_build_object('secoes', jsonb_build_array(
      privado.secao('frente', 'Frente de serviço', 'Frente de trabajo', 'Work front',
        privado.cf('atividade', 'texto', 'Atividade', 'Actividad', 'Activity', '{"obrigatorio":true}'),
        privado.cf('empresa', 'texto', 'Empresa', 'Empresa', 'Company', '{"obrigatorio":true}'),
        privado.cf('torre', 'estrutura', 'Torre / estrutura', 'Torre / estructura', 'Tower / structure'),
        privado.cf('local', 'texto', 'Local', 'Lugar', 'Place')),
      privado.secao('inspecao', 'Inspeção de SSO', 'Inspección de SSO', 'HSE inspection',
        privado.cf('inspecoes', 'selecao_multipla', 'Inspeção de SSO', 'Inspección de SSO', 'HSE inspection',
          '{"obrigatorio":true,"opcoes":["Verificação da APR","Verificação do DDS","Permissão de trabalho (PT)","Inspeção visual dos EPIs","Inspeção ferramental","Inspeção de máquinas e equipamentos","Isolamento e sinalização da área","Trabalho em altura (cinto e ancoragem)","Escavação com talude / escoramento contra soterramento","Verificação da área de vivência e condições sanitárias"]}'),
        privado.cf('outras_verificacoes', 'texto_longo', 'Outras verificações', 'Otras verificaciones', 'Other checks'),
        privado.cf('houve_desvio', 'sim_nao', 'Houve desvio?', '¿Hubo desvío?', 'Any deviation?', '{"obrigatorio":true}'),
        privado.cf('desvio', 'texto_longo', 'Desvio encontrado', 'Desvío encontrado', 'Deviation found', '{"obrigatorio":true,"visivel_se":{"campo":"houve_desvio","igual":true}}'),
        privado.cf('acao', 'texto_longo', 'Ação tomada', 'Acción tomada', 'Action taken', '{"obrigatorio":true,"visivel_se":{"campo":"houve_desvio","igual":true}}'),
        privado.cf('lider', 'texto', 'Líder de equipe da empresa', 'Líder de equipo de la empresa', 'Company team leader'),
        privado.cf('fotos', 'fotos', 'Fotografias', 'Fotografías', 'Photos', '{"obrigatorio":true,"min":1,"max":10}'))))
  union all
  select 'engenharia', 'informativo_frente', '{"pt-BR":"Informativo de frente (acompanhamento)","es":"Informe de frente (seguimiento)","en":"Work front bulletin (follow-up)"}'::jsonb,
    jsonb_build_object('secoes', jsonb_build_array(
      privado.secao('frente', 'Frente de serviço', 'Frente de trabajo', 'Work front',
        privado.cf('torre', 'estrutura', 'Torre / estrutura', 'Torre / estructura', 'Tower / structure'),
        privado.cf('local', 'texto', 'Local / vão / setor', 'Lugar / vano / sector', 'Place / span / sector'),
        privado.cf('atividades', 'texto_longo', 'Atividades (uma por linha, com % se em andamento)', 'Actividades (una por línea, con % si en curso)', 'Activities (one per line, with % if in progress)', '{"obrigatorio":true}'),
        privado.cf('situacao', 'selecao', 'Situação', 'Situación', 'Status', '{"obrigatorio":true,"opcoes":["Concluído","Em andamento","Paralisado"]}'),
        privado.cf('percentual', 'numero', 'Avanço (%)', 'Avance (%)', 'Progress (%)', '{"min":0,"max":100,"visivel_se":{"campo":"situacao","igual":"Em andamento"}}'),
        privado.cf('motivo', 'texto_longo', 'Motivo da paralisação', 'Motivo de la paralización', 'Stoppage reason', '{"obrigatorio":true,"visivel_se":{"campo":"situacao","igual":"Paralisado"}}'),
        privado.cf('equipe', 'texto', 'Equipe / encarregado', 'Equipo / encargado', 'Crew / foreman'),
        privado.cf('empresa', 'texto', 'Empresa', 'Empresa', 'Company'),
        privado.cf('fotos', 'fotos', 'Fotografias', 'Fotografías', 'Photos', '{"obrigatorio":true,"min":1,"max":10}'))))
$$;

create or replace function privado.criar_informativos(p_org uuid) returns void
language plpgsql security definer set search_path = public as $$
declare e record; v_area uuid; v_form uuid; v_ver uuid;
begin
  for e in select * from privado.esquemas_informativo() loop
    select id into v_area from areas where organizacao_id = p_org and chave = e.area_chave;
    if v_area is null or exists (select 1 from formularios where organizacao_id = p_org and chave = e.chave) then continue; end if;
    insert into formularios (organizacao_id, area_id, chave, nome_i18n, rascunho, ordem) values (p_org, v_area, e.chave, e.nome, e.esquema, -1)
      returning id into v_form;
    insert into formulario_versoes (organizacao_id, formulario_id, numero, esquema, notas)
      values (p_org, v_form, 1, e.esquema, 'Versão inicial padrão (informativo de campo)') returning id into v_ver;
    update formularios set versao_publicada_id = v_ver where id = v_form;
  end loop;
end $$;

create or replace function privado.t_informativos() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform privado.criar_informativos(new.id);
  return new;
end $$;
drop trigger if exists t_zz_informativos on public.organizacoes;
create trigger t_zz_informativos after insert on public.organizacoes for each row execute function privado.t_informativos();

do $$ declare e record; erros text[]; begin
  for e in select * from privado.esquemas_informativo() loop
    erros := privado.validar_esquema(e.esquema);
    if cardinality(erros) > 0 then raise exception 'Esquema padrão % inválido: %', e.chave, erros; end if;
  end loop;
end $$;

do $$ declare o record; begin
  for o in select id from public.organizacoes loop perform privado.criar_informativos(o.id); end loop;
end $$;

grant execute on all functions in schema privado to authenticated;
