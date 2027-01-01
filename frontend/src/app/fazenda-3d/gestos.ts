export interface Gestos {
  /** Um dedo, ou o mouse. */
  girar(dx: number, dy: number): void;
  /** Dois dedos, ou o mouse com Shift. */
  levar(dx: number, dy: number): void;
  aproximar(vezes: number): void;
  /** O dedo saiu depois de arrastar. */
  soltar(): void;
  /** Um toque curto no desenho. */
  tocar(x: number, y: number): void;
}

/** Até aqui, em px, é um toque, e não um arraste. */
const FOLGA = 6;

/**
 * Escuta a cena inteira, para um arraste que começa numa etiqueta também valer; o toque nela continua sendo dela.
 * O que está em `.embaixo` (os botões e a ficha do solo) fica de fora.
 */
export function escutarGestos(cena: HTMLElement, gestos: Gestos, signal: AbortSignal) {
  const dedos = new Map<number, [number, number]>();
  let andou = 0;
  let maisDedos = 0;
  let noDesenho = false;

  const lugar = (e: MouseEvent): [number, number] => {
    const r = cena.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };

  cena.addEventListener('pointerdown', (e) => {
    const alvo = e.target as Element;
    if (alvo.closest('.embaixo') || e.button > 0) return;
    dedos.set(e.pointerId, lugar(e));
    if (dedos.size === 1) {
      andou = maisDedos = 0;
      noDesenho = alvo.tagName === 'CANVAS';
    }
    maisDedos = Math.max(maisDedos, dedos.size);
  }, { signal });

  cena.addEventListener('pointermove', (e) => {
    const antes = dedos.get(e.pointerId);
    if (!antes) return;
    const agora = lugar(e);
    const [dx, dy] = [agora[0] - antes[0], agora[1] - antes[1]];
    andou += Math.hypot(dx, dy);
    dedos.set(e.pointerId, agora);
    if (andou < FOLGA) return;
    if (!cena.hasPointerCapture?.(e.pointerId)) cena.setPointerCapture?.(e.pointerId);

    const outro = [...dedos].find(([id]) => id !== e.pointerId)?.[1];
    if (outro) {
      const ate = ([x, y]: [number, number]) => Math.hypot(x - outro[0], y - outro[1]);
      gestos.aproximar(ate(agora) / Math.max(20, ate(antes)));
      // Cada dedo conta metade: os dois juntos levam a fazenda o quanto andaram
      gestos.levar(dx / 2, dy / 2);
    } else if (e.shiftKey) {
      gestos.levar(dx, dy);
    } else {
      gestos.girar(dx, dy);
    }
  }, { signal });

  const sair = (e: PointerEvent) => {
    if (!dedos.delete(e.pointerId) || dedos.size) return;
    if (andou >= FOLGA) gestos.soltar();
    else if (noDesenho && maisDedos === 1 && e.type === 'pointerup') gestos.tocar(...lugar(e));
  };
  cena.addEventListener('pointerup', sair, { signal });
  cena.addEventListener('pointercancel', sair, { signal });

  // A roda rola a página, como em qualquer lugar dela. Com Ctrl, e na pinça do touchpad, que chega assim, aproxima
  cena.addEventListener('wheel', (e) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    gestos.aproximar(Math.exp(-e.deltaY * 0.004));
  }, { signal, passive: false });
}
