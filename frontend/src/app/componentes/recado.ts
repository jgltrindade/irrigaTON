import { Component, computed, effect, input, signal } from '@angular/core';

export interface TextoDoRecado {
  texto: string;
  erro: boolean;
}

/**
 * O que deu certo ou errado, num balão no alto. O que deu certo some sozinho; um erro fica até a próxima ação
 * ou, com erroSome, some depois de um tempo maior.
 */
@Component({
  selector: 'app-recado',
  host: { role: 'status', '[class.visivel]': 'visivel()', '[class.erro]': 'recado()?.erro' },
  template: `{{ visivel() ? recado()?.texto : '' }}`,
  styles: `
    :host {
      position: fixed; top: 0.75rem; left: 1rem; right: 1rem; z-index: 20;
      width: fit-content; max-width: min(calc(100% - 2rem), 34rem); margin: 0 auto; padding: 0.7rem 1.1rem;
      border-radius: 16px; background: var(--selecionado); color: var(--sobre-selecionado);
      box-shadow: 0 10px 30px rgb(0 0 0 / 0.25); font-size: 0.9375rem; font-weight: 700; line-height: 1.4;
      visibility: hidden; pointer-events: none;
    }
    :host(.visivel) { visibility: visible; animation: entra 240ms var(--curva); }
    :host(.erro) { background: var(--critico-fundo); color: var(--critico); box-shadow: inset 0 0 0 2px var(--contorno-critico), 0 10px 30px rgb(0 0 0 / 0.25); }
    @keyframes entra { from { opacity: 0; transform: translateY(-0.75rem); } }
  `,
})
export class Recado {
  readonly recado = input.required<TextoDoRecado | null>();
  readonly erroSome = input(false);
  /** O recado que já cumpriu o tempo dele. */
  private readonly passou = signal<TextoDoRecado | null>(null);
  protected readonly visivel = computed(() => this.recado() !== null && this.recado() !== this.passou());

  constructor() {
    effect((aoLimpar) => {
      const r = this.recado();
      if (!r || (r.erro && !this.erroSome())) return;
      // Um texto comprido fica mais, para dar tempo de ler
      const espera = setTimeout(() => this.passou.set(r), Math.max(r.erro ? 8000 : 4000, r.texto.length * 75));
      aoLimpar(() => clearTimeout(espera));
    });
  }
}
