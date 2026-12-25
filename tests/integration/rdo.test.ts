/**
 * Fluxo operacional completo (Etapas 3–5): formulários versionados,
 * registros, anexos, envio, aprovação, devolução, consolidação,
 * fechamento, reabertura e versionamento.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asAdmin, asUser, criarUsuario, pool, sufixo } from './db';

let C: Awaited<ReturnType<typeof cenario>>;
const hoje = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10); // America/Sao_Paulo
const ontem = () => new Date(Date.now() - 27 * 3600_000).toISOString().slice(0, 10);

async function cenario() {
  const s = sufixo();
  const sup = await criarUsuario('Super', { superadmin: true });
  const [{ criar_organizacao: org }] = await asUser(sup.id, `select public.criar_organizacao($1, 'Org RDO')`, [`rdo-${s}`]);
  const [{ criar_organizacao: org2 }] = await asUser(sup.id, `select public.criar_organizacao($1, 'Outra')`, [`outra-${s}`]);
  const id = async (sql: string, p: unknown[]) => (await asAdmin(sql, p))[0].id as string;
  const perfil = (o: string, chave: string) => id(`select id from perfis_acesso where organizacao_id=$1 and chave=$2`, [o, chave]);
  const area = (o: string, chave: string) => id(`select id from areas where organizacao_id=$1 and chave=$2`, [o, chave]);
  const versao = (o: string, chave: string) => id(`select f.versao_publicada_id as id from formularios f where organizacao_id=$1 and chave=$2`, [o, chave]);

  const [{ id: proj }] = await asUser(sup.id, `insert into projetos (organizacao_id, codigo, nome) values ($1,'LT','LT') returning id`, [org]);
  const [{ id: obra }] = await asUser(sup.id, `insert into obras (projeto_id, codigo, nome) values ($1,'TN13','Lote 13') returning id`, [proj]);
  const [{ id: obra2 }] = await asUser(sup.id, `insert into obras (projeto_id, codigo, nome) values ($1,'TN07','Lote 07') returning id`, [proj]);
  const [{ id: torre }] = await asUser(sup.id, `insert into estruturas (obra_id, numero) values ($1,'T-001') returning id`, [obra]);
  const [{ id: torreOutra }] = await asUser(sup.id, `insert into estruturas (obra_id, numero) values ($1,'T-900') returning id`, [obra2]);

  const pessoa = async (nome: string, o: string, vinc: { obra: string | null; area: string | null; perfil: string }[], perfilOrg: string | null = null) => {
    const u = await criarUsuario(nome);
    await asUser(sup.id, `select public.registrar_convite($1,$2,$3,$4)`,
      [o, u.email, perfilOrg, JSON.stringify(vinc.map((v) => ({ obra_id: v.obra, area_id: v.area, perfil_id: v.perfil })))]);
    await asUser(u.id, `select public.aceitar_convites()`);
    return u;
  };
  const eng = await area(org, 'engenharia');
  const sso = await area(org, 'sso');
  const tec = await pessoa('Tec Eng', org, [{ obra, area: eng, perfil: await perfil(org, 'tecnico_campo') }]);
  const tecSso = await pessoa('Tec SSO', org, [{ obra, area: sso, perfil: await perfil(org, 'tecnico_campo') }]);
  const coord = await pessoa('Coord Eng', org, [{ obra, area: eng, perfil: await perfil(org, 'coordenador_area') }]);
  const gestor = await pessoa('Gestor', org, [{ obra, area: null, perfil: await perfil(org, 'gestor_obra') }]);
  const leitor = await pessoa('Leitor', org, [{ obra, area: null, perfil: await perfil(org, 'leitor') }]);
  const adminForm = await pessoa('Admin', org, [{ obra: null, area: null, perfil: await perfil(org, 'leitor') }], await perfil(org, 'admin_org'));
  const fora = await pessoa('Fora', org2, [{ obra: null, area: null, perfil: await perfil(org2, 'gestor_obra') }], await perfil(org2, 'admin_org'));

  return { s, sup, org, org2, obra, obra2, torre, torreOutra, eng, sso, tec, tecSso, coord, gestor, leitor, adminForm, fora,
    vEng: await versao(org, 'producao_diaria'), vSso: await versao(org, 'registro_sso') };
}

const salvar = (uid: string, a: { id?: string; obra?: string; data?: string; area?: string; versao?: string; dados: object; base?: number; op?: string }) =>
  asUser(uid, `select public.salvar_registro($1,$2,$3,$4,$5,$6,$7,$8) as r`, [
    a.id ?? randomUUID(), a.obra ?? C.obra, a.data ?? hoje(), a.area ?? C.eng, a.versao ?? C.vEng,
    JSON.stringify(a.dados), a.base ?? 0, a.op ?? randomUUID()]).then((x) => x[0].r);

const dadosOk = () => ({ atividade: 'Fundação', torre: C.torre, quantidade_executada: 12, unidade: 'm³', efetivo: 8, houve_paralisacao: false });
const areaDe = async (rdo: string, area: string) =>
  (await asAdmin(`select * from rdo_areas where rdo_id=$1 and area_id=$2`, [rdo, area]))[0];

beforeAll(async () => { C = await cenario(); });
afterAll(async () => { await pool.end(); });

let regId: string; let rdoId: string;

describe('formulários padrão', () => {
  it('organização nasce com 14 formulários publicados (6 das áreas, 2 informativos e 6 complementares da atividade), versão 1', async () => {
    const f = await asUser(C.tec.id, `select chave, (select numero from formulario_versoes v where v.id = versao_publicada_id) n from formularios where organizacao_id=$1 order by chave`, [C.org]);
    expect(f).toHaveLength(14);
    expect(f.map((x) => x.chave)).toEqual(expect.arrayContaining(['informativo_sso', 'informativo_frente']));
    expect(f.every((x) => x.n === 1)).toBe(true);
  });
});

describe('registro e sincronização', () => {
  it('rascunho parcial é aceito e abre o RDO do dia com as 6 áreas', async () => {
    regId = randomUUID();
    const r = await salvar(C.tec.id, { id: regId, dados: { atividade: 'Fundação' } });
    expect(r.situacao).toBe('ok');
    expect(r.revisao).toBe(1);
    rdoId = r.rdo_id;
    const [rdo] = await asAdmin(`select numero, status from rdos where id=$1`, [rdoId]);
    expect(rdo).toMatchObject({ numero: 1, status: 'em_preenchimento' });
    expect(Number((await asAdmin(`select count(*) from rdo_areas where rdo_id=$1`, [rdoId]))[0].count)).toBe(6);
    expect((await areaDe(rdoId, C.eng)).status).toBe('em_preenchimento');
    expect((await areaDe(rdoId, C.sso)).status).toBe('nao_iniciado');
  });

  it('reenvio da mesma operação (queda de rede) não duplica nem incrementa revisão', async () => {
    const op = randomUUID();
    const a = await salvar(C.tec.id, { id: regId, dados: dadosOk(), base: 1, op });
    const b = await salvar(C.tec.id, { id: regId, dados: dadosOk(), base: 1, op });
    expect(a).toEqual(b);
    expect(a.revisao).toBe(2);
    expect(Number((await asAdmin(`select count(*) from registros where id=$1`, [regId]))[0].count)).toBe(1);
  });

  it('edição sobre revisão antiga devolve conflito com a versão do servidor', async () => {
    const r = await salvar(C.tec.id, { id: regId, dados: { atividade: 'Topografia' }, base: 1 });
    expect(r.situacao).toBe('conflito');
    expect(r.revisao).toBe(2);
    expect(r.dados.atividade).toBe('Fundação');
  });

  it('técnico de Engenharia não grava na área de SSO', async () => {
    await expect(salvar(C.tec.id, { area: C.sso, versao: C.vSso, dados: {} })).rejects.toThrow(/Sem permissão/);
  });

  it('formulário de outra área é recusado', async () => {
    await expect(salvar(C.tecSso.id, { area: C.sso, versao: C.vEng, dados: {} })).rejects.toThrow(/não pertence a esta área/);
  });

  it('data futura é recusada', async () => {
    const amanha = new Date(Date.now() + 48 * 3600_000).toISOString().slice(0, 10);
    await expect(salvar(C.tec.id, { data: amanha, dados: {} })).rejects.toThrow(/futura/);
  });

  it('numeração do RDO é sequencial por obra', async () => {
    const r = await salvar(C.tec.id, { data: ontem(), dados: {} });
    const [x] = await asAdmin(`select numero from rdos where id=$1`, [r.rdo_id]);
    expect(x.numero).toBe(2);
  });
});

describe('validação no servidor ao enviar', () => {
  it('sem foto obrigatória o envio é recusado, com a lista de erros', async () => {
    const ra = await areaDe(rdoId, C.eng);
    await expect(asUser(C.tec.id, `select public.enviar_area($1)`, [ra.id])).rejects.toThrow(/Fotografias: anexe ao menos 1/);
  });

  it('campo condicional obrigatório e torre de outra obra são apontados', async () => {
    const id = randomUUID();
    await salvar(C.tec.id, { id, dados: { ...dadosOk(), houve_paralisacao: true, torre: C.torreOutra } });
    const ra = await areaDe(rdoId, C.eng);
    const erro = await asUser(C.tec.id, `select public.enviar_area($1)`, [ra.id]).catch((e) => String(e.message));
    expect(erro).toMatch(/Motivo da paralisação: obrigatório/);
    expect(erro).toMatch(/torre não pertence a esta obra/);
    await asUser(C.tec.id, `select public.excluir_registro($1)`, [id]);
  });

  it('campo desconhecido é recusado', async () => {
    const id = randomUUID();
    await salvar(C.tec.id, { id, dados: { ...dadosOk(), campo_inventado: 'x' } });
    const ra = await areaDe(rdoId, C.eng);
    await expect(asUser(C.tec.id, `select public.enviar_area($1)`, [ra.id])).rejects.toThrow(/Campo desconhecido: campo_inventado/);
    await asUser(C.tec.id, `select public.excluir_registro($1)`, [id]);
  });

  it('anexo exige arquivo no Storage e caminho coerente com o registro', async () => {
    const anexo = randomUUID();
    const path = `org/${C.org}/obra/${C.obra}/registro/${regId}/${anexo}.jpg`;
    await expect(asUser(C.tec.id, `select public.registrar_anexo($1,$2,'fotos',$3,'image/jpeg',1000)`, [anexo, regId, path]))
      .rejects.toThrow(/ainda não foi enviado/);
    await asUser(C.tec.id, `insert into storage.objects (bucket_id, name) values ('evidencias', $1)`, [path]);
    await expect(asUser(C.tec.id, `select public.registrar_anexo($1,$2,'fotos',$3,'image/jpeg',1000)`,
      [anexo, regId, `org/${C.org}/obra/${C.obra}/registro/${randomUUID()}/${anexo}.jpg`])).rejects.toThrow(/não confere/);
    await asUser(C.tec.id, `select public.registrar_anexo($1,$2,'fotos',$3,'image/jpeg',1000)`, [anexo, regId, path]);
    await asUser(C.tec.id, `select public.registrar_anexo($1,$2,'fotos',$3,'image/jpeg',1000)`, [anexo, regId, path]); // idempotente
    expect(Number((await asAdmin(`select count(*) from anexos where registro_id=$1`, [regId]))[0].count)).toBe(1);
  });

  it('com dados completos o envio passa; novo lançamento antes da aprovação devolve a área para preenchimento', async () => {
    const ra = await areaDe(rdoId, C.eng);
    await asUser(C.tec.id, `select public.enviar_area($1)`, [ra.id]);
    expect((await areaDe(rdoId, C.eng)).status).toBe('pendente_validacao');
    // v1.2: outro fiscal da mesma área ainda pode lançar; a área volta e é enviada de novo
    const r = await salvar(C.tec.id, { id: regId, dados: dadosOk(), base: 2 });
    expect(r.situacao).toBe('ok');
    expect((await areaDe(rdoId, C.eng)).status).toBe('em_preenchimento');
    const [t] = await asAdmin(`select justificativa from transicoes where entidade_id=$1 order by em desc limit 1`, [ra.id]);
    expect(t.justificativa).toMatch(/Novo lançamento após o envio/);
    await asUser(C.tec.id, `select public.enviar_area($1)`, [ra.id]);
    expect((await areaDe(rdoId, C.eng)).status).toBe('pendente_validacao');
  });
});

describe('aprovação e devolução', () => {
  it('técnico não aprova; coordenador de outra área também não', async () => {
    const ra = await areaDe(rdoId, C.eng);
    await expect(asUser(C.tec.id, `select public.aprovar_area($1)`, [ra.id])).rejects.toThrow(/Sem permissão/);
    const raSso = await areaDe(rdoId, C.sso);
    await asUser(C.tecSso.id, `select public.declarar_sem_ocorrencia($1, 'Sem atividade de SSO hoje')`, [raSso.id]);
    await expect(asUser(C.coord.id, `select public.aprovar_area($1)`, [raSso.id])).rejects.toThrow(/Sem permissão/);
  });

  it('devolução exige motivo e reabre a área para o técnico', async () => {
    const ra = await areaDe(rdoId, C.eng);
    await expect(asUser(C.coord.id, `select public.devolver_area($1, '')`, [ra.id])).rejects.toThrow(/motivo/);
    await asUser(C.coord.id, `select public.devolver_area($1, 'Informar horas trabalhadas')`, [ra.id]);
    expect((await areaDe(rdoId, C.eng)).status).toBe('devolvido');
    const r = await salvar(C.tec.id, { id: regId, dados: { ...dadosOk(), horas_trabalhadas: 9 }, base: 3 });
    expect(r.revisao).toBe(4);
    expect((await areaDe(rdoId, C.eng)).status).toBe('em_preenchimento');
    await asUser(C.tec.id, `select public.enviar_area($1)`, [ra.id]);
    await asUser(C.coord.id, `select public.aprovar_area($1)`, [ra.id]);
    expect((await areaDe(rdoId, C.eng)).status).toBe('aprovado');
    // v1.5: aprovada ainda aceita lançamento (outra torre/frente) e volta para preenchimento; depois é aprovada de novo
    const extra = await salvar(C.tec.id, { dados: dadosOk() });
    expect(extra.situacao).toBe('ok');
    expect((await areaDe(rdoId, C.eng)).status).toBe('em_preenchimento');
    await asAdmin(`update registros set excluido_em = now() where id = $1`, [extra.id]);
    await asUser(C.tec.id, `select public.enviar_area($1)`, [ra.id]);
    await asUser(C.coord.id, `select public.aprovar_area($1)`, [ra.id]);
    expect((await areaDe(rdoId, C.eng)).status).toBe('aprovado');
  });

  it('"sem ocorrência" só com área vazia e também passa por validação', async () => {
    const raSso = await areaDe(rdoId, C.sso);
    expect(raSso).toMatchObject({ status: 'pendente_validacao', sem_ocorrencia: true });
    await asUser(C.gestor.id, `select public.aprovar_area($1)`, [raSso.id]);
    const ra = await areaDe(rdoId, C.eng);
    await expect(asUser(C.tec.id, `select public.declarar_sem_ocorrencia($1)`, [ra.id])).rejects.toThrow();
  });

  it('histórico de transições registra autor e motivo', async () => {
    const ra = await areaDe(rdoId, C.eng);
    const t = await asUser(C.gestor.id, `select de, para, justificativa from transicoes where entidade_id=$1 order by id`, [ra.id]);
    expect(t.map((x) => x.para)).toEqual(['em_preenchimento', 'pendente_validacao', 'em_preenchimento', 'pendente_validacao', 'devolvido', 'em_preenchimento', 'pendente_validacao', 'aprovado',
      'em_preenchimento', 'pendente_validacao', 'aprovado']);
    expect(t.find((x) => x.para === 'devolvido')?.justificativa).toBe('Informar horas trabalhadas');
  });
});

describe('RDO Geral: consolidação, fechamento e versões', () => {
  it('consolidação com áreas pendentes exige justificativa e lista só as áreas com atividade', async () => {
    // Meio Ambiente começou a lançar e não enviou; Infraestrutura, Qualidade e Logística não tiveram atividade
    const [{ id: ma }] = await asAdmin(`select id from areas where organizacao_id=$1 and chave='meio_ambiente'`, [C.org]);
    const [{ id: vMa }] = await asAdmin(`select versao_publicada_id as id from formularios where area_id=$1 limit 1`, [ma]);
    await salvar(C.sup.id, { area: ma, versao: vMa, dados: { descricao: 'Rascunho' } });
    const erro = asUser(C.gestor.id, `select public.consolidar_rdo($1)`, [rdoId]);
    await expect(erro).rejects.toThrow(/Áreas pendentes \(meio_ambiente\): informe a justificativa/);
  });

  it('técnico não consolida', async () => {
    await expect(asUser(C.tec.id, `select public.consolidar_rdo($1, 'x')`, [rdoId])).rejects.toThrow(/Sem permissão/);
  });

  it('consolidação parcial gera versão 1 imutável com o retrato do dia', async () => {
    const [{ consolidar_rdo: v }] = await asUser(C.gestor.id, `select public.consolidar_rdo($1, 'Chuva forte: demais frentes paradas')`, [rdoId]);
    expect(v).toBe(1);
    const [rdo] = await asAdmin(`select status, parcial from rdos where id=$1`, [rdoId]);
    expect(rdo).toMatchObject({ status: 'consolidado', parcial: true });
    const [ver] = await asAdmin(`select snapshot from rdo_versoes where rdo_id=$1 and numero=1`, [rdoId]);
    const eng = ver.snapshot.areas.find((a: any) => a.area.chave === 'engenharia');
    expect(eng.registros[0].dados.quantidade_executada).toBe(12);
    expect(eng.registros[0].anexos).toHaveLength(1);
    expect(ver.snapshot.areas.find((a: any) => a.area.chave === 'logistica').rdo_area.status).toBe('nao_iniciado');
    await expect(asAdmin(`update rdo_versoes set motivo='x' where rdo_id=$1`, [rdoId])).rejects.toThrow(/imutável/);
  });

  it('RDO consolidado não aceita edição nem devolução silenciosa', async () => {
    await expect(salvar(C.tecSso.id, { area: C.sso, versao: C.vSso, dados: {} })).rejects.toThrow(/não aceita alterações/);
    const ra = await areaDe(rdoId, C.eng);
    await expect(asUser(C.coord.id, `select public.devolver_area($1, 'x')`, [ra.id])).rejects.toThrow(/reabra antes/);
  });

  it('fechamento exige permissão; reabertura exige motivo e gera nova versão ao reconsolidar', async () => {
    await expect(asUser(C.coord.id, `select public.fechar_rdo($1)`, [rdoId])).rejects.toThrow(/Sem permissão/);
    await asUser(C.gestor.id, `select public.fechar_rdo($1)`, [rdoId]);
    await expect(asUser(C.gestor.id, `select public.reabrir_rdo($1, '')`, [rdoId])).rejects.toThrow(/motivo/);
    await asUser(C.gestor.id, `select public.reabrir_rdo($1, 'Incluir registro de Logística')`, [rdoId]);
    const [{ consolidar_rdo: v }] = await asUser(C.gestor.id, `select public.consolidar_rdo($1, 'Ainda parcial')`, [rdoId]);
    expect(v).toBe(2);
    expect(Number((await asAdmin(`select count(*) from rdo_versoes where rdo_id=$1`, [rdoId]))[0].count)).toBe(2);
  });
});

describe('leitura e isolamento', () => {
  it('leitor vê registros e não grava', async () => {
    expect((await asUser(C.leitor.id, `select id from registros where id=$1`, [regId]))).toHaveLength(1);
    await expect(salvar(C.leitor.id, { dados: {} })).rejects.toThrow(/Sem permissão/);
  });

  it('técnico de SSO não lê registros de Engenharia', async () => {
    expect(await asUser(C.tecSso.id, `select id from registros where id=$1`, [regId])).toHaveLength(0);
  });

  it('outra organização não vê RDO, registros, anexos nem versões', async () => {
    for (const t of ['rdos', 'rdo_areas', 'registros', 'anexos', 'rdo_versoes', 'transicoes']) {
      expect(await asUser(C.fora.id, `select 1 from ${t}`)).toHaveLength(0);
    }
  });

  it('ninguém escreve direto nas tabelas operacionais', async () => {
    await expect(asUser(C.gestor.id, `update rdos set status='fechado' where id=$1`, [rdoId])).rejects.toThrow(/permission denied/);
    await expect(asUser(C.tec.id, `insert into registros (id, organizacao_id, obra_id, rdo_id, rdo_area_id, area_id, formulario_versao_id) values ($1,$2,$3,$4,$4,$5,$6)`,
      [randomUUID(), C.org, C.obra, rdoId, C.eng, C.vEng])).rejects.toThrow(/permission denied/);
  });
});

describe('construtor de formulários', () => {
  it('nova versão publicada não altera registros antigos', async () => {
    const [f] = await asUser(C.adminForm.id, `select id, rascunho from formularios where organizacao_id=$1 and chave='producao_diaria'`, [C.org]);
    const novo = structuredClone(f.rascunho);
    novo.secoes[0].campos.push({ chave: 'clima', tipo: 'selecao', rotulo: { 'pt-BR': 'Clima' }, opcoes: ['Sol', 'Chuva'] });
    await asUser(C.adminForm.id, `update formularios set rascunho=$2 where id=$1`, [f.id, JSON.stringify(novo)]);
    const [{ publicar_formulario: v2 }] = await asUser(C.adminForm.id, `select public.publicar_formulario($1, 'Inclui clima')`, [f.id]);
    expect(v2).not.toBe(C.vEng);
    const [reg] = await asAdmin(`select formulario_versao_id from registros where id=$1`, [regId]);
    expect(reg.formulario_versao_id).toBe(C.vEng);
    await expect(asUser(C.adminForm.id, `select public.publicar_formulario($1)`, [f.id])).rejects.toThrow(/Nada mudou/);
  });

  it('chave publicada não pode mudar de tipo; erros de esquema são explicados', async () => {
    const [f] = await asUser(C.adminForm.id, `select id, rascunho from formularios where organizacao_id=$1 and chave='producao_diaria'`, [C.org]);
    const ruim = structuredClone(f.rascunho);
    ruim.secoes[0].campos[0].tipo = 'texto';
    ruim.secoes[0].campos.push({ chave: 'x', tipo: 'texto', rotulo: { 'pt-BR': 'X' }, visivel_se: { campo: 'inexistente', igual: true } });
    await asUser(C.adminForm.id, `update formularios set rascunho=$2 where id=$1`, [f.id, JSON.stringify(ruim)]);
    const erro = await asUser(C.adminForm.id, `select public.publicar_formulario($1)`, [f.id]).catch((e) => String(e.message));
    expect(erro).toMatch(/atividade já foi publicado como "selecao"/);
    expect(erro).toMatch(/depende de "inexistente"/);
  });

  it('técnico não publica nem altera formulário; versão publicada é imutável', async () => {
    const [f] = await asAdmin(`select id from formularios where organizacao_id=$1 and chave='registro_sso'`, [C.org]);
    await expect(asUser(C.tec.id, `select public.publicar_formulario($1)`, [f.id])).rejects.toThrow(/Sem permissão/);
    expect(await asUser(C.tec.id, `update formularios set ativo=false where id=$1 returning id`, [f.id])).toHaveLength(0);
    await expect(asAdmin(`update formulario_versoes set esquema='{}' where id=$1`, [C.vSso])).rejects.toThrow(/imutável/);
  });
});

describe('Central de Usuários', () => {
  it('administrador troca vínculos preservando o histórico', async () => {
    const [m] = await asAdmin(`select id from membros_organizacao where usuario_id=$1`, [C.tec.id]);
    const p = (await asAdmin(`select id from perfis_acesso where organizacao_id=$1 and chave='coordenador_area'`, [C.org]))[0].id;
    await asUser(C.adminForm.id, `select public.salvar_vinculos($1,$2)`, [m.id, JSON.stringify([{ obra_id: C.obra, area_id: C.eng, perfil_id: p }])]);
    const v = await asAdmin(`select perfil_id, excluido_em from vinculos_obra where membro_id=$1 order by criado_em`, [m.id]);
    expect(v).toHaveLength(2);
    expect(v[0].excluido_em).not.toBeNull();
    expect(v[1]).toMatchObject({ perfil_id: p, excluido_em: null });
    await expect(asUser(C.adminForm.id, `select public.salvar_vinculos($1,'[]')`, [m.id])).rejects.toThrow(/ao menos um vínculo/);
  });
});

describe('participantes do RDO', () => {
  it('devolve só nomes de quem participou, e só para quem vê a obra', async () => {
    const nomes = (await asUser(C.leitor.id, `select nome from public.participantes_rdo($1) order by nome`, [rdoId])).map((x) => x.nome);
    expect(nomes).toEqual(expect.arrayContaining(['Coord Eng', 'Gestor', 'Tec Eng', 'Tec SSO']));
    expect(nomes).not.toContain('Leitor');
    expect(await asUser(C.fora.id, `select * from public.participantes_rdo($1)`, [rdoId])).toHaveLength(0);
  });
});
