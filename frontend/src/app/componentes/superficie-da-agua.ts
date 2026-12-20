import { Component, DestroyRef, ElementRef, afterNextRender, effect, inject, input, viewChildren } from '@angular/core';

/**
 * Uma camada da superfície: base = altura média (0 a 1 da faixa), amp = amplitude (0 a 1),
 * l1 e l2 = comprimentos das duas ondas (em REFERENCIA px), v1 e v2 = velocidades, fase.
 */
interface Camada {
  base: number;
  amp: number;
  l1: number;
  l2: number;
  v1: number;
  v2: number;
  fase: number;
}

// As mesmas três camadas das ondas do site da NAD: fundo, meio e frente
const CAMADAS: readonly Camada[] = [
  { base: 0.4, amp: 0.17, l1: 0.95, l2: 0.55, v1: 0.16, v2: -0.11, fase: 0 },
  { base: 0.55, amp: 0.15, l1: 0.75, l2: 0.45, v1: -0.2, v2: 0.14, fase: 2.1 },
  { base: 0.7, amp: 0.13, l1: 0.6, l2: 0.38, v1: 0.26, v2: -0.18, fase: 4.2 },
];

/** Os comprimentos são medidos nesta largura, para a onda não esticar num bloco largo. */
const REFERENCIA = 360;
/** Depois que a rega acaba, a superfície ainda corre enquanto o irrigador sobe e a água escoa. */
const DEPOIS_DA_REGA_MS = 2400;
const TAU = Math.PI * 2;

/** A altura da onda (0 a 1) no ponto x e no tempo t (s): duas senoides cujas amplitudes respiram. */
function altura(c: Camada, x: number, t: number): number {
  const resp1 = 0.65 + 0.35 * Math.sin(t * 0.42 + c.fase);
  const resp2 = 0.6 + 0.4 * Math.sin(t * 0.29 + c.fase * 1.7 + 1);
  const a = Math.sin(TAU * (x / c.l1 + t * c.v1) + c.fase) * resp1;
  const b = Math.sin(TAU * (x / c.l2 + t * c.v2) + c.fase * 0.6) * resp2 * 0.55;
  return c.base + (c.amp * (a + b)) / 1.55;
}

const f = (n: number) => Math.round(n * 10000) / 10000;

/** Uma curva suave pelos pontos (Catmull-Rom em Bézier), fechada até a base da faixa. */
function caminho(pts: [number, number][]): string {
  let d = `M${f(pts[0][0])} ${f(pts[0][1])}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] ?? p2;
    d += ` C${f(p1[0] + (p2[0] - p0[0]) / 6)} ${f(p1[1] + (p2[1] - p0[1]) / 6)}` +
      ` ${f(p2[0] - (p3[0] - p1[0]) / 6)} ${f(p2[1] - (p3[1] - p1[1]) / 6)} ${f(p2[0])} ${f(p2[1])}`;
  }
  return d + ' V1 H0Z';
}

/**
 * A superfície da água que sobe enquanto rega: três camadas de ondas, do fundo (mais transparente)
 * à frente (na cor do topo da água), como as ondas do site da NAD. Cada crista sobe e desce no seu
 * ritmo enquanto corre. Só anima enquanto rega (e um pouco depois, enquanto a água escoa) e enquanto
 * está na tela; quem pede menos movimento vê a superfície parada.
 */
@Component({
  selector: 'app-superficie-da-agua',
  template: `
    <svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
      <path #camada class="fundo" />
      <path #camada class="meio" />
      <path #camada class="frente" />
    </svg>
  `,
  styles: `
    :host {
      position: absolute;
      left: 0;
      right: 0;
      bottom: calc(100% - 1px);
      height: 1.5rem;
      pointer-events: none;
    }
    svg {
      position: absolute;
      inset: 0;
      display: block;
      width: 100%;
      height: 100%;
    }
    path { fill: var(--enchendo-agua); }
    .fundo { fill-opacity: 0.3; }
    .meio { fill-opacity: 0.55; }
  `,
})
export class SuperficieDaAgua {
  /** Se a água está correndo (a rega está ligada). */
  readonly ativa = input(false);

  private readonly camadas = viewChildren<ElementRef<SVGPathElement>>('camada');
  private readonly host: HTMLElement = inject(ElementRef).nativeElement;
  /** Cada bloco começa num ponto diferente do tempo, para dois blocos não ondularem juntos. */
  private readonly origem = performance.now() - Math.random() * 600_000;
  private readonly reduzir = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
  private visivel = true;
  private jaRegou = false;
  private ate = 0;
  private pedido = 0;

  constructor() {
    const observador = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(([e]) => {
      this.visivel = e.isIntersecting;
      this.seguir();
    }, { rootMargin: '120px 0px' });
    const mudou = () => {
      this.desenhar(performance.now());
      this.seguir();
    };

    afterNextRender(() => {
      observador?.observe(this.host);
      this.reduzir?.addEventListener('change', mudou);
      this.desenhar(performance.now());
      this.seguir();
    });

    effect(() => {
      if (this.ativa()) this.jaRegou = true;
      this.ate = this.ativa() ? Infinity : this.jaRegou ? performance.now() + DEPOIS_DA_REGA_MS : 0;
      this.seguir();
    });

    inject(DestroyRef).onDestroy(() => {
      cancelAnimationFrame(this.pedido);
      observador?.disconnect();
      this.reduzir?.removeEventListener('change', mudou);
    });
  }

  /** Pede o próximo quadro, se ainda houver o que animar. */
  private seguir() {
    if (this.pedido || this.reduzir?.matches || !this.visivel || performance.now() > this.ate) return;
    this.pedido = requestAnimationFrame((agora) => {
      this.pedido = 0;
      this.desenhar(agora);
      this.seguir();
    });
  }

  private desenhar(agora: number) {
    const caminhos = this.camadas();
    if (!caminhos.length) return;
    const t = (agora - this.origem) / 1000;
    const largura = this.host.clientWidth || REFERENCIA;
    const n = Math.max(24, Math.ceil(largura / 16));
    caminhos.forEach((p, i) => {
      const c = CAMADAS[i];
      const pts: [number, number][] = [];
      for (let k = 0; k <= n; k++) {
        const x = k / n;
        pts.push([x, altura(c, (x * largura) / REFERENCIA, t)]);
      }
      p.nativeElement.setAttribute('d', caminho(pts));
    });
  }
}
