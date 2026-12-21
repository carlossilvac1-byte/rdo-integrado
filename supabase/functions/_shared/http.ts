// Utilitários HTTP compartilhados pelas Edge Functions (Deno).
const ORIGENS = (Deno.env.get('ALLOWED_ORIGINS') ?? '').split(',').map((o) => o.trim()).filter(Boolean);

export function cors(req: Request): Record<string, string> {
  const origem = req.headers.get('origin') ?? '';
  const permitida = ORIGENS.length === 0 || ORIGENS.includes(origem) ? origem || '*' : ORIGENS[0];
  return {
    'Access-Control-Allow-Origin': permitida,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

export function json(req: Request, status: number, corpo: unknown): Response {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { ...cors(req), 'Content-Type': 'application/json; charset=utf-8' },
  });
}

/** Converte erro do Postgres/PostgREST em resposta segura (sem detalhes internos). */
export function erroBanco(req: Request, e: { code?: string; message?: string }): Response {
  const mapa: Record<string, number> = { '42501': 403, P0002: 404, '23505': 409, '22023': 422 };
  const status = (e.code && mapa[e.code]) || 400;
  return json(req, status, { erro: e.message ?? 'Erro ao processar a solicitação', codigo: e.code ?? null });
}
