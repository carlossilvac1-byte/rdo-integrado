import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bancoLocal, type CondicoesLocal, type OcorrenciaLocal, type ProducaoLocal } from './db';
import { contarPendentes, sincronizar, type ApiSync } from './sync';

const prod = (id: string, extra: Partial<ProducaoLocal> = {}): ProducaoLocal => ({
  id, org: 'o', obra_id: 'ob', data: '2026-12-24', area_id: 'a', atividade_id: 'at', estrutura_id: 't1', quantidade: 1,
  observacao: '', status: 'pendente', criado_em: 1, atualizado_em: 1, ...extra,
});
const oc = (id: string, extra: Partial<OcorrenciaLocal> = {}): OcorrenciaLocal => ({
  id, org: 'o', obra_id: 'ob', area_id: 'a', revisao: 0, status: 'pendente', alterados: [], criado_em: 1, atualizado_em: 1,
  dados: { tipo: 'pendencia', categoria: 'material', gravidade: 'alta', titulo: 'Falta stub', descricao: null, data_ocorrencia: '2026-12-24',
    estrutura_id: null, responsavel_id: null, responsavel_nome: null, prazo: null, status: 'aberta', retorno: null, concluida_em: null, motivo_cancelamento: null },
  ...extra,
});
const fotoOc = (id: string, ocId: string, fase: 'registro' | 'conclusao' = 'registro') => ({
  id, registro_id: ocId, alvo: 'ocorrencia' as const, fase, org: 'o', obra_id: 'ob', campo: 'fotos',
  bytes: new Uint8Array([0xff, 0xd8, 0xff, 1]).buffer, mime: 'image/jpeg', tamanho: 4, capturado_em: 1, status: 'pendente' as const,
});

function api(): ApiSync & { chamadas: string[] } {
  const chamadas: string[] = [];
  return {
    chamadas,
    salvarRegistro: vi.fn(async () => ({ situacao: 'ok' as const, revisao: 1 })),
    excluirRegistro: vi.fn(async () => undefined),
    enviarArquivo: vi.fn(async (p) => { chamadas.push(`upload:${p}`); }),
    registrarAnexo: vi.fn(async (f) => { chamadas.push(`anexo:${f.id}`); }),
    salvarProducao: vi.fn(async (p, op) => { chamadas.push(`producao:${p.id}:${op}`); }),
    excluirProducao: vi.fn(async (id) => { chamadas.push(`excluirProducao:${id}`); }),
    salvarOcorrencia: vi.fn(async (o, op, anexos) => { chamadas.push(`ocorrencia:${o.id}:${op}:${anexos.map((a: { id: string; fase: string }) => `${a.id}/${a.fase}`).join(',')}`); return { situacao: 'ok' as const, revisao: o.revisao + 1 }; }),
    salvarCondicoes: vi.fn(async (c) => { chamadas.push(`condicoes:${c.id}`); }),
    salvarEfetivo: vi.fn(async () => ({ situacao: 'ok' as const, revisao: 1 })), salvarDia: vi.fn(async () => ({ situacao: 'ok' as const, revisao: 1 })),
  };
}

beforeEach(async () => {
  await Promise.all([bancoLocal.registros.clear(), bancoLocal.fotos.clear(), bancoLocal.producao.clear(), bancoLocal.ocorrencias.clear(), bancoLocal.condicoes.clear()]);
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
});

describe('fila v1.0: produção', () => {
  it('envia lançamento com chave de idempotência e marca como sincronizado', async () => {
    await bancoLocal.producao.put(prod('p1'));
    const a = api();
    expect(await contarPendentes()).toBe(1);
    expect(await sincronizar(a)).toBe('sincronizado');
    expect(a.chamadas[0]).toMatch(/^producao:p1:[0-9a-f-]{36}$/);
    expect(await bancoLocal.producao.get('p1')).toMatchObject({ status: 'sincronizado', no_servidor: true });
    expect(await contarPendentes()).toBe(0);
  });

  it('exclusão: só chama o servidor se o lançamento já estava lá', async () => {
    await bancoLocal.producao.bulkPut([prod('p1', { excluir: true, no_servidor: true }), prod('p2', { excluir: true, no_servidor: false })]);
    const a = api();
    await sincronizar(a);
    expect(a.chamadas).toEqual(['excluirProducao:p1']);
    expect(await bancoLocal.producao.count()).toBe(0);
  });

  it('recusa do servidor (torre repetida) vira erro visível, sem travar a fila', async () => {
    await bancoLocal.producao.bulkPut([prod('p1'), prod('p2', { criado_em: 2 })]);
    const a = api();
    a.salvarProducao = vi.fn(async (p) => { if (p.id === 'p1') throw { code: '23505', message: 'A torre T-001 já tem esta atividade lançada' }; });
    expect(await sincronizar(a)).toBe('erro');
    expect(await bancoLocal.producao.get('p1')).toMatchObject({ status: 'erro', erro: expect.stringMatching(/T-001/) });
    expect((await bancoLocal.producao.get('p2'))?.status).toBe('sincronizado');
  });
});

describe('fila v1.0: ocorrências', () => {
  it('sobe as fotos antes e registra tudo numa chamada; limpa as fotos', async () => {
    await bancoLocal.ocorrencias.put(oc('o1'));
    await bancoLocal.fotos.bulkPut([fotoOc('f1', 'o1'), fotoOc('f2', 'o1', 'conclusao')]);
    const a = api();
    expect(await sincronizar(a)).toBe('sincronizado');
    expect(a.chamadas.slice(0, 2).sort()).toEqual(['upload:org/o/obra/ob/ocorrencia/o1/f1.jpg', 'upload:org/o/obra/ob/ocorrencia/o1/f2.jpg']);
    expect(a.chamadas[2]).toMatch(/^ocorrencia:o1:.+:(f1\/registro,f2\/conclusao|f2\/conclusao,f1\/registro)$/);
    expect(a.registrarAnexo).not.toHaveBeenCalled();
    expect(await bancoLocal.fotos.count()).toBe(0);
    expect(await bancoLocal.ocorrencias.get('o1')).toMatchObject({ status: 'sincronizado', revisao: 1, alterados: [] });
  });

  it('conflito de revisão: marca para decisão e mantém as fotos', async () => {
    await bancoLocal.ocorrencias.put(oc('o1', { revisao: 2, alterados: ['titulo'] }));
    await bancoLocal.fotos.put(fotoOc('f1', 'o1'));
    const a = api();
    a.salvarOcorrencia = vi.fn(async () => ({ situacao: 'conflito' as const, revisao: 3, dados: { titulo: 'Do servidor' } }));
    expect(await sincronizar(a)).toBe('erro');
    expect(await bancoLocal.ocorrencias.get('o1')).toMatchObject({ status: 'conflito', servidor: { revisao: 3 } });
    expect(await bancoLocal.fotos.count()).toBe(1);
  });

  it('queda de rede: reenvia com o MESMO op_id', async () => {
    await bancoLocal.ocorrencias.put(oc('o1'));
    const a = api();
    const ops: string[] = [];
    let primeira = true;
    a.salvarOcorrencia = vi.fn(async (_o, op) => { ops.push(op); if (primeira) { primeira = false; throw new TypeError('Failed to fetch'); } return { situacao: 'ok' as const, revisao: 1 }; });
    expect(await sincronizar(a)).toBe('erro');
    expect((await bancoLocal.ocorrencias.get('o1'))?.status).toBe('pendente');
    expect(await sincronizar(a)).toBe('sincronizado');
    expect(ops[0]).toBe(ops[1]);
  });

  it('foto de ocorrência não é tratada como foto de registro', async () => {
    await bancoLocal.fotos.put(fotoOc('f1', 'sem-ocorrencia-pendente'));
    const a = api();
    await sincronizar(a);
    expect(a.chamadas).toEqual([]);
    expect(await contarPendentes()).toBe(0);
  });
});

describe('fila v1.2: condições do dia', () => {
  const cond = (id: string, atualizado_em = 1): CondicoesLocal => ({ id, org: 'o', obra_id: 'ob', data: '2026-12-24', area_id: 'a', status: 'pendente', atualizado_em,
    dados: { clima_manha: 'bom', clima_tarde: 'chuva', condicao: 'parcial', efetivo: 10, observacao: '' } });

  it('sobe as condições, conta como pendente e marca sincronizado', async () => {
    await bancoLocal.condicoes.put(cond('c1'));
    expect(await contarPendentes()).toBe(1);
    const a = api();
    expect(await sincronizar(a)).toBe('sincronizado');
    expect(a.chamadas).toContain('condicoes:c1');
    expect((await bancoLocal.condicoes.get('c1'))?.status).toBe('sincronizado');
    expect(await contarPendentes()).toBe(0);
  });

  it('recusa do servidor vira erro visível; queda de rede mantém pendente', async () => {
    await bancoLocal.condicoes.put(cond('c2'));
    const a = api();
    a.salvarCondicoes = vi.fn(async () => { throw { code: '22023', message: 'O RDO deste dia já foi consolidado' }; });
    expect(await sincronizar(a)).toBe('erro');
    expect(await bancoLocal.condicoes.get('c2')).toMatchObject({ status: 'erro', erro: 'O RDO deste dia já foi consolidado' });
    await bancoLocal.condicoes.put(cond('c3'));
    a.salvarCondicoes = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
    await sincronizar(a);
    expect((await bancoLocal.condicoes.get('c3'))?.status).toBe('pendente');
  });
});
