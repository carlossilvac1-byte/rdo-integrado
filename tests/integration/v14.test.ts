/**
 * v1.4: dados do RDO no layout da construtora — contrato da obra, catálogo de
 * atividades (WBS), impedimentos por torre, comentários, pluviometria e efetivo.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asAdmin, asUser, criarUsuario, pool, sufixo } from './db';

let C: Awaited<ReturnType<typeof cenario>>;
const hoje = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
const dia = (n: number) => new Date(Date.now() - 3 * 3600_000 - n * 864e5).toISOString().slice(0, 10);

async function cenario() {
  const s = sufixo();
  const sup = await criarUsuario('Super', { superadmin: true });
  const [{ criar_organizacao: org }] = await asUser(sup.id, `select public.criar_organizacao($1, 'Org V14')`, [`v14-${s}`]);
  const id = async (sql: string, p: unknown[]) => (await asAdmin(sql, p))[0].id as string;
  const perfil = (chave: string) => id(`select id from perfis_acesso where organizacao_id=$1 and chave=$2`, [org, chave]);
  const [{ id: proj }] = await asUser(sup.id, `insert into projetos (organizacao_id, codigo, nome) values ($1,'LT','LT') returning id`, [org]);
  const [{ id: obra }] = await asUser(sup.id, `insert into obras (projeto_id, codigo, nome) values ($1,'TN98','Lote teste') returning id`, [proj]);
  const pessoa = async (nome: string, area: string | null, p: string, perfilOrg: string | null = null) => {
    const u = await criarUsuario(nome);
    await asUser(sup.id, `select public.registrar_convite($1,$2,$3,$4)`, [org, u.email, perfilOrg, JSON.stringify([{ obra_id: obra, area_id: area, perfil_id: p }])]);
    await asUser(u.id, `select public.aceitar_convites()`);
    return u;
  };
  const eng = await id(`select id from areas where organizacao_id=$1 and chave='engenharia'`, [org]);
  return {
    org, obra, eng, sup,
    fiscal: await pessoa('Fiscal', eng, await perfil('tecnico_campo')),
    fiscal2: await pessoa('Fiscal 2', eng, await perfil('tecnico_campo')),
    gestor: await pessoa('Gestor', null, await perfil('gestor_obra')),
    admin: await pessoa('Admin', null, await perfil('leitor'), await perfil('admin_org')),
  };
}

beforeAll(async () => { C = await cenario(); });
afterAll(async () => { await pool.end(); });

describe('catálogo de atividades de LT (WBS)', () => {
  it('administrador importa o catálogo; reimportar não duplica; técnico não importa', async () => {
    const [{ importar_catalogo_lt: n }] = await asUser(C.admin.id, `select public.importar_catalogo_lt($1)`, [C.org]);
    expect(n).toBeGreaterThan(50);
    const [{ importar_catalogo_lt: n2 }] = await asUser(C.admin.id, `select public.importar_catalogo_lt($1)`, [C.org]);
    expect(n2).toBe(0);
    const [a] = await asAdmin(`select codigo, grupo, unidade, por_estrutura from atividades where organizacao_id=$1 and chave='lt_aut_icamento'`, [C.org]);
    expect(a).toEqual({ codigo: '10.3', grupo: 'MONTAGEM AUTOPORTANTE', unidade: 'torre', por_estrutura: true });
    await expect(asUser(C.fiscal.id, `select public.importar_catalogo_lt($1)`, [C.org])).rejects.toThrow(/Sem permissão/);
  });
});

describe('efetivo do dia', () => {
  const linhas = [
    { categoria: 'direta', empresa: 'Contratada A', descricao: 'Ajudante geral', quantidade: 11 },
    { categoria: 'indireta', empresa: 'Contratada A', descricao: 'Técnico de segurança', quantidade: 1 },
    { categoria: 'equipamento', empresa: 'Contratada A', descricao: 'Retroescavadeira 4x4', quantidade: 1 },
  ];
  it('fiscal informa a lista do dia; reenviar substitui (sem duplicar) e guarda o histórico', async () => {
    await asUser(C.fiscal.id, `select public.salvar_efetivo($1,$2,$3)`, [C.obra, hoje(), JSON.stringify(linhas)]);
    await asUser(C.fiscal.id, `select public.salvar_efetivo($1,$2,$3)`, [C.obra, hoje(), JSON.stringify(linhas)]);
    const ativos = await asAdmin(`select categoria, empresa, descricao, quantidade from efetivo_dia where obra_id=$1 and data=$2 and excluido_em is null order by ordem`, [C.obra, hoje()]);
    expect(ativos).toEqual([
      { categoria: 'direta', empresa: 'CONTRATADA A', descricao: 'AJUDANTE GERAL', quantidade: 11 },
      { categoria: 'indireta', empresa: 'CONTRATADA A', descricao: 'TÉCNICO DE SEGURANÇA', quantidade: 1 },
      { categoria: 'equipamento', empresa: 'CONTRATADA A', descricao: 'RETROESCAVADEIRA 4X4', quantidade: 1 },
    ]);
    const [{ n }] = await asAdmin(`select count(*)::int n from efetivo_dia where obra_id=$1 and excluido_em is not null`, [C.obra]);
    expect(n).toBe(3);
  });
  it('categoria ou quantidade inválida é recusada; v2.0: lista única do RDO, vista por todos da obra', async () => {
    await expect(asUser(C.fiscal.id, `select public.salvar_efetivo($1,$2,$3)`, [C.obra, hoje(), JSON.stringify([{ ...linhas[0], quantidade: 0 }])])).rejects.toThrow(/check/);
    await expect(asUser(C.fiscal.id, `select public.salvar_efetivo($1,$2,$3)`, [C.obra, hoje(), JSON.stringify([{ ...linhas[0], categoria: 'outra' }])])).rejects.toThrow(/check/);
    await asUser(C.fiscal2.id, `select public.salvar_efetivo($1,$2,$3)`, [C.obra, hoje(), JSON.stringify([linhas[0]])]);
    expect(await asUser(C.fiscal2.id, `select id from efetivo_dia where excluido_em is null`)).toHaveLength(1);
    expect(await asUser(C.gestor.id, `select id from efetivo_dia where excluido_em is null`)).toHaveLength(1);
  });
});

describe('comentários, pluviometria, impedimentos e versão consolidada', () => {
  it('gestor grava comentários; fiscal não; RDO consolidado guarda efetivo, impedimentos e pluviometria', async () => {
    const data = dia(1);
    const [{ abrir_rdo: rdo }] = await asUser(C.gestor.id, `select public.abrir_rdo($1,$2)`, [C.obra, data]);
    await expect(asUser(C.fiscal.id, `select public.salvar_comentarios_rdo($1,'x','y')`, [rdo])).rejects.toThrow(/Sem permissão/);
    await asUser(C.gestor.id, `select public.salvar_comentarios_rdo($1,$2,$3)`, [rdo, 'Frente parada por chuva às 15h', 'Ciente.']);
    await asUser(C.fiscal.id, `select public.salvar_condicoes($1,$2,$3,$4,$5)`, [randomUUID(), C.obra, data, C.eng,
      JSON.stringify({ clima_manha: 'bom', clima_tarde: 'chuva', condicao: 'parcial', pluviometria_mm: 12.5 })]);
    await asUser(C.fiscal.id, `select public.salvar_efetivo($1,$2,$3)`, [C.obra, data, JSON.stringify([{ categoria: 'direta', empresa: 'X', descricao: 'Montador', quantidade: 6 }])]);
    for (const [n, imp] of [['1/1', null], ['2/1', 'fundiario'], ['3/1', 'ambiental']]) {
      await asUser(C.sup.id, `insert into estruturas (obra_id, numero, impedimento) values ($1,$2,$3)`, [C.obra, n, imp]);
    }
    await expect(asUser(C.sup.id, `insert into estruturas (obra_id, numero, impedimento) values ($1,'9/9','outro')`, [C.obra])).rejects.toThrow(/check/);
    await asUser(C.gestor.id, `select public.consolidar_rdo($1, 'teste')`, [rdo]);
    const [{ snapshot: s }] = await asUser(C.gestor.id, `select snapshot from rdo_versoes where rdo_id=$1`, [rdo]);
    expect(s.rdo).toMatchObject({ comentario_contratada: 'Frente parada por chuva às 15h', comentario_contratante: 'Ciente.' });
    expect(s.efetivo).toEqual([{ categoria: 'direta', empresa: 'X', descricao: 'MONTADOR', quantidade: 6, autor_id: C.fiscal.id }]);
    expect(s.impedimentos).toEqual({ total: 3, por_tipo: { fundiario: 1, ambiental: 1 } });
    expect(Number(s.areas.find((a: any) => a.area.chave === 'engenharia').condicoes[0].pluviometria_mm)).toBe(12.5);
    // Consolidado: comentários e efetivo travam
    await expect(asUser(C.gestor.id, `select public.salvar_comentarios_rdo($1,'a','b')`, [rdo])).rejects.toThrow(/não está em preenchimento/);
    await expect(asUser(C.fiscal.id, `select public.salvar_efetivo($1,$2,'[]')`, [C.obra, data])).rejects.toThrow(/consolidado/);
  });

  it('modelo de relatório aceita layout "construtora" com código e revisão; layout desconhecido é recusado', async () => {
    await asUser(C.admin.id, `insert into modelos_relatorio (organizacao_id, nome, padrao, config) values ($1,'Construtora',true,$2)`,
      [C.org, JSON.stringify({ layout: 'construtora', codigo_documento: 'PRO-0000', revisao_documento: '00', assinaturas: ['Nome Exemplo | Eng. de contratos'] })]);
    await expect(asUser(C.admin.id, `insert into modelos_relatorio (organizacao_id, nome, config) values ($1,'X',$2)`,
      [C.org, JSON.stringify({ layout: 'outro' })])).rejects.toThrow(/Layout/);
  });
});
