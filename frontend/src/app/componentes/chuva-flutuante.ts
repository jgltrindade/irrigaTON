import { Component, computed, inject } from '@angular/core';
import { efeitoNaRega, resumirChuva } from '../dados/chuva';
import { FazendaStore } from '../dados/fazenda.store';
import { formatarNumero, haQuantoTempo } from '../dados/formatos';
import { regasDaRegua } from '../dados/proximas-regas';
import { Relogio } from '../dados/relogio';
import { FolhaDoPe } from './folha-do-pe';
import { ReguaDoDia } from './regua-do-dia';

/** A previsão de chuva no celular: um botão à esquerda da cápsula das seções, que abre a previsão num painel. */
@Component({
  selector: 'app-chuva-flutuante',
  imports: [FolhaDoPe, ReguaDoDia],
  template: `
    <button type="button" class="abrir" [class.chove]="chuva().chove" aria-haspopup="dialog"
            [attr.aria-label]="chuva().titulo + ': ' + chuva().detalhe" (click)="folha.abrir()">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        @if (chuva().chove) {
          <path d="M7 15.5a4.5 4.5 0 0 1 .6-9A6 6 0 0 1 19 8a3.8 3.8 0 0 1-.5 7.5Z" /><path d="m8.5 18.5-.9 2.5M12.7 18.5l-.9 2.5M16.9 18.5l-.9 2.5" />
        } @else {
          <path d="M7 18a4.5 4.5 0 0 1 .6-9A6 6 0 0 1 19 10.5a3.8 3.8 0 0 1-.5 7.5Z" />
          @if (!store.previsao()) { <path d="M4 4l16 17" /> }
        }
      </svg>
    </button>

    <app-folha-do-pe #folha [titulo]="chuva().titulo">
      @if (folha.montado()) {
        <div class="previsao">
          @if (store.previsao(); as p) {
            @if (chuva().chove) {
              <dl>
                <div><dt>Quantidade</dt><dd>{{ numero(p.chuvaMm) }} mm</dd></div>
                @if (p.probabilidadeMaxima !== null) { <div><dt>Chance</dt><dd>até {{ p.probabilidadeMaxima }}%</dd></div> }
              </dl>
            }
          } @else {
            <p>{{ chuva().detalhe }}.</p>
          }
          <p>{{ efeito() }}</p>
          <h3>Próximas 12 horas</h3>
          <app-regua-do-dia [agora]="agora()" [previsao]="store.previsao()" [agendadas]="regas()" />
          @if (store.previsao(); as p) { <p class="quando">Previsão consultada {{ haQuantoTempo(p.consultadaEm, agora()) }}</p> }
        </div>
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
    svg {
      width: 1.5rem; height: 1.5rem; fill: none; stroke: currentColor;
      stroke-width: 1.9; stroke-linecap: round; stroke-linejoin: round;
    }

    .previsao { display: grid; gap: 1rem; padding: 0.25rem 1.25rem 0.5rem; }
    p { margin: 0; line-height: 1.5; }
    dl { display: flex; gap: 2.5rem; margin: 0; }
    dt { font-size: 0.875rem; color: var(--tinta-suave); }
    dd { margin: 0; font-size: 1.75rem; font-weight: 800; letter-spacing: -0.02em; line-height: 1.2; }
    h3 { margin: 0.5rem 0 0; font-size: 1rem; font-weight: 750; }
    .quando { font-size: 0.8125rem; color: var(--tinta-suave); }
  `,
})
export class ChuvaFlutuante {
  protected readonly store = inject(FazendaStore);
  protected readonly agora = inject(Relogio).agora;
  protected readonly numero = formatarNumero;
  protected readonly haQuantoTempo = haQuantoTempo;

  protected readonly chuva = computed(() => resumirChuva(this.store.previsao()));
  protected readonly efeito = computed(() => efeitoNaRega(this.store.previsao(), this.store.regras()));
  protected readonly regas = computed(() =>
    regasDaRegua(this.store.agendamentos(), this.store.nomeDoSetor(), this.store.nomeDoSolo(), this.agora()));
}
