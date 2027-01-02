import { Component, input, output } from '@angular/core';

/**
 * Liga e desliga com um toque: um checkbox de verdade, desenhado como interruptor.
 * Quem usa recebe o próprio campo, para devolvê-lo ao que era se a API recusar.
 */
@Component({
  selector: 'app-chave',
  template: `
    <input type="checkbox" role="switch" [checked]="ligada()" [attr.aria-label]="rotulo()" (change)="mudou.emit($any($event.target))" />
    <span aria-hidden="true"></span>
  `,
  styles: `
    :host { position: relative; z-index: 1; display: block; flex: none; width: 3.25rem; height: 2.75rem; }
    input[type='checkbox'] { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: pointer; }
    span {
      position: absolute; inset: 0.45rem 0; border-radius: 99px; background: var(--borda-campo);
      pointer-events: none; transition: background-color 160ms;
    }
    span::after {
      content: ''; position: absolute; top: 0.2rem; left: 0.22rem; width: 1.45rem; height: 1.45rem; border-radius: 50%;
      background: #fff; transition: transform 220ms var(--curva);
    }
    :checked + span { background: var(--bom); }
    :host-context(:root[data-tema='escuro']) :checked + span { background: #2f9d5c; } /* o verde de texto apagaria o botão branco */
    :checked + span::after { transform: translateX(1.36rem); }
    :focus-visible + span { outline: 3px solid var(--agua); outline-offset: 2px; }
  `,
})
export class Chave {
  readonly ligada = input.required<boolean>();
  readonly rotulo = input.required<string>();
  readonly mudou = output<HTMLInputElement>();
}
