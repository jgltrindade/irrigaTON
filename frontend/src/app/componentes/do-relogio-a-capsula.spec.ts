import { describe, expect, it } from 'vitest';
import { MOSTRADOR, Palco, Peca, abertura, camadas, casasDaTroca, faltaDeslizar, ponta } from './do-relogio-a-capsula';

const PALCO: Palco = {
  largura: 390,
  dial: { x: 30, y: 0, escala: 0.945 },
  fila: { x: 42, y: 135, passo: 50, largura: 43, altura: 260 },
  // A de agora é maior, com o pé na mesma linha das outras
  agora: { x: 40, y: 125, largura: 47, altura: 280 },
};
const pecas = (primeira: number): Peca[] =>
  Array.from({ length: 12 }, (_, i) => ({ tempo: 'sol', casa: primeira + i, vaoAntes: false, vaoDepois: false }));

/** A caixa em volta do desenho de uma hora. */
function caixa(d: string) {
  const pontos = d.slice(1, -1).split('L').map((p) => p.split(' ').map(Number));
  const [xs, ys] = [pontos.map((p) => p[0]), pontos.map((p) => p[1])];
  return { esquerda: Math.min(...xs), direita: Math.max(...xs), topo: Math.min(...ys), pe: Math.max(...ys) };
}

describe('do relógio à cápsula', () => {
  // O relógio pode começar em qualquer posição do mostrador
  for (const primeira of [0.5, 1.5, 6.5, 11.5]) {
    const todas = pecas(primeira);
    const fim = casasDaTroca(todas, PALCO);

    it(`começa no anel, com a primeira hora na casa ${primeira}`, () => {
      const { cx, cy } = { cx: 30 + 0.945 * 175, cy: 0.945 * 158 };
      for (const p of todas) {
        const { esquerda, direita, topo, pe } = caixa(camadas(p, 0, todas[0], PALCO)[0].d);
        const angulo = (p.casa * Math.PI) / 6;
        expect(abertura(p, 0)).toBe(0);
        expect(Math.abs((esquerda + direita) / 2 - (cx + 0.945 * 112 * Math.sin(angulo)))).toBeLessThan(9);
        expect(Math.abs((topo + pe) / 2 - (cy - 0.945 * 112 * Math.cos(angulo)))).toBeLessThan(9);
      }
    });

    it(`termina com as cápsulas à vista no lugar exato, a partir da casa ${primeira}`, () => {
      expect(faltaDeslizar(fim, todas[0], PALCO)).toBe(0);
      for (const [i, p] of todas.entries()) {
        const x = 42 + i * 50;
        if (x - 21.5 > 390) continue;
        const c = caixa(camadas(p, fim, todas[0], PALCO)[0].d);
        const certo = i ? [x - 21.5, x + 21.5, 5, 265] : [16.5, 63.5, -15, 265];
        [c.esquerda, c.direita, c.topo, c.pe].forEach((v, n) => expect(v).toBeCloseTo(certo[n], 0));
      }
    });
  }

  it('a divisória entre dois tempos avança no meio do anel e volta a ser reta na cápsula', () => {
    const { dentro, fora } = MOSTRADOR;
    expect([ponta(dentro), ponta(fora)]).toEqual([0, 0]);
    expect(ponta((dentro + fora) / 2)).toBeGreaterThan(0.05);

    // A hora que fica embaixo anda para a esquerda: com a ponta, ela chega mais longe
    const reta = pecas(0.5);
    const comPonta = reta.map((p) => ({ ...p, vaoAntes: true, vaoDepois: true }));
    const esquerda = (lista: Peca[], andou: number, i: number) => caixa(camadas(lista[i], andou, lista[0], PALCO)[0].d).esquerda;
    expect(esquerda(comPonta, 0, 5)).toBeLessThan(esquerda(reta, 0, 5) - 1);
    const fim = casasDaTroca(reta, PALCO);
    expect(esquerda(comPonta, fim, 5)).toBeCloseTo(esquerda(reta, fim, 5), 5);
    // A primeira começa no agora, em cima, com o corte reto
    const topo = 30 + 0.945 * 175;
    expect(esquerda(comPonta, 0, 0)).toBeGreaterThan(topo);
  });

  it('não dá saltos no caminho', () => {
    const todas = pecas(4.5);
    const fim = casasDaTroca(todas, PALCO);
    let antes: ReturnType<typeof caixa> | null = null;
    for (let n = 0; n <= 400; n++) {
      const c = caixa(camadas(todas[2], (fim * n) / 400, todas[0], PALCO)[0].d);
      if (antes) for (const lado of ['esquerda', 'direita', 'topo', 'pe'] as const) expect(Math.abs(c[lado] - antes[lado])).toBeLessThan(8);
      antes = c;
    }
  });
});
