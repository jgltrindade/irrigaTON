import { Component, input } from '@angular/core';
import { Grandeza } from '../dados/modelos';

/** O desenho de cada tipo de aparelho: aspersor, gota (umidade) e frasco (pH). O nome do tipo fica por conta de quem usa. */
@Component({
  selector: 'app-icone-de-aparelho',
  host: { '[class]': "'de-' + tipo()", 'aria-hidden': 'true' },
  template: `
    <svg viewBox="0 0 24 24">
      @switch (tipo()) {
        @case ('Umidade') { <path class="cheio" d="M12 2.5 18.4 12.6a7.4 7.4 0 1 1-12.8 0Z" /> }
        @case ('Ph') {
          <path class="cheio" d="M7.6 14h8.8l3 5.3A1.8 1.8 0 0 1 17.8 22H6.2a1.8 1.8 0 0 1-1.6-2.7Z" />
          <path d="M8.5 2.8h7M10 3v6.2L4.6 19.3A1.8 1.8 0 0 0 6.2 22h11.6a1.8 1.8 0 0 0 1.6-2.7L14 9.2V3" />
        }
        @default { <path d="M12 21.5V12M8 21.5h8M8.5 12h7M12 7.5v-5M7 8 3.5 4.5M17 8l3.5-3.5" /> }
      }
    </svg>
  `,
  styles: `
    :host { display: inline-flex; flex: none; color: var(--tinta-suave); }
    :host(.de-Umidade) { color: var(--agua); }
    :host(.de-Ph) { color: var(--ph); }

    svg {
      width: 1rem;
      height: 1rem;
      fill: none;
      stroke: currentColor;
      stroke-width: 2.2;
      stroke-linecap: round;
      stroke-linejoin: round;
    }

    .cheio { fill: currentColor; stroke: none; }
  `,
})
export class IconeDeAparelho {
  readonly tipo = input.required<'Irrigador' | Grandeza>();
}
