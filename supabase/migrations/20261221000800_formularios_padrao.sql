-- =====================================================================
-- RDO INTEGRADO — Migration 0800: formulários padrão das seis áreas
-- São DADOS (não código): o administrador edita, cria versões novas ou
-- desativa pelo construtor de formulários.
-- =====================================================================

create or replace function privado.cf(p_chave text, p_tipo text, p_pt text, p_es text, p_en text, p_extra jsonb default '{}'::jsonb)
returns jsonb language sql immutable as $$
  select jsonb_build_object('chave', p_chave, 'tipo', p_tipo,
    'rotulo', jsonb_build_object('pt-BR', p_pt, 'es', p_es, 'en', p_en)) || p_extra
$$;

create or replace function privado.secao(p_chave text, p_pt text, p_es text, p_en text, variadic p_campos jsonb[])
returns jsonb language sql immutable as $$
  select jsonb_build_object('chave', p_chave, 'titulo', jsonb_build_object('pt-BR', p_pt, 'es', p_es, 'en', p_en),
                            'campos', to_jsonb(p_campos))
$$;

create or replace function privado.esquemas_padrao() returns table (area_chave text, chave text, nome jsonb, esquema jsonb)
language sql immutable as $$
  select 'engenharia', 'producao_diaria', '{"pt-BR":"Produção diária","es":"Producción diaria","en":"Daily production"}'::jsonb,
    jsonb_build_object('secoes', jsonb_build_array(
      privado.secao('frente', 'Frente de serviço', 'Frente de trabajo', 'Work front',
        privado.cf('atividade', 'selecao', 'Atividade', 'Actividad', 'Activity', '{"obrigatorio":true,"opcoes":["Supressão vegetal","Abertura de acesso","Topografia","Escavação","Fundação","Concretagem","Montagem de torres","Lançamento de cabos","Comissionamento"]}'),
        privado.cf('torre', 'estrutura', 'Torre / estrutura', 'Torre / estructura', 'Tower / structure'),
        privado.cf('quantidade_planejada', 'numero', 'Quantidade planejada', 'Cantidad planificada', 'Planned quantity', '{"min":0}'),
        privado.cf('quantidade_executada', 'numero', 'Quantidade executada', 'Cantidad ejecutada', 'Executed quantity', '{"obrigatorio":true,"min":0,"indicador":"qtd_executada"}'),
        privado.cf('unidade', 'selecao', 'Unidade', 'Unidad', 'Unit', '{"obrigatorio":true,"opcoes":["un","m","m²","m³","km","t","torre"]}')),
      privado.secao('recursos', 'Recursos', 'Recursos', 'Resources',
        privado.cf('efetivo', 'numero', 'Efetivo (pessoas)', 'Personal (personas)', 'Workforce (people)', '{"obrigatorio":true,"min":0,"indicador":"efetivo"}'),
        privado.cf('equipamentos', 'texto_longo', 'Equipamentos', 'Equipos', 'Equipment'),
        privado.cf('horas_trabalhadas', 'numero', 'Horas trabalhadas', 'Horas trabajadas', 'Hours worked', '{"min":0,"max":24}')),
      privado.secao('ocorrencias', 'Paralisações', 'Paralizaciones', 'Stoppages',
        privado.cf('houve_paralisacao', 'sim_nao', 'Houve paralisação?', '¿Hubo paralización?', 'Was there a stoppage?', '{"obrigatorio":true}'),
        privado.cf('motivo_paralisacao', 'texto_longo', 'Motivo da paralisação', 'Motivo de la paralización', 'Stoppage reason', '{"obrigatorio":true,"visivel_se":{"campo":"houve_paralisacao","igual":true}}'),
        privado.cf('horas_paralisadas', 'numero', 'Horas paralisadas', 'Horas paralizadas', 'Hours stopped', '{"min":0,"max":24,"visivel_se":{"campo":"houve_paralisacao","igual":true}}'),
        privado.cf('fotos', 'fotos', 'Fotografias', 'Fotografías', 'Photos', '{"obrigatorio":true,"min":1,"max":10}'),
        privado.cf('observacoes', 'observacoes', 'Observações', 'Observaciones', 'Notes'))))
  union all
  select 'sso', 'registro_sso', '{"pt-BR":"Registro diário de SSO","es":"Registro diario de SSO","en":"Daily OHS record"}'::jsonb,
    jsonb_build_object('secoes', jsonb_build_array(
      privado.secao('dds', 'DDS', 'Charla de seguridad', 'Toolbox talk',
        privado.cf('dds_realizado', 'sim_nao', 'DDS realizado?', '¿Charla realizada?', 'Toolbox talk held?', '{"obrigatorio":true}'),
        privado.cf('dds_tema', 'texto', 'Tema do DDS', 'Tema', 'Topic', '{"obrigatorio":true,"visivel_se":{"campo":"dds_realizado","igual":true}}'),
        privado.cf('dds_participantes', 'numero', 'Participantes', 'Participantes', 'Attendees', '{"min":0,"visivel_se":{"campo":"dds_realizado","igual":true}}')),
      privado.secao('inspecoes', 'Inspeções e desvios', 'Inspecciones y desvíos', 'Inspections and deviations',
        privado.cf('inspecoes_realizadas', 'numero', 'Inspeções realizadas', 'Inspecciones realizadas', 'Inspections done', '{"min":0}'),
        privado.cf('desvios', 'texto_longo', 'Desvios e condições inseguras', 'Desvíos y condiciones inseguras', 'Deviations and unsafe conditions'),
        privado.cf('houve_incidente', 'sim_nao', 'Houve incidente?', '¿Hubo incidente?', 'Was there an incident?', '{"obrigatorio":true}'),
        privado.cf('descricao_incidente', 'texto_longo', 'Descrição do incidente', 'Descripción del incidente', 'Incident description', '{"obrigatorio":true,"visivel_se":{"campo":"houve_incidente","igual":true}}'),
        privado.cf('acoes', 'texto_longo', 'Ações preventivas e corretivas', 'Acciones preventivas y correctivas', 'Preventive and corrective actions'),
        privado.cf('efetivo_envolvido', 'numero', 'Efetivo envolvido', 'Personal involucrado', 'Workforce involved', '{"min":0}'),
        privado.cf('fotos', 'fotos', 'Evidências', 'Evidencias', 'Evidence', '{"max":10}'))))
  union all
  select 'meio_ambiente', 'registro_ambiental', '{"pt-BR":"Registro ambiental","es":"Registro ambiental","en":"Environmental record"}'::jsonb,
    jsonb_build_object('secoes', jsonb_build_array(
      privado.secao('atividade', 'Atividade', 'Actividad', 'Activity',
        privado.cf('tipo', 'selecao', 'Tipo', 'Tipo', 'Type', '{"obrigatorio":true,"opcoes":["Supressão","Resíduos","Condicionantes","Licenças","Inspeção ambiental","Recuperação de áreas"]}'),
        privado.cf('torre', 'estrutura', 'Torre / estrutura', 'Torre / estructura', 'Tower / structure'),
        privado.cf('descricao', 'texto_longo', 'Descrição', 'Descripción', 'Description', '{"obrigatorio":true}'),
        privado.cf('houve_ocorrencia', 'sim_nao', 'Houve ocorrência ambiental?', '¿Hubo ocurrencia ambiental?', 'Environmental occurrence?', '{"obrigatorio":true}'),
        privado.cf('descricao_ocorrencia', 'texto_longo', 'Descrição da ocorrência', 'Descripción de la ocurrencia', 'Occurrence description', '{"obrigatorio":true,"visivel_se":{"campo":"houve_ocorrencia","igual":true}}'),
        privado.cf('localizacao', 'localizacao', 'Localização', 'Ubicación', 'Location'),
        privado.cf('fotos', 'fotos', 'Fotografias', 'Fotografías', 'Photos', '{"obrigatorio":true,"min":1,"max":10}'))))
  union all
  select 'infraestrutura', 'condicoes_infra', '{"pt-BR":"Condições de infraestrutura","es":"Condiciones de infraestructura","en":"Infrastructure conditions"}'::jsonb,
    jsonb_build_object('secoes', jsonb_build_array(
      privado.secao('local', 'Local', 'Lugar', 'Place',
        privado.cf('local', 'selecao', 'Local', 'Lugar', 'Place', '{"obrigatorio":true,"opcoes":["Canteiro","Alojamento","Cozinha / refeitório","Escritório","Acesso"]}'),
        privado.cf('itens', 'selecao_multipla', 'Itens verificados', 'Ítems verificados', 'Items checked', '{"opcoes":["Energia","Água","Saneamento","Limpeza","Manutenção","Segurança patrimonial"]}'),
        privado.cf('condicao', 'selecao', 'Condição geral', 'Condición general', 'Overall condition', '{"obrigatorio":true,"opcoes":["Boa","Regular","Ruim"]}'),
        privado.cf('manutencoes', 'texto_longo', 'Manutenções e pendências', 'Mantenimientos y pendientes', 'Maintenance and open items'),
        privado.cf('fotos', 'fotos', 'Fotografias', 'Fotografías', 'Photos', '{"max":10}'))))
  union all
  select 'qualidade', 'registro_qualidade', '{"pt-BR":"Registro de qualidade","es":"Registro de calidad","en":"Quality record"}'::jsonb,
    jsonb_build_object('secoes', jsonb_build_array(
      privado.secao('inspecao', 'Inspeção', 'Inspección', 'Inspection',
        privado.cf('tipo', 'selecao', 'Tipo', 'Tipo', 'Type', '{"obrigatorio":true,"opcoes":["Inspeção","Ensaio","Liberação","Não conformidade"]}'),
        privado.cf('torre', 'estrutura', 'Torre / estrutura', 'Torre / estructura', 'Tower / structure'),
        privado.cf('resultado', 'selecao', 'Resultado', 'Resultado', 'Result', '{"obrigatorio":true,"opcoes":["Conforme","Não conforme","Liberado com ressalva"]}'),
        privado.cf('descricao', 'texto_longo', 'Descrição', 'Descripción', 'Description', '{"obrigatorio":true}'),
        privado.cf('acao_corretiva', 'texto_longo', 'Ação corretiva', 'Acción correctiva', 'Corrective action', '{"obrigatorio":true,"visivel_se":{"campo":"resultado","igual":"Não conforme"}}'),
        privado.cf('fotos', 'fotos', 'Evidências', 'Evidencias', 'Evidence', '{"max":10}'),
        privado.cf('documentos', 'documentos', 'Documentos (PDF)', 'Documentos (PDF)', 'Documents (PDF)', '{"max":5}'))))
  union all
  select 'logistica', 'recebimento', '{"pt-BR":"Recebimento e movimentação","es":"Recepción y movimiento","en":"Receiving and handling"}'::jsonb,
    jsonb_build_object('secoes', jsonb_build_array(
      privado.secao('documento', 'Documento', 'Documento', 'Document',
        privado.cf('tipo', 'selecao', 'Tipo', 'Tipo', 'Type', '{"obrigatorio":true,"opcoes":["Recebimento","Expedição","Transferência","Transporte"]}'),
        privado.cf('nf', 'texto', 'Nota fiscal', 'Factura', 'Invoice', '{"obrigatorio":true}'),
        privado.cf('pedido', 'texto', 'Pedido', 'Pedido', 'Purchase order'),
        privado.cf('fornecedor', 'texto', 'Fornecedor', 'Proveedor', 'Supplier')),
      privado.secao('material', 'Material', 'Material', 'Material',
        privado.cf('material', 'texto', 'Material', 'Material', 'Material', '{"obrigatorio":true}'),
        privado.cf('quantidade', 'numero', 'Quantidade', 'Cantidad', 'Quantity', '{"obrigatorio":true,"min":0}'),
        privado.cf('peso_kg', 'numero', 'Peso (kg)', 'Peso (kg)', 'Weight (kg)', '{"min":0}'),
        privado.cf('pendencias', 'texto_longo', 'Pendências', 'Pendientes', 'Open items'),
        privado.cf('fotos', 'fotos', 'Fotografias', 'Fotografías', 'Photos', '{"max":10}'))))
$$;

create or replace function privado.criar_formularios_padrao(p_org uuid) returns void
language plpgsql security definer set search_path = public as $$
declare e record; v_area uuid; v_form uuid; v_ver uuid;
begin
  for e in select * from privado.esquemas_padrao() loop
    select id into v_area from areas where organizacao_id = p_org and chave = e.area_chave;
    if v_area is null or exists (select 1 from formularios where organizacao_id = p_org and chave = e.chave) then continue; end if;
    insert into formularios (organizacao_id, area_id, chave, nome_i18n, rascunho) values (p_org, v_area, e.chave, e.nome, e.esquema)
      returning id into v_form;
    insert into formulario_versoes (organizacao_id, formulario_id, numero, esquema, notas)
      values (p_org, v_form, 1, e.esquema, 'Versão inicial padrão') returning id into v_ver;
    update formularios set versao_publicada_id = v_ver where id = v_form;
  end loop;
end $$;

-- Gatilho com nome posterior a t_preparar (gatilhos disparam em ordem alfabética): áreas já existem
create or replace function privado.t_formularios_padrao() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform privado.criar_formularios_padrao(new.id);
  return new;
end $$;
drop trigger if exists t_z_formularios_padrao on public.organizacoes;
create trigger t_z_formularios_padrao after insert on public.organizacoes for each row execute function privado.t_formularios_padrao();

-- Organizações já existentes recebem os formulários (idempotente)
do $$ declare o record; begin
  for o in select id from public.organizacoes loop perform privado.criar_formularios_padrao(o.id); end loop;
end $$;

-- Os esquemas padrão precisam passar na mesma validação do construtor
do $$ declare e record; erros text[]; begin
  for e in select * from privado.esquemas_padrao() loop
    erros := privado.validar_esquema(e.esquema);
    if cardinality(erros) > 0 then raise exception 'Esquema padrão % inválido: %', e.chave, erros; end if;
  end loop;
end $$;
