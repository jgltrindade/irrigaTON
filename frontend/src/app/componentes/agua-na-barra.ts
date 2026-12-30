import { Component, DestroyRef, ElementRef, afterNextRender, effect, inject, input, viewChild } from '@angular/core';

/** O meio de uma duração na barra, em px. */
export interface Marca { segundos: number; x: number }

/**
 * Até onde a água vai, em px, para um tempo de rega: no meio da duração que ele tem na barra e, entre duas,
 * na proporção. Mais do que a última, chega perto do fim sem passar dele.
 */
export function lugarDaAgua(segundos: number, marcas: readonly Marca[], fim: number): number {
  let antes: Marca = { segundos: 0, x: 0 };
  for (const m of marcas) {
    if (segundos <= m.segundos) return antes.x + ((m.x - antes.x) * Math.max(0, segundos - antes.segundos)) / (m.segundos - antes.segundos);
    antes = m;
  }
  return antes.x + (fim - antes.x) * (1 - antes.segundos / segundos);
}

/** Quanto a frente anda até o destino em um segundo: chega em uns 400 ms, sem bater. */
const FORCA = 9;
const PASSO = 4;

/**
 * A água dentro da barra de rega: enche até a duração escolhida e, durante a rega, escoa com o tempo que falta.
 * A frente é uma onda em pé, com uma camada mais clara por trás. Só anima enquanto a água anda ou a rega está
 * ligada, e na tela; quem pede menos movimento vê a frente mudar de lugar, sem ondas.
 */
@Component({
  selector: 'app-agua-na-barra',
  host: { 'aria-hidden': 'true' },
  template: `<svg><path #tras class="tras" /><path #frente /></svg>`,
  styles: `
    :host { position: absolute; inset: 0; pointer-events: none; }
    svg { display: block; width: 100%; height: 100%; }
    path { fill: var(--enchendo-agua); }
    .tras { fill-opacity: 0.45; }
  `,
})
export class AguaNaBarra {
  /** O grupo com um botão por duração, na mesma ordem delas. */
  readonly opcoes = input.required<HTMLElement>();
  readonly duracoes = input.required<readonly number[]>();
  readonly escolhida = input.required<number>();
  /** Onde está a cápsula que a pessoa arrasta, em px a partir do começo da barra: a água vai junto. */
  readonly arrasto = input<number | null>(null);
  readonly regando = input(false);
  /** Quando a rega acaba; nulo se não se sabe. */
  readonly desligaEm = input<string | null>(null);

  private readonly host: HTMLElement = inject(ElementRef).nativeElement;
  private readonly tras = viewChild.required<ElementRef<SVGPathElement>>('tras');
  private readonly frente = viewChild.required<ElementRef<SVGPathElement>>('frente');
  private readonly reduzir = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
  private readonly fase = Math.random() * 100;
  private marcas: Marca[] = [];
  private largura = 0;
  private altura = 0;
  private x: number | null = null;
  private agito = 0;
  private visivel = true;
  private pronta = false;
  private pedido = 0;
  private espera?: ReturnType<typeof setTimeout>;
  private antes = 0;

  constructor() {
    const tamanhos = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => this.medir());
    const naTela = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver((lista) => {
      // Numa rolagem rápida chegam várias de uma vez: vale a última
      this.visivel = lista[lista.length - 1].isIntersecting;
      this.seguir();
    }, { rootMargin: '80px 0px' });

    afterNextRender(() => {
      this.pronta = true;
      this.medir();
      tamanhos?.observe(this.host);
      naTela?.observe(this.host);
    });
    effect(() => {
      this.duracoes();
      this.escolhida();
      this.arrasto();
      this.regando();
      this.desligaEm();
      this.seguir();
    });
    inject(DestroyRef).onDestroy(() => {
      cancelAnimationFrame(this.pedido);
      clearTimeout(this.espera);
      tamanhos?.disconnect();
      naTela?.disconnect();
    });
  }

  private medir() {
    this.largura = this.host.clientWidth;
    this.altura = this.host.clientHeight;
    const grupo = this.opcoes();
    this.marcas = [...grupo.querySelectorAll('button')].map((b, i) =>
      ({ segundos: this.duracoes()[i], x: grupo.offsetLeft + b.offsetLeft + b.offsetWidth / 2 }));
    // A tela mudou de tamanho: a água já aparece no lugar novo
    this.x = null;
    this.seguir();
  }

  private destino(): number {
    const arrasto = this.arrasto();
    if (arrasto !== null && !this.regando()) return arrasto;
    const fim = this.regando() ? this.desligaEm() : null;
    const segundos = fim ? Math.max(0, Date.parse(fim) - Date.now()) / 1000 : this.escolhida();
    return lugarDaAgua(segundos, this.marcas, this.largura * 0.7);
  }

  private seguir() {
    if (!this.pronta || this.pedido || !this.largura || !this.visivel) return;
    this.pedido = requestAnimationFrame((agora) => {
      this.pedido = 0;
      const calmo = !!this.reduzir?.matches;
      // Depois de uma pausa, o intervalo não conta: a água não dá um salto
      const dt = Math.min(0.05, (agora - this.antes) / 1000);
      this.antes = agora;
      const destino = this.destino();
      const naMao = this.arrasto() !== null && !this.regando();
      this.x = this.x === null || calmo || naMao ? destino : this.x + (destino - this.x) * (1 - Math.exp(-dt * FORCA));
      this.agito = calmo ? 0 : this.agito + ((this.regando() || naMao ? 1 : 0) - this.agito) * (1 - Math.exp(-dt * 4));
      this.desenhar(calmo ? 0 : agora / 1000 + this.fase);

      if (calmo) {
        clearTimeout(this.espera);
        if (this.regando()) this.espera = setTimeout(() => this.seguir(), 1000);
      } else if (this.regando() || naMao || this.agito > 0.01 || Math.abs(destino - this.x) > 0.2) this.seguir();
    });
  }

  private desenhar(t: number) {
    this.frente().nativeElement.setAttribute('d', this.onda(t, 0, 0));
    this.tras().nativeElement.setAttribute('d', this.onda(t * 0.8, 2.2, 6));
  }

  /** A frente da água, de cima a baixo, fechada no começo da barra. */
  private onda(t: number, fase: number, mais: number): string {
    // Quase vazia, a onda também se recolhe: a barra acaba seca
    const x = this.x!;
    const seco = Math.min(1, x / 12);
    let d = 'M-20 0';
    for (let y = 0; y < this.altura + PASSO; y += PASSO) {
      const onda = Math.sin(y / 9 + t * 2.6 + fase) * 1.6 * (1 + this.agito) + Math.sin(y / 15 - t * 1.7 + fase) * 1.4;
      d += `L${(x + (mais + onda) * seco - (1 - seco) * 4).toFixed(1)} ${y}`;
    }
    return `${d}L-20 ${this.altura + PASSO}Z`;
  }
}
