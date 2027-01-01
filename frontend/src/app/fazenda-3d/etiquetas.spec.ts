import { describe, expect, it } from 'vitest';
import { Etiqueta, separar } from './etiquetas';

const etiqueta = (x: number, y: number, ordem: number, largura = 150): Etiqueta => ({ x, y, ordem, largura, altura: 26 });

describe('as etiquetas dos solos', () => {
  it('ficam onde estão quando não se encostam', () => {
    expect(separar([etiqueta(100, 100, 1), etiqueta(300, 100, 2)])).toEqual([0, 0]);
    expect(separar([etiqueta(100, 100, 1), etiqueta(100, 140, 2)])).toEqual([0, 0]);
  });

  it('sobem quando a da frente taparia o nome, e só o bastante para aparecer', () => {
    const [atras, frente] = separar([etiqueta(100, 100, 1), etiqueta(180, 110, 2)]);
    expect(frente).toBe(0);
    expect(100 - atras + 13).toBeLessThanOrEqual(110 - 13);
    expect(atras).toBeLessThan(26);
  });

  it('não caem em cima de outra ao sair de baixo da primeira', () => {
    const lugares = [etiqueta(100, 92, 1), etiqueta(120, 104, 2), etiqueta(140, 112, 3)];
    const sobe = separar(lugares);
    const y = lugares.map((l, i) => l.y - sobe[i]).sort((a, b) => a - b);
    expect(y[1] - y[0]).toBeGreaterThanOrEqual(26);
    expect(y[2] - y[1]).toBeGreaterThanOrEqual(26);
  });

  it('não viram uma torre quando há solos demais no mesmo lugar', () => {
    const sobe = separar(Array.from({ length: 12 }, (_, i) => etiqueta(100, 100, i)));
    expect(Math.max(...sobe)).toBeLessThan(2 * 26);
  });
});
