import { expect, test } from '@playwright/test';
import { AREA_ENG, AREA_SSO, OBRA, ORG, dataHoje, entrar, simularSupabase } from './supabase-simulado';

const FOTO = 'tests/fixtures/foto-paisagem.jpg';

async function preencherProducao(page: import('@playwright/test').Page) {
  await page.getByLabel('Atividade').selectOption('Fundação');
  await page.getByLabel('Torre / estrutura').selectOption({ label: 'T-001' });
  await page.getByLabel('Quantidade executada').fill('12');
  await page.getByLabel('Unidade').selectOption('m³');
  await page.getByLabel('Efetivo (pessoas)').fill('8');
  await page.locator('[data-campo="houve_paralisacao"]').getByRole('button', { name: 'Não' }).click();
  await page.getByTestId('arquivo-fotos').setInputFiles(FOTO);
  await expect(page.locator('[data-campo="fotos"] img')).toHaveCount(1);
}

test.describe('campo: registro offline e sincronização', () => {
  test('técnico registra sem internet, com foto, e tudo sobe ao voltar a rede', async ({ page, context }) => {
    const chamadas = await simularSupabase(page, 'tecnico');
    await entrar(page);
    await expect(page.getByRole('heading', { name: /Olá/ })).toBeVisible();
    await page.waitForResponse((r) => r.url().includes('/rest/v1/estruturas'));
    await page.goto(`/#/rdo/${OBRA}/${dataHoje()}`);
    await expect(page.getByRole('heading', { name: 'TN13' })).toBeVisible();

    await context.setOffline(true);
    await expect(page.getByTestId('indicador-conexao')).toHaveAttribute('data-estado', 'offline');
    await page.getByTestId('area-engenharia').click();
    await page.getByRole('button', { name: 'Novo registro' }).click();
    await preencherProducao(page);
    await page.getByRole('button', { name: 'Salvar' }).click();

    await expect(page.getByRole('heading', { name: 'Engenharia' })).toBeVisible();
    await expect(page.getByText('Na fila').first()).toBeVisible();
    await expect(page.getByTestId('indicador-conexao')).toContainText('2');   // 1 registro + 1 foto
    expect(chamadas.filter((c) => c.rota.endsWith('salvar_registro'))).toHaveLength(0);

    await context.setOffline(false);
    await expect(page.getByTestId('indicador-conexao')).toHaveAttribute('data-estado', 'sincronizado', { timeout: 15000 });
    const salvar = chamadas.filter((c) => c.rota.endsWith('salvar_registro'));
    expect(salvar).toHaveLength(1);
    expect(salvar[0]!.corpo).toMatchObject({ p_obra: OBRA, p_area: AREA_ENG, p_revisao_base: 0,
      p_dados: { atividade: 'Fundação', quantidade_executada: 12, unidade: 'm³', efetivo: 8, houve_paralisacao: false } });
    expect(chamadas.estado.arquivos).toHaveLength(1);
    expect(chamadas.estado.arquivos[0]).toMatch(new RegExp(`^org/${ORG}/obra/${OBRA}/registro/${salvar[0]!.corpo.p_id}/[0-9a-f-]{36}\\.jpg$`));
    const iUpload = chamadas.findIndex((c) => c.rota.includes('/storage/v1/object/evidencias/'));
    const iAnexo = chamadas.findIndex((c) => c.rota.endsWith('registrar_anexo'));
    expect(iAnexo).toBeGreaterThan(iUpload);
    await expect(page.getByText('Na fila')).toHaveCount(0);
  });

  test('queda de rede durante o envio não duplica o registro (mesma chave de operação)', async ({ page }) => {
    const chamadas = await simularSupabase(page, 'tecnico', { falharPrimeiroSalvar: true });
    await entrar(page);
    await page.waitForResponse((r) => r.url().includes('/rest/v1/estruturas'));
    await page.goto(`/#/rdo/${OBRA}/${dataHoje()}/area/${AREA_ENG}`);
    await page.getByRole('button', { name: 'Novo registro' }).click();
    await preencherProducao(page);
    await page.getByRole('button', { name: 'Salvar' }).click();
    await expect(page.getByTestId('indicador-conexao')).toHaveAttribute('data-estado', 'erro');
    await page.getByTestId('indicador-conexao').click();
    await page.getByRole('button', { name: 'Sincronizar agora' }).click();
    await expect(page.getByTestId('indicador-conexao')).toHaveAttribute('data-estado', 'sincronizado', { timeout: 15000 });
    const ops = chamadas.filter((c) => c.rota.endsWith('salvar_registro')).map((c) => c.corpo.p_client_op);
    expect(ops).toHaveLength(2);
    expect(ops[0]).toBe(ops[1]);
    expect(chamadas.estado.tabelas.registros).toHaveLength(1);
  });

  test('área com registro e foto é enviada para validação', async ({ page }) => {
    const chamadas = await simularSupabase(page, 'tecnico');
    await entrar(page);
    await page.waitForResponse((r) => r.url().includes('/rest/v1/estruturas'));
    await page.goto(`/#/rdo/${OBRA}/${dataHoje()}/area/${AREA_ENG}`);
    await page.getByRole('button', { name: 'Novo registro' }).click();
    await preencherProducao(page);
    await page.getByRole('button', { name: 'Salvar' }).click();
    await expect(page.getByTestId('indicador-conexao')).toHaveAttribute('data-estado', 'sincronizado', { timeout: 15000 });
    await page.getByRole('button', { name: 'Enviar para validação' }).click();
    await expect(page.getByText('Área enviada para validação.')).toBeVisible();
    expect(chamadas.some((c) => c.rota.endsWith('enviar_area'))).toBe(true);
    await expect(page.getByText('Pendente de validação').first()).toBeVisible();
  });
});

test.describe('gestão: RDO Geral e relatórios', () => {
  test('consolidar com áreas pendentes exige justificativa', async ({ page }) => {
    const chamadas = await simularSupabase(page, 'admin');
    await entrar(page);
    await expect(page.getByRole('heading', { name: /Olá/ })).toBeVisible();
    // Prepara o dia: Engenharia aprovada, SSO com lançamento ainda não aprovado (área sem atividade não seria pendência)
    const est = chamadas.estado.tabelas;
    est.rdos!.push({ id: 'rdo-x', organizacao_id: ORG, obra_id: OBRA, data: dataHoje(), numero: 7, status: 'em_preenchimento', parcial: false, justificativa: null, versao_atual: 0 });
    est.rdo_areas!.push({ id: 'ra-eng', rdo_id: 'rdo-x', obra_id: OBRA, area_id: AREA_ENG, status: 'aprovado', sem_ocorrencia: false });
    est.rdo_areas!.push({ id: 'ra-sso', rdo_id: 'rdo-x', obra_id: OBRA, area_id: AREA_SSO, status: 'em_preenchimento', sem_ocorrencia: false });
    await page.goto(`/#/rdo/${OBRA}/${dataHoje()}`);
    await expect(page.getByRole('heading', { name: 'TN13-0007' })).toBeVisible();
    await page.getByRole('button', { name: 'Consolidar' }).click();
    const modal = page.getByRole('dialog');
    await expect(modal).toContainText('SSO');
    await modal.getByRole('button', { name: 'Confirmar' }).click();
    await expect(modal.getByText('Informe a justificativa')).toBeVisible();
    expect(chamadas.some((c) => c.rota.endsWith('consolidar_rdo'))).toBe(false);
    await modal.getByLabel('Justificativa').fill('SSO sem acesso à faixa por chuva');
    await modal.getByRole('button', { name: 'Confirmar' }).click();
    await expect(page.getByText('RDO consolidado.')).toBeVisible();
    expect(chamadas.find((c) => c.rota.endsWith('consolidar_rdo'))?.corpo).toMatchObject({ p_rdo: 'rdo-x', p_justificativa: 'SSO sem acesso à faixa por chuva' });
  });

  test('PDF do RDO é gerado e baixado; WhatsApp recebe o resumo', async ({ page }) => {
    const chamadas = await simularSupabase(page, 'admin');
    await entrar(page);
    await expect(page.getByRole('heading', { name: /Olá/ })).toBeVisible();
    const est = chamadas.estado.tabelas;
    est.rdos!.push({ id: 'rdo-x', organizacao_id: ORG, obra_id: OBRA, data: dataHoje(), numero: 3, status: 'consolidado', parcial: false, justificativa: null, versao_atual: 1 });
    est.rdo_areas!.push({ id: 'ra-eng', rdo_id: 'rdo-x', obra_id: OBRA, area_id: AREA_ENG, status: 'aprovado', sem_ocorrencia: false });
    est.registros!.push({ id: 'reg-1', rdo_id: 'rdo-x', rdo_area_id: 'ra-eng', area_id: AREA_ENG, formulario_versao_id: '99999999-9999-4999-8999-999999999999',
      dados: { atividade: 'Fundação', quantidade_executada: 12, unidade: 'm³', efetivo: 8, houve_paralisacao: false }, revisao: 1, autor_id: '77777777-7777-4777-8777-777777777777', criado_em: '2026-12-21T10:00:00Z', excluido_em: null });
    est.anexos!.push({ id: 'an-1', registro_id: 'reg-1', campo_chave: 'fotos', storage_path: 'org/x/foto.jpg', mime: 'image/jpeg', bytes: 1000, excluido_em: null });
    await page.goto(`/#/rdo/${OBRA}/${dataHoje()}`);
    await expect(page.getByRole('heading', { name: 'TN13-0003' })).toBeVisible();
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'PDF' }).click()]);
    expect(download.suggestedFilename()).toBe('RDO_TN13-0003.pdf');
    const caminho = await download.path();
    if (process.env.SALVAR_PDF_E2E) (await import('node:fs')).copyFileSync(caminho!, process.env.SALVAR_PDF_E2E);
    const bytes = (await import('node:fs')).readFileSync(caminho!);
    expect(bytes.subarray(0, 4).toString()).toBe('%PDF');
    expect(bytes.length).toBeGreaterThan(20_000);   // inclui a foto

    await page.evaluate(() => { (window as any).__aberto = null; window.open = (u?: string | URL) => { (window as any).__aberto = String(u); return null; }; delete (navigator as any).share; });
    await page.getByRole('button', { name: 'WhatsApp' }).click();
    await expect.poll(() => page.evaluate(() => (window as any).__aberto)).toContain('https://wa.me/?text=');
    const texto = decodeURIComponent((await page.evaluate(() => (window as any).__aberto)).split('text=')[1]);
    expect(texto).toContain('*RDO TN13-0003*');
    expect(texto).toContain('Engenharia: Aprovado');
  });
});

test.describe('administração: construtor de formulários', () => {
  test('administrador inclui campo e publica nova versão sem programação', async ({ page }) => {
    const chamadas = await simularSupabase(page, 'admin');
    await entrar(page);
    await page.getByRole('link', { name: 'Administração' }).first().click();
    await page.getByRole('link', { name: /Formulários/ }).click();
    await page.getByRole('link', { name: /Produção diária/ }).click();
    await page.getByRole('button', { name: 'Adicionar campo' }).first().click();
    await page.getByLabel('Rótulo (pt-BR)').fill('Clima');
    await page.getByLabel('Tipo de campo').selectOption('selecao');
    await page.getByLabel('Opções (uma por linha)').fill('Sol\nChuva');
    await page.getByRole('button', { name: 'Pré-visualizar' }).click();
    await expect(page.getByRole('radiogroup', { name: 'Clima' })).toBeVisible();
    await page.getByRole('button', { name: 'Publicar' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Publicar' }).click();
    await expect(page.getByText('Nova versão publicada.')).toBeVisible();
    const patch = chamadas.filter((c) => c.metodo === 'PATCH' && c.rota.endsWith('/formularios')).at(-1)!;
    const campo = patch.corpo.rascunho.secoes[0].campos.find((c: any) => c.chave === 'clima');
    expect(campo).toEqual({ chave: 'clima', tipo: 'selecao', rotulo: { 'pt-BR': 'Clima' }, opcoes: ['Sol', 'Chuva'] });
    expect(chamadas.some((c) => c.rota.endsWith('publicar_formulario'))).toBe(true);
    await expect(page.getByText('Publicado v2')).toBeVisible();
  });
});
