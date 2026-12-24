import { describe, expect, it } from 'vitest';
import type { Esquema } from '@/lib/esquema';
import { montarModeloIndividual, type EntradaIndividual } from './individual';
import { corpoInformativo, informativoRegistro, progressoAreas, resumoIndividual, resumoWhatsApp, type ModeloRdo } from './modelo';
import { gerarPdf } from './pdf';

const tx = { sim: 'Sim', nao: 'Não', t: (k: string, o?: Record<string, unknown>) => (o ? `${k}:${JSON.stringify(o)}` : k) };

const esquema = {
  secoes: [{ chave: 's', titulo: { 'pt-BR': 'S' }, campos: [
    { chave: 'atividade', tipo: 'texto', rotulo: { 'pt-BR': 'Atividade' } },
    { chave: 'efetivo', tipo: 'numero', rotulo: { 'pt-BR': 'Efetivo' } },
    { chave: 'fotos', tipo: 'fotos', rotulo: { 'pt-BR': 'Fotografias' } },
  ] }],
} as unknown as Esquema;

const entrada = (p: Partial<EntradaIndividual> = {}): EntradaIndividual => ({
  idioma: 'pt-BR', organizacao: 'Organização Teste', obra: { codigo: 'TN99', nome: 'Lote teste' }, numero: 'TN99-0001',
  data: '2026-12-24', dataTexto: '24/12/2026', area: { chave: 'engenharia', nome: { 'pt-BR': 'Engenharia' } },
  status: 'em_preenchimento', semOcorrencia: false, observacao: null,
  usuario: { id: 'eu', nome: 'Fiscal A' }, escopo: 'meus',
  registros: [
    { id: 'r1', versao: 'v1', dados: { atividade: 'Concretagem 1/1', efetivo: 8 }, autorId: null },     // no aparelho
    { id: 'r2', versao: 'v1', dados: { atividade: 'Armação 2/1', efetivo: 5 }, autorId: 'eu' },
    { id: 'r3', versao: 'v1', dados: { atividade: 'Escavação 3/1', efetivo: 4 }, autorId: 'outro' },
  ],
  versoes: { v1: { numero: 1, esquema, formulario: { 'pt-BR': 'Produção diária' } } },
  fotos: [{ registroId: 'r1', chave: 'local:f1', campo: 'fotos', mime: 'image/jpeg' }, { registroId: 'r3', chave: 'org/x.jpg', campo: 'fotos', mime: 'image/jpeg' }],
  producao: [
    { id: 'p1', atividade_id: 'a1', estrutura_id: 'e1', quantidade: 1, observacao: null, autor_id: 'eu' },
    { id: 'p2', atividade_id: 'a1', estrutura_id: 'e2', quantidade: 1, observacao: null, autor_id: 'outro' },
  ],
  atividades: [{ id: 'a1', area_id: 'x', chave: 'conc', nome_i18n: { 'pt-BR': 'Concretagem' }, unidade: 'torre', por_estrutura: true, ordem: 1, ativa: true }],
  estruturas: [{ id: 'e1', numero: '1/1' }, { id: 'e2', numero: '2/1' }],
  ocorrencias: [
    { id: 'o1', organizacao_id: 'g', obra_id: 'ob', area_id: 'x', rdo_id: null, revisao: 1, autor_id: 'eu', criado_em: '', atualizado_em: '',
      tipo: 'pendencia', categoria: 'material', gravidade: 'alta', titulo: 'Falta de stub', descricao: null, data_ocorrencia: '2026-12-24',
      estrutura_id: null, responsavel_id: null, responsavel_nome: 'Contratada', prazo: '2026-12-28', status: 'aberta', retorno: null, concluida_em: null, motivo_cancelamento: null },
    { id: 'o2', organizacao_id: 'g', obra_id: 'ob', area_id: 'x', rdo_id: null, revisao: 1, autor_id: 'eu', criado_em: '', atualizado_em: '',
      tipo: 'ocorrencia', categoria: 'material', gravidade: 'baixa', titulo: 'De ontem', descricao: null, data_ocorrencia: '2026-12-23',
      estrutura_id: null, responsavel_id: null, responsavel_nome: null, prazo: null, status: 'aberta', retorno: null, concluida_em: null, motivo_cancelamento: null },
  ],
  condicoes: [
    { autorId: 'eu', clima_manha: 'bom', clima_tarde: 'chuva', condicao: 'parcial', efetivo: 13, observacao: 'Chuva às 15h' },
    { autorId: 'outro', clima_manha: 'nublado', clima_tarde: 'nublado', condicao: 'praticavel', efetivo: 6, observacao: '' },
  ],
  pessoas: [{ id: 'outro', nome: 'Fiscal B' }],
  naFila: 2, config: null, emitidoEm: '24/12/2026 18:00',
  ...p,
});

describe('relatório individual (v1.2)', () => {
  it('"meus lançamentos": só o que é do fiscal (inclui o que ainda está no aparelho)', () => {
    const m = montarModeloIndividual(entrada(), tx);
    expect(m.areas).toHaveLength(1);
    expect(m.areas[0]!.registros.map((r) => r.linhas[0]!.valor)).toEqual(['Concretagem 1/1', 'Armação 2/1']);
    expect(m.areas[0]!.registros[0]!.fotos).toEqual([{ path: 'local:f1', mime: 'image/jpeg', legenda: 'Fotografias' }]);
    expect(m.producao!.map((p) => p.torre)).toEqual(['1/1']);
    expect(m.ocorrencias!.map((o) => o.titulo)).toEqual(['Falta de stub']);   // só a do dia
    expect(m.condicoes).toHaveLength(1);
    expect(m.condicoes![0]).toMatchObject({ manha: 'cond.clima.bom', tarde: 'cond.clima.chuva', condicao: 'cond.condicaoOp.parcial', efetivo: '13' });
    expect(m.individual).toEqual({ fiscal: 'Fiscal A', area: 'Engenharia', escopo: 'meus', naFila: 2 });
  });

  it('"área inteira": todos os fiscais, com o nome de cada um', () => {
    const m = montarModeloIndividual(entrada({ escopo: 'area' }), tx);
    expect(m.areas[0]!.registros.map((r) => r.autor)).toEqual(['Fiscal A', 'Fiscal A', 'Fiscal B']);
    expect(m.producao).toHaveLength(2);
    expect(m.condicoes!.map((c) => c.fiscal)).toEqual(['Fiscal A', 'Fiscal B']);
  });

  it('WhatsApp: informativo do dia do fiscal, sem depender das outras áreas', () => {
    const txt = resumoIndividual(montarModeloIndividual(entrada(), tx), tx);
    expect(txt.split('\n')[0]).toBe('🏗️*inf.informativo ENGENHARIA*🏗️');
    expect(txt).toContain('*TN99 - Lote teste*');
    expect(txt).toContain('📆 *rel.data:* 24/12/2026 - RDO TN99-0001');
    expect(txt).toContain('🌤️ *cond.titulo:* cond.manha: cond.clima.bom - cond.tarde: cond.clima.chuva - cond.condicaoOp.parcial - cond.efetivo: 13 - Chuva às 15h');
    expect(txt).toContain('*Atividade:* Armação 2/1');
    expect(txt).toContain('*Efetivo:* 5');
    expect(txt).toContain('Falta de stub');
    expect(txt).toContain('👤 *ind.fiscal:* Fiscal A');
    expect(txt).not.toContain('Escavação 3/1');
    expect(txt).not.toContain('rel.areasAprovadas');
    expect(txt).not.toContain('ind.naFila');   // assunto interno do app, não vai para o grupo
  });

  it('dia sem lançamentos gera aviso em vez de texto vazio', () => {
    const txt = resumoIndividual(montarModeloIndividual(entrada({ registros: [], producao: [], ocorrencias: [], condicoes: [], naFila: 0 }), tx), tx);
    expect(txt).toContain('ind.vazio');
  });

  it('PDF individual: título, área, fiscal e assinatura do fiscal; sem quadro de áreas nem histórico', () => {
    const m = montarModeloIndividual(entrada(), tx);
    const doc = gerarPdf(m, {}, tx, false);
    const bruto = doc.output();
    expect(bruto).toContain('IND.TITULOMEU - ENGENHARIA');
    expect(bruto).toContain('ind.fiscal - Engenharia');   // cargo na assinatura
    expect(bruto).toContain('COND.TITULO');
    expect(bruto).toContain('Armação 2/1');
    expect(bruto).not.toContain('REL.SITUACAOAREAS');
    expect(bruto).not.toContain('REL.HISTORICO');
    expect(bruto).toContain('pdfc.fotoIndisponivel');     // foto local não carregada no teste: moldura com aviso, sem travar
  });
});

describe('informativo de um registro (modelos usados nos grupos)', () => {
  const campo = (chave: string, tipo: string, rotulo: string, extra: object = {}) => ({ chave, tipo, rotulo: { 'pt-BR': rotulo }, ...extra });
  const modeloCom = (area: string, nomeArea: string, esq: object, dados: Record<string, unknown>) => montarModeloIndividual(entrada({
    area: { chave: area, nome: { 'pt-BR': nomeArea } }, obra: { codigo: 'LT05', nome: 'LT 230 kV Exemplo' }, dataTexto: '17/12/2026',
    registros: [{ id: 'x', versao: 'vx', dados, autorId: 'eu' }], fotos: [],
    versoes: { vx: { numero: 1, esquema: { secoes: [{ chave: 's', titulo: {}, campos: esq }] } as unknown as Esquema, formulario: { 'pt-BR': 'Informativo' } } },
  }), tx);

  it('SSO: checklist em ✅, empresa, líder e local, como no grupo', () => {
    const m = modeloCom('sso', 'SSO', [
      campo('atividade', 'texto', 'Atividade'), campo('empresa', 'texto', 'Empresa'), campo('torre', 'estrutura', 'Torre / estrutura'),
      campo('local', 'texto', 'Local'), campo('inspecoes', 'selecao_multipla', 'Inspeção de SSO', { opcoes: ['Verificação da APR', 'Verificação do DDS'] }),
      campo('lider', 'texto', 'Líder de equipe da empresa')],
      { atividade: 'Reaterro e compactação de pré-moldados', empresa: 'Empresa X', torre: 'e1', local: 'Acesso pela estrada vicinal',
        inspecoes: ['Verificação da APR', 'Verificação do DDS'], lider: 'Encarregado Exemplo' });
    const txt = informativoRegistro(m, m.areas[0]!.registros[0]!, tx);
    expect(txt).toBe([
      '🔵*inf.informativo SSO*🔵', '', '*LT05 - LT 230 kV Exemplo*',
      '📌*inf.local:* 1/1 - Acesso pela estrada vicinal',
      '*Atividade:* Reaterro e compactação de pré-moldados', '*Empresa:* Empresa X', '',
      '🎯*Inspeção de SSO:*', '✅ Verificação da APR', '✅ Verificação do DDS', '',
      '👷 *Líder de equipe da empresa:* Encarregado Exemplo', '',
      '📆 *rel.data:* 17/12/2026', '👤 *ind.fiscal:* Fiscal A',
    ].join('\n'));
  });

  it('Engenharia/subestação: atividades uma por linha viram lista; avanço com %', () => {
    const m = modeloCom('engenharia', 'Engenharia', [
      campo('torre', 'estrutura', 'Torre / estrutura'), campo('atividades', 'texto_longo', 'Atividades (uma por linha, com % se em andamento)'),
      campo('situacao', 'selecao', 'Situação', { opcoes: ['Concluído', 'Em andamento'] }), campo('percentual', 'numero', 'Avanço (%)'), campo('equipe', 'texto', 'Equipe / encarregado')],
      { torre: 'e2', atividades: 'Montagem mecânica das chaves\n- Armários de comando: 85%', situacao: 'Em andamento', percentual: 85, equipe: 'Equipe A' });
    const txt = informativoRegistro(m, m.areas[0]!.registros[0]!, tx);
    expect(txt).toContain('📌*inf.local:* 2/1');
    expect(txt).toContain('*Atividades:*\n• Montagem mecânica das chaves\n• Armários de comando: 85%');
    expect(txt).toContain('*Avanço:* 85%');
    expect(txt).toContain('👷 *Equipe / encarregado:* Equipe A');
    expect(corpoInformativo({ formulario: 'f', versao: 1, autor: 'a', fotos: [], linhas: [{ rotulo: 'Houve desvio?', valor: 'Não', tipo: 'sim_nao' }] }, tx)).toEqual(['*Houve desvio?* Não']);
  });
});

describe('progresso e RDO Geral sem travar', () => {
  it('conta só as áreas com atividade', () => {
    const p = progressoAreas([
      { status: 'aprovado' }, { status: 'nao_iniciado', sem_ocorrencia: false }, { status: 'pendente_validacao' },
      { status: 'nao_iniciado', sem_ocorrencia: false }, { status: 'aprovado', sem_ocorrencia: true },
    ]);
    expect(p).toMatchObject({ comAtividade: 3, aprovadas: 2, semAtividade: 2 });
    expect(p.pendentes).toHaveLength(1);
  });

  it('WhatsApp geral: área sem atividade não aparece como pendência', () => {
    const m: ModeloRdo = {
      organizacao: 'O', obraCodigo: 'TN99', obraNome: 'Lote', numero: 'TN99-0001', data: '24/12/2026', status: 'em_preenchimento', statusTexto: 'Em preenchimento',
      parcial: false, justificativa: null, versao: 0, emitidoEm: 'agora', historico: [],
      areas: [
        { nome: 'Engenharia', status: 'aprovado', statusTexto: 'Aprovada', semOcorrencia: false, observacao: null, motivoDevolucao: null, registros: [] },
        { nome: 'Logística', status: 'nao_iniciado', statusTexto: 'Não iniciada', semOcorrencia: false, observacao: null, motivoDevolucao: null, registros: [], semAtividade: true },
      ],
      condicoes: [{ area: 'Engenharia', fiscal: 'Fiscal A', manha: 'Bom', tarde: 'Bom', condicao: 'Praticável', efetivo: '9', observacao: null }],
    };
    const txt = resumoWhatsApp(m, tx);
    expect(txt).toContain('rel.areasAprovadas: 1/1');
    expect(txt).toContain('rel.semAtividade: Logística');
    expect(txt).not.toContain('rel.pendencias');
    expect(txt).toContain('Engenharia (Fiscal A): cond.manha: Bom');
  });
});
