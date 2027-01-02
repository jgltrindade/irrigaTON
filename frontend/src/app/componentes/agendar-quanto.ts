import { Component, computed, inject, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { aguaPorRega, duracaoFalada, horariosDoDia } from '../dados/dia-dos-agendamentos';
import { FazendaStore } from '../dados/fazenda.store';
import { formatarLitros } from '../dados/formatos';
import { juntar } from '../dados/mesclagem';
import { PedidoDeAgendamento } from '../dados/modelos';
import { AjusteDeNumero } from './ajuste-de-numero';

const DURACOES = [1, 3, 5, 8, 10, 15, 20, 25, 30, 40, 45, 60, 75, 90, 105, 120, 150, 180, 240];
const PRONTAS = [10, 20, 30, 60, 120];

/** A última parte da frase: por quanto tempo, o que fazer com o solo já úmido, e o nome. */
@Component({
  selector: 'app-agendar-quanto',
  imports: [AjusteDeNumero, FormsModule],
  template: `
    <app-ajuste-de-numero titulo="Cada rega dura" rotulo="Duração em segundos" unidade="s" [passos]="duracoes()"
                          [valor]="r().duracaoSegundos" (mudou)="mudou.emit({ duracaoSegundos: $any($event) })" />
    <div class="prontas">
      @for (s of prontas(); track s) {
        <button type="button" [attr.aria-pressed]="r().duracaoSegundos === s" (click)="mudou.emit({ duracaoSegundos: s })">{{ falar(s) }}</button>
      }
    </div>
    @if (agua(); as a) { <p class="conta">@if (a.litros) { <b>{{ a.litros }}</b> }{{ a.resto }}</p> }

    <fieldset>
      <legend>E se o solo já estiver úmido, ou for chover?</legend>
      <label>
        <input type="radio" name="pular" [checked]="r().pularSeNaoPrecisar" (change)="mudou.emit({ pularSeNaoPrecisar: true })" />
        <span class="bola" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg></span>
        <span>
          <strong>Pular essa rega</strong>
          <small>
            Não rega o solo que estiver na umidade mínima dele ou acima, ou acima da crítica com chuva prevista, se ele espera a chuva.
            O padrão da fazenda é {{ padrao().minima }}% e {{ padrao().critica }}%.
          </small>
        </span>
      </label>
      <label>
        <input type="radio" name="pular" [checked]="!r().pularSeNaoPrecisar" (change)="mudou.emit({ pularSeNaoPrecisar: false })" />
        <span class="bola" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg></span>
        <span>
          <strong>Regar assim mesmo</strong>
          <small>Sempre rega no horário, sem olhar os sensores nem a previsão.</small>
        </span>
      </label>
    </fieldset>

    <label class="nome">
      <span>Nome</span>
      <input type="text" maxlength="80" aria-label="Nome" [placeholder]="sugestao()" [ngModel]="r().nome" (ngModelChange)="mudou.emit({ nome: $event })" />
    </label>
  `,
  styles: `
    :host { display: grid; gap: 1rem; }
    .prontas { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 0.4rem; }
    .prontas button {
      min-height: 2.75rem; padding: 0; border: 0; border-radius: 99px; background: var(--painel-2); color: inherit;
      font-size: 0.95rem; font-weight: 700; text-align: center; white-space: nowrap; cursor: pointer;
    }
    .prontas [aria-pressed='true'] { background: var(--selecionado); color: var(--sobre-selecionado); }
    .conta { padding: 0.75rem 0.95rem; border-radius: 14px; background: var(--agua-clara); font-size: 0.95rem; line-height: 1.45; }

    fieldset { display: grid; gap: 0.55rem; }
    legend { margin-bottom: 0.55rem; padding: 0; font-size: 1rem; font-weight: 750; }
    fieldset label { position: relative; display: flex; align-items: center; gap: 0.75rem; padding: 0.75rem 0.9rem; border-radius: 16px; background: var(--painel-2); cursor: pointer; }
    fieldset label:has(:checked) { background: var(--agua-clara); }
    fieldset label:has(:focus-visible) { outline: 3px solid var(--agua); outline-offset: 2px; }
    fieldset input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: pointer; }
    strong, small { display: block; }
    strong { font-weight: 750; }
    small { color: var(--tinta-suave); font-size: 0.85rem; line-height: 1.4; }
    .bola {
      display: grid; place-items: center; flex: none; width: 1.75rem; height: 1.75rem; border-radius: 50%;
      box-shadow: inset 0 0 0 2px var(--borda-campo); color: transparent;
    }
    svg { width: 1rem; height: 1rem; fill: none; stroke: currentColor; stroke-width: 3; stroke-linecap: round; stroke-linejoin: round; }
    :checked + .bola { background: var(--agua); box-shadow: none; color: var(--sobre-agua); }

    .nome { display: grid; gap: 0.3rem; font-weight: 750; }
    .nome input { min-height: 3rem; padding: 0 0.9rem; border-radius: 14px; font-size: 1rem; font-weight: 550; }
    .nome input::placeholder { color: var(--tinta-suave); opacity: 1; }
    @media (max-width: 360px) { .prontas button { font-size: 0.85rem; } }
  `,
})
export class AgendarQuanto {
  private readonly store = inject(FazendaStore);
  readonly r = input.required<PedidoDeAgendamento>();
  readonly maxima = input.required<number>();
  /** O nome que ele ganha se ninguém der outro. */
  readonly sugestao = input.required<string>();
  readonly mudou = output<Partial<PedidoDeAgendamento>>();

  protected readonly falar = duracaoFalada;
  protected readonly padrao = computed(() => this.store.limitesPadrao().umidade);
  protected readonly duracoes = computed(() => [...DURACOES.filter((s) => s < this.maxima()), this.maxima()]);
  protected readonly prontas = computed(() => PRONTAS.filter((s) => s <= this.maxima()));

  protected readonly agua = computed(() => {
    const r = this.r();
    if (!(r.duracaoSegundos >= 1) || (!r.soloIds.length && !r.setorIds.length)) return null;
    const { litros, semVazao } = aguaPorRega(r, this.store.solos(), this.store.irrigadorPorSolo());
    if (!litros) return { litros: '', resto: 'Sem a vazão do irrigador no Cadastro, não dá para estimar os litros.' };
    const fora = semVazao.length ? `, sem contar ${juntar(semVazao)}, que não ${semVazao.length > 1 ? 'têm' : 'tem'} a vazão cadastrada` : '';
    return { litros: `Cerca de ${formatarLitros(litros)} por rega`, resto: `, ${formatarLitros(litros * horariosDoDia(r).length)} por dia${fora}.` };
  });
}
