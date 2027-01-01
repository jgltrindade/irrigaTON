import { describe, expect, it } from 'vitest';
import { Camera } from './camera';

const jaChegou = (_de: number, ate: number) => ate;
function camera(tela = { largura: 390, altura: 560, coberto: 180, aoLado: 0 }, terreno = { largura: 4.55, fundo: 5.1 }) {
  const c = new Camera();
  c.medir(tela, terreno);
  c.verTudo();
  c.andar(jaChegou);
  return c;
}
const quinas = (l: number, f: number) => [[0, 0], [l, 0], [l, f], [0, f]];

describe('a câmera da fazenda', () => {
  it('mostra a fazenda inteira, sem ficar atrás do que cobre o pé da cena, em qualquer giro', () => {
    for (let i = 0; i < 8; i++) {
      const c = camera();
      c.girar(i * 60, 0);
      c.andar(jaChegou);
      for (const [x, z] of quinas(4.55, 5.1)) {
        const [px, py] = c.ponto(x, 0, z);
        expect(px).toBeGreaterThanOrEqual(0);
        expect(px).toBeLessThanOrEqual(390);
        expect(py).toBeGreaterThan(0);
        expect(py).toBeLessThan(560 - 180);
      }
    }
  });

  it('gira de quina em quina e volta ao começo em quatro toques', () => {
    const c = camera();
    const antes = c.ponto(0, 0, 0);
    c.girarUmQuarto();
    c.andar(jaChegou);
    expect(c.ponto(0, 0, 0)[0]).not.toBeCloseTo(antes[0], 0);
    for (let i = 0; i < 3; i++) c.girarUmQuarto();
    c.andar(jaChegou);
    expect(c.ponto(0, 0, 0)[0]).toBeCloseTo(antes[0], 6);
    expect(c.ponto(0, 0, 0)[1]).toBeCloseTo(antes[1], 6);
  });

  it('não deixa aproximar sem fim nem se perder longe da fazenda', () => {
    const c = camera();
    for (let i = 0; i < 40; i++) c.aproximar(1.5);
    expect(c.zoom).toBeLessThanOrEqual(230);
    for (let i = 0; i < 40; i++) c.deslocar(900, 900);
    expect(c.centro.x).toBeGreaterThanOrEqual(-0.5);
    expect(c.centro.z).toBeGreaterThanOrEqual(-0.5);
    for (let i = 0; i < 40; i++) c.aproximar(0.5);
    expect(c.zoom).toBeGreaterThan(20);
  });

  it('põe o solo aberto no meio do que a ficha deixa à vista, embaixo ou ao lado', () => {
    const meio = (c: Camera) => {
      c.verSolo(1, 1, 0.35, 1.4);
      c.andar(jaChegou);
      return [c.ponto(1.5, 0, 1.5)[0], c.ponto(1.5, 0.35 + 0.7, 1.5)[1]];
    };
    const [x, y] = meio(camera({ largura: 390, altura: 560, coberto: 300, aoLado: 0 }));
    expect(x).toBeCloseTo(195);
    expect(y).toBeLessThan(260);
    const [aoLado, noMeio] = meio(camera({ largura: 900, altura: 424, coberto: 0, aoLado: 440 }));
    expect(aoLado).toBeCloseTo(230);
    expect(Math.abs(noMeio - 212)).toBeLessThan(30);
  });

  it('mantém a inclinação que a pessoa deu quando a cena só precisa caber de novo', () => {
    const c = camera();
    c.girar(0, 60);
    const inclinada = c.achatamento;
    c.medir({ largura: 390, altura: 420, coberto: 180, aoLado: 0 }, { largura: 4.55, fundo: 5.1 });
    const antes = c.zoom;
    c.reenquadrar();
    c.andar(jaChegou);
    expect(c.achatamento).toBe(inclinada);
    expect(c.zoom).toBeLessThan(antes);
  });

  it('só põe os nomes onde eles cabem: de perto, num setor, ou numa fazenda de poucos solos', () => {
    const larga = { largura: 1920, altura: 736, coberto: 0, aoLado: 0 };
    const c = camera(larga);
    expect(c.nomesCabem(15)).toBe(false);
    c.verArea(0, 0, 2, 2);
    c.andar(jaChegou);
    expect(c.nomesCabem(15)).toBe(true);
    expect(camera(larga, { largura: 2, fundo: 1 }).nomesCabem(2)).toBe(true);
    const celular = camera();
    expect(celular.nomesCabem(15)).toBe(false);
    celular.aproximar(1.5);
    expect(celular.nomesCabem(15)).toBe(true);
  });

  it('sabe se ainda mostra a fazenda inteira', () => {
    const c = camera();
    expect(c.inteira).toBe(true);
    c.aproximar(2);
    expect(c.inteira).toBe(false);
    c.verTudo();
    expect(c.inteira).toBe(true);
  });
});
