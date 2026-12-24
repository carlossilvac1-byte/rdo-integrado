import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { somarEfetivo } from '@/lib/efetivo';
import { climaRdo, compararCodigo, dataCurta, diasRestantes, unidadeRdo, type ModeloConstrutora } from './construtora';
import { gerarPdfConstrutora } from './pdfConstrutora';

const tx = { sim: 'Sim', nao: 'Não', t: (k: string, o?: Record<string, unknown>) => (o ? `${k}:${JSON.stringify(o)}` : k) };

export const exemplo = (): ModeloConstrutora => ({
  organizacao: 'Construtora Exemplo', numero: '37', data: '14/08/26', diaSemana: 'sexta-feira',
  contrato: 'CT-EXEMPLO-001', dataOs: '11/03/25', projeto: 'LT 500 kV Exemplo A - Exemplo B C1', inicio: '06/03/25', cliente: 'Cliente Exemplo', termino: '31/08/26', duracaoRestante: '17',
  linha: 'LT99 - LT 500 kV Exemplo A - Exemplo B C1',
  clima: { manha: 'bom', tarde: 'parcial', pluviometria: '--', horario: '07:00 às 16:00' },
  efetivo: somarEfetivo([
    { categoria: 'indireta', empresa: 'Empresa X', descricao: 'Técnico de segurança', quantidade: 2 },
    { categoria: 'indireta', empresa: 'Empresa X', descricao: 'Encarregado administrativo', quantidade: 1 },
    { categoria: 'direta', empresa: 'Empresa X', descricao: 'Ajudante geral', quantidade: 11 },
    { categoria: 'direta', empresa: 'empresa x ', descricao: 'ajudante geral', quantidade: 3 },
    { categoria: 'direta', empresa: 'Empresa X', descricao: 'Montador', quantidade: 6 },
    { categoria: 'equipamento', empresa: 'Empresa X', descricao: 'Retroescavadeira 4x4', quantidade: 1 },
  ]),
  atividades: [
    { codigo: '1.1', grupo: 'CANTEIRO DE OBRAS', nome: 'Armação, forma e concretagem de pré-moldados', unidade: '--', quantidade: '--', descricao: '' },
    { codigo: '10.1', grupo: 'MONTAGEM AUTOPORTANTE', nome: 'Pré-montagem', unidade: 'Tr', quantidade: '2', descricao: '28/1, 23/1' },
    { codigo: '10.3', grupo: 'MONTAGEM AUTOPORTANTE', nome: 'Içamento e montagem manual', unidade: 'Tr', quantidade: '1', descricao: '22/2 - Içamento concluído' },
    { codigo: '11.4.2', grupo: 'LANÇAMENTO | CONDUTOR', nome: 'Lançamento', unidade: 'Km', quantidade: '2,5', descricao: '' },
  ],
  impedimentos: [{ rotulo: 'Emb. fundiário', torres: 1, pct: '25,0%' }], totalImpedidas: 1, totalLiberadas: 3, totalTorres: 4,
  comentarioContratada: 'Instalação de defensa em andamento na 28/1.', comentarioContratante: 'Ciente.',
  fiscalizacao: ['SSO - Informativo SSO (Fiscal Exemplo): Atividade: Reaterro; Empresa: Empresa X'],
  ocorrencias: [{ titulo: 'Pendência: Falta de stub', area: 'Engenharia', gravidade: 'Alta', status: 'Aberta', prazo: '28/12/2026' }],
  assinaturas: [{ nome: 'Nome Exemplo', cargo: 'Eng. de contratos - Contratada' }, { nome: 'Outro Exemplo', cargo: 'Fiscal - Contratante' }],
  fotos: [{ path: 'a', legenda: 'Engenharia - Torre 22/2' }, { path: 'b', legenda: 'SSO - Reaterro' }],
  codigo: 'COD-EXEMPLO-01', revisao: '00', status: 'Consolidado - v1',
});

describe('RDO no layout da construtora (v1.4)', () => {
  it('clima: vale o pior do dia nas caixas Bom/Parcial/Chuva', () => {
    expect(climaRdo(['bom', 'bom'])).toBe('bom');
    expect(climaRdo(['bom', 'nublado'])).toBe('parcial');
    expect(climaRdo(['nublado', 'chuva_forte', null])).toBe('chuva');
    expect(climaRdo([null, ''])).toBeNull();
  });
  it('itens em ordem numérica; unidades e datas como no RDO', () => {
    expect(['11.4.2', '2.1', '10.1', '1.1', '11.1.1'].sort(compararCodigo)).toEqual(['1.1', '2.1', '10.1', '11.1.1', '11.4.2']);
    expect([unidadeRdo('torre'), unidadeRdo('km'), unidadeRdo('un')]).toEqual(['Tr', 'Km', '--']);
    expect(dataCurta('2026-08-14')).toBe('14/08/26');
    expect(diasRestantes('2026-08-14', '2026-08-31')).toBe('17');
    expect(diasRestantes('2026-09-14', '2026-08-31')).toBe('0');
    expect(diasRestantes('2026-08-14', null)).toBe('--');
  });
  it('efetivo somado por empresa + função (maiúsculas, sem espaços)', () => {
    const e = exemplo().efetivo;
    expect(e.find((x) => x.descricao === 'AJUDANTE GERAL')).toEqual({ categoria: 'direta', empresa: 'EMPRESA X', descricao: 'AJUDANTE GERAL', quantidade: 14 });
  });
  it('PDF traz cabeçalho do contrato, efetivo, atividades por item, impedimentos, comentários e rodapé com código', () => {
    const doc = gerarPdfConstrutora(exemplo(), {}, tx, false);
    const b = doc.output();
    for (const t of ['pdfc.titulo', 'CT-EXEMPLO-001', 'pdfc.maoIndireta', 'AJUDANTE GERAL', 'pdfc.totalIndDir: 23', 'MONTAGEM AUTOPORTANTE',
      'Içamento e montagem manual', '28/1, 23/1', 'pdfc.totalLiberadas', 'Ciente.', 'Nome Exemplo', 'pdfc.codigo: COD-EXEMPLO-01', 'pdfc.fotoIndisponivel']) {
      expect(b).toContain(t);
    }
    if (process.env.AMOSTRA_PDF) writeFileSync(process.env.AMOSTRA_PDF, Buffer.from(gerarPdfConstrutora(exemplo(), {}, tx).output('arraybuffer')));
  });
});
