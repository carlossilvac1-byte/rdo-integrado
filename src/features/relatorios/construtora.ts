/** Convenções do RDO de construtora: clima em três caixas, itens numerados, unidades, datas e prazo. */
export type ClimaRdo = 'bom' | 'parcial' | 'chuva' | null;

/** Clima do app (bom/nublado/chuva/chuva_forte) para as três caixas do RDO (Bom/Parcial/Chuva); vale o pior do dia. */
export function climaRdo(valores: (string | null | undefined)[]): ClimaRdo {
  const m = valores.map((v) => (v === 'bom' ? 1 : v === 'nublado' ? 2 : v === 'chuva' || v === 'chuva_forte' ? 3 : 0));
  const pior = Math.max(0, ...m);
  return pior === 0 ? null : pior === 1 ? 'bom' : pior === 2 ? 'parcial' : 'chuva';
}

/** Ordena "1.1", "2.10", "11.4.2" como números. */
export function compararCodigo(a: string, b: string): number {
  const pa = a.split('.').map((x) => Number(x) || 0); const pb = b.split('.').map((x) => Number(x) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) { const d = (pa[i] ?? -1) - (pb[i] ?? -1); if (d) return d; }
  return 0;
}

/** Unidade como no RDO: torre -> Tr, km -> Km. */
export const unidadeRdo = (u: string) => (u === 'torre' ? 'Tr' : u === 'km' ? 'Km' : u === 'un' ? '--' : u);

export function diasRestantes(dataIso: string, terminoIso: string | null): string {
  if (!terminoIso) return '--';
  const d = (Date.parse(`${terminoIso}T12:00:00Z`) - Date.parse(`${dataIso}T12:00:00Z`)) / 864e5;
  return d >= 0 ? String(Math.round(d)) : '0';
}

export const dataCurta = (iso: string | null | undefined) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}` : '--');

/** Cabeçalho do documento a partir da obra e das condições do dia (vale para o RDO Geral e o individual). */
export function dadosDoc(
  obra: { contrato?: string | null; cliente?: string | null; data_ordem_servico?: string | null; inicio_previsto?: string | null; termino_previsto?: string | null; horario_trabalho?: string | null } | undefined,
  dataIso: string, idioma: string,
  condicoes: { clima_manha?: string | null; clima_tarde?: string | null; pluviometria_mm?: number | string | null }[],
) {
  const pl = condicoes.map((c) => (c.pluviometria_mm != null && c.pluviometria_mm !== '' ? Number(c.pluviometria_mm) : null)).filter((x): x is number => x !== null);
  return {
    contrato: obra?.contrato ?? null, cliente: obra?.cliente ?? null, dataOs: obra?.data_ordem_servico ? dataCurta(obra.data_ordem_servico) : null,
    inicio: obra?.inicio_previsto ? dataCurta(obra.inicio_previsto) : null, termino: obra?.termino_previsto ? dataCurta(obra.termino_previsto) : null,
    duracao: diasRestantes(dataIso, obra?.termino_previsto ?? null), horario: obra?.horario_trabalho ?? null,
    diaSemana: new Date(`${dataIso}T12:00:00Z`).toLocaleDateString(idioma, { weekday: 'long', timeZone: 'UTC' }),
    clima: { manha: climaRdo(condicoes.map((c) => c.clima_manha)), tarde: climaRdo(condicoes.map((c) => c.clima_tarde)),
      pluviometria: pl.length ? `${Math.max(...pl).toLocaleString(idioma, { maximumFractionDigits: 1 })} mm` : '--' },
  };
}
