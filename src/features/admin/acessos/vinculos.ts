export interface VinculoForm { obra_id: string; area_id: string; perfil_id: string }

/** Converte o formulário em vínculos para a RPC ('' = todas as obras/áreas). */
export function vinculosParaEnvio(v: VinculoForm[]) {
  return v.map((x) => ({ obra_id: x.obra_id || null, area_id: x.area_id || null, perfil_id: x.perfil_id }));
}
