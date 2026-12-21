import i18n from '@/i18n';

/** Mensagem segura para mostrar ao usuário a partir de um erro do Supabase. */
export function mensagemDeErro(e: unknown): string {
  if (e && typeof e === 'object' && 'message' in e && typeof (e as any).message === 'string') {
    const msg = (e as { message: string }).message;
    // Mensagens das RPCs são escritas para o usuário; erros técnicos não.
    if (!/violates|syntax|relation|column|function|JWT|fetch/i.test(msg)) return msg;
  }
  return i18n.t('app.erroGenerico');
}
