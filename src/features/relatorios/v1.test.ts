import { describe, expect, it } from 'vitest';
import { configEfetiva, modeloVigente, type ModeloRelatorio } from './config';
import { aplicarConfig, resumoProducao, resumoWhatsApp, type ModeloRdo } from './modelo';

const tx = { sim: 'Sim', nao: 'Não', t: (k: string, o?: Record<string, unknown>) => (o ? `${k}:${JSON.stringify(o)}` : k) };
const base = (): ModeloRdo => ({
  organizacao: 'EDP', obraCodigo: 'TN13', obraNome: 'Lote 13', numero: 'TN13-0001', data: '24/12/2026', status: 'consolidado', statusTexto: 'Consolidado',
  parcial: false, justificativa: null, versao: 1, emitidoEm: 'agora', historico: [], idioma: 'pt-BR',
  areas: [{ chave: 'engenharia', nome: 'Engenharia', status: 'aprovado', statusTexto: 'Aprovada', semOcorrencia: false, observacao: null, motivoDevolucao: null, registros: [] },
    { chave: 'sso', nome: 'SSO', status: 'aprovado', statusTexto: 'Aprovada', semOcorrencia: true, observacao: null, motivoDevolucao: null, registros: [] }],
  producao: [
    { area: 'Engenharia', atividade: 'Escavação', unidade: 'torre', torre: 'T-001', quantidade: 1, quantidadeTexto: '1', observacao: null },
    { area: 'Engenharia', atividade: 'Escavação', unidade: 'torre', torre: 'T-002', quantidade: 1, quantidadeTexto: '1', observacao: null },
    { area: 'Engenharia', atividade: 'Lançamento', unidade: 'km', torre: null, quantidade: 2.5, quantidadeTexto: '2,5', observacao: null }],
  ocorrencias: [{ tipo: 'Pendência', titulo: 'Falta stub', categoria: 'Material', gravidade: 'Alta', gravidadeChave: 'alta', status: 'Aberta', area: 'SSO', prazo: null, responsavel: null }],
});

describe('modelos de relatório', () => {
  it('sem modelo: tudo ligado, 2 fotos por linha', () => {
    const c = configEfetiva(null);
    expect(c.secoes).toMatchObject({ registros: true, fotos: true, atividades: true, ocorrencias: true, historico: true, assinaturas: true });
    expect(c.fotos_por_linha).toBe(2);
  });
  it('assinaturas preenchidas ligam a seção quando ela não foi definida', () => {
    expect(configEfetiva({ assinaturas: ['Fiscal', ' '] })).toMatchObject({ assinaturas: ['Fiscal'], secoes: { assinaturas: true } });
    expect(configEfetiva({ assinaturas: ['Fiscal'], secoes: { assinaturas: false } }).secoes.assinaturas).toBe(false);
  });
  it('modelo da obra vence o da organização; inativo é ignorado', () => {
    const m = (p: Partial<ModeloRelatorio>): ModeloRelatorio => ({ id: Math.random().toString(), obra_id: null, nome: 'x', padrao: true, ativo: true, config: {}, ...p });
    const l = [m({ nome: 'org' }), m({ nome: 'obra', obra_id: 'ob1' }), m({ nome: 'inativo', obra_id: 'ob2', ativo: false })];
    expect(modeloVigente(l, 'ob1')?.nome).toBe('obra');
    expect(modeloVigente(l, 'ob2')?.nome).toBe('org');
    const c = [...l, m({ nome: 'construtora', construtora_id: 'c1' })];
    expect(modeloVigente(c, 'ob2', 'c1')?.nome).toBe('construtora');
    expect(modeloVigente(c, 'ob1', 'c1')?.nome).toBe('obra');       // o da obra vence
    expect(modeloVigente(c, 'ob2', 'c2')?.nome).toBe('org');        // o de outra construtora não vale
  });
  it('filtra áreas e o que pertence a elas', () => {
    const m = aplicarConfig({ ...base(), config: configEfetiva({ areas: ['engenharia'] }) });
    expect(m.areas.map((a) => a.nome)).toEqual(['Engenharia']);
    expect(m.ocorrencias).toHaveLength(0);
    expect(m.producao).toHaveLength(3);
  });
  it('produção agrupada por atividade com torres', () => {
    expect(resumoProducao(base().producao!)).toEqual([
      { atividade: 'Escavação', unidade: 'torre', total: 2, torres: ['T-001', 'T-002'] },
      { atividade: 'Lançamento', unidade: 'km', total: 2.5, torres: [] }]);
  });
  it('WhatsApp traz produção e ocorrências conforme o modelo', () => {
    const texto = resumoWhatsApp(aplicarConfig(base()), tx);
    expect(texto).toContain('• Escavação: T-001, T-002 (2 torre)');
    expect(texto).toContain('• Lançamento: 2,5 km');
    expect(texto).toContain('*menu.ocorrencias*: 1');
    const sem = resumoWhatsApp(aplicarConfig({ ...base(), config: configEfetiva({ secoes: { producao: false, ocorrencias: false } }) }), tx);
    expect(sem).not.toContain('Escavação');
    expect(sem).not.toContain('menu.ocorrencias');
  });
});
