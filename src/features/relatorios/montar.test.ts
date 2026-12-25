import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import ptBR from '@/i18n/locales/pt-BR.json';
import type { Area, Estrutura, Obra, Rdo, RdoArea } from '@/lib/dados';
import type { RegistroDia } from '@/lib/dia';
import type { Esquema } from '@/lib/esquema';
import type { Ocorrencia } from '@/lib/ocorrencias';
import type { Atividade } from '@/lib/producao';
import type { Nucleo } from '@/offline/db';
import { configEfetiva, type ConfigRelatorio } from './config';
import { informativoRegistro, resumoIndividual, resumoWhatsApp, type Textos } from './modelo';
import { montarModelo, type EntradaDocumento } from './montar';
import { gerarPdf, type ImagemRel } from './pdf';

const t = (k: string, o: Record<string, unknown> = {}) => {
  let v: any = ptBR; for (const p of k.split('.')) v = v?.[p] ?? v?.[`${p}_${o.count === 1 ? 'one' : 'other'}`];
  return String(v ?? k).replace(/\{\{(\w+)\}\}/g, (_, n) => String(o[n] ?? ''));
};
const tx: Textos = { sim: 'Sim', nao: 'Não', t };
const AREAS = [['engenharia', 'Engenharia'], ['sso', 'SSO'], ['meio_ambiente', 'Meio Ambiente'], ['infraestrutura', 'Infraestrutura'], ['qualidade', 'Qualidade'], ['logistica', 'Logística']] as const;
const esquema = { secoes: [{ chave: 's', titulo: {}, campos: [
  { chave: 'houve_desvio', tipo: 'sim_nao', rotulo: { 'pt-BR': 'Houve desvio?' } }, { chave: 'fotos', tipo: 'fotos', rotulo: { 'pt-BR': 'Fotos' } }, { chave: 'documentos', tipo: 'documentos', rotulo: { 'pt-BR': 'Documentos' } }] }] } as unknown as Esquema;
const atv = (id: string, codigo: string, grupo: string, nome: string, unidade: string, por_estrutura: boolean, catalogo = 'lt', area_id = 'engenharia'): Atividade =>
  ({ id, area_id, chave: id, nome_i18n: { 'pt-BR': nome }, unidade, por_estrutura, ordem: 1, ativa: true, grupo, codigo, catalogo });
const reg = (id: string, area_id: string, nucleo: Nucleo | null, autorId: string | null = 'eu', dados = {}): RegistroDia => ({ id, area_id, versao: 'v1', dados, nucleo, revisao: 1, autorId, criado: 0 });
const oc = (id: string, area_id: string, p: Partial<Ocorrencia>): Ocorrencia => ({ id, organizacao_id: 'g', obra_id: 'ob', area_id, rdo_id: null, revisao: 1, autor_id: 'eu', criado_em: '', atualizado_em: '', tipo: 'ocorrencia', categoria: 'material', gravidade: 'alta',
  titulo: 'Falta de material', descricao: null, data_ocorrencia: '2026-12-24', estrutura_id: null, responsavel_id: null, responsavel_nome: 'Contratada', prazo: '2026-12-28', status: 'aberta', retorno: null, concluida_em: null, motivo_cancelamento: null, ...p });

export function entrada(p: Partial<EntradaDocumento> = {}, config: ConfigRelatorio = {}): EntradaDocumento {
  return {
    idioma: 'pt-BR', emitidoEm: '24/12/2026 18:00', organizacao: 'Organização Exemplo', projeto: null, data: '2026-12-24', dataTexto: '24/12/2026', numero: 'LT99-0037',
    obra: { id: 'ob', codigo: 'LT99', nome: 'LT 500 kV Exemplo A - Exemplo B C1', contrato: 'CT-EXEMPLO-001', cliente: 'Cliente Exemplo', data_ordem_servico: '2025-03-11', inicio_previsto: '2025-03-06', termino_previsto: '2026-12-31', horario_trabalho: '07:00 às 16:00', catalogo: 'lt' } as Obra,
    rdo: { id: 'r', status: 'em_preenchimento', versao_atual: 0, parcial: false, justificativa: null } as Rdo,
    rdoAreas: [{ area_id: 'engenharia', status: 'aprovado', enviado_por: 'eu', enviado_em: '2026-12-24T19:00:00Z', aprovado_por: 'coord', aprovado_em: '2026-12-24T20:00:00Z' }, { area_id: 'infraestrutura', status: 'aprovado', sem_ocorrencia: true }] as unknown as RdoArea[],
    areas: AREAS.map(([chave, nome], ordem) => ({ id: chave, chave, nome_i18n: { 'pt-BR': nome }, descricao_i18n: {}, icone: '', ordem, ativa: true })) as Area[],
    dia: { clima_manha: 'bom', clima_tarde: 'chuva', condicao: 'parcial', pluviometria_mm: 12.5, observacoes_gerais: 'Acesso principal liberado às 9h.', 'sem_ocorrencia:sso': true, comentario_contratada: 'Instalação de defensa em andamento.', comentario_contratante: 'Ciente.' },
    efetivo: [{ categoria: 'indireta', empresa: 'Empresa X', descricao: 'Técnico de segurança', quantidade: 2 }, { categoria: 'direta', empresa: 'Empresa X', descricao: 'Montador', quantidade: 6 }, { categoria: 'direta', empresa: 'Empresa X', descricao: 'Ajudante geral', quantidade: 11 }, { categoria: 'equipamento', empresa: 'Empresa X', descricao: 'Retroescavadeira 4x4', quantidade: 1 }],
    registros: [
      reg('r1', 'engenharia', { atividade_id: 'esc', estrutura_id: 't1', situacao: 'concluida', descricao: 'Escavação do tubulão central', empresa: 'Empresa X', efetivo: 8 }),
      reg('r2', 'engenharia', { atividade_id: 'esc', estrutura_id: 't2', situacao: 'em_andamento' }, 'outro'),
      reg('r3', 'engenharia', { atividade_id: 'lan', situacao: 'concluida', quantidade_executada: 2.5, quantidade_planejada: 3, unidade: 'km' }),
      reg('r4', 'sso', { atividade_id: 'esc', estrutura_id: 't1', situacao: 'concluida', descricao: 'Inspeção de SSO na escavação' }, 'eu', { houve_desvio: false }),
      reg('r5', 'logistica', { atividade_texto: 'Recebimento de ferragens', situacao: 'concluida', quantidade_executada: 4, unidade: 'un' }),
    ],
    producaoAntiga: [], anexos: [{ id: 'a1', registro_id: 'r1', campo_chave: 'fotos', storage_path: 'foto-eng', mime: 'image/jpeg', bytes: 1 }, { id: 'a2', registro_id: 'r1', campo_chave: 'documentos', storage_path: 'doc-eng', mime: 'application/pdf', bytes: 1 }, { id: 'a3', registro_id: 'r4', campo_chave: 'fotos', storage_path: 'foto-sso', mime: 'image/jpeg', bytes: 1 }],
    fotosLocais: [{ id: 'f1', registro_id: 'r3', campo: 'fotos', mime: 'image/jpeg' }], anexosOcorrencias: [],
    ocorrencias: [oc('o1', 'engenharia', {}), oc('o2', 'qualidade', { tipo: 'impedimento', impedimento: 'fundiario', titulo: 'Embargo do proprietário', torres_afetadas: 3 }), oc('o3', 'logistica', { status: 'cancelada', titulo: 'Lançada por engano' })],
    trechos: [], estruturas: [{ id: 't1', obra_id: 'ob', numero: '1/1' }, { id: 't2', obra_id: 'ob', numero: '2/1' }, { id: 't3', obra_id: 'ob', numero: '3/1', impedimento: 'ambiental' }, ...Array.from({ length: 7 }, (_, i) => ({ id: `x${i}`, obra_id: 'ob', numero: `${i + 4}/1` }))] as Estrutura[],
    atividades: [atv('esc', '5.1', 'FUNDAÇÕES', 'Escavação', 'torre', true), atv('con', '5.2', 'FUNDAÇÕES', 'Concretagem', 'torre', true), atv('lan', '11.4.2', 'LANÇAMENTO | CONDUTOR', 'Lançamento', 'km', false), atv('sec', '1.1', 'PÁTIO', 'Transporte', 'torre', true, 'secc')],
    versoes: { v1: { numero: 1, esquema, formulario: { 'pt-BR': 'Atividade' } } }, pessoas: [{ id: 'outro', nome: 'Fiscal B' }, { id: 'coord', nome: 'Coordenador C' }], usuario: { id: 'eu', nome: 'Fiscal A' },
    naFila: 0, config: configEfetiva(config), logos: { organizacao: 'logo-org', construtora: 'logo-con' }, ...p,
  };
}
const semCompressao = (e: EntradaDocumento, area: string | null, imagens: Record<string, ImagemRel> = {}) => gerarPdf(montarModelo(e, { area }, tx), imagens, tx, false).output();

describe('montagem do relatório (v2.0)', () => {
  it('tabela: torre só conta concluída, em andamento vai na descrição e a mesma atividade citada por outra área não duplica', () => {
    const m = montarModelo(entrada(), { area: null }, tx);
    const l = m.blocos![0]!.atividades;
    const esc = l.find((x) => x.codigo === '5.1')!;
    expect(esc).toMatchObject({ quantidade: '1', unidade: 'Tr' });
    expect(esc.descricao).toContain('1/1'); expect(esc.descricao).toContain('Em andamento: 2/1');
    expect(esc.descricao).not.toContain('SSO');
    expect(l.find((x) => x.codigo === '11.4.2')).toMatchObject({ quantidade: '2,5', planejada: '3', unidade: 'Km' });
    expect(l.find((x) => x.nome === 'Recebimento de ferragens')).toMatchObject({ grupo: 'OUTRAS ATIVIDADES - LOGÍSTICA', quantidade: '4' });
    expect(l.some((x) => x.codigo === '5.2')).toBe(false);                       // só o executado
    const c = montarModelo(entrada({}, { catalogo_completo: true }), { area: null }, tx).blocos![0]!.atividades;
    expect(c.find((x) => x.codigo === '5.2')).toMatchObject({ quantidade: '--' }); // lista completa da obra
    expect(c.some((x) => x.nome === 'Transporte')).toBe(false);                   // sem itens de outra lista
  });

  it('blocos: cada parte da obra com sua lista e seus comentários', () => {
    const e = entrada({ trechos: [{ id: 'b1', obra_id: 'ob', nome: 'LINHA', ordem: 1, catalogo: null }, { id: 'b2', obra_id: 'ob', nome: 'SECCIONAMENTO', ordem: 2, catalogo: 'secc' }],
      registros: [reg('r1', 'engenharia', { atividade_id: 'sec', estrutura_id: 't1', situacao: 'concluida', trecho_id: 'b2' }), reg('r2', 'engenharia', { atividade_id: 'esc', estrutura_id: 't2', situacao: 'concluida' })],
      dia: { 'comentario:b2:contratada': 'Só do seccionamento' } }, { catalogo_completo: true });
    const b = montarModelo(e, { area: null }, tx).blocos!;
    expect(b.map((x) => x.nome)).toEqual(['LINHA', 'SECCIONAMENTO', 'Sem bloco definido']);
    expect(b[0]!.atividades.map((a) => a.codigo)).toEqual(['5.1', '5.2', '11.4.2']);
    expect(b[1]!.atividades).toMatchObject([{ codigo: '1.1', quantidade: '1' }]);
    expect(b[1]!.contratada).toBe('Só do seccionamento');
  });

  it('silêncio não vira "sem ocorrência"; cancelada não aparece; impedimento soma torres', () => {
    const m = montarModelo(entrada(), { area: null }, tx);
    const de = (k: string) => m.areas.find((a) => a.chave === k)!;
    expect([de('engenharia').ocorrencias, de('sso').ocorrencias, de('meio_ambiente').ocorrencias, de('logistica').ocorrencias]).toEqual(['ha', 'nenhuma', 'nao_informado', 'nao_informado']);
    expect([de('meio_ambiente').semAtividade, de('infraestrutura').semAtividade, de('infraestrutura').semOcorrencia]).toEqual([true, false, true]);
    expect(m.ocorrencias!.map((o) => o.titulo)).toEqual(['Falta de material', 'Embargo do proprietário']);
    expect(m.impedimentos!.linhas.map((x) => x.torres)).toEqual([0, 3, 0, 0, 1]);
    const vazio = montarModelo(entrada({ registros: [], ocorrencias: [], dia: {}, efetivo: [], rdoAreas: [] }), { area: null }, tx);
    expect(vazio.efetivo).toBeNull();
    const bruto = gerarPdf(vazio, {}, tx, false).output();
    expect(bruto).toContain('Não informado'); expect(bruto).not.toContain('Nenhuma ocorrência');
  });

  it('campos dispensados pelo administrador somem do relatório', () => {
    const linhas = (c: ConfigRelatorio) => montarModelo(entrada({}, c), { area: 'engenharia' }, tx).areas[0]!.registros[0]!.linhas.map((l) => l.chave);
    expect(linhas({})).toEqual(expect.arrayContaining(['empresa', 'descricao', 'efetivo']));
    expect(linhas({ campos_ocultos: ['empresa', 'descricao'] })).not.toEqual(expect.arrayContaining(['empresa']));
  });

  it('"somente os meus": tira o lançamento do colega', () => {
    const m = montarModelo(entrada(), { area: 'engenharia', soMeus: true }, tx);
    expect(m.areas[0]!.registros.map((r) => r.id)).toEqual(['r1', 'r3']);
    expect(m.individual).toMatchObject({ fiscal: 'Fiscal A', escopo: 'meus' });
  });

  it('WhatsApp da atividade e do dia saem do mesmo modelo', () => {
    const m = montarModelo(entrada(), { area: 'engenharia' }, tx);
    const r = informativoRegistro(m, m.areas[0]!.registros[0]!, tx);
    expect(r).toContain('🏗️*INFORMATIVO ENGENHARIA*🏗️'); expect(r).toContain('📌*Local:* 1/1'); expect(r).toContain('*Situação:* Concluída'); expect(r).toContain('📆 *Data:* 24/12/2026');
    expect(resumoIndividual(m, tx)).toContain('Falta de material');
    const g = resumoWhatsApp(montarModelo(entrada(), { area: null }, tx), tx);
    expect(g).toContain('Não informado: Meio Ambiente, Qualidade'); expect(g).toContain('Nenhuma ocorrência (declarado): SSO');
  });
});

describe('PDFs (v2.0)', () => {
  const marca: Record<string, string[]> = { engenharia: ['Escavação do tubulão central', 'Falta de material'], sso: ['Inspeção de SSO na escavação'], meio_ambiente: [], infraestrutura: [], qualidade: ['Embargo do proprietário'], logistica: ['Recebimento de ferragens'] };
  it.each(AREAS)('PDF individual de %s traz só os registros da área', (area) => {
    const b = semCompressao(entrada(), area);
    expect(b).toContain(`RELATÓRIO DA ÁREA - ${AREAS.find((a) => a[0] === area)![1].toUpperCase()}`);
    for (const x of marca[area]!) expect(b).toContain(x);
    for (const [outra, xs] of Object.entries(marca)) if (outra !== area) for (const x of xs) expect(b).not.toContain(x);
    expect(b).toContain('CT-EXEMPLO-001'); expect(b).toContain('SITUAÇÃO DE VALIDAÇÃO'); expect(b).toContain('ASSINATURAS');
    expect(b).not.toContain('MÃO DE OBRA'); expect(b).not.toContain('IMPEDIMENTOS DA CONSTRUÇÃO');
  });

  it('Geral traz todas as partes', () => {
    const b = semCompressao(entrada(), null);
    // Texto quebrado em duas linhas na tabela: compara sem as quebras do PDF
    const corrido = b.replace(/\) Tj\s+(?:T\* |[-\d.]+ [-\d.]+ Td\s*)*\(/g, ' ');
    expect(['MÃO DE OBRA INDIRETA', 'MONTADOR', 'RETROESCAVADEIRA 4X4', 'TOTAL INDIRETA / DIRETA: 19', 'ATIVIDADES EXECUTADAS', 'IMPEDIMENTOS DA CONSTRUÇÃO', 'Instalação de defensa em andamento.', 'Ciente.', 'Acesso principal liberado',
      'Coordenador C', 'Contratante', ...Object.values(marca).flat()].filter((x) => !b.includes(x) && !corrido.includes(x))).toEqual([]);
  });

  it('logomarcas entram no cabeçalho; sem arquivo, sai o nome da organização', () => {
    const px = { dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', w: 300, h: 100, formato: 'PNG' as const };
    const com = semCompressao(entrada(), null, { 'logo-org': px, 'logo-con': px });
    expect((com.match(/\/Subtype \/Image/g) ?? []).length).toBeGreaterThan(0); expect(com).not.toContain('(Organização Exemplo)');
    expect(semCompressao(entrada(), null)).toContain('Organização Exemplo');
    expect(montarModelo(entrada({}, { layout: 'construtora' }), { area: null }, tx).logos).toEqual({ esquerda: 'logo-con', direita: 'logo-org' });
    expect(montarModelo(entrada({}, { logo_path: 'logo-mod', logo_construtora: false }), { area: null }, tx).logos).toEqual({ esquerda: 'logo-mod', direita: null });
  });

  it('dia cheio: muitas páginas, com numeração "x de y" e fotos numeradas', () => {
    const muitos = Array.from({ length: 40 }, (_, i) => reg(`m${i}`, AREAS[i % 6]![0], { atividade_id: 'esc', estrutura_id: `x${i % 7}`, situacao: 'concluida', descricao: `Serviço ${i + 1}. ${'Descrição longa do serviço executado em campo. '.repeat(5)}` }));
    const img = (n: string, w: number, h: number): ImagemRel => ({ dataUrl: `data:image/jpeg;base64,${readFileSync(`tests/fixtures/${n}`).toString('base64')}`, w, h });
    const imagens = { h: img('foto-paisagem.jpg', 1200, 800), v: img('foto-retrato.jpg', 700, 1000) };
    const e = entrada({ registros: muitos, anexos: muitos.flatMap((r, i) => [{ id: `h${i}`, registro_id: r.id, campo_chave: 'fotos', storage_path: 'h', mime: 'image/jpeg', bytes: 1 }, ...(i % 3 ? [] : [{ id: `v${i}`, registro_id: r.id, campo_chave: 'fotos', storage_path: 'v', mime: 'image/jpeg', bytes: 1 }])]) });
    const doc = gerarPdf(montarModelo(e, { area: null }, tx), imagens, tx, false);
    const n = doc.getNumberOfPages(); const b = doc.output();
    expect(n).toBeGreaterThan(5); expect(b).toContain(`Página ${n} de ${n}`); expect(b).toContain('Imagem 54:');
    if (process.env.AMOSTRAS) {
      const salvar = (nome: string, ent: EntradaDocumento, area: string | null) => writeFileSync(`${process.env.AMOSTRAS}/${nome}.pdf`, Buffer.from(gerarPdf(montarModelo(ent, { area }, tx), { ...imagens, 'foto-eng': imagens.h, 'foto-sso': imagens.v, 'local:f1': imagens.h }, tx).output('arraybuffer')));
      salvar('cheio', e, null); salvar('geral', entrada(), null); salvar('construtora', entrada({}, { layout: 'construtora', codigo_documento: 'DOC-01', revisao_documento: '00', assinaturas: ['Nome Exemplo|Eng. de contratos', 'Outro Exemplo|Fiscal'] }), null);
      for (const [a] of AREAS) salvar(`area_${a}`, entrada(), a);
    }
  });
});
