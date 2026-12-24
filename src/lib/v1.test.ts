import { describe, expect, it } from 'vitest';
import { envioAtrasado, fluxoVigente, type Fluxo } from './fluxos';
import { camposAlterados, csvOcorrencias, indicadoresOcorrencias, mesclarOcorrencias, novaOcorrencia, ordenarPorUrgencia, permissoesOcorrencia, validarOcorrencia, type OcorrenciaServidor } from './ocorrencias';
import { csvIndicadores, mesclarProducao, percentual, ritmo, type ProducaoServidor } from './producao';
import type { OcorrenciaLocal, ProducaoLocal } from '@/offline/db';

const HOJE = '2026-12-24';

describe('fluxos', () => {
  const f = (p: Partial<Fluxo>): Fluxo => ({ id: 'x', area_id: 'a', obra_id: null, modo: 'aprovacao', prazo_envio: null, exige_observacao_sem_ocorrencia: false, ...p });
  it('regra da obra vence a da organização; sem regra, aprovação simples', () => {
    const l = [f({ modo: 'automatico' }), f({ obra_id: 'ob1', modo: 'dupla' })];
    expect(fluxoVigente(l, 'ob1', 'a').modo).toBe('dupla');
    expect(fluxoVigente(l, 'ob2', 'a').modo).toBe('automatico');
    expect(fluxoVigente(l, 'ob1', 'b').modo).toBe('aprovacao');
  });
  it('envio atrasado só no RDO de hoje, depois do horário, em área ainda não enviada', () => {
    const tarde = new Date(2026, 11, 24, 18, 30);
    expect(envioAtrasado('17:00:00', 'em_preenchimento', HOJE, HOJE, tarde)).toBe(true);
    expect(envioAtrasado('17:00', undefined, HOJE, HOJE, tarde)).toBe(true);
    expect(envioAtrasado('17:00', 'pendente_validacao', HOJE, HOJE, tarde)).toBe(false);
    expect(envioAtrasado('17:00', 'em_preenchimento', '2026-12-23', HOJE, tarde)).toBe(false);
    expect(envioAtrasado('19:00', 'em_preenchimento', HOJE, HOJE, tarde)).toBe(false);
    expect(envioAtrasado(null, 'em_preenchimento', HOJE, HOJE, tarde)).toBe(false);
  });
});

describe('produção', () => {
  const srv = (id: string, q = 1): ProducaoServidor => ({ id, rdo_area_id: 'ra', area_id: 'a', atividade_id: 'at', estrutura_id: null, quantidade: q, observacao: null, autor_id: null, criado_em: '' });
  const loc = (id: string, p: Partial<ProducaoLocal> = {}): ProducaoLocal => ({ id, org: 'o', obra_id: 'ob', data: HOJE, area_id: 'a', atividade_id: 'at', estrutura_id: null, quantidade: 5, observacao: '', status: 'pendente', criado_em: 1, atualizado_em: 1, ...p });
  it('o que não subiu prevalece; exclusão local esconde; sincronizado dá lugar ao servidor', () => {
    const r = mesclarProducao([loc('a', { quantidade: 9 }), loc('b', { excluir: true }), loc('c', { status: 'sincronizado', quantidade: 7 }), loc('d')], [srv('a'), srv('b'), srv('c', 3)]);
    expect(r.map((x) => `${x.id}:${x.quantidade}`)).toEqual(['a:9', 'c:3', 'd:5']);
  });
  it('percentual e ritmo', () => {
    expect(percentual(25, 100)).toBe(25);
    expect(percentual(5, null)).toBeNull();
    expect(ritmo({ realizado_total: 60, previsto: 100, previsto_ate_data: 50 })).toBe('adiantado');
    expect(ritmo({ realizado_total: 52, previsto: 100, previsto_ate_data: 50 })).toBe('no_ritmo');
    expect(ritmo({ realizado_total: 30, previsto: 100, previsto_ate_data: 50 })).toBe('atrasado');
    expect(ritmo({ realizado_total: 30, previsto: 100, previsto_ate_data: null })).toBeNull();
  });
  it('CSV com BOM, ponto e vírgula e vírgula decimal', () => {
    const csv = csvIndicadores([{ id: '1', chave: 'c', nome_i18n: {}, unidade: 'km', area_id: 'a', por_estrutura: false, inicio: null, termino: null,
      previsto: 100, previsto_ate_data: 50, realizado_total: 2.5, realizado_periodo: 2.5, aprovado_total: 1.2 }], () => 'Cabos', ['A', 'B']);
    expect(csv.startsWith('\uFEFFA;B\n')).toBe(true);
    expect(csv).toContain('Cabos;km;100;50;2,5;1,2;2,5;3');
  });
});

describe('ocorrências', () => {
  const o = (p: Partial<OcorrenciaServidor>): OcorrenciaServidor => ({ ...novaOcorrencia(HOJE), titulo: 'x', id: Math.random().toString(), organizacao_id: 'o', obra_id: 'ob', area_id: 'a',
    rdo_id: null, revisao: 1, autor_id: null, criado_em: '', atualizado_em: '', ...p });
  it('urgência: vencidas, depois abertas por gravidade e prazo, encerradas por último', () => {
    const l = [o({ titulo: 'fim', status: 'concluida' }), o({ titulo: 'media', gravidade: 'media', prazo: '2026-12-30' }), o({ titulo: 'venc', prazo: '2026-12-20', gravidade: 'baixa' }),
      o({ titulo: 'crit', gravidade: 'critica' }), o({ titulo: 'media-cedo', gravidade: 'media', prazo: '2026-12-26' })];
    expect(ordenarPorUrgencia(l, HOJE).map((x) => x.titulo)).toEqual(['venc', 'crit', 'media-cedo', 'media', 'fim']);
  });
  it('indicadores em pares e % concluídas no prazo', () => {
    const k = indicadoresOcorrencias([o({}), o({ status: 'em_andamento', prazo: '2026-12-01' }), o({ status: 'concluida', prazo: '2026-12-10', concluida_em: '2026-12-09' }),
      o({ status: 'concluida', prazo: '2026-12-10', concluida_em: '2026-12-12' }), o({ status: 'cancelada' })], HOJE);
    expect(k).toEqual({ abertas: 1, emAndamento: 1, concluidas: 2, canceladas: 1, vencidas: 1, noPrazoPct: 50 });
  });
  it('validação no aparelho espelha o servidor', () => {
    const d = { ...novaOcorrencia(HOJE), titulo: 'Ok título' };
    expect(validarOcorrencia(d, HOJE, 0)).toEqual([]);
    expect(validarOcorrencia({ ...d, titulo: 'ab', data_ocorrencia: '2026-12-25' }, HOJE, 0)).toEqual(['oc.erro.titulo', 'oc.erro.dataFutura']);
    expect(validarOcorrencia({ ...d, status: 'concluida' }, HOJE, 0)).toEqual(['oc.erro.retorno', 'oc.erro.dataConclusao', 'oc.erro.fotoConclusao']);
    expect(validarOcorrencia({ ...d, status: 'concluida', retorno: 'feito', concluida_em: HOJE }, HOJE, 1)).toEqual([]);
    expect(validarOcorrencia({ ...d, status: 'cancelada' }, HOJE, 0)).toEqual(['oc.erro.motivo']);
  });
  it('permissões: técnico autor edita só enquanto aberta; responsável trata; aprovador cancela; coordenador reabre', () => {
    const base = { novo: false, ehAutor: false, ehResponsavel: false, preencher: false, revisar: false, aprovar: false };
    expect(permissoesOcorrencia({ ...base, status: 'aberta', ehAutor: true, preencher: true })).toMatchObject({ conteudo: true, designar: false, tratar: true, cancelar: false });
    expect(permissoesOcorrencia({ ...base, status: 'em_andamento', ehAutor: true, preencher: true }).conteudo).toBe(false);
    expect(permissoesOcorrencia({ ...base, status: 'aberta', ehResponsavel: true })).toMatchObject({ conteudo: false, tratar: true, fotos: true });
    expect(permissoesOcorrencia({ ...base, status: 'aberta', aprovar: true }).cancelar).toBe(true);
    expect(permissoesOcorrencia({ ...base, status: 'concluida', revisar: true })).toMatchObject({ reabrir: true, conteudo: false, tratar: false });
    expect(permissoesOcorrencia({ ...base, novo: true, status: 'aberta', preencher: true })).toMatchObject({ conteudo: true, designar: false });
  });
  it('só os campos alterados sobem; novo sobe tudo', () => {
    const base = { ...novaOcorrencia(HOJE), titulo: 'a' };
    expect(camposAlterados({ ...base, titulo: 'b', prazo: '2026-12-30' }, base)).toEqual(['titulo', 'prazo']);
    expect(camposAlterados(base, null).length).toBe(Object.keys(base).length);
  });
  it('mescla: alteração local prevalece; nova local aparece', () => {
    const s = o({ id: 's1', titulo: 'Servidor' });
    const l: OcorrenciaLocal[] = [
      { id: 's1', org: 'o', obra_id: 'ob', area_id: 'a', dados: { ...novaOcorrencia(HOJE), titulo: 'Local' }, alterados: ['titulo'], revisao: 1, status: 'pendente', criado_em: 1, atualizado_em: 1 },
      { id: 'n1', org: 'o', obra_id: 'ob', area_id: 'a', dados: { ...novaOcorrencia(HOJE), titulo: 'Nova' }, alterados: [], revisao: 0, status: 'pendente', criado_em: 1, atualizado_em: 1 },
    ];
    expect(mesclarOcorrencias(l, [s]).map((x) => x.titulo)).toEqual(['Local', 'Nova']);
  });
  it('CSV escapa ponto e vírgula e aspas', () => {
    const csv = csvOcorrencias([o({ titulo: 'a;b "c"' })], (x) => [x.titulo], ['Título']);
    expect(csv).toBe('\uFEFFTítulo\n"a;b ""c"""\n');
  });
});
