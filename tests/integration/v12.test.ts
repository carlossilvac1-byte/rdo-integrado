/**
 * v1.2: relatório individual do fiscal.
 *  - cada fiscal vê só os próprios lançamentos; quem trata a área e quem
 *    tem "Ver RDO Geral" vê tudo;
 *  - condições do dia por fiscal;
 *  - vários fiscais na mesma área (área enviada continua aceitando);
 *  - consolidação sem travar por área sem atividade.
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
  const [{ criar_organizacao: org }] = await asUser(sup.id, `select public.criar_organizacao($1, 'Org V12')`, [`v12-${s}`]);
  const id = async (sql: string, p: unknown[]) => (await asAdmin(sql, p))[0].id as string;
  const perfil = (chave: string) => id(`select id from perfis_acesso where organizacao_id=$1 and chave=$2`, [org, chave]);
  const area = (chave: string) => id(`select id from areas where organizacao_id=$1 and chave=$2`, [org, chave]);
  const [{ id: proj }] = await asUser(sup.id, `insert into projetos (organizacao_id, codigo, nome) values ($1,'LT','LT') returning id`, [org]);
  const [{ id: obra }] = await asUser(sup.id, `insert into obras (projeto_id, codigo, nome) values ($1,'TN99','Lote teste') returning id`, [proj]);
  const torres: string[] = [];
  for (const n of ['1/1', '2/1']) torres.push((await asUser(sup.id, `insert into estruturas (obra_id, numero) values ($1,$2) returning id`, [obra, n]))[0].id);
  const pessoa = async (nome: string, vinc: { area: string | null; perfil: string }[]) => {
    const u = await criarUsuario(nome);
    await asUser(sup.id, `select public.registrar_convite($1,$2,$3,$4)`,
      [org, u.email, null, JSON.stringify(vinc.map((v) => ({ obra_id: obra, area_id: v.area, perfil_id: v.perfil })))]);
    await asUser(u.id, `select public.aceitar_convites()`);
    return u;
  };
  const eng = await area('engenharia');
  const sso = await area('sso');
  const tecnico = await perfil('tecnico_campo');
  return {
    org, obra, torres, eng, sso, sup,
    fiscalA: await pessoa('Fiscal A', [{ area: eng, perfil: tecnico }]),
    fiscalB: await pessoa('Fiscal B', [{ area: eng, perfil: tecnico }]),
    fiscalSso: await pessoa('Fiscal SSO', [{ area: sso, perfil: tecnico }]),
    coord: await pessoa('Coord Eng', [{ area: eng, perfil: await perfil('coordenador_area') }]),
    gestor: await pessoa('Gestor', [{ area: null, perfil: await perfil('gestor_obra') }]),
    leitor: await pessoa('Leitor', [{ area: null, perfil: await perfil('leitor') }]),
    vEng: await id(`select versao_publicada_id as id from formularios where organizacao_id=$1 and chave='producao_diaria'`, [org]),
    cabos: await id(`select id from atividades where organizacao_id=$1 and chave='lancamento_cabos'`, [org]),
    escavacao: await id(`select id from atividades where organizacao_id=$1 and chave='escavacao_fundacao'`, [org]),
  };
}

const registro = (uid: string, data = hoje(), dados: object = { atividade: 'Fundação', quantidade_executada: 3, unidade: 'm³', efetivo: 6, houve_paralisacao: false }) =>
  asUser(uid, `select public.salvar_registro($1,$2,$3,$4,$5,$6,0,$7) as r`,
    [randomUUID(), C.obra, data, C.eng, C.vEng, JSON.stringify(dados), randomUUID()]).then((x) => x[0].r);
const producao = (uid: string, data: string, torre: string | null, atividade = C.escavacao) =>
  asUser(uid, `select public.salvar_producao($1,$2,$3,$4,$5,$6,null,$7)`,
    [randomUUID(), C.obra, data, atividade, torre, torre ? null : 4, randomUUID()]);
const condicoes = (uid: string, dados: object, area = C.eng, data = hoje()) =>
  asUser(uid, `select public.salvar_condicoes($1,$2,$3,$4,$5) as r`, [randomUUID(), C.obra, data, area, JSON.stringify(dados)]).then((x) => x[0].r);
const rdoDe = async (data: string) => (await asAdmin(`select * from rdos where obra_id=$1 and data=$2`, [C.obra, data]))[0];
const areaDe = async (data: string, area: string) =>
  (await asAdmin(`select ra.* from rdo_areas ra join rdos r on r.id = ra.rdo_id where r.obra_id=$1 and r.data=$2 and ra.area_id=$3`, [C.obra, data, area]))[0];

beforeAll(async () => { C = await cenario(); });
afterAll(async () => { await pool.end(); });

describe('permissão "Ver RDO Geral"', () => {
  it('nasce em administrador, gestor e leitor; não em técnico nem coordenador', async () => {
    const r = await asAdmin(`select p.chave from perfil_permissoes pp join perfis_acesso p on p.id = pp.perfil_id
                              where p.organizacao_id=$1 and pp.permissao_chave='rdo.ver_geral' order by 1`, [C.org]);
    expect(r.map((x) => x.chave)).toEqual(['admin_org', 'gestor_obra', 'leitor']);
  });
});

describe('cada fiscal vê os próprios lançamentos', () => {
  it('dois fiscais da mesma área: um não vê o registro nem a produção do outro', async () => {
    await registro(C.fiscalA.id);
    await registro(C.fiscalB.id);
    await asUser(C.fiscalB.id, `select public.salvar_producao($1,$2,$3,$4,$5,null,null,$6)`,
      [randomUUID(), C.obra, hoje(), C.escavacao, C.torres[0], randomUUID()]);
    const visto = async (uid: string, t: string) => (await asUser(uid, `select autor_id from ${t} where obra_id=$1`, [C.obra])).map((x) => x.autor_id);
    expect(await visto(C.fiscalA.id, 'registros')).toEqual([C.fiscalA.id]);
    expect(await visto(C.fiscalA.id, 'producao')).toEqual([]);
    expect(new Set(await visto(C.coord.id, 'registros'))).toEqual(new Set([C.fiscalA.id, C.fiscalB.id]));
    expect(await visto(C.gestor.id, 'registros')).toHaveLength(2);
    expect(await visto(C.leitor.id, 'producao')).toHaveLength(1);
    expect(await visto(C.fiscalSso.id, 'registros')).toHaveLength(0);
  });

  it('torre já lançada por outro fiscal aparece sem expor o lançamento', async () => {
    const t = await asUser(C.fiscalA.id, `select * from public.torres_lancadas($1)`, [C.obra]);
    expect(t).toEqual([{ atividade_id: C.escavacao, estrutura_id: C.torres[0] }]);
    await expect(asUser(C.fiscalA.id, `select public.salvar_producao($1,$2,$3,$4,$5,null,null,$6)`,
      [randomUUID(), C.obra, hoje(), C.escavacao, C.torres[0], randomUUID()])).rejects.toThrow(/já tem esta atividade/);
  });
});

describe('condições do dia', () => {
  it('fiscal grava; reenviar atualiza a mesma linha (sem duplicar)', async () => {
    const a = await condicoes(C.fiscalA.id, { clima_manha: 'bom', clima_tarde: 'chuva', condicao: 'parcial', efetivo: 12, observacao: 'Chuva às 15h' });
    const b = await condicoes(C.fiscalA.id, { clima_manha: 'bom', clima_tarde: 'chuva_forte', condicao: 'impraticavel', efetivo: 12 });
    expect(b.id).toBe(a.id);
    const r = await asAdmin(`select clima_tarde, condicao, observacao from condicoes_dia where autor_id=$1`, [C.fiscalA.id]);
    expect(r).toEqual([{ clima_tarde: 'chuva_forte', condicao: 'impraticavel', observacao: null }]);
  });

  it('valores fora da lista, área sem vínculo e data futura são recusados', async () => {
    await expect(condicoes(C.fiscalA.id, { clima_manha: 'ensolarado' })).rejects.toThrow(/check/);
    await expect(condicoes(C.fiscalA.id, { clima_manha: 'bom' }, C.sso)).rejects.toThrow(/Sem permissão/);
    await expect(condicoes(C.fiscalA.id, { clima_manha: 'bom' }, C.eng, dia(-5))).rejects.toThrow(/futuro/);
  });

  it('cada fiscal vê as próprias; gestor vê todas', async () => {
    await condicoes(C.fiscalB.id, { clima_manha: 'nublado', condicao: 'praticavel' });
    expect(await asUser(C.fiscalB.id, `select autor_id from condicoes_dia`)).toEqual([{ autor_id: C.fiscalB.id }]);
    expect(await asUser(C.gestor.id, `select autor_id from condicoes_dia`)).toHaveLength(2);
  });
});

describe('vários fiscais na mesma área', () => {
  it('área enviada recebe o lançamento do segundo fiscal e volta para preenchimento', async () => {
    const data = dia(3);
    await producao(C.fiscalA.id, data, C.torres[1]);
    const ra = await areaDe(data, C.eng);
    await asUser(C.fiscalA.id, `select public.enviar_area($1)`, [ra.id]);
    expect((await areaDe(data, C.eng)).status).toBe('pendente_validacao');
    await producao(C.fiscalB.id, data, null, C.cabos);
    expect((await areaDe(data, C.eng)).status).toBe('em_preenchimento');
    await asUser(C.fiscalB.id, `select public.enviar_area($1)`, [ra.id]);
    await asUser(C.coord.id, `select public.aprovar_area($1)`, [ra.id]);
    // v1.5: aprovada ainda aceita (outra frente) e volta para preenchimento
    await producao(C.fiscalB.id, data, null, C.cabos);
    expect((await areaDe(data, C.eng)).status).toBe('em_preenchimento');
  });

  it('fluxo automático: área aprovada também aceita e pede novo envio', async () => {
    await asUser(C.sup.id, `insert into fluxos_area (organizacao_id, area_id, modo) values ($1,$2,'automatico')`, [C.org, C.sso]);
    const ra = await areaDe(hoje(), C.sso);
    await asUser(C.fiscalSso.id, `select public.declarar_sem_ocorrencia($1, null)`, [ra.id]);
    expect((await areaDe(hoje(), C.sso)).status).toBe('aprovado');
    const [{ id: vSso }] = await asAdmin(`select versao_publicada_id as id from formularios where area_id=$1 limit 1`, [C.sso]);
    await asUser(C.fiscalSso.id, `select public.salvar_registro($1,$2,$3,$4,$5,$6,0,$7)`,
      [randomUUID(), C.obra, hoje(), C.sso, vSso, JSON.stringify({ dds_realizado: false }), randomUUID()]);
    expect((await areaDe(hoje(), C.sso))).toMatchObject({ status: 'em_preenchimento', sem_ocorrencia: false });
  });
});

describe('consolidação sem travar', () => {
  it('só a área com atividade conta: aprovada a Engenharia, consolida sem justificativa e não fica parcial', async () => {
    const data = dia(1);
    await producao(C.fiscalA.id, data, null, C.cabos);
    const ra = await areaDe(data, C.eng);
    await asUser(C.fiscalA.id, `select public.enviar_area($1)`, [ra.id]);
    await asUser(C.coord.id, `select public.aprovar_area($1)`, [ra.id]);
    await condicoes(C.fiscalA.id, { clima_manha: 'bom', clima_tarde: 'bom', condicao: 'praticavel', efetivo: 9 }, C.eng, data);
    const rdo = await rdoDe(data);
    await asUser(C.gestor.id, `select public.consolidar_rdo($1)`, [rdo.id]);
    expect(await rdoDe(data)).toMatchObject({ status: 'consolidado', parcial: false, justificativa: null });
    const [v] = await asUser(C.gestor.id, `select snapshot from rdo_versoes where rdo_id=$1`, [rdo.id]);
    const eng = v.snapshot.areas.find((a: any) => a.area.chave === 'engenharia');
    expect(eng.condicoes[0]).toMatchObject({ clima_manha: 'bom', efetivo: 9 });
    expect(v.snapshot.areas.filter((a: any) => a.sem_atividade).length).toBe(5);
    // Fiscal não lê a versão consolidada (conteúdo de todas as áreas)
    expect(await asUser(C.fiscalA.id, `select id from rdo_versoes where rdo_id=$1`, [rdo.id])).toHaveLength(0);
    // RDO consolidado não aceita mais condições
    await expect(condicoes(C.fiscalA.id, { clima_manha: 'chuva' }, C.eng, data)).rejects.toThrow(/consolidado/);
  });

  it('dia sem nenhuma área com atividade aprovada exige justificativa', async () => {
    const data = dia(2);
    await asUser(C.gestor.id, `select public.abrir_rdo($1,$2)`, [C.obra, data]);
    const rdo = await rdoDe(data);
    await expect(asUser(C.gestor.id, `select public.consolidar_rdo($1)`, [rdo.id])).rejects.toThrow(/Nenhuma área com atividade/);
    await asUser(C.gestor.id, `select public.consolidar_rdo($1, 'Chuva: obra parada')`, [rdo.id]);
    expect(await rdoDe(data)).toMatchObject({ status: 'consolidado', parcial: true });
  });
});

describe('informativos de campo (v1.3)', () => {
  it('formulário Informativo SSO valida checklist e desvio no envio', async () => {
    const [{ id: v }] = await asAdmin(`select versao_publicada_id as id from formularios where organizacao_id=$1 and chave='informativo_sso'`, [C.org]);
    const [{ r: erros }] = await asAdmin(`select privado.validar_dados(esquema, $2::jsonb, $3, '{"fotos":1}'::jsonb) r from formulario_versoes where id=$1`,
      [v, JSON.stringify({ atividade: 'Reaterro', empresa: 'Empresa X', inspecoes: ['Verificação da APR'], houve_desvio: true }), C.obra]);
    expect(erros.join(' ')).toMatch(/Desvio encontrado/);
    const [{ r: ok }] = await asAdmin(`select privado.validar_dados(esquema, $2::jsonb, $3, '{"fotos":2}'::jsonb) r from formulario_versoes where id=$1`,
      [v, JSON.stringify({ atividade: 'Reaterro', empresa: 'Empresa X', inspecoes: ['Verificação da APR', 'Inspeção visual dos EPIs'], houve_desvio: false }), C.obra]);
    expect(ok).toEqual([]);
  });
});
