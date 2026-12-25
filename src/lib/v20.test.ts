import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bancoLocal, type RegistroLocal } from '@/offline/db';
import { sincronizar, type ApiSync } from '@/offline/sync';
import { gravarAtividade, gravarDia, mesclarDia, mesclarEfetivo, mesclarRegistros, resolverConflitoDia, valoresServidor } from './dia';
import type { Rdo } from './dados';
import { atividadesDoBloco, casaBusca, duplicarNucleo, faltasNucleo, limparNucleo } from './nucleo';
import { situacaoRdo } from './situacao';

const rdo = (p: Partial<Rdo>) => ({ id: 'r', status: 'em_preenchimento', ...p }) as Rdo;
const api = (p: Partial<ApiSync> = {}) => ({ salvarRegistro: vi.fn(async () => ({ situacao: 'ok' as const, revisao: 1 })), excluirRegistro: vi.fn(), enviarArquivo: vi.fn(), registrarAnexo: vi.fn(), salvarProducao: vi.fn(), excluirProducao: vi.fn(),
  salvarOcorrencia: vi.fn(async () => ({ situacao: 'ok' as const, revisao: 1 })), salvarCondicoes: vi.fn(), salvarEfetivo: vi.fn(async () => ({ situacao: 'ok' as const, revisao: 1 })), salvarDia: vi.fn(async () => ({ situacao: 'ok' as const, revisao: 1 })), ...p }) as unknown as ApiSync;
const onde = { org: 'o', obra: 'ob', data: '2026-12-24', revisao: 0 };
const base = { id: 'a1', org: 'o', obra_id: 'ob', data: '2026-12-24', area_id: 'x', formulario_versao_id: 'v', revisao: 0 };

beforeEach(async () => { await Promise.all(bancoLocal.tables.map((t) => t.clear())); });

describe('atividade: regras no aparelho', () => {
  const porTorre = { area_id: 'x', por_estrutura: true }; const porKm = { area_id: 'x', por_estrutura: false };
  it('aponta o que falta, igual ao servidor', () => {
    expect(faltasNucleo({}, undefined, 'x')).toEqual(['atividade', 'situacao']);
    expect(faltasNucleo({ atividade_id: 'a', situacao: 'concluida' }, porTorre, 'x')).toEqual(['torre']);
    expect(faltasNucleo({ atividade_id: 'a', situacao: 'concluida' }, porKm, 'x')).toEqual(['quantidade']);
    expect(faltasNucleo({ atividade_id: 'a', situacao: 'concluida' }, porKm, 'outra')).toEqual([]);
    expect(faltasNucleo({ atividade_texto: 'Limpeza', situacao: 'paralisada' }, undefined, 'x')).toEqual(['motivo']);
  });
  it('limpa motivo sem paralisação; duplicar não leva torre nem quantidade', () => {
    expect(limparNucleo({ situacao: 'concluida', motivo_paralisacao: 'x', empresa: '' })).toEqual({ situacao: 'concluida' });
    expect(duplicarNucleo({ atividade_id: 'a', estrutura_id: 't', quantidade_executada: 2, situacao: 'concluida', empresa: 'X' })).toEqual({ atividade_id: 'a', situacao: 'concluida', empresa: 'X' });
  });
  it('busca sem acento e em qualquer ordem; lista do bloco vence a da obra', () => {
    expect(casaBusca('LANÇAMENTO | CONDUTOR Lançamento', 'cond lanc')).toBe(true);
    expect(casaBusca('Escavação', 'concret')).toBe(false);
    const l = [{ id: 1, ativa: true, catalogo: 'lt' }, { id: 2, ativa: true, catalogo: 'secc' }, { id: 3, ativa: false, catalogo: 'lt' }];
    expect(atividadesDoBloco(l, 'secc', 'lt').map((a) => a.id)).toEqual([2]); expect(atividadesDoBloco(l, null, 'lt').map((a) => a.id)).toEqual([1]); expect(atividadesDoBloco(l, null, null).map((a) => a.id)).toEqual([1, 2]);
  });
});

describe('dia do RDO: gravação automática', () => {
  it('só os campos mudados sobem; o resto continua vindo do servidor', async () => {
    await gravarDia(onde, { clima_manha: 'bom' }); await gravarDia(onde, { condicao: 'praticavel' });
    const salvarDia = vi.fn<(d: { campos: Record<string, unknown> }) => Promise<{ situacao: 'ok'; revisao: number }>>(async () => ({ situacao: 'ok', revisao: 4 }));
    expect(await sincronizar(api({ salvarDia } as never))).toBe('sincronizado');
    expect(salvarDia).toHaveBeenCalledTimes(1); expect(salvarDia.mock.calls[0]![0].campos).toEqual({ clima_manha: 'bom', condicao: 'praticavel' });
    const l = await bancoLocal.dia.toCollection().first();
    expect(mesclarDia(rdo({ dia_revisao: 3, clima_tarde: 'chuva' }), l)).toEqual({ clima_tarde: 'chuva', clima_manha: 'bom', condicao: 'praticavel' });   // servidor ainda atrasado
    expect(mesclarDia(rdo({ dia_revisao: 5, clima_manha: 'nublado' }), l)).toEqual({ clima_manha: 'nublado' });                                             // outro mudou depois
  });
  it('conflito fica marcado, sai como erro e a pessoa decide', async () => {
    await gravarDia(onde, { clima_manha: 'bom' });
    expect(await sincronizar(api({ salvarDia: vi.fn(async () => ({ situacao: 'conflito' as const, revisao: 7, dados: { clima_manha: 'chuva' } })) }))).toBe('erro');
    const l = (await bancoLocal.dia.toCollection().first())!;
    expect(l.status).toBe('conflito');
    await resolverConflitoDia(l.id, true);
    expect(await bancoLocal.dia.get(l.id)).toMatchObject({ status: 'pendente', base: 7 });
  });
  it('valores do servidor incluem comentários por bloco e declarações', () => {
    expect(valoresServidor(rdo({ pluviometria_mm: '12.5', comentarios_blocos: { b1: { contratada: 'x', contratante: null } }, sem_ocorrencias: { a1: { por: 'u', em: 'z' } } })))
      .toEqual({ pluviometria_mm: 12.5, 'comentario:b1:contratada': 'x', 'sem_ocorrencia:a1': true });
  });
});

describe('efetivo e atividades na fila', () => {
  const efetivo = (p = {}) => bancoLocal.efetivo.put({ id: 'ob|2026-12-24', org: 'o', obra_id: 'ob', data: '2026-12-24', linhas: [{ categoria: 'direta', empresa: 'X', descricao: 'Montador', quantidade: 3 }], base: 2, status: 'pendente', atualizado_em: 1, ...p });
  it('efetivo alterado por outra pessoa vira conflito, sem apagar nada do aparelho', async () => {
    await efetivo();
    expect(await sincronizar(api({ salvarEfetivo: vi.fn(async () => ({ situacao: 'conflito' as const, revisao: 5 })) }))).toBe('erro');
    const l = (await bancoLocal.efetivo.get('ob|2026-12-24'))!;
    expect(l).toMatchObject({ status: 'conflito', revisao: 5 }); expect(l.linhas).toHaveLength(1);
    expect(mesclarEfetivo(rdo({ efetivo_revisao: 5 }), l, [])).toHaveLength(1);
  });
  it('edição feita enquanto o envio caía é enviada de novo com chave nova', async () => {
    await gravarAtividade(base, { dados: {}, nucleo: { atividade_texto: 'A' } });
    const chaves: string[] = []; let cair = true;
    const salvarRegistro = vi.fn(async (_r: RegistroLocal, op: string) => { chaves.push(op); if (cair) throw new TypeError('Failed to fetch'); return { situacao: 'ok' as const, revisao: chaves.length }; });
    expect(await sincronizar(api({ salvarRegistro }))).toBe('erro');
    await gravarAtividade(base, { dados: {}, nucleo: { atividade_texto: 'AB' } });
    cair = false;
    await sincronizar(api({ salvarRegistro })); await sincronizar(api({ salvarRegistro }));
    expect(chaves[1]).toBe(chaves[0]); expect(chaves[2]).not.toBe(chaves[0]);
    expect(await bancoLocal.registros.get('a1')).toMatchObject({ status: 'sincronizado', nucleo: { atividade_texto: 'AB' } });
  });
  it('cópia do aparelho prevalece até o servidor devolver a mesma revisão', async () => {
    await gravarAtividade(base, { dados: {}, nucleo: { atividade_texto: 'novo' } });
    const l = (await bancoLocal.registros.get('a1'))!;
    const s = { id: 'a1', rdo_area_id: 'ra', area_id: 'x', formulario_versao_id: 'v', dados: {}, nucleo: { atividade_texto: 'velho' }, revisao: 2, autor_id: 'u', criado_em: '2026-12-24T10:00:00Z', atualizado_em: '' };
    expect(mesclarRegistros([l], [s])[0]!.nucleo).toEqual({ atividade_texto: 'novo' });
    expect(mesclarRegistros([{ ...l, status: 'sincronizado', revisao: 2 }], [s])[0]!.nucleo).toEqual({ atividade_texto: 'velho' });
    expect(mesclarRegistros([{ ...l, excluir: true }], [s])).toHaveLength(0);
  });
});

it('situação do RDO no painel', () => {
  const s = (...st: string[]) => situacaoRdo({ status: 'em_preenchimento' }, st.map((status) => ({ status, sem_ocorrencia: false })) as never);
  expect([s(), s('nao_iniciado'), s('aprovado', 'nao_iniciado'), s('aprovado', 'pendente_validacao'), s('devolvido', 'aprovado'), s('em_preenchimento', 'pendente_validacao')]).toEqual(['pendente', 'pendente', 'aprovado', 'enviado', 'devolvido', 'pendente']);
  expect(situacaoRdo({ status: 'fechado' }, [])).toBe('aprovado');
});
