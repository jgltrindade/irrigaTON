import { describe, expect, it } from 'vitest';
import { efeitoNaRega, resumirChuva } from './chuva';

const REGRAS = { chuvaMinimaMm: 2, probabilidadeMinima: 50 };
const previsao = (chuvaMm: number, probabilidadeMaxima: number | null) =>
  ({ consultadaEm: '2026-01-01T12:00:00Z', horas: 6, chuvaMm, probabilidadeMaxima, porHora: [] });

describe('chuva', () => {
  it('põe a previsão em palavras', () => {
    expect(resumirChuva(previsao(1.4, 45))).toEqual({ titulo: 'Chuva nas próximas 6 h', detalhe: '1,4 mm, até 45% de chance', chove: true });
    expect(resumirChuva(previsao(1.4, null)).detalhe).toBe('1,4 mm');
    expect(resumirChuva(previsao(0, 10)).chove).toBe(false);
    expect(resumirChuva(null).titulo).toBe('Previsão indisponível');
  });

  it('só diz que a regra espera quando a quantidade e a chance bastam', () => {
    expect(efeitoNaRega(previsao(4.2, 70), REGRAS)).toContain('adia a rega');
    expect(efeitoNaRega(previsao(4.2, null), REGRAS)).toContain('adia a rega');
    expect(efeitoNaRega(previsao(4.2, 40), REGRAS)).toContain('rega normalmente');
    expect(efeitoNaRega(previsao(1.4, 90), REGRAS)).toContain('2 mm e 50% de chance');
    expect(efeitoNaRega(null, REGRAS)).toContain('por segurança');
  });
});
