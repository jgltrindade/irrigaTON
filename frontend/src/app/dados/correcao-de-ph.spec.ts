import { describe, expect, it } from 'vitest';
import { descreverCorrecao, descreverOnde, ondeCorrige } from './correcao-de-ph';
import { EstadoDaCorrecao } from './modelos';

const faixa = { minimo: 5.5, maximo: 6.8 };

describe('correção do pH', () => {
  it('diz de onde em diante corrige, só nos lados que o corretor alcança', () => {
    const onde = (corretor: 'Baixar' | 'Subir' | 'Ambos' | null, tolerancia: number | null = 0.3) =>
      descreverOnde(ondeCorrige(faixa, tolerancia, corretor));
    expect(onde('Ambos')).toBe('abaixo de 5,2 ou acima de 7,1');
    expect(onde('Baixar')).toBe('acima de 7,1');
    expect(onde('Subir')).toBe('abaixo de 5,2');
    expect(onde(null)).toBe('');
    expect(onde('Ambos', null)).toBe('');
  });

  it('conta em palavras cada situação que a API manda', () => {
    const texto = (situacao: EstadoDaCorrecao['situacao'], mais: Partial<EstadoDaCorrecao> = {}) => {
      const t = descreverCorrecao({ situacao, sentido: null, ate: null, hoje: 1, ...mais }, 'acima de 7,1', 4);
      return `${t.tom}: ${t.titulo}`;
    };
    const ate = '2026-12-19T12:00:00Z';
    expect(texto('NaFaixa')).toBe('bom: Não precisa');
    expect(texto('PertoDaFaixa')).toBe('neutro: Ainda não precisa');
    expect(texto('Pronta', { sentido: 'Baixar' })).toBe('andamento: Pronta para baixar o pH');
    expect(texto('Corrigindo', { sentido: 'Subir' })).toBe('andamento: Subindo o pH agora');
    expect(texto('Esperando', { ate })).toBe('neutro: Esperando fazer efeito');
    expect(texto('SemConfirmacao', { ate })).toBe('atencao: O corretor não confirmou');
    // Serve também para quem nem respondeu: não dá para dizer que ele regou
    expect(descreverCorrecao({ situacao: 'SemConfirmacao', sentido: null, ate, hoje: 1 }, '', 4).texto).toContain('O irrigador não disse se dosou');
    expect(texto('LimiteDoDia', { hoje: 4 })).toBe('atencao: Limite de correções do dia');
    expect(texto('SemLeitura')).toBe('atencao: Travada: sem leitura de pH');
    expect(texto('SemCorretor')).toBe('atencao: Fora do alcance do corretor');
  });
});
