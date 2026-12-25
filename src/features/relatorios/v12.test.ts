import { describe, expect, it } from 'vitest';
import { progressoAreas, resumoWhatsApp, type ModeloRdo } from './modelo';

const tx = { sim: 'Sim', nao: 'Não', t: (k: string, o?: Record<string, unknown>) => (o ? `${k}:${JSON.stringify(o)}` : k) };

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
    expect(txt).toContain('dia.naoInformado: Logística');   // silêncio não vira "sem atividade"
    expect(txt).not.toContain('rel.pendencias');
    expect(txt).toContain('cond.manha: Bom');
  });
});
