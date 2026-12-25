/** v2.0: RDO único do dia, núcleo da atividade, efetivo único, impedimentos, blocos, logomarcas. */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asAdmin, asUser, criarUsuario, pool, sufixo } from './db';

let C: Awaited<ReturnType<typeof cenario>>;
const dia = (n = 0) => new Date(Date.now() - 3 * 3600_000 - n * 864e5).toISOString().slice(0, 10);

async function cenario() {
  const s = sufixo();
  const sup = await criarUsuario('Super', { superadmin: true });
  const nova = async (slug: string) => (await asUser(sup.id, `select public.criar_organizacao($1, $1) id`, [slug]))[0].id as string;
  const org = await nova(`v20-${s}`); const outra = await nova(`v20b-${s}`);
  const id = async (sql: string, p: unknown[]) => (await asAdmin(sql, p))[0].id as string;
  const perfil = (chave: string) => id(`select id from perfis_acesso where organizacao_id=$1 and chave=$2`, [org, chave]);
  const [{ id: proj }] = await asUser(sup.id, `insert into projetos (organizacao_id, codigo, nome) values ($1,'LT','LT') returning id`, [org]);
  const [{ id: obra }] = await asUser(sup.id, `insert into obras (projeto_id, codigo, nome) values ($1,'TN97','Lote teste') returning id`, [proj]);
  const torres: string[] = [];
  for (const n of ['1/1', '2/1', '3/1']) torres.push((await asUser(sup.id, `insert into estruturas (obra_id, numero) values ($1,$2) returning id`, [obra, n]))[0].id);
  const area = (c: string) => id(`select id from areas where organizacao_id=$1 and chave=$2`, [org, c]);
  const pessoa = async (nome: string, a: string | null, p: string, po: string | null = null) => {
    const u = await criarUsuario(nome);
    await asUser(sup.id, `select public.registrar_convite($1,$2,$3,$4)`, [org, u.email, po, JSON.stringify([{ obra_id: obra, area_id: a, perfil_id: p }])]);
    await asUser(u.id, `select public.aceitar_convites()`);
    return u;
  };
  const eng = await area('engenharia'); const sso = await area('sso');
  const admin = await pessoa('Admin', null, await perfil('gestor_obra'), await perfil('admin_org'));
  await asUser(admin.id, `select public.importar_catalogo($1,'construtora_lt')`, [org]);
  await asUser(admin.id, `select public.importar_catalogo($1,'construtora_secc')`, [org]);
  const versao = (a: string) => id(`select versao_publicada_id id from formularios where organizacao_id=$1 and area_id=$2 and uso='atividade'`, [org, a]);
  const ativ = (c: string) => id(`select id from atividades where organizacao_id=$1 and chave=$2`, [org, c]);
  return { org, outra, obra, torres, eng, sso, sup, admin,
    a: await pessoa('Fiscal A', eng, await perfil('tecnico_campo')), b: await pessoa('Fiscal B', eng, await perfil('tecnico_campo')),
    seg: await pessoa('Fiscal SSO', sso, await perfil('tecnico_campo')),
    vEng: await versao(eng), vSso: await versao(sso), icamento: await ativ('cl_10_3'), lancamento: await ativ('cl_11_5_2') };
}
const salvarDia = (u: string, d: object, base = 0, data = dia()) => asUser(u, `select public.salvar_dia($1,$2,$3,$4,$5) r`, [C.obra, data, JSON.stringify(d), base, randomUUID()]).then((x) => x[0].r);
const atividade = (u: string, nucleo: object, o: { id?: string; area?: string; versao?: string; data?: string; base?: number; dados?: object } = {}) =>
  asUser(u, `select public.salvar_registro($1,$2,$3,$4,$5,$6,$7,$8,null,$9) r`,
    [o.id ?? randomUUID(), C.obra, o.data ?? dia(), o.area ?? C.eng, o.versao ?? C.vEng, JSON.stringify(o.dados ?? {}), o.base ?? 0, randomUUID(), JSON.stringify(nucleo)]).then((x) => x[0].r);
const ra = async (area: string, data = dia()) => (await asAdmin(`select ra.* from rdo_areas ra join rdos r on r.id=ra.rdo_id where r.obra_id=$1 and r.data=$2 and ra.area_id=$3`, [C.obra, data, area]))[0];

beforeAll(async () => { C = await cenario(); });
afterAll(async () => { await pool.end(); });

describe('condições do dia: uma por RDO', () => {
  it('fiscais diferentes completam campos diferentes; mesmo campo alterado por outro vira conflito', async () => {
    const r1 = await salvarDia(C.a.id, { clima_manha: 'bom', pluviometria_mm: 2.5 });
    expect(r1).toMatchObject({ situacao: 'ok', revisao: 1 });
    expect(await salvarDia(C.b.id, { clima_tarde: 'chuva' }, 0)).toMatchObject({ situacao: 'ok', revisao: 2 });
    const c = await salvarDia(C.b.id, { clima_manha: 'nublado' }, 0);
    expect(c.situacao).toBe('conflito');
    expect(c.dados).toMatchObject({ clima_manha: 'bom', clima_tarde: 'chuva' });
    expect(await salvarDia(C.b.id, { clima_manha: 'nublado' }, c.revisao)).toMatchObject({ situacao: 'ok', revisao: 3 });
    const [r] = await asAdmin(`select clima_manha, clima_tarde, pluviometria_mm::float p from rdos where obra_id=$1`, [C.obra]);
    expect(r).toEqual({ clima_manha: 'nublado', clima_tarde: 'chuva', p: 2.5 });
  });
  it('valor inválido, campo desconhecido e comentário sem permissão são recusados', async () => {
    await expect(salvarDia(C.a.id, { clima_manha: 'sol' }, 9)).rejects.toThrow(/rdos_dia_valores/);
    await expect(salvarDia(C.a.id, { status: 'fechado' }, 9)).rejects.toThrow(/desconhecido/);
    await expect(salvarDia(C.a.id, { comentario_contratante: 'x' }, 9)).rejects.toThrow(/Sem permissão/);
    expect(await salvarDia(C.admin.id, { comentario_contratante: 'Ciente' }, 9)).toMatchObject({ situacao: 'ok' });
  });
  it('comentário por bloco só vale para bloco da obra', async () => {
    const [{ id: bloco }] = await asUser(C.admin.id, `insert into trechos (organizacao_id, obra_id, nome, catalogo) values ($1,$2,'Seccionamento','construtora_secc') returning id`, [C.org, C.obra]);
    await salvarDia(C.admin.id, { [`comentario:${bloco}:contratada`]: 'Sem atividade no seccionamento' }, 99);
    const [r] = await asAdmin(`select comentarios_blocos c from rdos where obra_id=$1`, [C.obra]);
    expect(r.c[bloco].contratada).toBe('Sem atividade no seccionamento');
    await expect(salvarDia(C.admin.id, { [`comentario:${randomUUID()}:contratada`]: 'x' }, 99)).rejects.toThrow(/outra obra/);
  });
});

describe('efetivo único por RDO', () => {
  const l = (q: number) => [{ categoria: 'direta', empresa: 'X', descricao: 'Montador', quantidade: q }];
  const salvar = (u: string, linhas: object, base: number | null) => asUser(u, `select public.salvar_efetivo_rdo($1,$2,$3,$4,$5) r`, [C.obra, dia(), JSON.stringify(linhas), base, randomUUID()]).then((x) => x[0].r);
  it('dois fiscais não duplicam a equipe: o segundo recebe conflito e a lista segue única', async () => {
    expect(await salvar(C.a.id, l(8), 0)).toMatchObject({ situacao: 'ok', revisao: 1 });
    expect(await salvar(C.b.id, l(8), 0)).toMatchObject({ situacao: 'conflito', revisao: 1 });
    expect(await salvar(C.b.id, l(9), 1)).toMatchObject({ situacao: 'ok', revisao: 2 });
    const r = await asUser(C.a.id, `select sum(quantidade)::int q, count(*)::int n from efetivo_dia where obra_id=$1 and data=$2 and excluido_em is null`, [C.obra, dia()]);
    expect(r).toEqual([{ q: 9, n: 1 }]);
    await expect(salvar(C.a.id, [...l(1), ...l(2)], 2)).rejects.toThrow(/repetidas/);
  });
});

describe('atividades', () => {
  it('mesma torre em dois dias: conta uma vez, só quando concluída', async () => {
    const realizado = async () => (await asUser(C.admin.id, `select public.indicadores_producao($1,$2,$3) r`, [C.obra, dia(5), dia()]))[0].r.atividades.find((x: any) => x.id === C.icamento).realizado_total;
    await atividade(C.a.id, { atividade_id: C.icamento, estrutura_id: C.torres[0], situacao: 'em_andamento' }, { data: dia(2) });
    expect(await realizado()).toBe(0);
    await atividade(C.a.id, { atividade_id: C.icamento, estrutura_id: C.torres[0], situacao: 'concluida' }, { data: dia(1) });
    expect(await realizado()).toBe(1);
    await atividade(C.b.id, { atividade_id: C.icamento, estrutura_id: C.torres[0], situacao: 'concluida' });
    expect(await realizado()).toBe(1);
  });
  it('SSO acompanha a mesma atividade sem somar na produção; km soma a quantidade', async () => {
    await atividade(C.seg.id, { atividade_id: C.icamento, estrutura_id: C.torres[1], situacao: 'concluida' }, { area: C.sso, versao: C.vSso });
    await atividade(C.a.id, { atividade_id: C.lancamento, quantidade_executada: 2.5, unidade: 'km', situacao: 'em_andamento' });
    const [{ r }] = await asUser(C.admin.id, `select public.indicadores_producao($1,$2,$3) r`, [C.obra, dia(5), dia()]);
    expect(r.atividades.find((x: any) => x.id === C.icamento).realizado_total).toBe(1);
    expect(r.atividades.find((x: any) => x.id === C.lancamento).realizado_total).toBe(2.5);
  });
  it('rascunho incompleto é salvo; o envio lista o que falta', async () => {
    const id = randomUUID();
    await atividade(C.a.id, { atividade_texto: 'Reaterro' }, { id, data: dia(3) });
    const area = await ra(C.eng, dia(3));
    await expect(asUser(C.a.id, `select public.enviar_area($1)`, [area.id])).rejects.toThrow(/Atividade 1: informe a situação/);
    await atividade(C.a.id, { atividade_texto: 'Reaterro', situacao: 'paralisada' }, { id, data: dia(3), base: 1 });
    await expect(asUser(C.a.id, `select public.enviar_area($1)`, [area.id])).rejects.toThrow(/motivo da paralisação/);
    await atividade(C.a.id, { atividade_texto: 'Reaterro', situacao: 'concluida' }, { id, data: dia(3), base: 2 });
    await asUser(C.a.id, `select public.enviar_area($1)`, [area.id]);
    expect((await ra(C.eng, dia(3))).status).toBe('pendente_validacao');
  });
  it('SSO exige os campos próprios no envio', async () => {
    const area = await ra(C.sso);
    await expect(asUser(C.seg.id, `select public.enviar_area($1)`, [area.id])).rejects.toThrow(/Inspeção de SSO/);
  });
  it('recusa torre de outra obra, número fora do limite e campo desconhecido; fiscal não vê o do colega', async () => {
    await expect(atividade(C.a.id, { estrutura_id: randomUUID() })).rejects.toThrow(/Torre não pertence/);
    await expect(atividade(C.a.id, { horas_trabalhadas: 30 })).rejects.toThrow(/fora do limite/);
    await expect(atividade(C.a.id, { senha: 'x' })).rejects.toThrow(/desconhecido/);
    const autores = await asUser(C.a.id, `select distinct autor_id from registros`);
    expect(autores).toEqual([{ autor_id: C.a.id }]);
  });
  it('aparelho na versão anterior (sem núcleo) continua salvando e não apaga o núcleo', async () => {
    const id = randomUUID();
    await atividade(C.a.id, { atividade_texto: 'Teste', situacao: 'concluida' }, { id });
    await asUser(C.a.id, `select public.salvar_registro($1,$2,$3,$4,$5,'{}',1,$6)`, [id, C.obra, dia(), C.eng, C.vEng, randomUUID()]);
    expect((await asAdmin(`select nucleo->>'atividade_texto' t from registros where id=$1`, [id]))[0].t).toBe('Teste');
  });
});

describe('ocorrências e impedimentos', () => {
  const oc = (d: object) => asUser(C.a.id, `select public.salvar_ocorrencia($1,$2,$3,$4,0,$5)`, [randomUUID(), C.obra, C.eng, JSON.stringify(d), randomUUID()]);
  it('declara "não houve"; ocorrência registrada depois derruba a declaração e impede declarar de novo', async () => {
    const k = `sem_ocorrencia:${C.eng}`;
    await salvarDia(C.a.id, { [k]: true }, 99);
    const decl = async () => Object.keys((await asAdmin(`select sem_ocorrencias s from rdos where obra_id=$1 and data=$2`, [C.obra, dia()]))[0].s);
    expect(await decl()).toEqual([C.eng]);
    await oc({ tipo: 'impedimento', impedimento: 'fundiario', torres_afetadas: 4, titulo: 'Proprietário não liberou', data_ocorrencia: dia() });
    expect(await decl()).toEqual([]);
    await expect(salvarDia(C.a.id, { [k]: true }, 99)).rejects.toThrow(/Há ocorrência registrada/);
    await expect(salvarDia(C.a.id, { [`sem_ocorrencia:${C.sso}`]: true }, 99)).rejects.toThrow(/Sem permissão nesta área/);
  });
  it('impedimento exige o tipo', async () => {
    await expect(oc({ tipo: 'impedimento', titulo: 'Sem tipo', data_ocorrencia: dia() })).rejects.toThrow(/tipo de impedimento/);
  });
});

describe('logomarcas e modelos', () => {
  const enviar = (u: string, path: string) => asUser(u, `insert into storage.objects (bucket_id, name) values ('evidencias',$1)`, [path]);
  it('administrador envia e referencia; fiscal só lê; outra organização não acessa', async () => {
    const p = `org/${C.org}/marca/${randomUUID()}.png`;
    await enviar(C.admin.id, p);
    await asUser(C.admin.id, `update organizacoes set logo_path=$2 where id=$1`, [C.org, p]);
    expect((await asUser(C.a.id, `select public.meu_contexto() c`))[0].c.organizacoes[0].logo_path).toBe(p);
    expect(await asUser(C.a.id, `select name from storage.objects where name=$1`, [p])).toHaveLength(1);
    await expect(enviar(C.a.id, `org/${C.org}/marca/${randomUUID()}.png`)).rejects.toThrow(/row-level security/);
    await expect(enviar(C.admin.id, `org/${C.outra}/marca/${randomUUID()}.png`)).rejects.toThrow(/row-level security/);
    await expect(asUser(C.admin.id, `update organizacoes set logo_path=$2 where id=$1`, [C.org, `org/${C.outra}/marca/x.png`])).rejects.toThrow(/organizacoes_logo/);
  });
  it('modelo por construtora aceita seções, campos ocultos e logomarca; recusa logomarca de fora', async () => {
    const [{ id: emp }] = await asUser(C.admin.id, `insert into empresas (organizacao_id, tipo, razao_social) values ($1,'construtora','Construtora Exemplo') returning id`, [C.org]);
    const ins = (cfg: object) => asUser(C.admin.id, `insert into modelos_relatorio (organizacao_id, nome, padrao, construtora_id, config) values ($1,'Modelo M',true,$2,$3)`, [C.org, emp, JSON.stringify(cfg)]);
    await expect(ins({ logo_path: `org/${C.outra}/marca/x.png` })).rejects.toThrow(/outra organização/);
    await expect(ins({ campos_ocultos: ['cpf'] })).rejects.toThrow(/Campo desconhecido/);
    await ins({ secoes: { efetivo: true, comentarios: false }, campos_ocultos: ['horas_trabalhadas'], catalogo_completo: true, logo_construtora: true });
  });
});

it('formulários: um complementar ativo por área; antigos fora da escolha, sem apagar', async () => {
  const f = await asAdmin(`select uso, ativo, count(*)::int n from formularios where organizacao_id=$1 group by 1,2 order by 1`, [C.org]);
  expect(f).toEqual([{ uso: 'atividade', ativo: true, n: 6 }, { uso: 'registro', ativo: false, n: 8 }]);
});
