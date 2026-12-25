import { expect, test } from '@playwright/test';
import { AREA_ENG, AREA_SSO, OBRA, ORG, dataHoje, entrar, simularSupabase } from './supabase-simulado';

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
    await page.getByRole('button', { name: /Salvar e finalizar/ }).click();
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
