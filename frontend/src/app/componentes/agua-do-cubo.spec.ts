import { AguaDoCubo } from './agua-do-cubo';

const MEDIDAS = { cx: 220, topo: 66, meiaLargura: 128, meiaAltura: 64, profundidade: 140 };
const XS = [100, 140, 180, 219, 260, 300, 340];
const QUADRO = 1 / 60;

/** Rega por `segundos`, com o progresso chegando de segundo em segundo, como no painel. */
function regar(agua: AguaDoCubo, segundos: number, ate = 1, umidade = 40, aCada: () => void = () => undefined) {
  for (let i = 0; i < segundos * 60 * ate; i++) {
    if (i % 60 === 0) agua.atualizar({ umidade, regando: true, progresso: i / 60 / segundos });
    agua.avancar(QUADRO);
    aCada();
  }
}

describe('AguaDoCubo', () => {
  it('mostra a primeira leitura no lugar e fica parada', () => {
    const agua = new AguaDoCubo(MEDIDAS);
    agua.atualizar({ umidade: 50, regando: false, progresso: null });
    expect(agua.avancar(QUADRO)).toBe(false);
    // 50% da face: 70 unidades abaixo da borda da grama, que na ponta esquerda está em y = 130
    expect(agua.desenhar().linha.startsWith('M92 200C')).toBe(true);
    expect(agua.desenhar().encharcada.flat().every((d) => d === '')).toBe(true);
  });

  it('a frente desce sem tranco e entra inteira na linha antes de a rega acabar', () => {
    const agua = new AguaDoCubo(MEDIDAS, 12);
    agua.atualizar({ umidade: 40, regando: false, progresso: null });
    let antes = agua.distanciaEm(219);
    let maiorSalto = 0;
    regar(agua, 10, 1, 40, () => {
      const agora = agua.distanciaEm(219);
      maiorSalto = Math.max(maiorSalto, Math.abs(agora - antes));
      antes = agora;
    });
    expect(maiorSalto).toBeLessThan(1.5);
    for (const x of XS) expect(agua.distanciaEm(x)).toBeLessThan(0);
  });

  it('seca e para de se mover depois da rega, mesmo interrompida no começo', () => {
    const agua = new AguaDoCubo(MEDIDAS, 3);
    regar(agua, 30, 0.1);
    agua.atualizar({ umidade: 42, regando: false, progresso: null });
    let quadros = 0;
    while (agua.avancar(QUADRO) && quadros < 60 * 15) quadros++;
    expect(quadros).toBeLessThan(60 * 10);
    expect(agua.desenhar().encharcada.flat().every((d) => d === '')).toBe(true);
  });

  it('um quadro muito atrasado não estraga o desenho', () => {
    const agua = new AguaDoCubo(MEDIDAS);
    agua.atualizar({ umidade: 20, regando: true, progresso: 0.1 });
    agua.atualizar({ umidade: 90, regando: true, progresso: 0.2 });
    agua.avancar(300);
    const { linha, molhada, encharcada } = agua.desenhar();
    expect([linha, ...molhada, ...encharcada.flat()].join('')).not.toMatch(/NaN|Infinity|e[+-]/);
  });

  it('assentada, mostra a água no lugar, sem ondas', () => {
    const agua = new AguaDoCubo(MEDIDAS, 7);
    agua.atualizar({ umidade: 50, regando: true, progresso: 1 });
    agua.assentar();
    expect(agua.desenhar().linha.startsWith('M92 200C')).toBe(true);
    for (const x of XS) expect(agua.distanciaEm(x)).toBeLessThan(0);
    agua.atualizar({ umidade: 50, regando: false, progresso: null });
    agua.assentar();
    expect(agua.desenhar().encharcada.flat().every((d) => d === '')).toBe(true);
  });

  it.each([0, 3, 97, 100])('com %i%% de umidade, a linha ondula sem sair das faces', (umidade) => {
    const agua = new AguaDoCubo(MEDIDAS, 5);
    regar(agua, 30, 1, umidade, () => {
      const pontos = agua.desenhar().linha.match(/-?[\d.]+ -?[\d.]+/g)!.map((p) => p.split(' ').map(Number));
      for (const [x, y] of pontos) {
        const grama = 194 - Math.abs(x - 220) / 2;
        expect(y).toBeGreaterThan(grama);
        expect(y).toBeLessThan(grama + 140);
      }
    });
  });

  it('a água sobe na terra com a do bloco, para na linha e escoa depois da rega', () => {
    const agua = new AguaDoCubo(MEDIDAS, 5);
    agua.atualizar({ umidade: 50, regando: false, progresso: null });
    expect(agua.desenhar().subindo).toEqual(['', '']);

    // Com 2/10 da rega, o bloco está em 5% + 20% de 95%: abaixo da linha, que fica na metade da face
    regar(agua, 10, 0.3, 50);
    for (const x of XS) {
      expect(agua.aguaEm(x)).toBeGreaterThan(20);
      expect(agua.aguaEm(x)).toBeLessThan(45);
    }

    regar(agua, 10, 1, 50, () => {
      for (const x of XS) expect(agua.aguaEm(x)).toBeLessThanOrEqual(agua.nivelEm(x));
    });
    for (const x of XS) expect(agua.aguaEm(x)).toBeCloseTo(agua.nivelEm(x));

    agua.atualizar({ umidade: 50, regando: false, progresso: null });
    for (let i = 0; i < 60 * 2; i++) agua.avancar(QUADRO);
    expect(agua.desenhar().subindo).toEqual(['', '']);
  });

  it('interrompida, a água na terra desce de onde estava, sem salto', () => {
    const agua = new AguaDoCubo(MEDIDAS, 5);
    regar(agua, 10, 0.35, 60);
    let antes = agua.aguaEm(180);
    agua.atualizar({ umidade: 60, regando: false, progresso: null });
    for (let i = 0; i < 60 * 2; i++) {
      agua.avancar(QUADRO);
      const agora = agua.aguaEm(180);
      expect(Math.abs(agora - antes)).toBeLessThan(3);
      antes = agora;
    }
  });

  it('sem leitura, não desenha a linha nem a água na terra', () => {
    const agua = new AguaDoCubo(MEDIDAS);
    agua.atualizar({ umidade: null, regando: true, progresso: 0.5 });
    agua.avancar(QUADRO);
    expect(agua.desenhar().linha).toBe('');
    expect(agua.desenhar().subindo).toEqual(['', '']);
  });
});
