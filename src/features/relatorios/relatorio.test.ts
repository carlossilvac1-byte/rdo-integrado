import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ModeloRdo, Textos } from './modelo';
import { aplicarConfig, linhasDoRegistro, resumoWhatsApp } from './modelo';
import { configEfetiva } from './config';
import { gerarPdf } from './pdf';
import ptBR from '@/i18n/locales/pt-BR.json';
import type { Esquema } from '@/lib/esquema';

const t = (k: string, o: Record<string, unknown> = {}) => {
  let v: any = ptBR; for (const p of k.split('.')) v = v?.[p] ?? v?.[`${p}_${o.count === 1 ? 'one' : 'other'}`];
  return String(v ?? k).replace(/\{\{(\w+)\}\}/g, (_, n) => String(o[n] ?? ''));
};
const tx: Textos = { sim: 'Sim', nao: 'Não', t };
const jpg = (n: string) => `data:image/jpeg;base64,${readFileSync(`tests/fixtures/${n}`).toString('base64')}`;

const esquema: Esquema = { secoes: [{ chave: 's', titulo: { 'pt-BR': 'S' }, campos: [
  { chave: 'atividade', tipo: 'selecao', rotulo: { 'pt-BR': 'Atividade' }, opcoes: ['Fundação'] },
  { chave: 'torre', tipo: 'estrutura', rotulo: { 'pt-BR': 'Torre' } },
  { chave: 'qtd', tipo: 'numero', rotulo: { 'pt-BR': 'Quantidade executada' }, unidade: 'm³' },
  { chave: 'parou', tipo: 'sim_nao', rotulo: { 'pt-BR': 'Houve paralisação?' } },
  { chave: 'obs', tipo: 'texto_longo', rotulo: { 'pt-BR': 'Observações' } },
  { chave: 'fotos', tipo: 'fotos', rotulo: { 'pt-BR': 'Fotografias' } },
] }] };

function modelo(): ModeloRdo {
  const linhas = linhasDoRegistro(esquema, { atividade: 'Fundação', torre: 't1', qtd: 12.5, parou: false,
    obs: 'Concretagem do tubulão T-001 concluída. Equipe de 8 pessoas, betoneira e vibrador. Sem intercorrências. '.repeat(3) },
    (c) => c.rotulo['pt-BR']!, tx, [{ id: 't1', numero: 'T-001' }]);
  const reg = (n: number) => ({ formulario: 'Produção diária', versao: 1, autor: 'Técnico Eng', linhas,
    fotos: [{ path: `p${n}a`, legenda: 'Fotografias', mime: 'image/jpeg' }, { path: `p${n}b`, legenda: 'Fotografias', mime: 'image/jpeg' }, { path: 'faltando', legenda: 'Fotografias', mime: 'image/jpeg' }] });
  return {
    organizacao: 'EDP Transmissão', obraCodigo: 'TN13', obraNome: 'Lote 13 — LT 500 kV Colinas–Ribeiro Gonçalves', numero: 'TN13-0042',
    data: '21/12/2026', status: 'consolidado', statusTexto: 'Consolidado', parcial: true, justificativa: 'Chuva forte: Meio Ambiente sem acesso à faixa.',
    versao: 2, emitidoEm: '21/12/2026 18:40',
    areas: [
      { nome: 'Engenharia', status: 'aprovado', statusTexto: 'Aprovado', semOcorrencia: false, observacao: null, motivoDevolucao: null, registros: [reg(1), reg(2), reg(3)] },
      { nome: 'SSO — Segurança e Saúde Ocupacional', status: 'aprovado', statusTexto: 'Aprovado', semOcorrencia: true, observacao: 'Sem atividade de campo', motivoDevolucao: null, registros: [] },
      { nome: 'Meio Ambiente', status: 'devolvido', statusTexto: 'Devolvido', semOcorrencia: false, observacao: null, motivoDevolucao: 'Faltou foto da área de supressão', registros: [] },
      { nome: 'Logística', status: 'nao_iniciado', statusTexto: 'Não iniciado', semOcorrencia: false, observacao: null, motivoDevolucao: null, registros: [] },
    ],
    historico: [
      { em: '21/12 09:10', alvo: 'Engenharia', de: 'Em preenchimento', para: 'Pendente de validação', ator: 'Técnico Eng', justificativa: null },
      { em: '21/12 10:02', alvo: 'Meio Ambiente', de: 'Pendente de validação', para: 'Devolvido', ator: 'Coord. MA', justificativa: 'Faltou foto da área de supressão' },
      { em: '21/12 18:30', alvo: 'RDO', de: 'Em preenchimento', para: 'Consolidado', ator: 'Gestor', justificativa: 'Chuva forte' },
    ],
  };
}

const imagens = Object.fromEntries([1, 2, 3].flatMap((n) => [
  [`p${n}a`, { dataUrl: jpg('foto-paisagem.jpg'), w: 1200, h: 800 }],
  [`p${n}b`, { dataUrl: jpg('foto-retrato.jpg'), w: 700, h: 1000 }],
]));

describe('relatório do RDO', () => {
  it('PDF tem várias páginas, cabeçalho, numeração "x de y" e fotos numeradas', () => {
    const doc = gerarPdf(modelo(), imagens, tx, false);
    const paginas = doc.getNumberOfPages();
    expect(paginas).toBeGreaterThan(1);
    const bruto = doc.output();
    expect(bruto).toContain(`Página ${paginas} de ${paginas}`);
    expect(bruto).toContain('TN13-0042');
    expect(bruto).toContain('RDO - RELATÓRIO DIÁRIO DE OBRA');
    expect(bruto).toContain('Imagem 6: Fotografias');
    expect(bruto).toContain('Imagem 7: Fotografias');      // a 7ª está indisponível: moldura com aviso, numerada
    expect(bruto).toContain('Foto indisponível');
    if (process.env.SALVAR_PDF) writeFileSync(process.env.SALVAR_PDF, Buffer.from(doc.output('arraybuffer')));
  });

  it('resumo de WhatsApp traz status, pendências e destaques', () => {
    const txt = resumoWhatsApp(modelo(), tx);
    expect(txt).toContain('*RDO TN13-0042*');
    expect(txt).toContain('Áreas aprovadas: 2/4');
    expect(txt).toContain('*Pendências*: Meio Ambiente, Logística');
    expect(txt).toContain('Atividade Fundação; Torre T-001; Quantidade executada 12,5 m³');
    expect(txt).toContain('SSO — Segurança e Saúde Ocupacional: Aprovado - Sem ocorrência');
  });

  it('PDF v1.0 segue o modelo: título, 3 fotos por linha, produção, ocorrências, assinaturas e rodapé', () => {
    const m = aplicarConfig({ ...modelo(), idioma: 'pt-BR',
      config: configEfetiva({ titulo: 'Relatório Diário de Obra - Fiscalização', subtitulo: 'Frente de fundações', rodape: 'Documento controlado EDP',
        fotos_por_linha: 3, assinaturas: ['Fiscal EDP', 'Construtora'], secoes: { historico: false } }),
      producao: [
        { area: 'Engenharia', atividade: 'Escavação de fundações', unidade: 'torre', torre: 'T-001', quantidade: 1, quantidadeTexto: '1', observacao: null },
        { area: 'Engenharia', atividade: 'Lançamento de cabos', unidade: 'km', torre: null, quantidade: 2.5, quantidadeTexto: '2,5', observacao: null }],
      ocorrencias: [{ tipo: 'Pendência', titulo: 'Falta de stub na T-002', categoria: 'Material', gravidade: 'Alta', gravidadeChave: 'alta', status: 'Aberta', area: 'Engenharia', prazo: '29/12/2026', responsavel: 'Construtora' }] });
    const doc = gerarPdf(m, imagens, tx, false);
    const bruto = doc.output();
    for (const texto of ['Relatório Diário de Obra - Fiscalização', 'FRENTE DE FUNDAÇÕES', 'PRODUÇÃO DO DIA', 'Escavação de fundações', '2,5',
      'Falta de stub na T-002', 'Fiscal EDP', 'Construtora', 'Documento controlado EDP', 'Imagem 6: Fotografias']) expect(bruto).toContain(texto);
    expect(bruto).not.toContain('HISTÓRICO');
    if (process.env.SALVAR_PDF_V1) writeFileSync(process.env.SALVAR_PDF_V1, Buffer.from(doc.output('arraybuffer')));
  });
});
