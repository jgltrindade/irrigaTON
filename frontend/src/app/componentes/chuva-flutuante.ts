import { Component, computed, inject } from '@angular/core';
import { FazendaStore } from '../dados/fazenda.store';
import { TempoDaFazenda } from '../dados/tempo-da-fazenda';
import { FolhaDoPe } from './folha-do-pe';
import { PrevisaoDoTempo } from './previsao-do-tempo';
import { TrocaDeVista } from './vista-do-tempo';

/** A previsão do tempo no celular: um botão à esquerda da cápsula das seções, que abre o tempo das próximas horas num painel. */
@Component({
  selector: 'app-chuva-flutuante',
  imports: [FolhaDoPe, PrevisaoDoTempo, TrocaDeVista],
  template: `
    <button type="button" class="abrir" [class.chove]="chuva().chove" aria-haspopup="dialog"
            [attr.aria-label]="rotulo()" (click)="folha.abrir()">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        @if (chuva().chove) {
          <path d="M7 15.5a4.5 4.5 0 0 1 .6-9A6 6 0 0 1 19 8a3.8 3.8 0 0 1-.5 7.5Z" /><path d="m8.5 18.5-.9 2.5M12.7 18.5l-.9 2.5M16.9 18.5l-.9 2.5" />
        } @else if (momento()?.tempo === 'sol' || momento()?.tempo === 'parcial') {
          <circle cx="12" cy="12" r="4.2" /><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.5 1.5M17.2 17.2l1.5 1.5M18.7 5.3l-1.5 1.5M6.8 17.2l-1.5 1.5" />
        } @else if (momento()?.tempo === 'noite') {
          <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" />
        } @else {
          <path d="M7 18a4.5 4.5 0 0 1 .6-9A6 6 0 0 1 19 10.5a3.8 3.8 0 0 1-.5 7.5Z" />
          @if (!store.previsao()) { <path d="M4 4l16 17" /> }
        }
      </svg>
    </button>

    <app-folha-do-pe #folha [titulo]="tempo.titulo()">
      @if (tempo.trechos().length) { <app-troca-de-vista acoes /> }
      @if (folha.montado()) {
        <app-previsao-do-tempo comRegas />
      }
    </app-folha-do-pe>
  `,
  styles: `
    .abrir {
      display: grid; place-items: center; width: 3.375rem; height: 3.375rem; padding: 0;
      border: 0; border-radius: 50%; background: var(--painel-2); color: var(--tinta-suave); cursor: pointer;
      box-shadow: 0 0 0 5px var(--painel), 0 1px 2px 5px rgb(21 23 28 / 0.06), 0 10px 30px 5px rgb(21 23 28 / 0.12);
    }
    :host-context(:root[data-tema='escuro']) .abrir {
      box-shadow: 0 0 0 5px var(--painel), 0 0 0 6px var(--linha), 0 10px 30px 6px rgb(0 0 0 / 0.5);
    }
    .abrir.chove { color: var(--agua); }
    .abrir:active { background: var(--linha); }
    .abrir svg {
      width: 1.5rem; height: 1.5rem; fill: none; stroke: currentColor;
      stroke-width: 1.9; stroke-linecap: round; stroke-linejoin: round;
    }
  `,
})
export class ChuvaFlutuante {
  protected readonly tempo = inject(TempoDaFazenda);
  protected readonly store = inject(FazendaStore);
  protected readonly chuva = this.tempo.chuva;
  protected readonly momento = this.tempo.momento;

  /** O tempo de agora e a chuva, para quem não vê o ícone. */
  protected readonly rotulo = computed(() => {
    const m = this.momento();
    return `Previsão do tempo. ${m ? `${m.nome} ${m.ate}`.trim() + '. ' : ''}${this.chuva().titulo}: ${this.chuva().detalhe}`;
  });
}
