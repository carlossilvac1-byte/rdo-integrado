/** Importação da Lista de Construção: insere, atualiza pelo número, valida e respeita permissões. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asAdmin, asUser, criarUsuario, pool, sufixo } from './db';

let C: { org: string; obra: string; obraOutra: string; admin: string; tec: string; fora: string };

beforeAll(async () => {
  const s = sufixo();
  const sup = await criarUsuario('Super', { superadmin: true });
  const [{ criar_organizacao: org }] = await asUser(sup.id, `select public.criar_organizacao($1, 'Org Lista')`, [`lista-${s}`]);
  const [{ criar_organizacao: org2 }] = await asUser(sup.id, `select public.criar_organizacao($1, 'Outra Lista')`, [`listao-${s}`]);
  const [{ id: proj }] = await asUser(sup.id, `insert into projetos (organizacao_id, codigo, nome) values ($1,'LT','LT') returning id`, [org]);
  const [{ id: obra }] = await asUser(sup.id, `insert into obras (projeto_id, codigo, nome) values ($1,'TN13','Lote 13') returning id`, [proj]);
  const [{ id: proj2 }] = await asUser(sup.id, `insert into projetos (organizacao_id, codigo, nome) values ($1,'LT','LT') returning id`, [org2]);
  const [{ id: obraOutra }] = await asUser(sup.id, `insert into obras (projeto_id, codigo, nome) values ($1,'X1','X') returning id`, [proj2]);
  const perfil = async (o: string, k: string) => (await asAdmin(`select id from perfis_acesso where organizacao_id=$1 and chave=$2`, [o, k]))[0].id;
  const pessoa = async (nome: string, o: string, perfilOrg: string | null, vinc: string) => {
    const u = await criarUsuario(nome);
    await asUser(sup.id, `select public.registrar_convite($1,$2,$3,$4)`, [o, u.email, perfilOrg, JSON.stringify([{ obra_id: null, area_id: null, perfil_id: vinc }])]);
    await asUser(u.id, `select public.aceitar_convites()`);
    return u.id;
  };
  C = { org, obra, obraOutra,
    admin: await pessoa('Admin', org, await perfil(org, 'admin_org'), await perfil(org, 'leitor')),
    tec: await pessoa('Tec', org, null, await perfil(org, 'tecnico_campo')),
    fora: await pessoa('Fora', org2, await perfil(org2, 'admin_org'), await perfil(org2, 'leitor')) };
});
afterAll(async () => { await pool.end(); });

const torre = (numero: string, extra: object = {}) => ({ numero, tipo: 'S1', progressiva_m: 1000.5, utm_e: 500100.25, utm_n: 9200000.5, utm_fuso: '23S',
  latitude: -7.23, longitude: -45.0, cota_m: 300.1, vao_vante_m: 450.25, altura_util_m: 46.5, altura_total_m: 50.5, extensao_m: 12, pe_referencia: 'C',
  dados: { 'PERNAS / A': 7.5, 'TIPO DE FUNDAÇÃO / A': 'TB-1' }, ...extra });
const importar = (uid: string, lista: object[], obra = C.obra) => asUser(uid, `select public.importar_estruturas($1,$2) r`, [obra, JSON.stringify(lista)]).then((x) => x[0].r);

describe('importar_estruturas', () => {
  it('insere as torres com dados técnicos e a ordem da planilha', async () => {
    expect(await importar(C.admin, [torre('29/2'), torre('30/1', { progressiva_m: '30070,5' }), torre('37/2', { deflexao: '2° 31\' 57.36" D' })]))
      .toEqual({ inseridas: 3, atualizadas: 0, total: 3 });
    const t = await asUser(C.tec, `select numero, ordem, tipo, progressiva_m::float p, altura_util_m::float a, utm_fuso, dados from estruturas where obra_id=$1 order by ordem`, [C.obra]);
    expect(t.map((x) => x.numero)).toEqual(['29/2', '30/1', '37/2']);
    expect(t[1]).toMatchObject({ ordem: 2, tipo: 'S1', p: 30070.5, a: 46.5, utm_fuso: '23S' });
    expect(t[0].dados['PERNAS / A']).toBe(7.5);
  });

  it('reimportar atualiza pelo número (sem duplicar) e mantém as que não vieram', async () => {
    await asAdmin(`insert into estruturas (organizacao_id, obra_id, numero) values ($1,$2,'T-EXTRA')`, [C.org, C.obra]);
    expect(await importar(C.admin, [torre('30/1', { tipo: 'S3', altura_util_m: 52 }), torre('29/2'), torre('41/2')]))
      .toEqual({ inseridas: 1, atualizadas: 2, total: 3 });
    const t = await asAdmin(`select numero, ordem, tipo, altura_util_m::float a from estruturas where obra_id=$1 and excluido_em is null order by numero`, [C.obra]);
    expect(t).toHaveLength(5);
    expect(t.find((x) => x.numero === '30/1')).toMatchObject({ ordem: 1, tipo: 'S3', a: 52 });
  });

  it('recusa repetidas, número vazio, coordenada inválida e lista vazia — sem gravar nada', async () => {
    const antes = (await asAdmin(`select count(*)::int n from estruturas where obra_id=$1`, [C.obra]))[0].n;
    await expect(importar(C.admin, [torre('50/1'), torre('50/1')])).rejects.toThrow(/repetidas na planilha: 50\/1/);
    await expect(importar(C.admin, [torre('51/1'), torre(' ')])).rejects.toThrow(/Linha 2: número/);
    await expect(importar(C.admin, [torre('52/1', { latitude: -95 })])).rejects.toThrow(/coordenada inválida/);
    await expect(importar(C.admin, [])).rejects.toThrow(/Nenhuma estrutura/);
    await expect(importar(C.admin, [torre('53/1', { utm_fuso: 'zona 23' })])).rejects.toThrow(/utm_fuso/);
    expect((await asAdmin(`select count(*)::int n from estruturas where obra_id=$1`, [C.obra]))[0].n).toBe(antes);
  });

  it('só o administrador da própria organização importa', async () => {
    await expect(importar(C.tec, [torre('60/1')])).rejects.toThrow(/Sem permissão/);
    await expect(importar(C.fora, [torre('60/1')])).rejects.toThrow(/Sem permissão/);
    await expect(importar(C.admin, [torre('60/1')], C.obraOutra)).rejects.toThrow(/Sem permissão/);
  });
});
