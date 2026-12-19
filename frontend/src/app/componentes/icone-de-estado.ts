import { Component, input } from '@angular/core';

export type Tom = 'bom' | 'atencao' | 'critico' | 'neutro' | 'andamento';

/** O ícone que acompanha cada estado, para a cor nunca ser a única pista. */
@Component({
  selector: 'app-icone-de-estado',
  template: `
    <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2"
         stroke-linecap="round" stroke-linejoin="round">
      @switch (tom()) {
        @case ('bom') { <path d="M3 8.5l3.2 3L13 4.5" /> }
        @case ('atencao') { <path d="M8 2.5l6 11H2z" /><path d="M8 7v2.5" /><path d="M8 12h.01" /> }
        @case ('critico') { <circle cx="8" cy="8" r="6" /><path d="M5.8 5.8l4.4 4.4M10.2 5.8l-4.4 4.4" /> }
        @case ('andamento') { <circle cx="8" cy="8" r="6" stroke-dasharray="3 2.5" /> }
        @default { <circle cx="8" cy="8" r="3" fill="currentColor" stroke="none" /> }
      }
    </svg>
  `,
  styles: `
    :host { display: contents; }
    svg { width: 1em; height: 1em; flex: none; vertical-align: -0.125em; }
  `,
})
export class IconeDeEstado {
  readonly tom = input.required<Tom>();
}
