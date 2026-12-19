import { Component, computed, input } from '@angular/core';

const TOPO = 6;
const FUNDO = 114;
const ALTURA = FUNDO - TOPO;

/**
 * Um testemunho de solo em miniatura: a coluna de terra tirada do talhão,
 * com a parte úmida subindo até a umidade média e as marcas da regra ao lado.
 */
@Component({
  selector: 'app-nucleo-de-solo',
  template: `
    <svg viewBox="0 0 40 120" aria-hidden="true">
      <rect class="seca" x="4" [attr.y]="TOPO" width="22" [attr.height]="ALTURA" rx="3" />
      @if (umidade() !== null) {
        <rect class="molhada" x="4" [attr.y]="y(umidade()!)" width="22" [attr.height]="FUNDO - y(umidade()!)" rx="3" />
        <rect class="frente" [class.regando]="regando()" x="4" [attr.y]="y(umidade()!) - 1" width="22" height="2.5" />
      }
      <rect class="contorno" x="4" [attr.y]="TOPO" width="22" [attr.height]="ALTURA" rx="3" />
      @for (m of marcas(); track m.y) {
        <line class="marca" x1="29" x2="36" [attr.y1]="m.y" [attr.y2]="m.y" />
      }
    </svg>
  `,
  styles: `
    :host { display: block; }
    svg { display: block; width: 100%; height: 100%; }
    .seca { fill: var(--terra-seca); }
    .molhada { fill: var(--terra-molhada); transition: y 1s ease, height 1s ease; }
    .frente { fill: var(--agua); transition: y 1s ease; }
    .frente.regando { animation: pulsar 1.2s ease-in-out infinite; }
    .contorno { fill: none; stroke: var(--tinta); stroke-width: 1.5; }
    .marca { stroke: var(--tinta-suave); stroke-width: 1.5; }
    @keyframes pulsar { 50% { opacity: 0.35; } }
  `,
})
export class NucleoDeSolo {
  protected readonly TOPO = TOPO;
  protected readonly FUNDO = FUNDO;
  protected readonly ALTURA = ALTURA;

  readonly umidade = input<number | null>(null);
  readonly minima = input(30);
  readonly critica = input(15);
  readonly regando = input(false);

  protected y(pct: number) {
    return FUNDO - (Math.min(100, Math.max(0, pct)) / 100) * ALTURA;
  }

  protected readonly marcas = computed(() => [{ y: this.y(this.minima()) }, { y: this.y(this.critica()) }]);
}
