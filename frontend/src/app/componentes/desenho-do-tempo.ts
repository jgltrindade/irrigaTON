import { Component, input } from '@angular/core';
import { Tempo } from '../dados/tempo';

const circulo = (x: number, y: number, r: number) => `M${x - r} ${y}a${r} ${r} 0 1 1 ${2 * r} 0a${r} ${r} 0 1 1 ${-2 * r} 0Z`;
/** A nuvem numa peça só: a base arredondada e três gomos. */
export const NUVEM = `M-12.2-1.6H12.2a4.6 4.6 0 0 1 0 9.2H-12.2a4.6 4.6 0 0 1 0-9.2Z${circulo(-7, -2.2, 6.7)}${circulo(3.8, -4.8, 8.9)}${circulo(11.3, 0, 5.4)}`;

/**
 * Um desenho do tempo no traço dos cubos: cor chapada em poucos tons, com a sombra de borda dura.
 * Vai dentro de um svg, num g, centrado na origem e com uns 40 de lado.
 */
@Component({
  selector: '[app-desenho-do-tempo]',
  template: `
    @switch (desenho()) {
      @case ('sol') {
        <svg:circle class="halo" r="18.4" /><svg:circle class="halo forte" r="14.5" />
        <svg:circle class="sol" r="10.5" /><svg:path class="sol-sombra" d="M0-10.5a10.5 10.5 0 0 1 0 21a13.1 13.1 0 0 0 0-21Z" />
      }
      @case ('parcial') {
        <svg:g transform="translate(6 -6) scale(0.78)">
          <svg:circle class="halo forte" r="14.5" /><svg:circle class="sol" r="10.5" />
        </svg:g>
        <svg:g transform="translate(-2 6) scale(0.85)">
          <svg:path class="nuvem-sombra" transform="translate(1 2.4)" [attr.d]="nuvem" /><svg:path class="nuvem" [attr.d]="nuvem" />
        </svg:g>
      }
      @case ('noite') {
        <svg:circle class="luar" r="16" />
        <svg:path class="lua" d="M3.9-10.3A11 11 0 1 0 10.3 3.9A8.8 8.8 0 0 1 3.9-10.3Z" />
      }
      @case ('nuvem') {
        <svg:path class="nuvem-sombra" transform="translate(1 2.4)" [attr.d]="nuvem" /><svg:path class="nuvem" [attr.d]="nuvem" />
      }
      @case ('nublado') {
        <svg:path class="cinza-sombra" transform="translate(1 2.4)" [attr.d]="nuvem" /><svg:path class="cinza" [attr.d]="nuvem" />
      }
      @case ('chuva') {
        <svg:g transform="translate(0 -4)">
          <svg:path class="cinza-sombra" transform="translate(1 2.4)" [attr.d]="nuvem" /><svg:path class="cinza" [attr.d]="nuvem" />
        </svg:g>
        <svg:path class="gotas" d="M-7 9l-1.8 7M1 9l-1.8 7M9 9l-1.8 7" />
      }
    }
  `,
  styles: `
    .halo { fill: var(--halo-do-sol, #ffc928); fill-opacity: 0.16; }
    .halo.forte { fill-opacity: var(--forca-do-halo, 0.28); }
    .sol { fill: #ffc928; }
    .sol-sombra { fill: #f2a91c; fill-opacity: 0.55; }
    .luar { fill: #dfe8ff; fill-opacity: 0.12; }
    .lua { fill: #f4eccb; }
    .nuvem { fill: #fff; }
    .nuvem-sombra { fill: #c8d6e8; }
    .cinza { fill: #dbe3ee; }
    .cinza-sombra { fill: #a9b8cc; }
    .gotas { fill: none; stroke: var(--gotas-do-tempo, var(--gota)); stroke-width: 2.6; stroke-linecap: round; }
  `,
})
export class DesenhoDoTempo {
  readonly desenho = input.required<Tempo | 'nuvem'>({ alias: 'app-desenho-do-tempo' });
  protected readonly nuvem = NUVEM;
}
