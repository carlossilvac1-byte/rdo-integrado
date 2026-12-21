/** Regra mínima de senha (o Supabase também pode exigir regras no painel). */
export function senhaValida(s: string): boolean {
  return s.length >= 10 && /[A-Za-z]/.test(s) && /\d/.test(s);
}
