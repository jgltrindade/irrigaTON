import { AguaDaMangueira } from './agua-da-mangueira';

const GRAMA = { cx: 220, topo: 66, meiaLargura: 128, meiaAltura: 64 };
const BICOS = [[149.76, 137.12], [190.72, 116.64], [231.68, 96.16]] as const;
const QUADRO = 1 / 60;

const nova = () => new AguaDaMangueira(GRAMA, BICOS, () => 0.5);
const vazio = (a: AguaDaMangueira) => {
  const { mancha, aneis, fios, brilhos, gotas } = a.desenhar();
  return [...mancha, ...aneis, fios, brilhos, gotas].every((d) => d === '');
};
function andar(a: AguaDaMangueira, segundos: number, aCada: () => void = () => undefined) {
  for (let i = 0; i < segundos * 60; i++) {
    a.avancar(QUADRO);
    aCada();
  }
}
const pontasDosFios = (a: AguaDaMangueira) =>
  [...a.desenhar().fios.matchAll(/Q\S+ \S+ (\S+) (-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);

/** Onde as gotas caíram: o centro de cada anel. */
const quedas = (a: AguaDaMangueira) =>
  [...a.desenhar().aneis.join('').matchAll(/M(-?[\d.]+) (-?[\d.]+)a([\d.]+)/g)].map((m) => [Number(m[1]) + Number(m[3]), Number(m[2])]);

describe('AguaDaMangueira', () => {
  it('fechada, não desenha nada e fica parada', () => {
    const agua = nova();
    expect(agua.avancar(QUADRO)).toBe(false);
    expect(vazio(agua)).toBe(true);
  });

  it('os jatos crescem de dentro dos bicos e caem dentro da grama', () => {
    const agua = nova();
    agua.atualizar(true);
    const longe = () => Math.max(...pontasDosFios(agua).slice(0, 6).map(([x]) => Math.abs(x - BICOS[0][0])));
    andar(agua, 0.1);
    const noComeco = longe();
    let quantas = 0;
    andar(agua, 3, () => {
      for (const [x, y] of quedas(agua)) {
        quantas++;
        expect(Math.abs(x - 220) / 128 + Math.abs(y - 130) / 64).toBeLessThan(0.95);
      }
    });
    expect(quantas).toBeGreaterThan(0);
    expect(longe()).toBeGreaterThan(noComeco * 2);
    expect(agua.desenhar().brilhos).not.toBe('');
    expect(agua.desenhar().gotas).not.toBe('');
  });

  it('desligada, seca e para de se mover', () => {
    const agua = nova();
    agua.atualizar(true);
    andar(agua, 5);
    agua.atualizar(false);
    andar(agua, 1.5);
    const { fios, brilhos, gotas } = agua.desenhar();
    expect(fios + brilhos + gotas).toBe('');
    let quadros = 0;
    while (agua.avancar(QUADRO) && quadros < 60 * 10) quadros++;
    expect(quadros).toBeLessThan(60 * 5);
    expect(vazio(agua)).toBe(true);
  });

  it('assentada, mostra os fios parados, sem gotas', () => {
    const agua = nova();
    agua.atualizar(true);
    agua.assentar();
    expect(pontasDosFios(agua)).toHaveLength(18);
    expect(agua.desenhar().brilhos).toBe('');
    agua.atualizar(false);
    agua.assentar();
    expect(vazio(agua)).toBe(true);
  });

  it('um quadro muito atrasado não solta uma rajada', () => {
    const agua = nova();
    agua.atualizar(true);
    agua.avancar(300);
    const { brilhos, gotas } = agua.desenhar();
    expect((brilhos + gotas).split('M').length - 1).toBeLessThanOrEqual(18);
  });
});
