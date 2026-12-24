/** Cadastros da v1.0 que também ficam no aparelho para uso sem internet. */
import { obterFluxos } from './fluxos';
import { pessoasDaObra } from './ocorrencias';
import { obterAtividades, obterTorresLancadas } from './producao';
import { obterModelos } from '@/features/relatorios/config';
import type { Obra } from './dados';

export async function baixarCadastrosExtras(org: string, obras: Obra[]): Promise<void> {
  await Promise.all([obterAtividades(org), obterFluxos(org), obterModelos(org)].map((p) => p.catch(() => undefined)));
  await Promise.all(obras.filter((o) => o.status === 'ativa').flatMap((o) => [
    pessoasDaObra(o.id).catch(() => undefined), obterTorresLancadas(o.id).catch(() => undefined)]));
}
