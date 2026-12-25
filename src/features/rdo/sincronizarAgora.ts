import type { QueryClient } from '@tanstack/react-query';
import { apiSupabase } from '@/lib/dados';
import { sincronizar } from '@/offline/sync';

/** Dispara a fila e, ao terminar, recarrega o que veio do servidor. */
export async function sincronizarAgora(qc: QueryClient) {
  const r = await sincronizar(apiSupabase);
  if (r === 'sincronizado' || r === 'erro') {
    await Promise.all(['registros', 'registros_rdo', 'producao', 'producao_rdo', 'rdo', 'rdos', 'rdo_areas', 'ocorrencias', 'ocorrencia', 'torres_lancadas', 'efetivo', 'indicadores']
      .map((k) => qc.invalidateQueries({ queryKey: [k] })));
  }
  return r;
}

let agendado: ReturnType<typeof setTimeout> | undefined;
/** Salvamento automático: sobe pouco depois da última alteração, sem um envio por tecla. */
export function agendarSincronizacao(qc: QueryClient, espera = 2500) {
  clearTimeout(agendado);
  agendado = setTimeout(() => { if (navigator.onLine) void sincronizarAgora(qc); }, espera);
}
