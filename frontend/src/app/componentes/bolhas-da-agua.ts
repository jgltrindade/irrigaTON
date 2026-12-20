import { Component, DestroyRef, ElementRef, afterNextRender, effect, inject, input, viewChildren } from '@angular/core';

/** Uma bolha: x de 0 a 1 da largura, y em px a partir do fundo, v em px/s, r em px. */
interface Bolha {
  x: number;
  y: number;
  v: number;
  r: number;
  fase: number;
  ginga: number;
}

/** No máximo tantas bolhas; um bloco estreito usa menos. */
const MAXIMO = 14;
/** Quando a rega acaba, as bolhas somem neste tempo, enquanto a água ainda está parada. */
const SAIDA_MS = 900;

const limitar = (x: number) => Math.max(0, Math.min(1, x));

/**
 * Bolhas subindo devagar pela água que enche o bloco enquanto rega: cada uma ginga de leve e some
 * perto da superfície. Só anima enquanto rega e está na tela; quem pede menos movimento não vê bolhas.
 */
@Component({
  selector: 'app-bolhas-da-agua',
  template: `
    @for (i of indices; track i) {
      <span #bolha class="bolha"></span>
    }
  `,
  styles: `
    :host {
      position: absolute;
      inset: 0;
      overflow: hidden;
      pointer-events: none;
    }
    .bolha {
      position: absolute;
      left: 0;
      bottom: 0;
      border-radius: 50%;
      opacity: 0;
      background: radial-gradient(
        circle at 34% 30%,
        color-mix(in srgb, var(--bolha) 95%, transparent),
        color-mix(in srgb, var(--bolha) 35%, transparent) 45%,
        color-mix(in srgb, var(--bolha) 8%, transparent) 72%
      );
      box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--bolha) 45%, transparent);
    }
  `,
})
export class BolhasDaAgua {
  /** Se a água está enchendo (a rega está ligada). */
  readonly ativa = input(false);

  protected readonly indices = Array.from({ length: MAXIMO }, (_, i) => i);
  private readonly elementos = viewChildren<ElementRef<HTMLSpanElement>>('bolha');
  private readonly host: HTMLElement = inject(ElementRef).nativeElement;
  private readonly reduzir = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
  private bolhas: (Bolha | null)[] = [];
  private visivel = true;
  private desligouEm = 0;
  private anterior = 0;
  private pedido = 0;

  constructor() {
    const observador = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(([e]) => {
      this.visivel = e.isIntersecting;
      this.seguir();
    }, { rootMargin: '120px 0px' });

    afterNextRender(() => observador?.observe(this.host));

    effect(() => {
      if (this.ativa()) this.desligouEm = 0;
      else if (this.bolhas.some(Boolean)) this.desligouEm = performance.now();
      this.seguir();
    });

    inject(DestroyRef).onDestroy(() => {
      cancelAnimationFrame(this.pedido);
      observador?.disconnect();
    });
  }

  /** Pede o próximo quadro, se ainda houver bolhas para mostrar. */
  private seguir() {
    if (this.pedido || !this.visivel) return;
    const acabou = !this.ativa() && (this.desligouEm === 0 || performance.now() - this.desligouEm > SAIDA_MS);
    if (acabou || this.reduzir?.matches) {
      this.limpar();
      return;
    }
    this.pedido = requestAnimationFrame((agora) => {
      this.pedido = 0;
      this.desenhar(agora);
      this.seguir();
    });
  }

  private limpar() {
    this.bolhas = [];
    this.anterior = 0;
    this.desligouEm = 0;
    for (const e of this.elementos()) e.nativeElement.style.opacity = '0';
  }

  private desenhar(agora: number) {
    const dt = this.anterior ? Math.min(0.05, (agora - this.anterior) / 1000) : 0;
    this.anterior = agora;
    const altura = this.host.clientHeight;
    const largura = this.host.clientWidth;
    const ativa = this.ativa();
    const quantas = ativa && altura > 30 ? Math.min(MAXIMO, Math.max(4, Math.round(largura / 26))) : 0;
    const some = ativa ? 1 : 1 - limitar((agora - this.desligouEm - 200) / (SAIDA_MS - 200));
    const topo = altura - 10;

    this.elementos().forEach(({ nativeElement: el }, i) => {
      let b = this.bolhas[i] ?? null;
      if (!b && i < quantas) {
        b = this.nova(-Math.random() * altura, el);
      }
      if (!b) return;

      b.y += b.v * dt;
      b.fase += dt * 1.7;
      if (b.y > topo) {
        if (i < quantas) {
          b = this.nova(-12, el);
        } else {
          this.bolhas[i] = null;
          el.style.opacity = '0';
          return;
        }
      }
      this.bolhas[i] = b;
      // Aparece logo acima do fundo e some perto da superfície
      const vis = limitar(b.y / 24) * limitar((topo - b.y) / 18) * 0.75 * some;
      el.style.transform = `translate(${(b.x * largura + Math.sin(b.fase) * b.ginga - b.r).toFixed(1)}px, ${(-b.y).toFixed(1)}px)`;
      el.style.opacity = vis.toFixed(2);
    });
  }

  private nova(y: number, el: HTMLElement): Bolha {
    const b: Bolha = {
      x: Math.random(),
      y,
      v: 14 + Math.random() * 20,
      r: 2 + Math.random() * 3.5,
      fase: Math.random() * Math.PI * 2,
      ginga: 3 + Math.random() * 5,
    };
    el.style.width = el.style.height = `${(b.r * 2).toFixed(1)}px`;
    return b;
  }
}
