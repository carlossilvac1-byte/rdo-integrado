/**
 * v1.2: relatório individual do fiscal (PDF + WhatsApp) sem internet e sem
 * depender das outras áreas; condições do dia; RDO Geral só para quem pode.
 */
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { AREA_ENG, AREA_SSO, OBRA, VERSAO_ENG, abrirRdo, dataHoje, entrarLogado as entrar, simularSupabase } from './supabase-simulado';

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
    await expect(page.getByTestId('previa-informativo')).toContainText('INFORMATIVO ENGENHARIA');
    await page.getByRole('button', { name: 'Compartilhar no WhatsApp' }).click();
    await expect.poll(() => textoWhatsApp(page)).toContain('*INFORMATIVO ENGENHARIA*');
    const txt = await textoWhatsApp(page);
    expect(txt).toContain('*TN13 - Lote 13*');
    expect(txt).toContain('👤 *Fiscal:* Carlos Teste');
    expect(txt).toContain('🌤️ *Condições do dia:* Clima manhã: Bom - Clima tarde: Chuva - Praticável em parte - Efetivo: 13 - Chuva às 15h');
    expect(txt).toContain('Escavação de fundações: T-001');
    expect(txt).not.toContain('Áreas aprovadas');
    await page.keyboard.press('Escape');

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
    await page.getByRole('button', { name: 'Compartilhar no WhatsApp' }).click();
    await expect.poll(() => textoWhatsApp(page)).toContain('*INFORMATIVO ENGENHARIA*');
    const txt = await textoWhatsApp(page);
    expect(txt).toContain('Nenhum lançamento no dia.');
    expect(txt).toContain('👤 *Fiscal:* Todos os fiscais da área');
  });

  test('um registro vira uma mensagem com as fotos dele anexadas', async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __share: { text?: string; files?: number; nomes?: string[] }[] };
      w.__share = [];
      Object.defineProperty(navigator, 'canShare', { value: (d: { files?: File[] }) => Boolean(d.files?.length), configurable: true });
      Object.defineProperty(navigator, 'share', { value: async (d: { text?: string; files?: File[] }) => { w.__share.push({ text: d.text, files: d.files?.length ?? 0, nomes: d.files?.map((f) => f.name) }); }, configurable: true });
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => undefined }, configurable: true });
    });
    const sim = await simularSupabase(page, 'admin');
    const rdo = abrirRdo(sim.estado, OBRA, dataHoje());
    const T = sim.estado.tabelas;
    const ra = T.rdo_areas!.find((x) => x.area_id === AREA_ENG);
    ra.status = 'em_preenchimento';
    T.registros!.push({ id: 'reg-1', rdo_id: rdo, rdo_area_id: ra.id, area_id: AREA_ENG, formulario_versao_id: VERSAO_ENG, revisao: 1, autor_id: 'outro',
      dados: { atividade: 'Fundação', quantidade_executada: 4, unidade: 'm³', efetivo: 7 }, criado_em: '2026-12-24T12:00:00Z', atualizado_em: '2026-12-24T12:00:00Z', excluido_em: null });
    T.anexos!.push({ id: 'anx-1', registro_id: 'reg-1', campo_chave: 'fotos', storage_path: 'org/x/obra/y/registro/reg-1/f1.jpg', mime: 'image/jpeg', bytes: 1000, excluido_em: null });
    await entrar(page);
    await page.goto(`/#/rdo/${OBRA}/${dataHoje()}/area/${AREA_ENG}`);
    await page.getByRole('button', { name: 'Enviar este registro com as fotos' }).click();
    await expect(page.getByTestId('fotos-informativo')).toHaveText(/1 foto será anexada/);
    await expect(page.getByTestId('previa-informativo')).toContainText('*Atividade:* Fundação');
    await page.getByRole('button', { name: 'Compartilhar no WhatsApp' }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __share: unknown[] }).__share.length)).toBe(1);
    const [enviado] = await page.evaluate(() => (window as unknown as { __share: { text: string; files: number; nomes: string[] }[] }).__share);
    expect(enviado!.files).toBe(1);
    expect(enviado!.nomes).toEqual(['foto_01.jpg']);
    expect(enviado!.text).toMatch(/^🏗️\*INFORMATIVO ENGENHARIA\*🏗️/);
    await expect(page.getByText('O texto também ficou copiado')).toBeVisible();
  });
});
