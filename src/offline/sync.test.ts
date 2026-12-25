import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bancoLocal, type RegistroLocal } from './db';
import { ehErroDeRede, sincronizar, type ApiSync } from './sync';

const reg = (id: string, extra: Partial<RegistroLocal> = {}): RegistroLocal => ({
  id, org: 'o', obra_id: 'ob', data: '2026-12-21', area_id: 'a', formulario_versao_id: 'v',
  dados: { x: 1 }, revisao: 0, status: 'pendente', criado_em: 1, atualizado_em: 1, ...extra,
});
const foto = (id: string, registro_id: string) => ({
  id, registro_id, org: 'o', obra_id: 'ob', campo: 'fotos', bytes: new Uint8Array([0xff, 0xd8, 0xff, 1]).buffer,
  mime: 'image/jpeg', tamanho: 4, capturado_em: 1, status: 'pendente' as const,
});

function apiFalsa(): ApiSync & { chamadas: string[] } {
  const chamadas: string[] = [];
  return {
    chamadas,
    salvarRegistro: vi.fn(async (r, op) => { chamadas.push(`salvar:${r.id}:${op}`); return { situacao: 'ok' as const, revisao: r.revisao + 1 }; }),
    excluirRegistro: vi.fn(async (id) => { chamadas.push(`excluir:${id}`); }),
    enviarArquivo: vi.fn(async (p) => { chamadas.push(`upload:${p}`); }),
    registrarAnexo: vi.fn(async (f) => { chamadas.push(`anexo:${f.id}`); }),
    salvarProducao: vi.fn(async (p, op) => { chamadas.push(`producao:${p.id}:${op}`); }),
    excluirProducao: vi.fn(async (id) => { chamadas.push(`excluirProducao:${id}`); }),
    salvarOcorrencia: vi.fn(async (o, op, anexos) => { chamadas.push(`ocorrencia:${o.id}:${op}:${anexos.map((a: { id: string }) => a.id).join(',')}`); return { situacao: 'ok' as const, revisao: o.revisao + 1 }; }),
    salvarCondicoes: vi.fn(async (c) => { chamadas.push(`condicoes:${c.id}`); }),
    salvarEfetivo: vi.fn(async () => ({ situacao: 'ok' as const, revisao: 1 })), salvarDia: vi.fn(async () => ({ situacao: 'ok' as const, revisao: 1 })),
  };
}

beforeEach(async () => {
  await bancoLocal.registros.clear();
  await bancoLocal.fotos.clear();
  await bancoLocal.producao.clear();
  await bancoLocal.ocorrencias.clear();
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
});

describe('fila de sincronização', () => {
  it('envia registro e depois as fotos, limpando a fila', async () => {
    await bancoLocal.registros.put(reg('r1'));
    await bancoLocal.fotos.put(foto('f1', 'r1'));
    const api = apiFalsa();
    expect(await sincronizar(api)).toBe('sincronizado');
    expect(api.chamadas[0]).toMatch(/^salvar:r1:/);
    expect(api.chamadas[1]).toBe('upload:org/o/obra/ob/registro/r1/f1.jpg');
    expect(api.chamadas[2]).toBe('anexo:f1');
    expect((await bancoLocal.registros.get('r1'))).toMatchObject({ status: 'sincronizado', revisao: 1 });
    expect(await bancoLocal.fotos.count()).toBe(0);
  });

  it('queda de rede no meio: reenvia com o MESMO op_id (idempotência)', async () => {
    await bancoLocal.registros.put(reg('r1'));
    const api = apiFalsa();
    let primeira = true;
    api.salvarRegistro = vi.fn(async (_r, op) => {
      api.chamadas.push(op);
      if (primeira) { primeira = false; throw new TypeError('Failed to fetch'); }
      return { situacao: 'ok' as const, revisao: 1 };
    });
    expect(await sincronizar(api)).toBe('erro');
    expect((await bancoLocal.registros.get('r1'))?.status).toBe('pendente');
    expect(await sincronizar(api)).toBe('sincronizado');
    expect(api.chamadas[0]).toBe(api.chamadas[1]);
  });

  it('não envia foto antes do registro existir no servidor', async () => {
    await bancoLocal.registros.put(reg('r1'));
    await bancoLocal.fotos.put(foto('f1', 'r1'));
    const api = apiFalsa();
    api.salvarRegistro = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
    await sincronizar(api);
    expect(api.enviarArquivo).not.toHaveBeenCalled();
    expect(await bancoLocal.fotos.count()).toBe(1);
  });

  it('recusa do servidor vira erro visível e não trava os demais', async () => {
    await bancoLocal.registros.bulkPut([reg('r1', { criado_em: 1 }), reg('r2', { criado_em: 2 })]);
    const api = apiFalsa();
    api.salvarRegistro = vi.fn(async (r) => {
      if (r.id === 'r1') throw { code: '22023', message: 'Esta área não aceita alterações no momento' };
      return { situacao: 'ok' as const, revisao: 1 };
    });
    expect(await sincronizar(api)).toBe('erro');
    expect(await bancoLocal.registros.get('r1')).toMatchObject({ status: 'erro', erro: 'Esta área não aceita alterações no momento' });
    expect((await bancoLocal.registros.get('r2'))?.status).toBe('sincronizado');
  });

  it('conflito guarda a versão do servidor e não sobrescreve a local', async () => {
    await bancoLocal.registros.put(reg('r1', { revisao: 2, dados: { x: 'meu' } }));
    const api = apiFalsa();
    api.salvarRegistro = vi.fn(async () => ({ situacao: 'conflito' as const, revisao: 3, dados: { x: 'deles' } }));
    expect(await sincronizar(api)).toBe('erro');
    expect(await bancoLocal.registros.get('r1')).toMatchObject({ status: 'conflito', dados: { x: 'meu' }, servidor: { revisao: 3, dados: { x: 'deles' } } });
  });

  it('exclusão de registro nunca enviado não chama o servidor', async () => {
    await bancoLocal.registros.put(reg('r1', { excluir: true }));
    const api = apiFalsa();
    await sincronizar(api);
    expect(api.excluirRegistro).not.toHaveBeenCalled();
    expect(await bancoLocal.registros.count()).toBe(0);
  });

  it('sem internet nada é chamado', async () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    await bancoLocal.registros.put(reg('r1'));
    const api = apiFalsa();
    expect(await sincronizar(api)).toBe('offline');
    expect(api.chamadas).toHaveLength(0);
  });

  it('classifica erros de rede e recusas', () => {
    expect(ehErroDeRede(new TypeError('Failed to fetch'))).toBe(true);
    expect(ehErroDeRede({ message: 'TypeError: Load failed', code: '' })).toBe(true);
    expect(ehErroDeRede({ code: '42501', message: 'Sem permissão' })).toBe(false);
    expect(ehErroDeRede({ code: '22023', message: 'x' })).toBe(false);
  });
});
