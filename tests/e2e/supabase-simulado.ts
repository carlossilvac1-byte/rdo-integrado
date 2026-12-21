import type { Page, Route } from '@playwright/test';

export const ORG = '11111111-1111-4111-8111-111111111111';
export const OBRA = '22222222-2222-4222-8222-222222222222';
export const PERFIL_TEC = '33333333-3333-4333-8333-333333333333';
export const PERFIL_ADMIN = '44444444-4444-4444-8444-444444444444';
export const AREA_ENG = '55555555-5555-4555-8555-555555555555';
export const SOL = '66666666-6666-4666-8666-666666666666';
const USUARIO = '77777777-7777-4777-8777-777777777777';

type Perfil = 'sem-acesso' | 'tecnico' | 'admin';

export function contexto(perfil: Perfil) {
  const usuario = { id: USUARIO, email: 'carlos@teste.local', nome: 'Carlos Teste', idioma: 'pt-BR', superadmin: false, status: 'ativo' };
  if (perfil === 'sem-acesso') {
    return { usuario, organizacoes: [{ id: ORG, slug: 'edp-teste', nome: 'EDP Teste', logo_path: null, idiomas: ['pt-BR'], status: 'aguardando', permissoes: [] }], vinculos: [] };
  }
  return {
    usuario,
    organizacoes: [{ id: ORG, slug: 'edp-teste', nome: 'EDP Teste', logo_path: null, idiomas: ['pt-BR', 'es', 'en'], status: 'ativo',
      permissoes: perfil === 'admin' ? ['admin.areas', 'admin.obras', 'admin.usuarios'] : [] }],
    vinculos: [{ organizacao_id: ORG, obra_id: OBRA, area_id: perfil === 'admin' ? null : AREA_ENG, permissoes: ['obra.ver', 'registro.preencher'] }],
  };
}

function jwtFalso() {
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: USUARIO, role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600 })}.assinatura`;
}

const json = (route: Route, corpo: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(corpo) });

/** Simula o Supabase. Registra as chamadas de RPC para conferência. */
export async function simularSupabase(page: Page, perfil: Perfil, opcoes: { senhaCorreta?: string } = {}) {
  const chamadas: { rota: string; corpo: any }[] = [];
  await page.route('https://supabase.teste.local/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const corpo = req.postDataJSON?.() ?? null;
    chamadas.push({ rota: url.pathname, corpo });

    if (url.pathname === '/auth/v1/token') {
      if (opcoes.senhaCorreta && corpo?.password !== opcoes.senhaCorreta) {
        return json(route, { error: 'invalid_grant', error_description: 'Invalid login credentials' }, 400);
      }
      return json(route, {
        access_token: jwtFalso(), token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600,
        refresh_token: 'refresh-falso', user: { id: USUARIO, email: 'carlos@teste.local', aud: 'authenticated', role: 'authenticated' },
      });
    }
    if (url.pathname === '/auth/v1/logout') return route.fulfill({ status: 204 });
    if (url.pathname === '/rest/v1/rpc/aceitar_convites') return json(route, 0);
    if (url.pathname === '/rest/v1/rpc/registrar_acesso') return route.fulfill({ status: 204 });
    if (url.pathname === '/rest/v1/rpc/meu_contexto') return json(route, contexto(perfil));
    if (url.pathname === '/rest/v1/rpc/solicitar_acesso') {
      return corpo?.p_slug === 'nao-existe'
        ? json(route, { code: 'P0002', message: 'Código de organização não encontrado' }, 404)
        : json(route, SOL);
    }
    if (url.pathname === '/rest/v1/rpc/decidir_solicitacao') return route.fulfill({ status: 204 });
    if (url.pathname === '/rest/v1/obras') return json(route, [{ id: OBRA, codigo: 'TN13', nome: 'Lote 13', status: 'ativa' }]);
    if (url.pathname === '/rest/v1/areas') return json(route, [{ id: AREA_ENG, chave: 'engenharia', nome_i18n: { 'pt-BR': 'Engenharia', es: 'Ingeniería', en: 'Engineering' }, icone: 'hard-hat', ordem: 1 }]);
    if (url.pathname === '/rest/v1/perfis_acesso') {
      return json(route, [
        { id: PERFIL_ADMIN, chave: 'admin_org', nome_i18n: { 'pt-BR': 'Administrador da organização' }, sistema: true },
        { id: PERFIL_TEC, chave: 'tecnico_campo', nome_i18n: { 'pt-BR': 'Técnico de campo' }, sistema: true },
      ]);
    }
    if (url.pathname === '/rest/v1/solicitacoes_acesso') {
      return json(route, [{ id: SOL, status: 'aguardando', mensagem: 'Sou técnico da TN13', motivo_decisao: null,
        criado_em: '2026-12-21T12:00:00Z', usuario: { nome: 'Joana Campo', email: 'joana@teste.local' } }]);
    }
    if (url.pathname === '/rest/v1/usuarios') return route.fulfill({ status: 204 });
    return json(route, { message: `rota não simulada: ${url.pathname}` }, 404);
  });
  return chamadas;
}

export async function entrar(page: Page) {
  await page.goto('/');
  await page.getByLabel('E-mail').fill('carlos@teste.local');
  await page.getByLabel('Senha', { exact: true }).fill('obra2026segura');
  await page.getByRole('button', { name: 'Entrar' }).click();
}
