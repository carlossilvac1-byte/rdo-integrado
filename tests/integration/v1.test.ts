/**
 * v1.0: fluxos de aprovação configuráveis, produção (atividades, metas,
 * lançamentos, indicadores), Ocorrências/Pendências e modelos de relatório.
 * Personas: admin da organização, gestor, coordenador, técnicos de duas
 * áreas, leitor e usuário de outra organização.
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
  const [{ criar_organizacao: org }] = await asUser(sup.id, `select public.criar_organizacao($1, 'Org V1')`, [`v1-${s}`]);
  const [{ criar_organizacao: org2 }] = await asUser(sup.id, `select public.criar_organizacao($1, 'Outra V1')`, [`v1o-${s}`]);
  const id = async (sql: string, p: unknown[]) => (await asAdmin(sql, p))[0].id as string;
  const perfil = (o: string, chave: string) => id(`select id from perfis_acesso where organizacao_id=$1 and chave=$2`, [o, chave]);
  const area = (o: string, chave: string) => id(`select id from areas where organizacao_id=$1 and chave=$2`, [o, chave]);
  const ativ = (o: string, chave: string) => id(`select id from atividades where organizacao_id=$1 and chave=$2`, [o, chave]);

  const [{ id: proj }] = await asUser(sup.id, `insert into projetos (organizacao_id, codigo, nome) values ($1,'LT','LT') returning id`, [org]);
  const [{ id: obra }] = await asUser(sup.id, `insert into obras (projeto_id, codigo, nome) values ($1,'TN13','Lote 13') returning id`, [proj]);
  const [{ id: obra2 }] = await asUser(sup.id, `insert into obras (projeto_id, codigo, nome) values ($1,'TN07','Lote 07') returning id`, [proj]);
  const torres: string[] = [];
  for (const n of ['T-001', 'T-002', 'T-003', 'T-004']) {
    torres.push((await asUser(sup.id, `insert into estruturas (obra_id, numero) values ($1,$2) returning id`, [obra, n]))[0].id);
  }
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
  const admin = await pessoa('Admin', org, [{ obra: null, area: null, perfil: await perfil(org, 'leitor') }], await perfil(org, 'admin_org'));
  const fora = await pessoa('Fora', org2, [{ obra: null, area: null, perfil: await perfil(org2, 'gestor_obra') }], await perfil(org2, 'admin_org'));

  return { s, sup, org, org2, obra, obra2, torres, torreOutra, eng, sso, tec, tecSso, coord, gestor, leitor, admin, fora,
    escavacao: await ativ(org, 'escavacao_fundacao'), cabos: await ativ(org, 'lancamento_cabos') };
}

const areaDe = async (obra: string, data: string, area: string) =>
  (await asAdmin(`select ra.* from rdo_areas ra join rdos r on r.id = ra.rdo_id where r.obra_id=$1 and r.data=$2 and ra.area_id=$3`, [obra, data, area]))[0];

const producao = (uid: string, a: { id?: string; obra?: string; data?: string; atividade: string; torre?: string | null; qtd?: number | null; op?: string }) =>
  asUser(uid, `select public.salvar_producao($1,$2,$3,$4,$5,$6,null,$7) as r`, [
    a.id ?? randomUUID(), a.obra ?? C.obra, a.data ?? hoje(), a.atividade, a.torre ?? null, a.qtd ?? null, a.op ?? randomUUID()]).then((x) => x[0].r);

const ocorrencia = (uid: string, a: { id: string; area?: string; dados: object; base: number; anexos?: object[]; op?: string }) =>
  asUser(uid, `select public.salvar_ocorrencia($1,$2,$3,$4,$5,$6,$7) as r`, [
    a.id, C.obra, a.area ?? C.eng, JSON.stringify(a.dados), a.base, a.op ?? randomUUID(), JSON.stringify(a.anexos ?? [])]).then((x) => x[0].r);

beforeAll(async () => { C = await cenario(); });
afterAll(async () => { await pool.end(); });

// ===================================================================== FLUXOS
describe('fluxos de aprovação configuráveis', () => {
  it('somente o administrador configura; outra organização não lê', async () => {
    await expect(asUser(C.coord.id, `insert into fluxos_area (organizacao_id, area_id, modo) values ($1,$2,'automatico')`, [C.org, C.sso]))
      .rejects.toThrow(/row-level security/);
    await asUser(C.admin.id, `insert into fluxos_area (organizacao_id, area_id, modo, exige_observacao_sem_ocorrencia) values ($1,$2,'automatico', true)`, [C.org, C.sso]);
    expect(await asUser(C.tec.id, `select modo from fluxos_area where area_id=$1`, [C.sso])).toEqual([{ modo: 'automatico' }]);
    expect(await asUser(C.fora.id, `select * from fluxos_area where organizacao_id=$1`, [C.org])).toHaveLength(0);
  });

  it('modo automático: declarar "sem ocorrência" já aprova; observação obrigatória é cobrada', async () => {
    await asUser(C.tecSso.id, `select public.abrir_rdo($1,$2)`, [C.obra, hoje()]);
    const ra = await areaDe(C.obra, hoje(), C.sso);
    await expect(asUser(C.tecSso.id, `select public.declarar_sem_ocorrencia($1, null)`, [ra.id])).rejects.toThrow(/exige observação/);
    await asUser(C.tecSso.id, `select public.declarar_sem_ocorrencia($1, 'Sem frentes ativas')`, [ra.id]);
    const depois = await areaDe(C.obra, hoje(), C.sso);
    expect(depois.status).toBe('aprovado');
    const tr = await asAdmin(`select para, justificativa from transicoes where entidade_id=$1 order by id`, [ra.id]);
    expect(tr.map((x) => x.para)).toEqual(['pendente_validacao', 'aprovado']);
    expect(tr[1].justificativa).toMatch(/automática/);
  });

  it('modo duplo na obra: revisão antes da aprovação e quem revisou não aprova', async () => {
    await asUser(C.admin.id, `insert into fluxos_area (organizacao_id, area_id, obra_id, modo) values ($1,$2,$3,'dupla')`, [C.org, C.eng, C.obra]);
    await producao(C.tec.id, { data: dia(1), atividade: C.cabos, qtd: 1.2 });
    const ra = await areaDe(C.obra, dia(1), C.eng);
    await asUser(C.tec.id, `select public.enviar_area($1)`, [ra.id]);
    await expect(asUser(C.coord.id, `select public.aprovar_area($1)`, [ra.id])).rejects.toThrow(/revisada antes/);
    await expect(asUser(C.tec.id, `select public.revisar_area($1)`, [ra.id])).rejects.toThrow(/Sem permissão/);
    await asUser(C.coord.id, `select public.revisar_area($1)`, [ra.id]);
    expect((await areaDe(C.obra, dia(1), C.eng)).status).toBe('revisado');
    await expect(asUser(C.coord.id, `select public.aprovar_area($1)`, [ra.id])).rejects.toThrow(/Quem revisou/);
    await asUser(C.gestor.id, `select public.aprovar_area($1)`, [ra.id]);
    const fim = await areaDe(C.obra, dia(1), C.eng);
    expect(fim.status).toBe('aprovado');
    expect(fim.revisado_por).toBe(C.coord.id);
  });

  it('a regra da obra vence a da organização; outra obra segue o padrão', async () => {
    expect((await asAdmin(`select privado.modo_fluxo($1,$2) m`, [C.obra, C.eng]))[0].m).toBe('dupla');
    expect((await asAdmin(`select privado.modo_fluxo($1,$2) m`, [C.obra2, C.eng]))[0].m).toBe('aprovacao');
    await expect(asUser(C.admin.id, `insert into fluxos_area (organizacao_id, area_id, obra_id, modo) values ($1,$2,$3,'aprovacao')`, [C.org, C.eng, C.obra]))
      .rejects.toThrow(/duplicate key/);
  });
});

// ===================================================================== PRODUÇÃO
describe('produção diária', () => {
  let lanc: string;
  it('organização nasce com o catálogo de atividades; só admin altera', async () => {
    const a = await asUser(C.tec.id, `select chave, por_estrutura from atividades where organizacao_id=$1 order by ordem`, [C.org]);
    expect(a.length).toBe(8);
    expect(a.find((x) => x.chave === 'montagem_estrutura')?.por_estrutura).toBe(true);
    await expect(asUser(C.tec.id, `update atividades set unidade='x' where id=$1 returning id`, [C.cabos])).resolves.toHaveLength(0);
    await asUser(C.admin.id, `insert into metas_producao (organizacao_id, obra_id, atividade_id, quantidade_prevista, inicio, termino) values ($1,$2,$3,100,$4,$5)`,
      [C.org, C.obra, C.cabos, dia(9), dia(-10)]);
  });

  it('lança atividade por torre; a mesma torre não pode ser lançada duas vezes', async () => {
    lanc = randomUUID();
    const op = randomUUID();
    const r = await producao(C.tec.id, { id: lanc, atividade: C.escavacao, torre: C.torres[0], op });
    expect(r.situacao).toBe('ok');
    expect(await producao(C.tec.id, { id: lanc, atividade: C.escavacao, torre: C.torres[0], op })).toEqual(r); // idempotente
    const [p] = await asAdmin(`select quantidade from producao where id=$1`, [lanc]);
    expect(Number(p.quantidade)).toBe(1);
    expect((await areaDe(C.obra, hoje(), C.eng)).status).toBe('em_preenchimento');
    await expect(producao(C.tec.id, { atividade: C.escavacao, torre: C.torres[0] })).rejects.toThrow(/T-001 já tem esta atividade/);
    await expect(producao(C.tec.id, { atividade: C.escavacao })).rejects.toThrow(/Informe a torre/);
    await expect(producao(C.tec.id, { atividade: C.escavacao, torre: C.torreOutra })).rejects.toThrow(/não pertence/);
  });

  it('quantidade inválida, área sem permissão e outra organização são recusadas', async () => {
    await expect(producao(C.tec.id, { atividade: C.cabos, qtd: 0 })).rejects.toThrow(/maior que zero/);
    await expect(producao(C.tecSso.id, { atividade: C.cabos, qtd: 1 })).rejects.toThrow(/Sem permissão/);
    await expect(producao(C.fora.id, { atividade: C.cabos, qtd: 1 })).rejects.toThrow(/Sem permissão/);
    await producao(C.tec.id, { atividade: C.cabos, qtd: 2.5 });
  });

  it('leitura: quem vê registros da área vê a produção; outra organização não', async () => {
    expect((await asUser(C.leitor.id, `select id from producao where obra_id=$1`, [C.obra])).length).toBeGreaterThanOrEqual(3);
    expect(await asUser(C.fora.id, `select id from producao where obra_id=$1`, [C.obra])).toHaveLength(0);
    expect(await asUser(C.tecSso.id, `select id from producao where obra_id=$1`, [C.obra])).toHaveLength(0);
  });

  it('excluir libera a torre; área aprovada não aceita lançamento (enviada ainda aceita e volta)', async () => {
    await asUser(C.tec.id, `select public.excluir_producao($1)`, [lanc]);
    const novo = randomUUID();
    await producao(C.tec.id, { id: novo, atividade: C.escavacao, torre: C.torres[0] });
    const ra = await areaDe(C.obra, hoje(), C.eng);
    await asUser(C.tec.id, `select public.enviar_area($1)`, [ra.id]);
    // v1.2: outro fiscal ainda lança; a área volta para preenchimento
    const extra = randomUUID();
    await producao(C.tec.id, { id: extra, atividade: C.escavacao, torre: C.torres[1] });
    expect((await areaDe(C.obra, hoje(), C.eng)).status).toBe('em_preenchimento');
    await asUser(C.tec.id, `select public.excluir_producao($1)`, [extra]);
    await asUser(C.tec.id, `select public.enviar_area($1)`, [ra.id]);
    await asUser(C.coord.id, `select public.devolver_area($1, 'Conferir')`, [ra.id]);
    await asUser(C.tec.id, `select public.enviar_area($1)`, [ra.id]);
    expect((await areaDe(C.obra, hoje(), C.eng)).status).toBe('pendente_validacao');
  });

  it('indicadores: previsto (meta ou nº de torres), previsto até a data, realizado e aprovado', async () => {
    const [{ r }] = await asUser(C.leitor.id, `select public.indicadores_producao($1,$2,$3) r`, [C.obra, dia(6), hoje()]);
    expect(r.torres).toBe(4);
    const esc = r.atividades.find((a: any) => a.chave === 'escavacao_fundacao');
    expect(esc).toMatchObject({ previsto: 4, realizado_total: 1, aprovado_total: 0 });
    const cab = r.atividades.find((a: any) => a.chave === 'lancamento_cabos');
    expect(Number(cab.previsto)).toBe(100);
    expect(Number(cab.realizado_total)).toBeCloseTo(3.7);       // 1,2 ontem (aprovado) + 2,5 hoje
    expect(Number(cab.aprovado_total)).toBeCloseTo(1.2);
    expect(Number(cab.previsto_ate_data)).toBeCloseTo(50, 0);   // 10 de 20 dias
    expect(r.serie.filter((x: any) => x.atividade_id === C.cabos)).toHaveLength(2);
    await expect(asUser(C.fora.id, `select public.indicadores_producao($1,$2,$3)`, [C.obra, dia(6), hoje()])).rejects.toThrow(/Sem permissão/);
    await expect(asUser(C.leitor.id, `select public.indicadores_producao($1,$2,$3)`, [C.obra, hoje(), dia(3)])).rejects.toThrow(/Período inválido/);
  });
});

// ===================================================================== OCORRÊNCIAS
describe('ocorrências e pendências', () => {
  const oc = randomUUID();
  const base = { tipo: 'pendencia', categoria: 'material', gravidade: 'alta', titulo: 'Falta de stub na T-002', data_ocorrencia: hoje() };

  it('técnico registra; não designa outra pessoa; evento "criada" fica no histórico', async () => {
    await expect(ocorrencia(C.tec.id, { id: randomUUID(), dados: { ...base, responsavel_id: C.tecSso.id }, base: 0 })).rejects.toThrow(/designam/);
    const r = await ocorrencia(C.tec.id, { id: oc, dados: { ...base, estrutura_id: C.torres[1] }, base: 0 });
    expect(r).toMatchObject({ situacao: 'ok', revisao: 1 });
    const ev = await asUser(C.tec.id, `select tipo from ocorrencia_eventos where ocorrencia_id=$1`, [oc]);
    expect(ev.map((e) => e.tipo)).toEqual(['criada']);
    await expect(ocorrencia(C.tecSso.id, { id: randomUUID(), dados: base, base: 0 })).rejects.toThrow(/Sem permissão para registrar/);
  });

  it('coordenador designa responsável e prazo; responsável de outra área passa a ver', async () => {
    expect(await asUser(C.tecSso.id, `select id from ocorrencias where id=$1`, [oc])).toHaveLength(0);
    await expect(ocorrencia(C.tec.id, { id: oc, dados: { prazo: dia(-5) }, base: 1 })).rejects.toThrow(/responsável e prazo/);
    const r = await ocorrencia(C.coord.id, { id: oc, dados: { responsavel_id: C.tecSso.id, prazo: dia(-5) }, base: 1 });
    expect(r.revisao).toBe(2);
    expect(await asUser(C.tecSso.id, `select id from ocorrencias where id=$1`, [oc])).toHaveLength(1);
    expect(await asUser(C.fora.id, `select id from ocorrencias where id=$1`, [oc])).toHaveLength(0);
  });

  it('revisão desatualizada devolve conflito sem gravar', async () => {
    const r = await ocorrencia(C.tec.id, { id: oc, dados: { titulo: 'Outro título' }, base: 1 });
    expect(r.situacao).toBe('conflito');
    expect(r.revisao).toBe(2);
  });

  it('responsável põe em andamento; conclusão exige retorno, data real e foto', async () => {
    await ocorrencia(C.tecSso.id, { id: oc, dados: { status: 'em_andamento' }, base: 2 });
    await expect(ocorrencia(C.tecSso.id, { id: oc, dados: { status: 'concluida', concluida_em: hoje() }, base: 3 })).rejects.toThrow(/retorno/);
    await expect(ocorrencia(C.tecSso.id, { id: oc, dados: { status: 'concluida', retorno: 'Stub entregue', concluida_em: dia(-1) }, base: 3 })).rejects.toThrow(/data real/);
    await expect(ocorrencia(C.tecSso.id, { id: oc, dados: { status: 'concluida', retorno: 'Stub entregue', concluida_em: hoje() }, base: 3 })).rejects.toThrow(/foto da conclusão/);
    const anexo = randomUUID();
    const path = `org/${C.org}/obra/${C.obra}/ocorrencia/${oc}/${anexo}.jpg`;
    const foto = { id: anexo, path, mime: 'image/jpeg', bytes: 2048, fase: 'conclusao' };
    await expect(ocorrencia(C.tecSso.id, { id: oc, dados: { status: 'concluida', retorno: 'Stub entregue', concluida_em: hoje() }, base: 3, anexos: [foto] }))
      .rejects.toThrow(/ainda não foi enviado/);
    await asAdmin(`insert into storage.objects (bucket_id, name) values ('evidencias', $1)`, [path]);
    await expect(ocorrencia(C.tecSso.id, { id: oc, dados: {}, base: 3, anexos: [{ ...foto, path: path.replace(oc, randomUUID()) }] }))
      .rejects.toThrow(/não confere/);
    const r = await ocorrencia(C.tecSso.id, { id: oc, dados: { status: 'concluida', retorno: 'Stub entregue', concluida_em: hoje() }, base: 3, anexos: [foto] });
    expect(r.situacao).toBe('ok');
    const [o] = await asAdmin(`select status, concluida_em is not null c from ocorrencias where id=$1`, [oc]);
    expect(o).toEqual({ status: 'concluida', c: true });
    expect(await asUser(C.tecSso.id, `select fase from ocorrencia_anexos where ocorrencia_id=$1`, [oc])).toEqual([{ fase: 'conclusao' }]);
  });

  it('encerrada não muda sem reabrir; só coordenador reabre; cancelamento exige aprovador e motivo', async () => {
    await expect(ocorrencia(C.coord.id, { id: oc, dados: { gravidade: 'baixa' }, base: 4 })).rejects.toThrow(/reabra antes/);
    await expect(ocorrencia(C.tecSso.id, { id: oc, dados: { status: 'aberta' }, base: 4 })).rejects.toThrow(/reabrem/);
    await ocorrencia(C.coord.id, { id: oc, dados: { status: 'aberta' }, base: 4 });
    await expect(ocorrencia(C.tec.id, { id: oc, dados: { status: 'cancelada', motivo_cancelamento: 'x' }, base: 5 })).rejects.toThrow(/aprovadores/);
    await expect(ocorrencia(C.gestor.id, { id: oc, dados: { status: 'cancelada' }, base: 5 })).rejects.toThrow(/motivo/);
    await ocorrencia(C.gestor.id, { id: oc, dados: { status: 'cancelada', motivo_cancelamento: 'Duplicada' }, base: 5 });
    const ev = await asAdmin(`select tipo, de, para from ocorrencia_eventos where ocorrencia_id=$1 and tipo='status' order by id`, [oc]);
    expect(ev.map((e) => `${e.de}>${e.para}`)).toEqual(['aberta>em_andamento', 'em_andamento>concluida', 'concluida>aberta', 'aberta>cancelada']);
    await expect(asAdmin(`delete from ocorrencia_eventos where ocorrencia_id=$1`, [oc])).rejects.toThrow();
  });

  it('comentário é idempotente e só para quem vê; pessoas da obra listam só id e nome', async () => {
    const op = randomUUID();
    await asUser(C.coord.id, `select public.comentar_ocorrencia($1,'Conferido em campo',$2)`, [oc, op]);
    await asUser(C.coord.id, `select public.comentar_ocorrencia($1,'Conferido em campo',$2)`, [oc, op]);
    expect(await asAdmin(`select count(*)::int n from ocorrencia_eventos where ocorrencia_id=$1 and tipo='comentario'`, [oc])).toEqual([{ n: 1 }]);
    await expect(asUser(C.fora.id, `select public.comentar_ocorrencia($1,'x',$2)`, [oc, randomUUID()])).rejects.toThrow(/não encontrada/);
    const p = await asUser(C.tec.id, `select * from public.pessoas_da_obra($1)`, [C.obra]);
    expect(p.map((x) => x.id)).toEqual(expect.arrayContaining([C.tec.id, C.tecSso.id, C.gestor.id]));
    expect(Object.keys(p[0])).toEqual(['id', 'nome']);
    expect(await asUser(C.fora.id, `select * from public.pessoas_da_obra($1)`, [C.obra])).toHaveLength(0);
  });

  it('data futura e responsável sem acesso à obra são recusados', async () => {
    await expect(ocorrencia(C.tec.id, { id: randomUUID(), dados: { ...base, data_ocorrencia: dia(-1) }, base: 0 })).rejects.toThrow(/futura/);
    await expect(ocorrencia(C.coord.id, { id: randomUUID(), dados: { ...base, responsavel_id: C.fora.id }, base: 0 })).rejects.toThrow(/sem acesso/);
  });
});

// ===================================================================== MODELOS
describe('modelos de relatório', () => {
  const cfg = { titulo: 'Relatório Diário de Obra', areas: ['engenharia', 'sso'], secoes: { fotos: true, producao: true, historico: false }, fotos_por_linha: 3, assinaturas: ['Fiscal EDP', 'Construtora'] };
  it('admin cria o padrão; configuração inválida é recusada; só um padrão por escopo', async () => {
    await asUser(C.admin.id, `insert into modelos_relatorio (organizacao_id, nome, padrao, config) values ($1,'Padrão',true,$2)`, [C.org, JSON.stringify(cfg)]);
    await expect(asUser(C.admin.id, `insert into modelos_relatorio (organizacao_id, nome, padrao, config) values ($1,'Outro',true,'{}')`, [C.org]))
      .rejects.toThrow(/duplicate key/);
    await expect(asUser(C.admin.id, `insert into modelos_relatorio (organizacao_id, nome, config) values ($1,'X',$2)`, [C.org, JSON.stringify({ secoes: { invasao: true } })]))
      .rejects.toThrow(/Seção inválida/);
    await expect(asUser(C.admin.id, `insert into modelos_relatorio (organizacao_id, nome, config) values ($1,'X',$2)`, [C.org, JSON.stringify({ areas: ['inexistente'] })]))
      .rejects.toThrow(/Área inexistente/);
    await expect(asUser(C.admin.id, `insert into modelos_relatorio (organizacao_id, nome, config) values ($1,'X',$2)`, [C.org, JSON.stringify({ fotos_por_linha: 5 })]))
      .rejects.toThrow(/1, 2 ou 3/);
    await expect(asUser(C.tec.id, `insert into modelos_relatorio (organizacao_id, nome, config) values ($1,'X','{}')`, [C.org]))
      .rejects.toThrow(/row-level security/);
    expect(await asUser(C.tec.id, `select nome from modelos_relatorio where organizacao_id=$1`, [C.org])).toEqual([{ nome: 'Padrão' }]);
    expect(await asUser(C.fora.id, `select nome from modelos_relatorio where organizacao_id=$1`, [C.org])).toHaveLength(0);
  });

  it('versão consolidada guarda produção e ocorrências do dia', async () => {
    const [{ id: rdo }] = await asAdmin(`select id from rdos where obra_id=$1 and data=$2`, [C.obra, hoje()]);
    await ocorrencia(C.tec.id, { id: randomUUID(), dados: { ...base(), titulo: 'Chuva forte' }, base: 0 });
    await asUser(C.gestor.id, `select public.consolidar_rdo($1, 'Áreas restantes sem frente')`, [rdo]);
    const [{ snapshot }] = await asAdmin(`select snapshot from rdo_versoes where rdo_id=$1 order by numero desc limit 1`, [rdo]);
    const eng = snapshot.areas.find((a: any) => a.area.chave === 'engenharia');
    expect(eng.producao.length).toBeGreaterThanOrEqual(2);
    expect(snapshot.ocorrencias.some((o: any) => o.titulo === 'Chuva forte')).toBe(true);
    const nomes = await asUser(C.gestor.id, `select nome from public.participantes_rdo($1)`, [rdo]);
    expect(nomes.map((n) => n.nome)).toContain('Tec Eng');
  });
});

function base() { return { tipo: 'ocorrencia', categoria: 'clima', gravidade: 'media', titulo: 'x', data_ocorrencia: hoje() }; }
