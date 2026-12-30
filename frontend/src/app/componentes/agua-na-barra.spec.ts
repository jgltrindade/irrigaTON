import { lugarDaAgua } from './agua-na-barra';

describe('lugarDaAgua', () => {
  const marcas = [{ segundos: 10, x: 40 }, { segundos: 30, x: 100 }, { segundos: 60, x: 160 }];
  const x = (s: number) => lugarDaAgua(s, marcas, 200);

  it('para no meio da duração escolhida', () => {
    expect([10, 30, 60].map(x)).toEqual([40, 100, 160]);
  });

  it('entre duas durações, vai na proporção, e acaba no zero', () => {
    expect([45, 20, 5, 0].map(x)).toEqual([130, 70, 20, 0]);
  });

  it('uma rega mais longa que a última passa dela, sem chegar ao fim', () => {
    expect(x(120)).toBe(180);
    expect(x(300)).toBeGreaterThan(x(120));
    expect(x(3600)).toBeLessThan(200);
  });
});
