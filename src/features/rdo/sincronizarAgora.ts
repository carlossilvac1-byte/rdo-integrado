import type { QueryClient } from '@tanstack/react-query';
import { apiSupabase } from '@/lib/dados';
import { sincronizar } from '@/offline/sync';

/** Dispara a fila e, ao terminar, recarrega o que veio do servidor. */
export async function sincronizarAgora(qc: QueryClient) {
  const r = await sincronizar(apiSupabase);
  if (r === 'sincronizado' || r === 'erro') {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['registros'] }),
      qc.invalidateQueries({ queryKey: ['rdo'] }),
      qc.invalidateQueries({ queryKey: ['rdos'] }),
      qc.invalidateQueries({ queryKey: ['rdo_areas'] }),
      qc.invalidateQueries({ queryKey: ['producao'] }),
      qc.invalidateQueries({ queryKey: ['ocorrencias'] }),
      qc.invalidateQueries({ queryKey: ['ocorrencia'] }),
      qc.invalidateQueries({ queryKey: ['torres_lancadas'] }),
      qc.invalidateQueries({ queryKey: ['condicoes'] }),
    ]);
  }
  return r;
}
