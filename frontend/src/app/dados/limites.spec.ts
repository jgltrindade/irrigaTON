import { describe, expect, it } from 'vitest';
import { LIMITES_PADRAO, descreverUmidade, erroNaUmidade, erroNoPh, limitesDe } from './limites';
import { Solo } from './modelos';

const solo = (extra: Partial<Solo>): Solo =>
  ({ id: 1, nome: 'Solo', setorId: null, limitesDeUmidade: null, faixaDePh: null, cultura: null, limiteDiarioMinutos: null, consideraChuva: true, criadoEm: '', ...extra });

describe('limites do solo', () => {
  it('quem não define os próprios segue o padrão, e umidade e pH são independentes', () => {
    expect(limitesDe(solo({}), LIMITES_PADRAO)).toEqual(LIMITES_PADRAO);
    expect(limitesDe(solo({ faixaDePh: { minimo: 6, maximo: 7 } }), LIMITES_PADRAO))
      .toEqual({ umidade: LIMITES_PADRAO.umidade, ph: { minimo: 6, maximo: 7 } });
  });

  it('descreve com e sem máxima', () => {
    expect(descreverUmidade(LIMITES_PADRAO.umidade)).toBe('mínima 30%, crítica 15% e sem máxima');
    expect(descreverUmidade({ minima: 35.5, critica: 20, maxima: 60 })).toBe('mínima 35,5%, crítica 20% e máxima 60%');
  });

  it('recusa o que não faz sentido, como a API', () => {
    const umidade = (minima: number | null, critica: number | null, maxima: number | null = null) =>
      erroNaUmidade({ minima, critica, maxima }) === null;
    expect([umidade(30, 15), umidade(100, 0), umidade(30, 15, 31)]).toEqual([true, true, true]);
    expect([umidade(null, 15), umidade(30, null), umidade(15, 15), umidade(30, -1), umidade(101, 15), umidade(30, 15, 30), umidade(30, 15, 101)])
      .not.toContain(true);

    const ph = (minimo: number | null, maximo: number | null) => erroNoPh({ minimo, maximo }) === null;
    expect([ph(5.5, 6.5), ph(0, 14)]).toEqual([true, true]);
    expect([ph(null, 6), ph(5, null), ph(6, 6), ph(-1, 6), ph(5, 14.1)]).not.toContain(true);
  });
});
