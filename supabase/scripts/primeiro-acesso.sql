-- =====================================================================
-- PRIMEIRO ACESSO — rodar UMA VEZ no SQL Editor do Supabase, depois de:
--   1. aplicar as migrations;
--   2. criar sua conta pelo app (Criar conta) e confirmar o e-mail.
-- Troque os três valores marcados com <<< >>> antes de executar.
-- O script é seguro para rodar de novo (não duplica nada).
-- =====================================================================
do $$
declare
  v_email text := '<<<seu-email@empresa.com>>>';
  v_slug  text := '<<<codigo-da-organizacao>>>';   -- ex.: edp-transmissao (minúsculas, sem espaço)
  v_nome  text := '<<<Nome da organização>>>';
  v_usuario uuid; v_org uuid; v_admin uuid; v_gestor uuid; v_membro uuid;
begin
  select id into v_usuario from public.usuarios where lower(email) = lower(v_email);
  if v_usuario is null then
    raise exception 'Conta % não encontrada. Crie a conta pelo app e confirme o e-mail antes.', v_email;
  end if;

  -- 1. Torna o usuário administrador da plataforma
  perform set_config('rdo.operacao_privilegiada', 'on', true);
  update public.usuarios set eh_superadmin = true where id = v_usuario;

  -- 2. Cria a organização (papéis padrão e seis áreas nascem automaticamente)
  select id into v_org from public.organizacoes where slug = v_slug;
  if v_org is null then
    insert into public.organizacoes (slug, nome, nome_exibicao) values (v_slug, v_nome, v_nome) returning id into v_org;
  end if;

  -- 3. Vincula o usuário como administrador da organização, em todas as obras
  select id into v_admin from public.perfis_acesso where organizacao_id = v_org and chave = 'admin_org';
  select id into v_gestor from public.perfis_acesso where organizacao_id = v_org and chave = 'gestor_obra';
  insert into public.membros_organizacao (organizacao_id, usuario_id, perfil_org_id, status, aprovado_em)
  values (v_org, v_usuario, v_admin, 'ativo', now())
  on conflict (organizacao_id, usuario_id) do update set status = 'ativo', perfil_org_id = v_admin
  returning id into v_membro;
  insert into public.vinculos_obra (organizacao_id, membro_id, obra_id, area_id, perfil_id)
  values (v_org, v_membro, null, null, v_gestor)
  on conflict do nothing;

  raise notice 'Pronto. Organização % (código %) criada e % definido como administrador.', v_nome, v_slug, v_email;
end $$;
