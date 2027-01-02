import { Component, computed, inject, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DIAS_DA_SEMANA, falarMomento, horariosDoDia, proximosMomentos } from '../dados/dia-dos-agendamentos';
import { FazendaStore } from '../dados/fazenda.store';
import { emMeio, plural } from '../dados/formatos';
import { PedidoDeAgendamento } from '../dados/modelos';
import { AjusteDeNumero } from './ajuste-de-numero';
import { FundoQueDesliza } from './fundo-que-desliza';

const INTERVALOS = [5, 10, 15, 20, 30, 40, 45, 60, 90, 120, 180, 240, 360, 480, 720, 1440];
const SUGESTOES = ['06:00', '12:00', '17:30', '20:00'];

/** A segunda parte da frase: em horários certos ou de tempo em tempo, e em que dias. */
@Component({
  selector: 'app-agendar-quando',
  imports: [AjusteDeNumero, FormsModule, FundoQueDesliza],
  template: `
    <div class="escolha" appFundoQueDesliza role="group" aria-label="Tipo">
      <button type="button" [attr.aria-pressed]="r().tipo === 'Horarios'" (click)="mudou.emit({ tipo: 'Horarios' })">Em horários certos</button>
      <button type="button" [attr.aria-pressed]="r().tipo === 'Intervalo'" (click)="mudou.emit({ tipo: 'Intervalo' })">De tempo em tempo</button>
    </div>

    @if (r().tipo === 'Horarios') {
      <div class="horas">
        @for (h of r().horarios; track $index; let i = $index) {
          <span class="hora">
            <input type="time" [attr.aria-label]="'Horário ' + (i + 1)" [ngModel]="h" (ngModelChange)="mudarHorario(i, $event)" />
            @if (r().horarios.length > 1) {
              <button type="button" [attr.aria-label]="'Tirar ' + (h || 'o horário vazio')" (click)="tirarHorario(i)">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
              </button>
            }
          </span>
        }
      </div>
      <div class="mais">
        <span>Mais um:</span>
        @for (h of sugestoes(); track h) { <button type="button" (click)="somarHorario(h)">{{ h }}</button> }
        <button type="button" (click)="somarHorario('')">Outro</button>
      </div>
    } @else {
      <app-ajuste-de-numero titulo="A cada" rotulo="Intervalo em minutos" unidade="min" [passos]="intervalos()"
                            [valor]="r().intervaloMinutos" (mudou)="mudou.emit({ intervaloMinutos: $event })" />
      <div class="escolha" appFundoQueDesliza role="group" aria-label="Período">
        <button type="button" [attr.aria-pressed]="!comPeriodo()" (click)="mudou.emit({ janelaInicio: null, janelaFim: null })">O dia todo</button>
        <button type="button" [attr.aria-pressed]="comPeriodo()" (click)="abrirPeriodo()">Só num período</button>
      </div>
      @if (comPeriodo()) {
        <div class="periodo">
          <label>Das <input type="time" aria-label="Começo" [ngModel]="r().janelaInicio" (ngModelChange)="mudou.emit({ janelaInicio: $event ?? '' })" /></label>
          <label>às <input type="time" aria-label="Fim" [ngModel]="r().janelaFim" (ngModelChange)="mudou.emit({ janelaFim: $event ?? '' })" /></label>
        </div>
      }
    }

    <div class="bloco">
      <div class="titulo">
        <h3>Em que dias</h3>
        <span>
          <button type="button" (click)="mudou.emit({ dias: [0, 1, 2, 3, 4, 5, 6] })">Todo dia</button>
          <button type="button" (click)="mudou.emit({ dias: [1, 2, 3, 4, 5] })">Seg a sex</button>
        </span>
      </div>
      <div class="dias">
        @for (d of DIAS; track d; let i = $index) {
          <button type="button" [attr.aria-pressed]="r().dias.includes(i)" [attr.aria-label]="d" (click)="alternarDia(i)">{{ d.charAt(0).toUpperCase() }}</button>
        }
      </div>
    </div>

    <div>
      <p class="conta">@if (conta(); as c) { <b>{{ c.regas }} por dia.</b> A primeira é {{ c.primeira }}. } @else { {{ falta() }} }</p>
      <p class="fuso">No fuso da fazenda ({{ fuso() }}).</p>
    </div>
  `,
  styles: `
    :host { display: grid; gap: 1rem; }
    button { padding: 0; border: 0; background: none; color: inherit; cursor: pointer; }
    h3 { font-size: 1rem; font-weight: 750; }
    svg { width: 0.95rem; height: 0.95rem; fill: none; stroke: currentColor; stroke-width: 2.4; stroke-linecap: round; }

    .escolha { --cor-do-fundo: var(--painel); display: grid; grid-template-columns: 1fr 1fr; padding: 0.25rem; border-radius: 99px; background: var(--painel-2); }
    :host-context(:root[data-tema='escuro']) .escolha { --cor-do-fundo: #3a404b; }
    .escolha button { min-height: 2.75rem; padding: 0.2rem 0.5rem; border-radius: 99px; font-size: 0.95rem; font-weight: 700; line-height: 1.15; text-align: center; }
    .escolha [aria-pressed='false'] { color: var(--tinta-suave); }

    .horas { display: flex; flex-wrap: wrap; gap: 0.5rem; }
    .hora { display: flex; align-items: center; border-radius: 16px; background: var(--painel); box-shadow: inset 0 0 0 1px var(--borda-campo); }
    .hora input {
      min-width: 7.2rem; min-height: 3.4rem; padding: 0 0.4rem 0 0.9rem; border: 0; border-radius: 16px; background: none;
      font-size: 1.5rem; font-weight: 800; letter-spacing: -0.02em; outline-offset: -3px;
    }
    .hora button { display: grid; place-items: center; width: 2.75rem; height: 2.75rem; color: var(--tinta-suave); }

    .mais { display: flex; flex-wrap: wrap; align-items: center; gap: 0.4rem; font-size: 0.95rem; }
    .mais span { margin-right: 0.1rem; color: var(--tinta-suave); }
    .mais button { min-height: 2.75rem; padding: 0 0.95rem; border-radius: 99px; background: var(--painel-2); font-weight: 700; }

    .periodo { display: flex; flex-wrap: wrap; gap: 0.6rem 1rem; }
    .periodo label { display: flex; align-items: center; gap: 0.5rem; font-weight: 650; }
    .periodo input { min-width: 6.6rem; min-height: 3rem; padding: 0 0.7rem; border-radius: 14px; font-size: 1.15rem; font-weight: 750; }

    .bloco { display: grid; gap: 0.55rem; }
    .titulo { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; }
    .titulo span { display: flex; gap: 0.9rem; }
    .titulo button { min-height: 2.75rem; color: var(--agua); font-size: 0.92rem; font-weight: 700; }
    .dias { display: grid; grid-template-columns: repeat(7, 1fr); gap: 0.3rem; }
    .dias button {
      justify-self: center; width: 100%; max-width: 3rem; aspect-ratio: 1; border-radius: 50%;
      background: var(--painel-2); color: var(--tinta-suave); font-weight: 750; text-align: center;
    }
    .dias [aria-pressed='true'] { background: var(--agua); color: var(--sobre-agua); }

    .conta { padding: 0.75rem 0.95rem; border-radius: 14px; background: var(--agua-clara); font-size: 0.95rem; line-height: 1.45; }
    .fuso { margin-top: 0.45rem; color: var(--tinta-suave); font-size: 0.85rem; }
  `,
})
export class AgendarQuando {
  private readonly store = inject(FazendaStore);
  readonly r = input.required<PedidoDeAgendamento>();
  readonly hoje = input.required<string>();
  /** Os minutos de hoje que já passaram. */
  readonly minuto = input.required<number>();
  /** O que impede de salvar, se for nesta parte. */
  readonly falta = input.required<string>();
  readonly mudou = output<Partial<PedidoDeAgendamento>>();

  protected readonly DIAS = DIAS_DA_SEMANA;
  protected readonly intervalos = computed(() => {
    const minimo = this.store.configuracao()?.intervaloMinimoMinutos ?? 5;
    return [minimo, ...INTERVALOS.filter((i) => i > minimo)];
  });
  protected readonly sugestoes = computed(() => SUGESTOES.filter((h) => !this.r().horarios.includes(h)).slice(0, 3));
  /** Vazio é um período com o campo apagado; nulo, o dia todo. */
  protected readonly comPeriodo = computed(() => this.r().janelaInicio !== null || this.r().janelaFim !== null);

  protected readonly conta = computed(() => {
    if (this.falta()) return null;
    const [primeira] = proximosMomentos({ ...this.r(), ativo: true }, this.hoje(), this.minuto(), 1);
    return { regas: plural(horariosDoDia(this.r()).length, 'rega', 'regas'), primeira: falarMomento(primeira, this.hoje()) };
  });

  protected readonly fuso = computed(() => {
    const timeZone = this.store.configuracao()?.fusoHorario ?? 'America/Sao_Paulo';
    const nome = new Intl.DateTimeFormat('pt-BR', { timeZone, timeZoneName: 'longGeneric' }).formatToParts().find((p) => p.type === 'timeZoneName');
    return emMeio(nome?.value ?? timeZone).replace('horário Padrão', 'horário');
  });

  protected mudarHorario(i: number, hora: string) {
    this.mudou.emit({ horarios: this.r().horarios.map((h, j) => (j === i ? hora ?? '' : h)) });
  }

  protected tirarHorario(i: number) {
    this.mudou.emit({ horarios: this.r().horarios.filter((_, j) => j !== i) });
  }

  /** Um vazio fica no fim, para preencher. */
  protected somarHorario(hora: string) {
    const horarios = [...this.r().horarios, hora];
    this.mudou.emit({ horarios: hora ? horarios.sort((a, b) => (a || '99').localeCompare(b || '99')) : horarios });
  }

  protected abrirPeriodo() {
    if (!this.comPeriodo()) this.mudou.emit({ janelaInicio: '06:00', janelaFim: '18:00' });
  }

  protected alternarDia(d: number) {
    const { dias } = this.r();
    this.mudou.emit({ dias: dias.includes(d) ? dias.filter((x) => x !== d) : [...dias, d].sort() });
  }
}
