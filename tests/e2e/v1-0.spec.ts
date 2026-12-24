/**
 * v1.0: produção offline, ciclo de ocorrência com foto de conclusão,
 * fluxo duplo (revisão + aprovação), indicadores de produção e modelos de relatório.
 */
import { expect, test } from '@playwright/test';
import { AREA_ENG, ATIV_CABOS, OBRA, ORG, TORRE, abrirRdo, dataHoje, entrarLogado as entrar, simularSupabase } from './supabase-simulado';

const FOTO = 'tests/fixtures/foto-paisagem.jpg';

test.describe('produção do dia', () => {
  test('técnico lança produção sem internet; sobe ao voltar; torre lançada fica bloqueada', async ({ page, context }) => {
    const chamadas = await simularSupabase(page, 'tecnico');
    await entrar(page);
    await page.waitForResponse((r) => r.url().includes('/rest/v1/atividades'));
    await page.goto(`/#/rdo/${OBRA}/${dataHoje()}/area/${AREA_ENG}`);
    await expect(page.getByRole('heading', { name: 'Produção do dia' })).toBeVisible();

    await context.setOffline(true);
    await expect(page.getByTestId('indicador-conexao')).toHaveAttribute('data-estado', 'offline');
    await page.getByRole('button', { name: 'Lançar produção' }).click();
    await page.getByLabel('Atividade').selectOption({ label: 'Escavação de fundações (torre)' });
    await page.getByLabel('Torre', { exact: true }).selectOption({ label: 'T-001' });
    await page.getByRole('dialog').getByRole('button', { name: 'Salvar' }).click();
    await expect(page.getByTestId('lista-producao')).toContainText('Torre T-001');
    await expect(page.getByTestId('lista-producao').getByText('Na fila')).toBeVisible();
    expect(chamadas.filter((c) => c.rota.endsWith('salvar_producao'))).toHaveLength(0);

    await context.setOffline(false);
    await expect(page.getByTestId('indicador-conexao')).toHaveAttribute('data-estado', 'sincronizado', { timeout: 15000 });
    const envios = chamadas.filter((c) => c.rota.endsWith('salvar_producao'));
    expect(envios).toHaveLength(1);
    expect(envios[0]!.corpo).toMatchObject({ p_obra: OBRA, p_estrutura: TORRE, p_quantidade: 1 });
    await expect(page.getByTestId('lista-producao').getByText('Na fila')).toHaveCount(0);

    // A mesma torre não pode ser lançada de novo na mesma atividade
    await page.getByRole('button', { name: 'Lançar produção' }).click();
    await page.getByLabel('Atividade').selectOption({ label: 'Escavação de fundações (torre)' });
    await expect(page.getByLabel('Torre', { exact: true }).locator('option', { hasText: 'T-001' })).toBeDisabled();
    await page.getByLabel('Atividade').selectOption({ label: 'Lançamento de cabos (km)' });
    await page.getByLabel('Quantidade (km)').fill('2,5');
    await page.getByRole('dialog').getByRole('button', { name: 'Salvar' }).click();
    await expect(page.getByTestId('lista-producao')).toContainText('2,5 km');
    // Com produção lançada a área pode ser enviada (não há "sem ocorrência")
    await expect(page.getByRole('button', { name: 'Declarar sem ocorrência' })).toHaveCount(0);
  });
});

test.describe('ocorrências e pendências', () => {
  test('registra pela área, trata e só conclui com foto da conclusão', async ({ page }) => {
    const chamadas = await simularSupabase(page, 'tecnico');
    await entrar(page);
    await page.waitForResponse((r) => r.url().includes('/rest/v1/estruturas'));
    await page.goto(`/#/rdo/${OBRA}/${dataHoje()}/area/${AREA_ENG}`);
    await page.getByRole('button', { name: 'Registrar ocorrência' }).click();
    await expect(page.getByRole('heading', { name: 'Nova ocorrência' })).toBeVisible();
    await page.getByLabel('Tipo').selectOption('pendencia');
    await page.getByLabel('Categoria').selectOption('material');
    await page.getByLabel('Título').fill('Falta de stub na T-002');
    await page.getByLabel('Gravidade').selectOption('alta');
    await page.getByRole('button', { name: 'Salvar' }).click();
    await expect.poll(() => chamadas.filter((c) => c.rota.endsWith('salvar_ocorrencia')).length, { timeout: 15000 }).toBe(1);
    await expect(page.getByTestId('indicador-conexao')).toHaveAttribute('data-estado', 'sincronizado', { timeout: 15000 });
    const criada = chamadas.find((c) => c.rota.endsWith('salvar_ocorrencia'))!;
    expect(criada.corpo).toMatchObject({ p_obra: OBRA, p_area: AREA_ENG, p_revisao_base: 0, p_dados: { tipo: 'pendencia', titulo: 'Falta de stub na T-002', gravidade: 'alta' } });

    await page.goto('/#/ocorrencias');
    await expect(page.getByTestId('lista-ocorrencias')).toContainText('Falta de stub na T-002');
    await expect(page.getByTestId('contador-ocorrencias')).toHaveCount(0);   // sem prazo vencido e sem responsável
    await page.getByText('Falta de stub na T-002').click();

    await page.getByRole('button', { name: 'Iniciar tratativa' }).click();
    await expect(page.getByText('Em andamento').first()).toBeVisible({ timeout: 15000 });
    await expect.poll(() => chamadas.filter((c) => c.rota.endsWith('salvar_ocorrencia')).length, { timeout: 15000 }).toBe(2);
    await page.getByRole('button', { name: 'Concluir' }).click();
    const modal = page.getByRole('dialog');
    await modal.getByLabel('Tratativa (retorno)').fill('Stub entregue e instalado pela construtora');
    await modal.getByRole('button', { name: 'Confirmar' }).click();
    await expect(modal.getByText('Inclua ao menos uma foto da conclusão.')).toBeVisible();
    await modal.getByTestId('foto-conclusao').setInputFiles(FOTO);
    await expect(modal.locator('img')).toHaveCount(1);
    await modal.getByRole('button', { name: 'Confirmar' }).click();
    await expect(page.getByText('Concluída').first()).toBeVisible({ timeout: 15000 });
    await expect.poll(() => chamadas.filter((c) => c.rota.endsWith('salvar_ocorrencia')).at(-1)?.corpo.p_dados.status, { timeout: 15000 }).toBe('concluida');
    await expect(page.getByTestId('indicador-conexao')).toHaveAttribute('data-estado', 'sincronizado', { timeout: 15000 });

    const final = chamadas.filter((c) => c.rota.endsWith('salvar_ocorrencia')).at(-1)!;
    expect(final.corpo.p_dados).toMatchObject({ status: 'concluida', retorno: 'Stub entregue e instalado pela construtora' });
    expect(final.corpo.p_anexos).toHaveLength(1);
    expect(final.corpo.p_anexos[0]).toMatchObject({ fase: 'conclusao', mime: 'image/jpeg' });
    expect(final.corpo.p_anexos[0].path).toMatch(new RegExp(`^org/${ORG}/obra/${OBRA}/ocorrencia/${criada.corpo.p_id}/[0-9a-f-]{36}\\.jpg$`));
    // Só os campos alterados sobem numa edição
    expect(Object.keys(final.corpo.p_dados).sort()).toEqual(['concluida_em', 'retorno', 'status']);
  });
});

test.describe('fluxos, indicadores e modelos', () => {
  test('fluxo duplo: administrador configura e a área pede revisão antes da aprovação', async ({ page }) => {
    const chamadas = await simularSupabase(page, 'admin');
    await entrar(page);
    await page.goto('/#/admin/fluxos');
    const eng = page.getByTestId('fluxo-engenharia');
    await eng.getByLabel('Fluxo').selectOption('dupla');
    await eng.getByLabel('Horário limite de envio (opcional)').fill('17:00');
    await page.locator('section', { has: eng }).getByRole('button', { name: 'Salvar' }).click();
    await expect(page.getByText('Alterações salvas.')).toBeVisible();
    const post = chamadas.find((c) => c.metodo === 'POST' && c.rota.endsWith('/fluxos_area'))!;
    expect(post.corpo).toMatchObject({ organizacao_id: ORG, area_id: AREA_ENG, obra_id: null, modo: 'dupla', prazo_envio: '17:00' });

    const rdo = abrirRdo(chamadas.estado, OBRA, dataHoje());
    chamadas.estado.tabelas.rdo_areas!.find((x) => x.rdo_id === rdo && x.area_id === AREA_ENG).status = 'pendente_validacao';
    await page.goto(`/#/rdo/${OBRA}/${dataHoje()}/area/${AREA_ENG}`);
    await expect(page.getByTestId('modo-fluxo')).toContainText('Revisão + aprovação');
    await expect(page.getByRole('button', { name: 'Aprovar' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Revisar' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Confirmar' }).click();
    await expect(page.getByText('Revisada').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Aprovar' })).toBeVisible();
  });

  test('indicadores de produção: previsto x realizado e exportação', async ({ page }) => {
    const chamadas = await simularSupabase(page, 'admin');
    const rdo = abrirRdo(chamadas.estado, OBRA, dataHoje());
    chamadas.estado.tabelas.producao!.push({ id: 'p1', obra_id: OBRA, rdo_id: rdo, rdo_area_id: `ra-engenharia-${dataHoje()}`, area_id: AREA_ENG, atividade_id: ATIV_CABOS,
      estrutura_id: null, quantidade: 2.5, observacao: null, excluido_em: null });
    await entrar(page);
    await page.goto('/#/producao');
    const cabos = page.getByTestId('lista-indicadores').getByRole('button', { name: /Lançamento de cabos/ });
    await expect(cabos).toContainText('2,5');
    await expect(cabos).toContainText('/ 100 km');
    await expect(cabos).toContainText('3%');
    await expect(page.getByTestId('lista-indicadores').getByRole('button', { name: /Escavação de fundações/ })).toContainText('/ 2 torre');
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Exportar para Excel' }).click();
    expect((await download).suggestedFilename()).toMatch(/^producao_TN13_\d{4}-\d{2}-\d{2}\.csv$/);
  });

  test('modelo de relatório: administrador escolhe áreas, seções, fotos por linha e assinaturas', async ({ page }) => {
    const chamadas = await simularSupabase(page, 'admin');
    await entrar(page);
    await page.goto('/#/admin/modelos');
    await page.getByRole('button', { name: 'Novo modelo' }).click();
    const d = page.getByRole('dialog');
    await d.getByLabel('Nome').fill('RDO Fiscalização');
    await d.getByLabel('Título do documento (opcional)').fill('Relatório Diário de Obra - Fiscalização');
    await d.getByLabel('Engenharia').check();
    await d.getByLabel('Histórico de aprovações').uncheck();
    await d.getByLabel('Campos de assinatura').check();
    await d.getByLabel('Fotos por linha').selectOption('3');
    await d.getByLabel('Assinatura 1').fill('Fiscal EDP');
    await d.getByLabel('Assinatura 2').fill('Construtora');
    await d.getByRole('button', { name: 'Salvar' }).click();
    await expect(d).toHaveCount(0);
    const post = chamadas.find((c) => c.metodo === 'POST' && c.rota.endsWith('/modelos_relatorio'))!;
    expect(post.corpo).toMatchObject({ organizacao_id: ORG, nome: 'RDO Fiscalização', padrao: true, obra_id: null,
      config: { titulo: 'Relatório Diário de Obra - Fiscalização', areas: ['engenharia'], fotos_por_linha: 3, assinaturas: ['Fiscal EDP', 'Construtora'],
        secoes: { historico: false, assinaturas: true, producao: true } } });
  });
});

test.describe('lista de construção', () => {
  test('administrador sobe a planilha, confere a prévia e importa as torres', async ({ page }) => {
    const chamadas = await simularSupabase(page, 'admin');
    await entrar(page);
    await expect(page.getByRole('heading', { name: /Olá/ })).toBeVisible();
    await page.goto(`/#/admin/obras/${OBRA}/torres`);
    await page.getByTestId('arquivo-lista').setInputFiles('tests/fixtures/lista-construcao.xlsx');
    await expect(page.getByLabel('Aba')).toHaveValue('LISTA DE CONSTRUÇÃO 0T');
    await expect(page.getByLabel('Fuso UTM das coordenadas')).toHaveValue('23S');
    await expect(page.getByText('8 estruturas encontradas: 8 novas e 0 já cadastradas (serão atualizadas).')).toBeVisible();
    const previa = page.getByTestId('previa-lista');
    await expect(previa.locator('tbody tr').first()).toContainText('1/1');
    await expect(previa.locator('tbody tr').first()).toContainText('S1');
    await expect(previa.locator('tbody tr').first()).toContainText('-7.2');
    await page.getByRole('button', { name: 'Importar 8 estruturas' }).click();
    await expect(page.getByText('Lista importada: 8 novas e 0 atualizadas.')).toBeVisible();
    const rpc = chamadas.find((c) => c.rota.endsWith('importar_estruturas'))!;
    expect(rpc.corpo.p_obra).toBe(OBRA);
    expect(rpc.corpo.p_estruturas).toHaveLength(8);
    expect(rpc.corpo.p_estruturas[0]).toMatchObject({ numero: '1/1', tipo: 'S1', progressiva_m: 1000.5, vao_vante_m: 450.25, altura_util_m: 40.5, utm_fuso: '23S' });
    expect(rpc.corpo.p_estruturas[0]).not.toHaveProperty('linha');
    // Planilha que não é .xlsx
    await page.getByTestId('arquivo-lista').setInputFiles({ name: 'lista.csv', mimeType: 'text/csv', buffer: Buffer.from('a;b;c') });
    await expect(page.getByText(/não é .xlsx/)).toBeVisible();
  });
});
