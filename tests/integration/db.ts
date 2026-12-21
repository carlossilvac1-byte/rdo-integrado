import pg from 'pg';
import { randomUUID } from 'node:crypto';

export const pool = new pg.Pool({
  connectionString: process.env.TEST_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/rdo_test',
  max: 4,
});

/** Executa como administrador do banco (preparação de cenários). */
export async function asAdmin<T = any>(sql: string, params: unknown[] = []): Promise<T[]> {
  const r = await pool.query(sql, params);
  return r.rows as T[];
}

/** Executa como um usuário autenticado, igual ao PostgREST do Supabase. */
export async function asUser<T = any>(userId: string | null, sql: string, params: unknown[] = []): Promise<T[]> {
  const c = await pool.connect();
  try {
    await c.query('begin');
    if (userId) {
      await c.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: userId, role: 'authenticated' })]);
      await c.query('set local role authenticated');
    } else {
      await c.query(`select set_config('request.jwt.claims', '{}', true)`);
      await c.query('set local role anon');
    }
    const r = await c.query(sql, params);
    await c.query('commit');
    return r.rows as T[];
  } catch (e) {
    await c.query('rollback');
    throw e;
  } finally {
    c.release();
  }
}

/** Cria um usuário em auth.users (o gatilho cria a linha em public.usuarios). */
export async function criarUsuario(nome: string, opts: { confirmado?: boolean; superadmin?: boolean; email?: string } = {}) {
  const id = randomUUID();
  const email = opts.email ?? `${nome.toLowerCase().replace(/\W+/g, '.')}.${id.slice(0, 8)}@teste.local`;
  await asAdmin(
    `insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values ($1, $2, $3, $4)`,
    [id, email, opts.confirmado === false ? null : new Date(), { nome }],
  );
  if (opts.superadmin) {
    await asAdmin(`set rdo.operacao_privilegiada = 'on'; update public.usuarios set eh_superadmin = true where id = '${id}'; reset rdo.operacao_privilegiada;`);
  }
  return { id, email };
}

export const sufixo = () => randomUUID().slice(0, 8);
