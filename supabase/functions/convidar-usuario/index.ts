/**
 * Edge Function: convidar-usuario
 *
 * 1. Recebe { organizacao_id, email, perfil_org_id?, vinculos[] } com o JWT do administrador.
 * 2. Chama public.registrar_convite COM O TOKEN DO PRÓPRIO USUÁRIO: a permissão
 *    (admin.usuarios) e a validação dos vínculos são feitas no banco.
 * 3. Só depois, com a service role (disponível apenas aqui no servidor), envia
 *    o e-mail de convite pelo Supabase Auth.
 * Se o e-mail já tem conta, o convite fica pendente e é aceito no próximo login.
 */
import { createClient } from 'npm:@supabase/supabase-js@2';
import { cors, erroBanco, json } from '../_shared/http.ts';

const URL = Deno.env.get('SUPABASE_URL')!;
const ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const APP_URL = Deno.env.get('APP_URL') ?? '';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(req) });
  if (req.method !== 'POST') return json(req, 405, { erro: 'Método não permitido' });

  const auth = req.headers.get('Authorization') ?? '';
  if (!auth.startsWith('Bearer ')) return json(req, 401, { erro: 'Não autenticado' });

  let corpo: any;
  try { corpo = await req.json(); } catch { return json(req, 400, { erro: 'JSON inválido' }); }

  const email = String(corpo?.email ?? '').trim().toLowerCase();
  const org = String(corpo?.organizacao_id ?? '');
  const perfilOrg = corpo?.perfil_org_id ? String(corpo.perfil_org_id) : null;
  const vinculos = Array.isArray(corpo?.vinculos) ? corpo.vinculos : null;
  const idioma = ['pt-BR', 'es', 'en'].includes(corpo?.idioma) ? corpo.idioma : 'pt-BR';

  if (!EMAIL.test(email) || email.length > 254) return json(req, 422, { erro: 'E-mail inválido' });
  if (!UUID.test(org)) return json(req, 422, { erro: 'Organização inválida' });
  if (perfilOrg && !UUID.test(perfilOrg)) return json(req, 422, { erro: 'Perfil inválido' });
  if (!vinculos || vinculos.length === 0 || vinculos.length > 50) {
    return json(req, 422, { erro: 'Informe de 1 a 50 vínculos de obra' });
  }

  // Cliente com o token do administrador: RLS e permissões valem normalmente
  const comoUsuario = createClient(URL, ANON, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: conviteId, error: erroConvite } = await comoUsuario.rpc('registrar_convite', {
    p_org: org, p_email: email, p_perfil_org: perfilOrg, p_vinculos: vinculos,
  });
  if (erroConvite) return erroBanco(req, erroConvite);

  // Envio do e-mail: privilégio de servidor
  const admin = createClient(URL, SERVICE, { auth: { persistSession: false } });
  const { error: erroEnvio } = await admin.auth.admin.inviteUserByEmail(email, {
    // Sem "#" no redirectTo: o Supabase acrescenta #access_token=… e o app lê isso
    redirectTo: APP_URL ? `${APP_URL.replace(/\/$/, '')}/?fluxo=invite` : undefined,
    data: { idioma },
  });

  if (erroEnvio) {
    const jaExiste = /already|registered|exists/i.test(erroEnvio.message);
    if (jaExiste) return json(req, 200, { convite_id: conviteId, situacao: 'usuario_existente' });
    // Falha no envio: cancela o convite para não deixar pendência invisível
    await admin.from('convites').update({ status: 'cancelado' }).eq('id', conviteId);
    return json(req, 502, { erro: 'Não foi possível enviar o e-mail de convite. Tente novamente.' });
  }
  return json(req, 200, { convite_id: conviteId, situacao: 'convite_enviado' });
});
