import { describe, expect, it } from 'vitest';
import { VAO, arrumarTerreno, casaDoSolo } from './lugares';

const caixas = (quantos: number[]) => arrumarTerreno(quantos).lugares;

describe('a arrumação dos setores no terreno', () => {
  it('põe os setores lado a lado, com os pequenos nos vãos dos grandes', () => {
    // Estufas, horta, várzea, encosta e os sem setor da demonstração
    const { lugares, largura, fundo } = arrumarTerreno([4, 4, 3, 2, 2]);
    expect(lugares.map((l) => [l.x, l.z, l.colunas, l.fileiras])).toEqual([
      [0, 0, 2, 2], [2.55, 0, 2, 2], [0, 2.55, 3, 1], [3.55, 2.55, 1, 2], [0, 4.1, 2, 1],
    ]);
    expect([largura, fundo]).toEqual([4.55, 5.1]);
  });

  it('nunca encosta um setor no outro', () => {
    for (const quantos of [[1], [1, 1], [9, 1, 1, 1], [5, 2, 7, 3, 12, 1, 4], Array.from({ length: 14 }, (_, i) => (i % 6) + 1)]) {
      const l = caixas(quantos);
      l.forEach((a, i) => l.slice(i + 1).forEach((b) => {
        const separados = a.x + a.colunas + VAO <= b.x + 1e-9 || b.x + b.colunas + VAO <= a.x + 1e-9
          || a.z + a.fileiras + VAO <= b.z + 1e-9 || b.z + b.fileiras + VAO <= a.z + 1e-9;
        expect(separados, JSON.stringify([quantos, a, b])).toBe(true);
      }));
    }
  });

  it('dá uma casa para cada solo do setor, dentro dele', () => {
    for (const quantos of [1, 2, 3, 5, 7, 10, 23]) {
      const [l] = caixas([quantos]);
      const casas = Array.from({ length: quantos }, (_, i) => casaDoSolo(l, i));
      expect(new Set(casas.map((c) => `${c.x},${c.z}`)).size).toBe(quantos);
      expect(casas.every((c) => c.x + 1 <= l.x + l.colunas && c.z + 1 <= l.z + l.fileiras)).toBe(true);
    }
  });

  it('mantém uma fazenda grande quase quadrada, para caber na tela', () => {
    const { largura, fundo } = arrumarTerreno(Array.from({ length: 12 }, () => 4));
    expect(Math.max(largura, fundo) / Math.min(largura, fundo)).toBeLessThan(1.6);
  });
});
