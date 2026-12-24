/**
 * v1.4: efetivo do dia (com cópia do dia anterior e sem internet), comentários
 * do RDO e PDF do RDO Geral no layout da construtora.
 */
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { OBRA, abrirRdo, dataHoje, entrarLogado as entrar, simularSupabase } from './supabase-simulado';

const ontem = () => { const d = new Date(Date.now() - 864e5); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };

test('fiscal copia o efetivo do último dia, ajusta sem internet e a lista sobe ao voltar', async ({ page, context }) => {
  const sim = await simularSupabase(page, 'tecnico');
  sim.estado.tabelas.efetivo_dia!.push(
    { id: 'e1', obra_id: OBRA, data: ontem(), autor_id: '77777777-7777-4777-8777-777777777777', categoria: 'direta', empresa: 'EMPRESA X', descricao: 'MONTADOR', quantidade: 6, ordem: 1, excluido_em: null },
    { id: 'e2', obra_id: OBRA, data: ontem(), autor_id: '77777777-7777-4777-8777-777777777777', categoria: 'equipamento', empresa: 'EMPRESA X', descricao: 'GUINDASTE', quantidade: 1, ordem: 2, excluido_em: null });
  await entrar(page);
  await page.goto(`/#/rdo/${OBRA}/${dataHoje()}`);
  await expect(page.getByRole('heading', { name: 'Efetivo e equipamentos do dia' })).toBeVisible();
  await page.getByRole('button', { name: 'Copiar do último dia' }).click();
  await expect(page.getByTestId('linha-efetivo')).toHaveCount(2);
  await page.waitForLoadState('networkidle');
  await context.setOffline(true);
  await page.getByLabel('Qtd').first().fill('8');
  await page.getByRole('button', { name: 'Adicionar linha' }).click();
  await page.getByLabel('Tipo').last().selectOption({ label: 'Mão de obra indireta' });
  await page.getByLabel('Função').last().fill('Técnico de segurança');
  await page.getByLabel('Qtd').last().fill('1');
  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByTestId('efetivo-resumo')).toContainText('MONTADOR');
  await expect(page.getByTestId('efetivo-resumo')).toContainText('Total mão de obra (indireta + direta): 9');
  await expect(page.getByTestId('efetivo-resumo').getByText('Na fila')).toBeVisible();
  await context.setOffline(false);
  await expect.poll(() => sim.filter((c) => c.rota.endsWith('salvar_efetivo')).length, { timeout: 15000 }).toBe(1);
  expect(sim.find((c) => c.rota.endsWith('salvar_efetivo'))!.corpo.p_linhas).toEqual([
    { categoria: 'direta', empresa: 'EMPRESA X', descricao: 'MONTADOR', quantidade: 8 },
    { categoria: 'equipamento', empresa: 'EMPRESA X', descricao: 'GUINDASTE', quantidade: 1 },
    { categoria: 'indireta', empresa: 'EMPRESA X', descricao: 'Técnico de segurança', quantidade: 1 },
  ]);
});

test('gestor grava comentários e baixa o RDO Geral no layout da construtora', async ({ page }) => {
  const sim = await simularSupabase(page, 'admin');
  const T = sim.estado.tabelas;
  abrirRdo(sim.estado, OBRA, dataHoje());
  Object.assign(T.obras![0], { contrato: 'CT-EXEMPLO-001', cliente: 'Cliente Exemplo', data_ordem_servico: '2025-03-11', inicio_previsto: '2025-03-06', termino_previsto: '2027-02-28', horario_trabalho: '07:00 às 16:00' });
  T.modelos_relatorio!.push({ id: 'm1', organizacao_id: T.obras![0].organizacao_id, obra_id: null, nome: 'Construtora', padrao: true, ativo: true,
    config: { layout: 'construtora', codigo_documento: 'COD-01', revisao_documento: '00', assinaturas: ['Nome Exemplo | Eng. de contratos'] } });
  await entrar(page);
  await page.goto(`/#/rdo/${OBRA}/${dataHoje()}`);
  await page.getByRole('heading', { name: 'Comentários do RDO' }).waitFor();
  await page.getByTestId('comentarios-rdo').locator('..').getByRole('button', { name: 'Editar' }).click();
  await page.getByLabel('Comentários Contratada').fill('Frente parada por chuva às 15h.');
  await page.getByLabel('Comentários Contratante').fill('Ciente.');
  await page.getByRole('button', { name: 'Salvar' }).first().click();
  await expect(page.getByTestId('comentarios-rdo')).toContainText('Frente parada por chuva às 15h.');
  const baixa = page.waitForEvent('download');
  await page.getByRole('button', { name: 'PDF', exact: true }).click();
  const d = await baixa;
  expect(d.suggestedFilename()).toMatch(/^RDO_TN13-0001\.pdf$/);
  const pdf = readFileSync((await d.path())!);
  if (process.env.SALVAR_PDF) await d.saveAs(process.env.SALVAR_PDF);
  expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  expect(sim.find((c) => c.rota.endsWith('salvar_comentarios_rdo'))!.corpo).toMatchObject({ p_contratada: 'Frente parada por chuva às 15h.', p_contratante: 'Ciente.' });
});

test('área já aprovada continua aceitando novo registro (outra torre) pelo "+" do painel', async ({ page }) => {
  const sim = await simularSupabase(page, 'tecnico');
  abrirRdo(sim.estado, OBRA, dataHoje());
  sim.estado.tabelas.rdo_areas!.find((x) => x.area_id && x.id.startsWith('ra-engenharia')).status = 'aprovado';
  await entrar(page);
  await page.goto(`/#/rdo/${OBRA}/${dataHoje()}`);
  await page.getByRole('link', { name: 'Novo registro em Engenharia' }).click();
  await expect(page).toHaveURL(/\/area\/.+\/registro\/.+\?f=/);
  await page.goto(`/#/rdo/${OBRA}/${dataHoje()}/area/${sim.estado.tabelas.rdo_areas!.find((x) => x.id.startsWith('ra-engenharia')).area_id}`);
  await expect(page.getByTestId('novo-registro-topo')).toBeVisible();
  await expect(page.getByText('continua aceitando novos registros do dia')).toBeVisible();
});
