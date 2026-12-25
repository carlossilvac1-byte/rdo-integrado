/** v2.0: tela única, documentos, logomarcas, modelos, permissões e trabalho sem internet. */
import { readFileSync } from 'node:fs';
import { expect, test, type Download, type Page } from '@playwright/test';
import { AREAS_SIM, AREA_ENG, AREA_SSO, ATIV_CABOS, ATIV_ESC, OBRA, ORG, TORRE, TORRE2, abrirRdo, dataHoje, entrarLogado as entrar, estadoInicial, idArea, simularSupabase, type Estado } from './supabase-simulado';

const FOTO = 'tests/fixtures/foto-paisagem.jpg'; const FOTO2 = 'tests/fixtures/foto-retrato.jpg';
const rdo = `/#/rdo/${OBRA}/${dataHoje()}`;
/** Espera a gravação no aparelho aparecer na barra antes de cobrar o envio. */
const sincronizado = async (page: Page) => { await page.waitForTimeout(400); await expect(page.getByTestId('estado-salvamento')).toHaveText('Tudo salvo e enviado', { timeout: 20000 }); };
const secao = (page: Page, nome: RegExp) => page.getByRole('button', { name: nome });
const folha = (page: Page) => page.getByRole('dialog');

async function escolher(page: Page, campo: string, texto: string) {
  await folha(page).getByRole('combobox', { name: campo }).fill(texto);
  await folha(page).getByRole('option').first().click();
}
async function textoPdf(d: Download) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const bytes = readFileSync((await d.path())!);
  if (process.env.SALVAR_PDFS) await d.saveAs(`${process.env.SALVAR_PDFS}/${d.suggestedFilename()}`);
  const doc = await getDocument({ data: new Uint8Array(bytes) }).promise;
  let t = '';
  for (let i = 1; i <= doc.numPages; i++) t += (await (await doc.getPage(i)).getTextContent()).items.map((x) => ('str' in x ? x.str : '')).join(' ') + '\n';
  return { texto: t.replace(/\s+/g, ' '), paginas: doc.numPages, bytes };
}
async function baixar(page: Page, chave: string, nome: string) {
  const [d] = await Promise.all([page.waitForEvent('download'), page.getByTestId(`doc-${chave}`).getByRole('button', { name: `Baixar PDF ${nome}` }).click()]);
  return textoPdf(d);
}
/** Dia com um lançamento reconhecível em cada área. */
function diaCompleto(est: Estado) {
  const id = abrirRdo(est, OBRA, dataHoje());
  const T = est.tabelas;
  Object.assign(T.rdos![0], { clima_manha: 'bom', clima_tarde: 'nublado', condicao: 'praticavel', dia_revisao: 1, comentario_contratada: 'Comentário da contratada', sem_ocorrencias: { [idArea(2)]: { por: 'u', em: '' } } });
  T.efetivo_dia!.push({ id: 'e1', obra_id: OBRA, data: dataHoje(), autor_id: 'x', categoria: 'direta', empresa: 'EMPRESA X', descricao: 'MONTADOR', quantidade: 6, ordem: 1, excluido_em: null });
  AREAS_SIM.forEach(([chave], i) => {
    const ra = T.rdo_areas!.find((x) => x.area_id === idArea(i)); ra.status = 'em_preenchimento';
    T.registros!.push({ id: `00000000-0000-4000-8000-00000000000${i}`, rdo_id: id, rdo_area_id: ra.id, area_id: idArea(i), formulario_versao_id: `v-atv-${i}`, dados: i === 1 ? { houve_desvio: false } : {}, revisao: 1,
      nucleo: { ...(i ? { atividade_texto: `Tarefa ${chave}` } : { atividade_id: ATIV_ESC, estrutura_id: TORRE }), situacao: 'concluida', descricao: `Marca-${chave.replace('_', '-')}` }, autor_id: '77777777-7777-4777-8777-777777777777', criado_em: `2026-12-25T1${i}:00:00Z`, atualizado_em: '', excluido_em: null });
    T.anexos!.push({ id: `an-${i}`, registro_id: `00000000-0000-4000-8000-00000000000${i}`, campo_chave: 'fotos', storage_path: `org/${ORG}/f${i}.jpg`, mime: 'image/jpeg', bytes: 1, excluido_em: null });
  });
  return id;
}

test('dia completo na tela única: clima, efetivo, várias atividades e torres, fotos, edição, envio e aprovação', async ({ page }) => {
  const sim = await simularSupabase(page, 'coordenador');
  const T = sim.estado.tabelas;
  const ontem = new Date(new Date(`${dataHoje()}T12:00:00Z`).getTime() - 864e5).toISOString().slice(0, 10);
  T.efetivo_dia!.push({ id: 'e1', obra_id: OBRA, data: ontem, autor_id: 'x', categoria: 'direta', empresa: 'EMPRESA X', descricao: 'MONTADOR', quantidade: 6, ordem: 1, excluido_em: null });
  await entrar(page);
  await page.getByTestId('rdo-hoje').click();
  await expect(page.getByRole('heading', { name: 'TN13' })).toBeVisible();

  await page.getByRole('radiogroup', { name: 'Clima manhã' }).getByRole('radio', { name: 'Bom' }).click();
  await page.getByRole('radiogroup', { name: 'Clima tarde' }).getByRole('radio', { name: 'Chuva', exact: true }).click();
  await page.getByRole('radio', { name: 'Praticável em parte' }).click();
  await page.getByLabel('Pluviometria (mm)').fill('12.5');
  await expect(page.getByTestId('resumo-dia')).toContainText('Bom / Chuva · Praticável em parte');

  await secao(page, /Efetivo e equipamentos/).click();
  await page.getByRole('button', { name: 'Copiar do último dia' }).click();
  await expect(page.getByTestId('linha-efetivo')).toHaveCount(1);
  await page.getByRole('button', { name: 'Aumentar' }).click();
  await page.getByRole('button', { name: 'Adicionar equipamento' }).click();
  await page.getByTestId('efetivo-equipamento').getByLabel('Descrição').fill('Guindaste');
  await expect(page.getByTestId('resumo-efetivo')).toHaveText('7 pessoas · 1 equipamentos');

  await secao(page, /Atividades executadas/).click();
  await page.getByTestId('nova-atividade').click();
  await escolher(page, 'Atividade', 'escav');
  await escolher(page, 'Torre / estrutura', '001');
  await folha(page).getByRole('radio', { name: 'Concluída' }).click();
  await folha(page).getByTestId('arquivo-fotos').setInputFiles(FOTO);
  await folha(page).getByTestId('galeria-fotos').setInputFiles([FOTO, FOTO2]);
  await expect(folha(page).locator('img')).toHaveCount(3);
  await folha(page).getByRole('button', { name: 'Concluir e adicionar outra' }).click();
  await escolher(page, 'Atividade', 'cabos');
  await folha(page).getByRole('button', { name: 'Concluir', exact: true }).click();
  await expect(folha(page).getByTestId('faltas-atividade')).toContainText('situação');
  await folha(page).getByRole('radio', { name: 'Em andamento' }).click();
  await folha(page).getByLabel('Quantidade executada').fill('2.5');
  await folha(page).getByRole('button', { name: 'Concluir', exact: true }).click();
  await page.getByRole('button', { name: 'Repetir em outra torre' }).first().click();
  await escolher(page, 'Torre / estrutura', '002');
  await folha(page).getByRole('button', { name: 'Concluir', exact: true }).click();
  await expect(page.getByTestId('atividade')).toHaveCount(3);
  await sincronizado(page);

  // Reabrir do zero e editar
  await page.reload();
  await expect(page.getByTestId('resumo-dia')).toContainText('Bom / Chuva');
  await expect(page.getByTestId('resumo-efetivo')).toHaveText('7 pessoas · 1 equipamentos');
  await expect(page.getByTestId('atividade')).toHaveCount(3);
  await page.getByTestId('atividade').filter({ hasText: 'Lançamento de cabos' }).getByRole('button').first().click();
  await expect(folha(page).getByLabel('Quantidade executada')).toHaveValue('2.5');
  await folha(page).getByLabel('Quantidade executada').fill('3');
  await folha(page).getByRole('radio', { name: 'Concluída' }).click();
  await folha(page).getByRole('button', { name: 'Concluir', exact: true }).click();
  await sincronizado(page);
  expect(T.registros!.map((r) => r.nucleo)).toEqual(expect.arrayContaining([
    expect.objectContaining({ atividade_id: ATIV_ESC, estrutura_id: TORRE, situacao: 'concluida' }), expect.objectContaining({ atividade_id: ATIV_ESC, estrutura_id: TORRE2 }),
    expect.objectContaining({ atividade_id: ATIV_CABOS, quantidade_executada: 3, unidade: 'km', situacao: 'concluida' })]));
  expect(T.registros).toHaveLength(3); expect(T.anexos).toHaveLength(3);
  expect(T.efetivo_dia!.filter((e) => e.data === dataHoje() && !e.excluido_em)).toHaveLength(2);

  await secao(page, /Impedimentos e ocorrências/).click();
  await expect(page.getByTestId('declaracoes')).toContainText('Não informado');
  await page.getByRole('button', { name: 'Não houve ocorrência', exact: true }).click();
  await expect(page.getByTestId('resumo-ocorrencias')).toHaveText('Sem ocorrência');
  await secao(page, /Comentários/).click();
  await page.getByLabel('Observações gerais').fill('Acesso liberado');
  await page.getByLabel('Comentários Contratada').fill('Equipe completa');
  await secao(page, /Salvar e finalizar/).click();
  await page.getByRole('button', { name: 'Finalizar e enviar para validação' }).click();
  await expect(page.getByText('Enviado para validação: Engenharia.')).toBeVisible({ timeout: 20000 });
  expect(T.rdos![0]).toMatchObject({ clima_manha: 'bom', clima_tarde: 'chuva', condicao: 'parcial', pluviometria_mm: 12.5, observacoes_gerais: 'Acesso liberado', comentario_contratada: 'Equipe completa' });
  await page.getByTestId('area-engenharia').getByRole('button', { name: 'Aprovar' }).click();
  await expect(page.getByTestId('area-engenharia')).toContainText('Aprovado');
  await page.getByTestId('area-sso').getByRole('button', { name: 'Não houve atividade' }).click();
  await folha(page).getByRole('button', { name: 'Confirmar' }).click();
  await expect(page.getByTestId('area-sso')).toContainText('Sem atividade (declarado)');
});

test('sem internet: tudo fica no aparelho e sobe uma única vez ao voltar', async ({ page, context }) => {
  const sim = await simularSupabase(page, 'tecnico');
  await entrar(page);
  await page.waitForLoadState('networkidle');
  await page.goto(rdo);
  await expect(page.getByTestId('nova-atividade').or(page.getByRole('radiogroup', { name: 'Clima manhã' })).first()).toBeVisible();
  await page.waitForLoadState('networkidle');
  await context.setOffline(true);
  await page.getByRole('radiogroup', { name: 'Clima manhã' }).getByRole('radio', { name: 'Bom' }).click();
  await secao(page, /Atividades executadas/).click();
  await page.getByTestId('nova-atividade').click();
  await escolher(page, 'Atividade', 'escav'); await escolher(page, 'Torre / estrutura', '001');
  await folha(page).getByRole('radio', { name: 'Concluída' }).click();
  await folha(page).getByTestId('arquivo-fotos').setInputFiles(FOTO);
  await expect(folha(page).locator('img')).toHaveCount(1);
  await folha(page).getByRole('button', { name: 'Concluir', exact: true }).click();
  await expect(page.getByTestId('estado-salvamento')).toHaveText('Sem internet: salvo no aparelho');
  // Sai e volta: continua tudo lá
  await page.goto('/#/rdos'); await page.goto(rdo);
  await secao(page, /Atividades executadas/).click();
  await expect(page.getByTestId('atividade')).toHaveCount(1);
  await expect(page.getByTestId('resumo-dia')).toContainText('Bom');
  expect(sim.filter((c) => /salvar_/.test(c.rota))).toHaveLength(0);
  // PDF da própria área sai sem internet
  await page.goto('/#/documentos');
  const pdf = await baixar(page, 'engenharia', 'Engenharia');
  expect(pdf.texto).toContain('Escavação de fundações'); expect(pdf.texto).toContain('T-001'); expect(pdf.bytes.length).toBeGreaterThan(20000);
  await page.goto(rdo);
  await context.setOffline(false);
  await sincronizado(page);
  expect(sim.filter((c) => c.rota.endsWith('salvar_registro'))).toHaveLength(1);
  expect(sim.filter((c) => c.rota.endsWith('salvar_dia'))).toHaveLength(1);
  expect(sim.estado.arquivos).toHaveLength(1);
  expect(sim.estado.arquivos[0]).toMatch(new RegExp(`^org/${ORG}/obra/${OBRA}/registro/[0-9a-f-]{36}/[0-9a-f-]{36}\\.jpg$`));
});

test('queda de rede no envio não duplica a atividade (mesma chave)', async ({ page }) => {
  const sim = await simularSupabase(page, 'tecnico', { falharPrimeiroSalvar: true });
  await entrar(page);
  await page.goto(rdo);
  await secao(page, /Atividades executadas/).click();
  await page.getByTestId('nova-atividade').click();
  await escolher(page, 'Atividade', 'escav'); await escolher(page, 'Torre / estrutura', '001');
  await folha(page).getByRole('radio', { name: 'Concluída' }).click();
  await folha(page).getByRole('button', { name: 'Concluir', exact: true }).click();
  await expect.poll(() => sim.filter((c) => c.rota.endsWith('salvar_registro')).length, { timeout: 15000 }).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Salvar', exact: true }).click();
  await sincronizado(page);
  const ops = sim.filter((c) => c.rota.endsWith('salvar_registro')).map((c) => c.corpo.p_client_op);
  expect(ops[1]).toBe(ops[0]); expect(sim.estado.tabelas.registros).toHaveLength(1);
});

test('duas pessoas no mesmo RDO: campos diferentes se somam; o mesmo campo pede decisão', async ({ page }) => {
  const est = estadoInicial();
  await simularSupabase(page, 'coordenador', { estado: est });
  await entrar(page);
  await page.goto(rdo);
  await page.getByRole('radiogroup', { name: 'Clima manhã' }).getByRole('radio', { name: 'Bom' }).click();
  await sincronizado(page);
  const r = est.tabelas.rdos![0];
  Object.assign(r, { clima_tarde: 'chuva', dia_revisao: 2 }); r.dia_alteracoes.clima_tarde = 2;               // colega, noutro campo
  await page.getByRole('radio', { name: 'Praticável', exact: true }).click();
  await sincronizado(page);
  await expect(page.getByTestId('resumo-dia')).toContainText('Bom / Chuva · Praticável');
  Object.assign(r, { clima_manha: 'nublado', dia_revisao: 9 }); r.dia_alteracoes.clima_manha = 9;              // colega, no mesmo campo
  await page.getByRole('radiogroup', { name: 'Clima manhã' }).getByRole('radio', { name: 'Chuva', exact: true }).click();
  await expect(page.getByText('Outra pessoa alterou os mesmos campos')).toBeVisible({ timeout: 15000 });
  await page.getByRole('button', { name: 'Usar a do servidor' }).click();
  await expect(page.getByTestId('resumo-dia')).toContainText('Nublado / Chuva');
});

test('ocorrência do dia: impedimento com torres afetadas e foto', async ({ page }) => {
  const sim = await simularSupabase(page, 'tecnico');
  await entrar(page);
  await page.goto(rdo);
  await secao(page, /Impedimentos e ocorrências/).click();
  await page.getByRole('button', { name: 'Registrar ocorrência' }).click();
  await folha(page).getByRole('radio', { name: 'Impedimento' }).click();
  await folha(page).getByLabel('Descrição *').fill('Proprietário não autorizou o acesso');
  await folha(page).getByRole('button', { name: 'Salvar ocorrência' }).click();
  await expect(folha(page).getByRole('alert')).toContainText('tipo de impedimento');
  await folha(page).getByLabel('Tipo de impedimento *').selectOption('fundiario');
  await folha(page).getByLabel('Quantidade de torres afetadas').fill('4');
  await folha(page).getByTestId('foto-ocorrencia').setInputFiles(FOTO);
  await expect(folha(page).locator('img')).toHaveCount(1);
  await folha(page).getByRole('button', { name: 'Salvar ocorrência' }).click();
  await expect(page.getByTestId('resumo-ocorrencias')).toHaveText('1 ocorrência');
  await sincronizado(page);
  expect(sim.estado.tabelas.ocorrencias![0]).toMatchObject({ tipo: 'impedimento', impedimento: 'fundiario', torres_afetadas: 4, titulo: 'Proprietário não autorizou o acesso' });
  expect(sim.estado.tabelas.ocorrencia_anexos).toHaveLength(1);
});

test('PDF de cada uma das 6 áreas traz só os seus registros; o Geral traz tudo; prévia antes de baixar', async ({ page }) => {
  test.slow();
  const sim = await simularSupabase(page, 'coordenador');
  diaCompleto(sim.estado);
  await entrar(page);
  await page.goto('/#/documentos');
  const marcas = AREAS_SIM.map(([c]) => `Marca-${c.replace('_', '-')}`);
  for (const [i, [chave, nome]] of AREAS_SIM.entries()) {
    const p = await baixar(page, chave, nome);
    expect(p.texto).toContain(`RELATÓRIO DA ÁREA - ${nome.toUpperCase()}`);
    expect(marcas.filter((m) => p.texto.includes(m))).toEqual([marcas[i]]);
    expect(p.bytes.length).toBeGreaterThan(20000);   // com a foto
  }
  const g = await baixar(page, 'geral', 'RDO Geral');
  expect(marcas.filter((m) => g.texto.includes(m))).toEqual(marcas);
  for (const x of ['MONTADOR', 'Comentário da contratada', 'Nenhuma ocorrência (declarado)', 'Não informado', 'Contratante', `Página ${g.paginas} de ${g.paginas}`]) expect(g.texto).toContain(x);

  await page.getByTestId('doc-geral').getByRole('button', { name: 'Visualizar RDO Geral' }).click();
  await expect(page.getByTestId('previa-pdf')).toHaveAttribute('data-pronta', '1', { timeout: 20000 });
  await page.getByRole('button', { name: 'Próxima página' }).click();
  await expect(page.getByTestId('previa-pdf')).toHaveAttribute('data-pronta', '2');
  if (process.env.SALVAR_TELAS) await page.screenshot({ path: `${process.env.SALVAR_TELAS}/previa-${test.info().project.name}.png` });
  const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Compartilhar', exact: true }).click()]);   // sem menu nativo: baixa
  expect(d.suggestedFilename()).toMatch(/^RDO_TN13-0001_.*RDO_Geral\.pdf$/);
});

test('compartilhar entrega o PDF ao aparelho; atividade vai com as fotos', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as any; w.__share = [];
    Object.defineProperty(navigator, 'canShare', { value: (d: any) => Boolean(d.files?.length), configurable: true });
    Object.defineProperty(navigator, 'share', { value: async (d: any) => { w.__share.push({ text: d.text, nomes: d.files?.map((f: File) => f.name) }); }, configurable: true });
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => undefined }, configurable: true });
  });
  const sim = await simularSupabase(page, 'coordenador'); diaCompleto(sim.estado);
  await entrar(page);
  await page.goto('/#/documentos');
  await page.getByTestId('doc-sso').getByRole('button', { name: 'Visualizar SSO' }).click();
  await page.getByRole('button', { name: 'Compartilhar', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).__share[0]?.nomes?.[0])).toMatch(/_SSO\.pdf$/);
  await page.goto(rdo);
  await page.getByTestId('atividades-engenharia').getByRole('button', { name: 'Enviar este registro com as fotos' }).click();
  await expect(page.getByTestId('fotos-informativo')).toHaveText(/1 foto será anexada/);
  await expect(page.getByTestId('previa-informativo')).toContainText('INFORMATIVO ENGENHARIA');
  await page.getByRole('button', { name: 'Compartilhar no WhatsApp' }).click();
  await expect.poll(() => page.evaluate(() => (window as any).__share[1])).toMatchObject({ nomes: ['foto_01.jpg'] });
});

test('logomarcas: valida, envia, aparece no app e no PDF e continua depois de sair e entrar', async ({ page, browser }) => {
  const est = estadoInicial(); diaCompleto(est);
  est.tabelas.empresas!.push({ id: 'c1', organizacao_id: ORG, tipo: 'construtora', razao_social: 'Construtora Exemplo SA', nome_fantasia: 'Construtora Exemplo', cnpj: null, ativa: true, logo_path: null, excluido_em: null });
  est.tabelas.obras![0].construtora_id = 'c1';
  await simularSupabase(page, 'coordenador', { estado: est });
  await entrar(page);
  await page.goto('/#/admin/marca');
  const org = page.getByTestId('logo-organizacao');
  await org.getByTestId('arquivo-logo-organizacao').setInputFiles({ name: 'x.png', mimeType: 'image/png', buffer: Buffer.from('isto não é imagem') });
  await expect(org.getByRole('alert')).toContainText('Arquivo não reconhecido');
  await org.getByTestId('arquivo-logo-organizacao').setInputFiles({ name: 'g.png', mimeType: 'image/png', buffer: Buffer.alloc(2.1 * 1024 * 1024, 1) });
  await expect(org.getByRole('alert')).toContainText('2 MB');
  await org.getByTestId('arquivo-logo-organizacao').setInputFiles('public/icons/icon-192.png');
  await org.getByRole('button', { name: 'Usar esta logomarca' }).click();
  await expect(org.getByText('Logomarca salva.')).toBeVisible();
  const con = page.getByTestId('logo-c1');
  await con.getByTestId('arquivo-logo-c1').setInputFiles(FOTO);
  await con.getByRole('button', { name: 'Usar esta logomarca' }).click();
  await expect(con.getByText('Logomarca salva.')).toBeVisible();
  const caminho = est.tabelas.organizacoes![0].logo_path;
  expect(caminho).toMatch(new RegExp(`^org/${ORG}/marca/[0-9a-f-]{36}\\.png$`));   // caminho permanente, nunca endereço que expira
  // Substituir gera arquivo novo
  await con.getByTestId('arquivo-logo-c1').setInputFiles(FOTO2);
  const antiga = est.tabelas.empresas![0].logo_path;
  await con.getByRole('button', { name: 'Usar esta logomarca' }).click();
  await expect.poll(() => est.tabelas.empresas![0].logo_path).not.toBe(antiga);

  // Outro aparelho, sessão nova: busca do servidor
  const ctx = await browser.newContext({ ...test.info().project.use, serviceWorkers: 'block' } as object);
  const p2 = await ctx.newPage();
  await simularSupabase(p2, 'coordenador', { estado: est });
  await entrar(p2);
  await expect(p2.getByRole('img', { name: 'EDP Teste' }).filter({ visible: true }).first()).toBeVisible();
  await p2.reload();
  await expect(p2.getByRole('img', { name: 'EDP Teste' }).filter({ visible: true }).first()).toBeVisible();
  await p2.goto('/#/documentos');
  const { getDocument, OPS } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const g = await baixar(p2, 'meio_ambiente', 'Meio Ambiente');
  const pag = await (await getDocument({ data: new Uint8Array(g.bytes) }).promise).getPage(1);
  const imagens = (await pag.getOperatorList()).fnArray.filter((f) => f === OPS.paintImageXObject).length;
  expect(imagens).toBeGreaterThanOrEqual(2);   // organização e construtora no cabeçalho
  await ctx.close();
});

test('fiscal: só a própria área, sem o Geral e sem administração', async ({ page }) => {
  const sim = await simularSupabase(page, 'tecnico'); diaCompleto(sim.estado);
  await entrar(page);
  await page.goto(rdo);
  await secao(page, /Salvar e finalizar/).click();
  await expect(page.getByTestId('area-engenharia')).toBeVisible();
  await expect(page.getByTestId('area-sso')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Aprovar' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Consolidar' })).toHaveCount(0);
  await expect(page.getByText('Marca-sso')).toHaveCount(0);
  await page.goto('/#/documentos');
  await expect(page.getByTestId('doc-engenharia')).toBeVisible();
  await expect(page.getByTestId('doc-geral')).toHaveCount(0);
  await expect(page.getByTestId('doc-sso')).toHaveCount(0);
});

test('administrador: construtora, blocos e modelo mudam a tela e o PDF', async ({ page }) => {
  const sim = await simularSupabase(page, 'coordenador'); diaCompleto(sim.estado);
  const T = sim.estado.tabelas;
  await entrar(page);
  await page.goto('/#/admin/marca');
  await page.getByRole('button', { name: 'Nova construtora' }).click();
  await folha(page).getByLabel('Razão social').fill('Construtora Exemplo SA');
  await folha(page).getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByText('Construtora Exemplo SA')).toBeVisible();
  await page.goto('/#/admin/obras');
  await page.getByRole('button', { name: 'Blocos' }).click();
  await folha(page).getByRole('button', { name: 'Adicionar bloco' }).click();
  await folha(page).getByLabel('Nome do bloco').fill('Linha principal');
  await folha(page).getByRole('button', { name: 'Adicionar bloco' }).click();
  await folha(page).getByLabel('Nome do bloco').last().fill('Seccionamento');
  await folha(page).getByRole('button', { name: 'Salvar' }).click();
  await expect(folha(page)).toHaveCount(0);
  expect(T.trechos!.map((x) => [x.nome, x.ordem])).toEqual([['Linha principal', 1], ['Seccionamento', 2]]);
  await page.goto('/#/admin/modelos');
  await page.getByRole('button', { name: 'Novo modelo' }).click();
  await folha(page).getByLabel('Nome').fill('Construtora');
  await folha(page).getByLabel('Vale para').selectOption({ label: 'Construtora: Construtora Exemplo SA' });
  await folha(page).getByLabel('Descrição do serviço').uncheck();
  await folha(page).getByRole('button', { name: 'Salvar' }).click();
  await expect(folha(page)).toHaveCount(0);
  expect(T.modelos_relatorio![0]).toMatchObject({ construtora_id: T.empresas![0].id, obra_id: null, config: { campos_ocultos: ['descricao'] } });
  T.obras![0].construtora_id = T.empresas![0].id;
  await page.reload();
  await page.goto(rdo);
  await page.getByTestId('nova-atividade').click();
  await expect(folha(page).getByRole('radiogroup', { name: 'Bloco da obra' })).toBeVisible();
  await expect(folha(page).getByLabel('Descrição do serviço')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.goto('/#/documentos');
  const p = await baixar(page, 'engenharia', 'Engenharia');
  expect(p.texto).not.toContain('Marca-engenharia'); expect(p.texto).toContain('Escavação de fundações');
});

test('gestão: indicadores, filtro por situação e produção diária', async ({ page }) => {
  const sim = await simularSupabase(page, 'admin'); diaCompleto(sim.estado);
  sim.estado.tabelas.rdo_areas!.find((x) => x.area_id === AREA_SSO).status = 'devolvido';
  sim.estado.tabelas.rdo_areas!.find((x) => x.area_id === AREA_ENG).status = 'aprovado';
  await entrar(page);
  const ind = page.getByTestId('indicadores');
  await expect(ind.getByRole('link', { name: /1\s*Devolvidos/ })).toBeVisible();
  await expect(page.getByTestId('producao-diaria')).toContainText('Escavação de fundações');
  await ind.getByRole('link', { name: /Devolvidos/ }).click();
  await expect(page.getByRole('button', { name: 'Devolvidos (1)' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('TN13-0001')).toBeVisible();
  await page.getByRole('button', { name: 'Aprovados (0)' }).click();
  await expect(page.getByText('TN13-0001')).toHaveCount(0);
});

test('celular: nada passa da largura da tela e os alvos de toque têm tamanho', async ({ page, isMobile }) => {
  test.skip(!isMobile);
  const sim = await simularSupabase(page, 'coordenador'); diaCompleto(sim.estado);
  await entrar(page);
  const dir = process.env.SALVAR_TELAS;
  for (const [nome, rota] of [['inicio', '/#/'], ['rdos', '/#/rdos'], ['documentos', '/#/documentos'], ['rdo', rdo], ['marca', '/#/admin/marca'], ['modelos', '/#/admin/modelos'], ['obras', '/#/admin/obras']] as const) {
    await page.goto(rota); await page.waitForLoadState('networkidle');
    if (nome === 'rdo') for (const s of [/Condições do dia/, /Efetivo e equipamentos/, /Impedimentos e/, /Comentários/, /Salvar e finalizar/]) { const b = secao(page, s); if (await b.getAttribute('aria-expanded') === 'false') await b.click(); }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), nome).toBeLessThanOrEqual(0);
    if (dir) await page.screenshot({ path: `${dir}/${nome}.png`, fullPage: true });
  }
  await page.goto(rdo); await page.getByTestId('nova-atividade').click();
  expect(await folha(page).evaluate((e) => [...e.querySelectorAll('button')].filter((b) => b.offsetParent && b.getBoundingClientRect().height < 40).length)).toBe(0);
  if (dir) await page.screenshot({ path: `${dir}/atividade.png` });
});
