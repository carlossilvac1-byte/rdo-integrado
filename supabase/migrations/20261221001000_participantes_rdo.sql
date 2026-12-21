-- =====================================================================
-- RDO INTEGRADO — Migration 1000: nomes dos participantes de um RDO
-- O cadastro de usuários é restrito (RLS). Para o relatório mostrar quem
-- registrou, enviou, aprovou e fechou, esta função devolve SOMENTE nome
-- (sem e-mail) de quem participou do RDO, a quem pode ver a obra.
-- =====================================================================
create or replace function public.participantes_rdo(p_rdo uuid) returns table (id uuid, nome text)
language sql stable security definer set search_path = public as $$
  select u.id, coalesce(nullif(u.nome, ''), split_part(u.email, '@', 1))
    from usuarios u
   where exists (select 1 from rdos r where r.id = p_rdo and privado.pode('obra.ver', r.obra_id))
     and u.id in (
       select ator_id from transicoes t where t.entidade_id = p_rdo
          or t.entidade_id in (select ra.id from rdo_areas ra where ra.rdo_id = p_rdo)
       union select autor_id from registros where rdo_id = p_rdo
       union select atualizado_por from registros where rdo_id = p_rdo)
$$;
revoke execute on function public.participantes_rdo(uuid) from public, anon;
grant execute on function public.participantes_rdo(uuid) to authenticated;
