import { describe, expect, it } from 'vitest';
import { ondaNaFace } from './onda';

const INSTANTES = [0, 0.37, 1.9, 12.4, 903.2];

describe('a onda na água do bloco', () => {
  it('tem a mesma altura dos dois lados de cada quina, em qualquer instante', () => {
    for (const t of INSTANTES) {
      for (let lado = 0; lado < 4; lado++) {
        // A ponta direita de uma face é a ponta esquerda da anterior na volta
        expect(ondaNaFace(lado, 1, t, 7)).toBeCloseTo(ondaNaFace((lado + 3) % 4, 0, t, 7), 10);
      }
    }
  });

  it('corre, sem passar de uma ondulação leve', () => {
    const alturas = INSTANTES.flatMap((t) => Array.from({ length: 50 }, (_, i) => ondaNaFace(1, i / 49, t, 3)));
    expect(Math.max(...alturas.map(Math.abs))).toBeLessThan(0.035);
    expect(ondaNaFace(1, 0.4, 1, 3)).not.toBeCloseTo(ondaNaFace(1, 0.4, 1.3, 3), 4);
  });
});
