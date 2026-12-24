-- =====================================================================
-- RDO INTEGRADO — atualização para a v1.5 (dia sempre aberto)
-- Colar no SQL Editor do Supabase e executar. Para banco já na v1.4 (pode ser reexecutado).
-- Gerado a partir de supabase/migrations/ (não editar à mão).
-- =====================================================================

-- >>> 20261224000900_area_sempre_aberta.sql
-- =====================================================================
-- v1.5 — Área nunca trava para novos lançamentos enquanto o RDO do dia
-- estiver em preenchimento (outra torre, outra frente, outro fiscal).
-- Lançamento novo numa área já aprovada devolve a área para
-- "em preenchimento" (fica no histórico) e ela é enviada/aprovada de novo.
-- Só a consolidação e o fechamento do RDO travam o dia.
-- Aditiva e reexecutável.
-- =====================================================================
create or replace function privado.area_editavel(p_rdo_area uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from rdo_areas ra join rdos r on r.id = ra.rdo_id
                  where ra.id = p_rdo_area and r.status = 'em_preenchimento')
$$;
grant execute on all functions in schema privado to authenticated;

-- Foto nova num registro de área já enviada/aprovada também devolve a área
create or replace function privado.reabrir_area_por_anexo() returns trigger
language plpgsql security definer set search_path = public as $$
declare ra rdo_areas;
begin
  select a.* into ra from rdo_areas a join registros g on g.rdo_area_id = a.id where g.id = new.registro_id for update of a;
  if ra.status in ('pendente_validacao','revisado','aprovado') then
    update rdo_areas set status = 'em_preenchimento', sem_ocorrencia = false, revisado_por = null, revisado_em = null,
                         aprovado_por = null, aprovado_em = null where id = ra.id;
    perform privado.transicao(ra.organizacao_id, ra.obra_id, 'rdo_area', ra.id, ra.status, 'em_preenchimento',
                              'Nova foto após o envio: enviar a área de novo');
  end if;
  return new;
end $$;
drop trigger if exists t_zz_reabrir_area on public.anexos;
create trigger t_zz_reabrir_area after insert on public.anexos for each row execute function privado.reabrir_area_por_anexo();
grant execute on all functions in schema privado to authenticated;
