/**
 * v1.2: relatório individual do fiscal (PDF + WhatsApp) sem internet e sem
 * depender das outras áreas; condições do dia; RDO Geral só para quem pode.
 */
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { AREA_ENG, AREA_SSO, OBRA, abrirRdo, dataHoje, entrarLogado as entrar, simularSupabase } from './supabase-simulado';

/** Sem compartilhamento nativo: o PDF baixa e o WhatsApp abre por link (capturado aqui). */
async function capturarCompartilhamento(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
    Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true });
    (window as unknown as { __aberto: string[] }).__aberto = [];
    window.open = ((u: string) => { (window as unknown as { __aberto: string[] }).__aberto.push(u); return null; }) as typeof window.open;
  });
}
const textoWhatsApp = async (page: Page) => {
  const urls = await page.evaluate(() => (window as unknown as { __aberto: string[] }).__aberto);
  const u = urls.at(-1) ?? '';
  return decodeURIComponent(u.replace('https://wa.me/?text=', ''));
};

test.describe('relatório individual do fiscal', () => {
  test('sem internet: condições + produção, PDF e WhatsApp saem do aparelho; depois tudo sobe', async ({ page, context }) => {
    await capturarCompartilhamento(page);
    const chamadas = await simularSupabase(page, 'tecnico');
    await entrar(page);
    await page.waitForResponse((r) => r.url().includes('/rest/v1/atividades'));
    await page.goto(`/#/rdo/${OBRA}/${dataHoje()}/area/${AREA_ENG}`);
    await expect(page.getByRole('heading', { name: 'Condições do dia' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Relatório do dia' })).toBeVisible();
    // Fiscal não escolhe "área inteira": vê só os próprios lançamentos
    await expect(page.getByRole('button', { name: 'Área inteira' })).toHaveCount(0);
    await page.waitForLoadState('networkidle');

    await context.setOffline(true);
    await expect(page.getByTestId('indicador-conexao')).toHaveAttribute('data-estado', 'offline');
    await page.getByTestId('editar-condicoes').click();
    await page.getByLabel('Clima manhã').selectOption({ label: 'Bom' });
    await page.getByLabel('Clima tarde').selectOption({ label: 'Chuva' });
    await page.getByLabel('Condição de trabalho').selectOption({ label: 'Praticável em parte' });
    await page.getByLabel('Efetivo na frente (pessoas)').fill('13');
    await page.getByLabel('Observação').fill('Chuva às 15h');
    await page.getByRole('button', { name: 'Salvar' }).click();
    await expect(page.getByTestId('condicoes-resumo')).toContainText('Praticável em parte');
    await expect(page.getByTestId('condicoes-resumo').getByText('Na fila')).toBeVisible();

    await page.getByRole('button', { name: 'Lançar produção' }).click();
    await page.getByLabel('Atividade').selectOption({ label: 'Escavação de fundações (torre)' });
    await page.getByLabel('Torre', { exact: true }).selectOption({ label: 'T-001' });
    await page.getByRole('dialog').getByRole('button', { name: 'Salvar' }).click();
    await expect(page.getByTestId('lista-producao')).toContainText('Torre T-001');

    await page.getByRole('button', { name: 'Enviar por WhatsApp' }).click();
    await expect.poll(() => textoWhatsApp(page)).toContain('Relatório individual do fiscal - Engenharia');
    const txt = await textoWhatsApp(page);
    expect(txt).toContain('Fiscal: Carlos Teste');
    expect(txt).toContain('Clima manhã: Bom - Clima tarde: Chuva - Praticável em parte - Efetivo: 13 - Chuva às 15h');
    expect(txt).toContain('Escavação de fundações: T-001');
    expect(txt).toContain('2 itens ainda não enviados');
    expect(txt).not.toContain('Áreas aprovadas');

    const baixa = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Gerar PDF' }).click();
    const d = await baixa;
    expect(d.suggestedFilename()).toMatch(/^RDO_TN13_\d{4}-\d{2}-\d{2}_Engenharia_Carlos_Teste\.pdf$/);
    const pdf = readFileSync((await d.path())!);
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(chamadas.filter((c) => /salvar_condicoes|salvar_producao/.test(c.rota))).toHaveLength(0);

    await context.setOffline(false);
    await expect(page.getByTestId('indicador-conexao')).toHaveAttribute('data-estado', 'sincronizado', { timeout: 15000 });
    await expect.poll(() => chamadas.filter((c) => c.rota.endsWith('salvar_condicoes')).length).toBe(1);
    expect(chamadas.find((c) => c.rota.endsWith('salvar_condicoes'))!.corpo).toMatchObject({
      p_obra: OBRA, p_area: AREA_ENG, p_dados: { clima_manha: 'bom', clima_tarde: 'chuva', condicao: 'parcial', efetivo: 13, observacao: 'Chuva às 15h' } });
    await expect(page.getByTestId('condicoes-resumo').getByText('Na fila')).toHaveCount(0);
  });

  test('painel do fiscal: só as áreas dele e sem o PDF do RDO Geral', async ({ page }) => {
    const sim = await simularSupabase(page, 'tecnico');
    abrirRdo(sim.estado, OBRA, dataHoje());
    await entrar(page);
    await page.goto(`/#/rdo/${OBRA}/${dataHoje()}`);
    await expect(page.getByRole('heading', { name: 'Minhas áreas' })).toBeVisible();
    await expect(page.getByTestId('area-engenharia')).toBeVisible();
    await expect(page.getByTestId('area-sso')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'RDO Geral' })).toHaveCount(0);
    await expect(page.getByText('Seu relatório do dia (PDF e WhatsApp) fica dentro de cada área')).toBeVisible();
  });
});

test.describe('RDO Geral sem travar', () => {
  test('administrador: área sem atividade não conta como pendente nem pede justificativa', async ({ page }) => {
    const sim = await simularSupabase(page, 'admin');
    abrirRdo(sim.estado, OBRA, dataHoje());
    const T = sim.estado.tabelas;
    T.rdo_areas!.find((x) => x.area_id === AREA_ENG).status = 'aprovado';
    expect(T.rdo_areas!.find((x) => x.area_id === AREA_SSO).status).toBe('nao_iniciado');
    await entrar(page);
    await page.goto(`/#/rdo/${OBRA}/${dataHoje()}`);
    await expect(page.getByTestId('progresso')).toHaveText('1 de 1 áreas com atividade aprovadas');
    await expect(page.getByTestId('area-sso')).toContainText('Sem atividade no dia');
    await expect(page.getByRole('button', { name: 'PDF' })).toBeVisible();
    await page.getByRole('button', { name: 'Consolidar' }).click();
    await expect(page.getByRole('dialog')).toContainText('1 sem atividade no dia, sem necessidade de justificativa');
    await expect(page.getByRole('dialog').getByLabel('Justificativa')).toHaveCount(0);
  });

  test('administrador escolhe "Área inteira" no relatório da área', async ({ page }) => {
    await capturarCompartilhamento(page);
    await simularSupabase(page, 'admin');
    await entrar(page);
    await page.goto(`/#/rdo/${OBRA}/${dataHoje()}/area/${AREA_ENG}`);
    await page.getByRole('button', { name: 'Área inteira' }).click();
    await expect(page.getByRole('button', { name: 'Área inteira' })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Enviar por WhatsApp' }).click();
    await expect.poll(() => textoWhatsApp(page)).toContain('Relatório da área - Engenharia');
    expect(await textoWhatsApp(page)).toContain('Nenhum lançamento no dia.');
  });
});
