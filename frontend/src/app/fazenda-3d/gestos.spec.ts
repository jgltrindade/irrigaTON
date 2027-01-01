import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Gestos, escutarGestos } from './gestos';

describe('os gestos na cena', () => {
  let cena: HTMLElement;
  let g: { [K in keyof Gestos]: ReturnType<typeof vi.fn<Gestos[K]>> };
  const ouvir = new AbortController();

  const dedo = (tipo: string, onde: string, x: number, y: number, id = 1, mais = {}) =>
    cena.querySelector(onde)!.dispatchEvent(new PointerEvent(tipo, { bubbles: true, pointerId: id, clientX: x, clientY: y, ...mais }));

  beforeEach(() => {
    cena = document.createElement('div');
    cena.innerHTML = '<canvas></canvas><button class="rotulo">36%</button><div class="embaixo"><button class="girar">Girar</button></div>';
    document.body.append(cena);
    // O jsdom só deixa capturar um dedo de verdade
    cena.setPointerCapture = vi.fn();
    g = { girar: vi.fn(), levar: vi.fn(), soltar: vi.fn(), aproximar: vi.fn(), tocar: vi.fn() };
    escutarGestos(cena, g, ouvir.signal);
  });
  afterEach(() => cena.remove());

  it('um toque curto escolhe o que está embaixo dele', () => {
    dedo('pointerdown', 'canvas', 50, 60);
    dedo('pointermove', 'canvas', 52, 61);
    dedo('pointerup', 'canvas', 52, 61);
    expect(g.tocar).toHaveBeenCalledExactlyOnceWith(52, 61);
    expect(g.girar).not.toHaveBeenCalled();
  });

  it('um dedo gira, mesmo começando numa etiqueta', () => {
    dedo('pointerdown', '.rotulo', 50, 60);
    dedo('pointermove', '.rotulo', 80, 60);
    dedo('pointermove', '.rotulo', 95, 64);
    dedo('pointerup', '.rotulo', 95, 64);
    expect(g.girar).toHaveBeenLastCalledWith(15, 4);
    expect(g.soltar).toHaveBeenCalledOnce();
    expect(g.tocar).not.toHaveBeenCalled();
  });

  it('nos botões do pé, o dedo é dos botões', () => {
    dedo('pointerdown', '.girar', 50, 60);
    dedo('pointermove', '.girar', 120, 60);
    dedo('pointerup', '.girar', 120, 60);
    expect(g.girar).not.toHaveBeenCalled();
    expect(g.tocar).not.toHaveBeenCalled();
  });

  it('dois dedos aproximam e levam a fazenda, sem contar como toque', () => {
    dedo('pointerdown', 'canvas', 100, 100, 1);
    dedo('pointerdown', 'canvas', 200, 100, 2);
    dedo('pointermove', 'canvas', 250, 100, 2);
    expect(g.aproximar).toHaveBeenLastCalledWith(1.5);
    expect(g.levar).toHaveBeenLastCalledWith(25, 0);
    dedo('pointerup', 'canvas', 250, 100, 2);
    dedo('pointerup', 'canvas', 100, 100, 1);
    expect(g.tocar).not.toHaveBeenCalled();
  });

  it('a roda do mouse rola a página; com Ctrl, aproxima', () => {
    const roda = (ctrlKey: boolean) => {
      const e = new WheelEvent('wheel', { deltaY: -100, ctrlKey, bubbles: true, cancelable: true });
      cena.dispatchEvent(e);
      return e.defaultPrevented;
    };
    expect(roda(false)).toBe(false);
    expect(g.aproximar).not.toHaveBeenCalled();
    expect(roda(true)).toBe(true);
    expect(g.aproximar.mock.calls[0][0]).toBeGreaterThan(1);
  });
});
