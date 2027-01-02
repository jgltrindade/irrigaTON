import { Component, computed, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';

/** Um número grande entre um menos e um mais, que andam por valores redondos. Tocar no número deixa digitar qualquer outro. */
@Component({
  selector: 'app-ajuste-de-numero',
  imports: [FormsModule],
  template: `
    <button type="button" aria-label="Menos tempo" (click)="andar(-1)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14" /></svg></button>
    <label>
      <span>{{ titulo() }}</span>
      <span class="numero">
        <input type="number" inputmode="numeric" [min]="passos()[0]" [max]="passos().at(-1)!" [attr.aria-label]="rotulo()" [style.width.ch]="largura()"
               [ngModel]="valor()" (ngModelChange)="mudou.emit($event)" />
        {{ unidade() }}
      </span>
    </label>
    <button type="button" aria-label="Mais tempo" (click)="andar(1)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg></button>
  `,
  styles: `
    :host {
      display: grid; grid-template-columns: 3.25rem 1fr 3.25rem; align-items: center; gap: 0.5rem;
      padding: 0.7rem; border-radius: 20px; background: var(--painel-2);
    }
    button {
      display: grid; place-items: center; width: 3.25rem; height: 3.25rem; padding: 0; border: 0; border-radius: 50%;
      background: var(--painel); color: inherit; box-shadow: var(--sombra); cursor: pointer;
    }
    :host-context(:root[data-tema='escuro']) button { background: #3a404b; }
    svg { width: 1.15rem; height: 1.15rem; fill: none; stroke: currentColor; stroke-width: 2.2; stroke-linecap: round; }
    label { display: grid; justify-items: center; color: var(--tinta-suave); font-size: 0.9rem; font-weight: 600; }
    .numero { display: flex; align-items: baseline; gap: 0.25rem; color: var(--tinta); font-size: 1.3rem; font-weight: 800; }
    .numero input {
      min-height: 0; padding: 0; border: 0; border-radius: 8px; background: none; appearance: textfield;
      font-size: 2.4rem; font-weight: 800; letter-spacing: -0.03em; line-height: 1.15; text-align: right;
    }
    .numero input::-webkit-inner-spin-button { display: none; }
  `,
})
export class AjusteDeNumero {
  readonly valor = input.required<number | null>();
  /** Os valores redondos, em ordem: o primeiro e o último são os limites. */
  readonly passos = input.required<readonly number[]>();
  readonly titulo = input.required<string>();
  readonly rotulo = input.required<string>();
  readonly unidade = input.required<string>();
  readonly mudou = output<number | null>();

  protected readonly largura = computed(() => Math.max(1, String(this.valor() ?? '').length) + 0.15);

  protected andar(sentido: 1 | -1) {
    const [valor, passos] = [this.valor() ?? 0, this.passos()];
    this.mudou.emit(sentido > 0 ? passos.find((p) => p > valor) ?? passos.at(-1)! : passos.filter((p) => p < valor).at(-1) ?? passos[0]);
  }
}
