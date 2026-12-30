import { Component, computed, input } from '@angular/core';
import { NomeDaPlanta, desenhoDaPlanta, plantaDaCultura } from './plantas';

/** As rasteiras são baixas: o quadro chega mais perto delas, para se verem tão bem quanto as altas. */
const QUADROS: Partial<Record<NomeDaPlanta, string>> = {
  alface: '-17 -26 34 35', morango: '-17 -26 34 35', batata: '-17 -26 34 35', muda: '-18 -33 36 37',
};

/** A planta da cultura num quadrinho verde, para achar o solo pelo desenho. Sem cultura, as camadas de terra. */
@Component({
  selector: 'app-planta-da-cultura',
  host: { 'aria-hidden': 'true', '[class.vazia]': '!nome()' },
  template: `
    @if (nome()) {
      <svg [attr.viewBox]="quadro()">
        @for (t of tracos(); track $index) {
          <path [attr.d]="t.d" [style.fill]="t.linha ? 'none' : 'var(--planta-' + t.cor + ')'"
                [style.stroke]="t.linha ? 'var(--planta-' + t.cor + ')' : null" [attr.stroke-width]="t.linha ?? null" />
        }
      </svg>
    } @else {
      <svg class="terra" viewBox="0 0 24 24"><path d="m12 3.5 9 4.7-9 4.7-9-4.7Z" /><path d="m3 12.4 9 4.7 9-4.7M3 16.4l9 4.7 9-4.7" /></svg>
    }
  `,
  styles: `
    :host {
      display: grid; place-items: center; flex: none; width: 2.75rem; height: 2.75rem; border-radius: 14px;
      background: color-mix(in srgb, var(--grama) 38%, var(--painel));
    }
    :host(.vazia) { background: var(--painel-2); }
    svg { width: 80%; height: 80%; overflow: visible; stroke-linecap: round; stroke-linejoin: round; }
    .terra { width: 1.3rem; height: 1.3rem; fill: none; stroke: var(--tinta-suave); stroke-width: 1.9; }
    .terra path:first-child { fill: var(--tinta-suave); }
  `,
})
export class PlantaDaCultura {
  readonly cultura = input.required<string | null>();
  protected readonly nome = computed(() => plantaDaCultura(this.cultura()));
  protected readonly tracos = computed(() => { const n = this.nome(); return n ? desenhoDaPlanta(n).tracos : []; });
  protected readonly quadro = computed(() => QUADROS[this.nome()!] ?? '-20 -39 40 42');
}
