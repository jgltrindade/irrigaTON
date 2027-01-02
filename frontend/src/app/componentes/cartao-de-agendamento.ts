import { Component, computed, inject, input, output } from '@angular/core';
import { AgendamentoDoDia, duracaoFalada, horaDe, intervaloFalado, noDia, solosRegados } from '../dados/dia-dos-agendamentos';
import { FazendaStore } from '../dados/fazenda.store';
import { plural } from '../dados/formatos';
import { descreverAlvos, descreverDias } from '../dados/mesclagem';
import { Chave } from './chave';
import { PlantaDaCultura } from './planta-da-cultura';

const PLANTAS = 3;

/** Um agendamento como um despertador: a hora em destaque, o que rega, quando é a próxima e a chave que pausa. */
@Component({
  selector: 'app-cartao-de-agendamento',
  imports: [Chave, PlantaDaCultura],
  host: { '[class.pausado]': '!a().ativo' },
  template: `
    <div class="cima">
      <h2><button type="button" aria-haspopup="dialog" (click)="abriu.emit()">{{ a().nome }}</button></h2>
      <app-chave [ligada]="a().ativo" [rotulo]="a().nome + ': ligado'" (mudou)="mudou.emit($event)" />
    </div>

    @if (a().tipo === 'Horarios') {
      <p class="hora" [class.muitas]="item().horarios.length > 4">
        @for (h of horas(); track h.hora) {
          <span [class.foi]="h.foi">{{ h.hora }}@if (h.foi) { <span class="sr-only"> (já passou)</span> }</span>
        }
      </p>
    } @else {
      <p class="hora cada"><small>a cada</small> <span>{{ intervalo() }}</span> <small>{{ janela() }}</small></p>
    }

    <div class="oque">
      <span class="plantas" aria-hidden="true">@for (c of culturas(); track $index) { <app-planta-da-cultura [cultura]="c" /> }</span>
      <span><strong>{{ alvos() }}</strong><small>{{ duracao() }} por rega{{ a().pularSeNaoPrecisar ? '' : ', mesmo com solo úmido' }}</small></span>
    </div>

    <div class="pe">
      <!-- As duas ocupam o mesmo lugar: pausar não muda a altura do cartão, por mais comprido que seja o texto -->
      <span class="vezes">
        <span class="vez" [class.parada]="!item().faltam.length" [class.oculta]="!a().ativo">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            @if (item().faltam.length) { <circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /> } @else { <path d="m5 12.5 4.5 4.5L19 7.5" /> }
          </svg>
          {{ vez() }}
        </span>
        @if (!a().ativo) { <span class="vez parada"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6v12M15 6v12" /></svg> Pausado</span> }
      </span>
      <span class="dias">{{ dias() }} <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7" /></svg></span>
    </div>
  `,
  styles: `
    :host {
      --canto: var(--raio-bloco);
      position: relative; display: grid; grid-template-rows: auto auto 1fr auto; gap: 0.55rem; height: 100%; padding: 0.75rem 1.15rem 0.35rem;
      border-radius: var(--canto); background: var(--painel); box-shadow: var(--sombra);
    }
    .cima { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; }
    h2 { min-width: 0; font-size: 1rem; font-weight: 700; }
    /* O cartão inteiro abre o agendamento; a chave fica por cima */
    h2 button { padding: 0; border: 0; background: none; line-height: 1.3; text-align: left; overflow-wrap: anywhere; cursor: pointer; }
    h2 button::after { content: ''; position: absolute; inset: 0; border-radius: var(--canto); }
    h2 button:focus-visible { outline: 0; }
    h2 button:focus-visible::after { outline: 3px solid var(--agua); outline-offset: 2px; }

    .hora {
      display: flex; flex-wrap: wrap; align-items: baseline; gap: 0.1rem 0.9rem;
      font-size: 2.15rem; font-weight: 800; letter-spacing: -0.035em; line-height: 1.1;
    }
    .hora.muitas { gap: 0.1rem 0.7rem; font-size: 1.35rem; line-height: 1.3; }
    .hora.cada { column-gap: 0.45rem; }
    .hora small { font-size: 0.95rem; font-weight: 600; letter-spacing: 0; }
    .hora .foi { color: var(--tinta-suave); font-weight: 650; opacity: 0.75; }
    small { color: var(--tinta-suave); font-size: 0.85rem; font-weight: 500; line-height: 1.35; }

    .oque { align-self: start; display: flex; align-items: center; gap: 0.7rem; min-height: 2.75rem; margin-top: 0.15rem; }
    .oque > :last-child { min-width: 0; overflow-wrap: anywhere; }
    .oque strong, .oque small { display: block; }
    strong { font-weight: 700; line-height: 1.3; }
    .plantas { display: flex; flex: none; }
    app-planta-da-cultura { width: 2.4rem; height: 2.4rem; border-radius: 12px; box-shadow: 0 0 0 2px var(--painel); }
    app-planta-da-cultura + app-planta-da-cultura { margin-left: -1rem; }

    .pe {
      display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; min-height: 2.6rem; padding-block: 0.35rem;
      border-top: 1px solid var(--linha); font-size: 0.92rem; font-weight: 700; line-height: 1.3;
    }
    svg { flex: none; width: 1rem; height: 1rem; fill: none; stroke: currentColor; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; }
    .vez, .dias { display: flex; align-items: center; gap: 0.4rem; }
    .vezes { display: grid; }
    .vez { grid-area: 1 / 1; color: var(--agua); }
    .oculta { visibility: hidden; }
    .vez.parada, .dias { color: var(--tinta-suave); }
    .dias { flex: none; max-width: 50%; font-size: 0.88rem; font-weight: 600; text-align: right; }

    :host(.pausado) :is(.hora, h2, strong) { color: var(--tinta-suave); }
    :host(.pausado) app-planta-da-cultura { filter: saturate(0.35); opacity: 0.8; }

    @media (max-width: 360px) { .hora { font-size: 1.85rem; } app-planta-da-cultura + app-planta-da-cultura { margin-left: -1.5rem; } }
  `,
})
export class CartaoDeAgendamento {
  private readonly store = inject(FazendaStore);
  readonly item = input.required<AgendamentoDoDia>();
  readonly dia = input.required<string>();
  readonly hoje = input.required<string>();
  readonly abriu = output();
  readonly mudou = output<HTMLInputElement>();

  protected readonly a = computed(() => this.item().agendamento);
  protected readonly alvos = computed(() => descreverAlvos(this.a(), this.store.nomeDoSetor(), this.store.nomeDoSolo()));
  protected readonly culturas = computed(() =>
    solosRegados(this.a(), this.store.solos(), this.store.irrigadorPorSolo()).slice(0, PLANTAS).map((s) => s.cultura));
  protected readonly duracao = computed(() => duracaoFalada(this.a().duracaoSegundos));
  protected readonly dias = computed(() => descreverDias(this.a().dias));
  protected readonly intervalo = computed(() => intervaloFalado(this.a().intervaloMinutos ?? 0));
  protected readonly janela = computed(() => {
    const { janelaInicio, janelaFim } = this.a();
    return janelaInicio || janelaFim ? `das ${janelaInicio ?? '00:00'} às ${janelaFim ?? '23:59'}` : 'o dia todo';
  });
  protected readonly horas = computed(() => {
    const { horarios, faltam } = this.item();
    return horarios.map((m) => ({ hora: horaDe(m), foi: !faltam.includes(m) }));
  });

  protected readonly vez = computed(() => {
    const { faltam, horarios } = this.item();
    if (this.dia() !== this.hoje()) {
      const quando = noDia(this.dia(), this.hoje());
      return `${plural(horarios.length, 'rega', 'regas')} ${quando.startsWith('em ') ? 'neste dia' : quando}`;
    }
    return faltam.length ? `Próxima às ${horaDe(faltam[0])}${faltam.length > 1 ? `, faltam ${faltam.length}` : ''}` : 'Terminou por hoje';
  });
}
