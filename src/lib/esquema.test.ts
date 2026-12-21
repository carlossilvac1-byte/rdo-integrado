import { describe, expect, it } from 'vitest';
import { chaveDoRotulo, limparOcultos, validar, validarEsquema, type Esquema } from './esquema';

const esquema: Esquema = {
  secoes: [{
    chave: 's', titulo: { 'pt-BR': 'S' }, campos: [
      { chave: 'atividade', tipo: 'selecao', rotulo: { 'pt-BR': 'Atividade' }, obrigatorio: true, opcoes: ['Fundação', 'Montagem'] },
      { chave: 'qtd', tipo: 'numero', rotulo: { 'pt-BR': 'Qtd' }, obrigatorio: true, min: 0, max: 100 },
      { chave: 'parou', tipo: 'sim_nao', rotulo: { 'pt-BR': 'Parou?' }, obrigatorio: true },
      { chave: 'motivo', tipo: 'texto_longo', rotulo: { 'pt-BR': 'Motivo' }, obrigatorio: true, visivel_se: { campo: 'parou', igual: true } },
      { chave: 'hora', tipo: 'hora', rotulo: { 'pt-BR': 'Hora' } },
      { chave: 'fotos', tipo: 'fotos', rotulo: { 'pt-BR': 'Fotos' }, obrigatorio: true, min: 2, max: 3 },
    ],
  }],
};

describe('validação de dados (espelho do servidor)', () => {
  it('aponta obrigatórios, limites, opção e fotos', () => {
    const e = validar(esquema, { atividade: 'X', qtd: 101, hora: '25:00' }, { fotos: 1 });
    expect(e.map((x) => `${x.chave}:${x.mensagem}`)).toEqual([
      'atividade:opcaoInvalida', 'qtd:maximo:100', 'parou:obrigatorio', 'hora:horaInvalida', 'fotos:minAnexos:2',
    ]);
  });
  it('campo condicional só é exigido quando visível', () => {
    const base = { atividade: 'Fundação', qtd: 5 };
    expect(validar(esquema, { ...base, parou: false }, { fotos: 2 })).toEqual([]);
    expect(validar(esquema, { ...base, parou: true }, { fotos: 2 }).map((x) => x.chave)).toEqual(['motivo']);
  });
  it('limparOcultos remove valor de campo oculto e vazios', () => {
    expect(limparOcultos(esquema, { atividade: 'Fundação', parou: false, motivo: 'velho', hora: '' }))
      .toEqual({ atividade: 'Fundação', parou: false });
  });
});

describe('validação de esquema', () => {
  it('detecta chave repetida, sem opções e condição para campo posterior', () => {
    const ruim: Esquema = { secoes: [{ chave: 's', titulo: { 'pt-BR': 'S' }, campos: [
      { chave: 'a', tipo: 'selecao', rotulo: { 'pt-BR': 'A' }, visivel_se: { campo: 'b', igual: true } },
      { chave: 'b', tipo: 'sim_nao', rotulo: { 'pt-BR': 'B' } },
      { chave: 'b', tipo: 'texto', rotulo: { 'pt-BR': '' } },
    ] }] };
    expect(validarEsquema(ruim)).toEqual(['semOpcoes:a', 'condicaoInvalida:a', 'chaveRepetida:b', 'semRotulo:b']);
  });
  it('gera chave a partir do rótulo', () => {
    expect(chaveDoRotulo('Horas trabalhadas')).toBe('horas_trabalhadas');
    expect(chaveDoRotulo('Nº da NF / Série')).toBe('no_da_nf_serie');
    expect(chaveDoRotulo('1ª etapa')).toBe('campo_1a_etapa');
  });
});
