import { expect, test } from '@playwright/test';
import { AREA_ENG, OBRA, PERFIL_TEC, SOL, entrar, simularSupabase } from './supabase-simulado';

test.describe('autenticação e acesso', () => {
  test('tela de entrada em português, com troca de idioma', async ({ page }) => {
    await simularSupabase(page, 'tecnico');
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Entrar' })).toBeVisible();
    await page.getByRole('button', { name: 'ES' }).click();
    await expect(page.getByRole('heading', { name: 'Ingresar' })).toBeVisible();
    await page.getByRole('button', { name: 'EN' }).click();
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  });

  test('senha errada mostra erro e não entra', async ({ page }) => {
    await simularSupabase(page, 'tecnico', { senhaCorreta: 'outra-senha-1' });
    await entrar(page);
    await expect(page.getByRole('alert')).toContainText('incorretos');
    await expect(page.getByRole('heading', { name: 'Entrar' })).toBeVisible();
  });

  test('cadastro recusa senha fraca antes de chamar o servidor', async ({ page }) => {
    const chamadas = await simularSupabase(page, 'tecnico');
    await page.goto('/#/cadastrar');
    await page.getByLabel('Nome completo').fill('Fulano de Tal');
    await page.getByLabel('E-mail').fill('fulano@teste.local');
    await page.getByLabel('Senha', { exact: true }).fill('123');
    await page.getByLabel('Confirmar senha').fill('123');
    await page.getByRole('button', { name: 'Cadastrar' }).click();
    await expect(page.getByRole('alert')).toContainText('10 caracteres');
    expect(chamadas.some((c) => c.rota === '/auth/v1/signup')).toBe(false);
  });

  test('usuário sem acesso aprovado vê apenas a tela de solicitação', async ({ page }) => {
    await simularSupabase(page, 'sem-acesso');
    await entrar(page);
    await expect(page.getByRole('heading', { name: 'Acesso à organização' })).toBeVisible();
    await expect(page.getByText('Aguardando aprovação', { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Início' })).toHaveCount(0);
    await page.getByLabel('Código da organização').fill('nao-existe');
    await page.getByRole('button', { name: 'Solicitar acesso' }).click();
    await expect(page.getByRole('alert')).toContainText('não encontrado');
  });
});

test.describe('menu e permissões', () => {
  test('técnico não vê o menu de Administração', async ({ page }) => {
    await simularSupabase(page, 'tecnico');
    await entrar(page);
    await expect(page.getByRole('heading', { name: /Olá, Carlos Teste/ })).toBeVisible();
    await expect(page.getByText('TN13').first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'Administração' })).toHaveCount(0);
    await page.goto('/#/admin/acessos');
    // A rota existe, mas os dados vêm do servidor, que nega pela RLS.
    await expect(page.getByRole('link', { name: 'Início' }).first()).toBeVisible();
  });

  test('indicador muda para OFFLINE sem internet', async ({ page, context }) => {
    await simularSupabase(page, 'tecnico');
    await entrar(page);
    const indicador = page.getByTestId('indicador-conexao');
    await expect(indicador).toHaveText(/online|sincronizado/i);
    await context.setOffline(true);
    await expect(indicador).toHaveText(/offline/i);
    await context.setOffline(false);
    await expect(indicador).toHaveText(/online|sincronizado/i);
  });
});

test.describe('administração de acessos', () => {
  test('administrador aprova solicitação com obra, área e perfil', async ({ page }) => {
    const chamadas = await simularSupabase(page, 'admin');
    await entrar(page);
    await page.goto('/#/admin/usuarios');
    await page.getByRole('tab', { name: /Solicitações/ }).click();
    await expect(page.getByText('Joana Campo')).toBeVisible();
    await page.getByRole('button', { name: 'Aprovar' }).click();
    const modal = page.getByRole('dialog');
    await expect(modal).toBeVisible();
    await modal.getByLabel('Obra', { exact: true }).selectOption(OBRA);
    await modal.getByLabel('Área').selectOption(AREA_ENG);
    await modal.getByLabel('Perfil na obra').selectOption(PERFIL_TEC);
    await modal.getByRole('button', { name: 'Aprovar' }).click();
    await expect(page.getByText('Acesso aprovado.')).toBeVisible();
    const rpc = chamadas.find((c) => c.rota === '/rest/v1/rpc/decidir_solicitacao');
    expect(rpc?.corpo).toMatchObject({
      p_solicitacao: SOL, p_aprovar: true,
      p_vinculos: [{ obra_id: OBRA, area_id: AREA_ENG, perfil_id: PERFIL_TEC }],
    });
  });

  test('rejeição exige motivo', async ({ page }) => {
    const chamadas = await simularSupabase(page, 'admin');
    await entrar(page);
    await page.goto('/#/admin/usuarios');
    await page.getByRole('tab', { name: /Solicitações/ }).click();
    await page.getByRole('button', { name: 'Rejeitar' }).click();
    const modal = page.getByRole('dialog');
    await modal.getByRole('button', { name: 'Rejeitar' }).click();
    await expect(modal.getByText('Informe o motivo.')).toBeVisible();
    expect(chamadas.some((c) => c.rota === '/rest/v1/rpc/decidir_solicitacao')).toBe(false);
  });
});
