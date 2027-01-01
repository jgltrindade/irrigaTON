import { Component, booleanAttribute, computed, inject, input } from '@angular/core';
import { efeitoNaRega } from '../dados/chuva';
import { FazendaStore } from '../dados/fazenda.store';
import { formatarHoraCurta, haQuantoTempo } from '../dados/formatos';
import { agendamentosAtivos, regasDaRegua } from '../dados/proximas-regas';
import { Relogio } from '../dados/relogio';
import { HORA, HORAS_DO_RELOGIO, resumirChuvaDoDia, resumirSol } from '../dados/tempo';
import { TempoDaFazenda } from '../dados/tempo-da-fazenda';
import { DesenhoDoTempo } from './desenho-do-tempo';
import { VistaDoTempo } from './vista-do-tempo';

/**
 * O tempo das próximas 12 horas, no relógio ou em cápsulas, até quando tem sol, quando chove e o que isso muda na rega.
 * No painel do celular, as regas agendadas vêm junto; na página, elas têm o cartão delas.
 */
@Component({
  selector: 'app-previsao-do-tempo',
  imports: [DesenhoDoTempo, VistaDoTempo],
  template: `
    @if (tempo.trechos().length) {
      <app-vista-do-tempo [agora]="agora()" [horas]="tempo.horas()" [trechos]="tempo.trechos()" [momento]="tempo.momento()" [regas]="horariosDasRegas()" />
      <dl>
        @if (sol(); as s) {
          <div>
            <dt><svg viewBox="-20 -20 40 40" aria-hidden="true"><g app-desenho-do-tempo="sol" /></svg>Sol</dt>
            <dd>{{ s.valor }}<small>{{ s.detalhe }}</small></dd>
          </div>
        }
        @if (chuvaDoDia(); as c) {
          <div>
            <dt><svg viewBox="-20 -20 40 40" aria-hidden="true"><g app-desenho-do-tempo="chuva" /></svg>Chuva</dt>
            <dd>{{ c.valor }}<small>{{ c.detalhe }}</small></dd>
          </div>
        }
      </dl>
    } @else {
      <p>{{ tempo.chuva().detalhe }}.</p>
    }

    @if (comRegas()) {
      <h3>Regas agendadas</h3>
      <ul>
        @for (r of regas().logo; track r.id) {
          <li><svg class="gota" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5 18.4 12.6a7.4 7.4 0 1 1-12.8 0Z" /></svg>
            <span><strong>{{ r.hora }}</strong> {{ r.nome }}<small>{{ r.detalhe }}</small></span></li>
        } @empty {
          <li class="suave">Nenhuma nas próximas 12 horas.</li>
        }
        @if (regas().depois; as d) { <li class="suave">Depois: {{ d.nome }}, {{ d.quando }}</li> }
      </ul>
    }
    <p>{{ efeito() }}</p>
    @if (store.previsao(); as p) { <p class="quando">Previsão consultada {{ haQuantoTempo(p.consultadaEm, agora()) }}</p> }
  `,
  styles: `
    :host { display: grid; gap: 1rem; padding: 0.25rem 1.25rem 0.5rem; }
    p { margin: 0; line-height: 1.5; }
    dl { display: grid; grid-template-columns: 1fr 1fr; gap: 0.75rem; margin: 0; }
    dt { display: flex; align-items: center; gap: 0.35rem; font-size: 0.875rem; color: var(--tinta-suave); }
    dt svg { width: 1.75rem; height: 1.75rem; }
    dd { margin: 0; font-size: 1.375rem; font-weight: 800; letter-spacing: -0.02em; line-height: 1.25; }
    small { display: block; font-size: 0.8125rem; font-weight: 500; letter-spacing: 0; line-height: 1.4; color: var(--tinta-suave); }
    h3 { margin: 0.25rem 0 -0.5rem; font-size: 1rem; font-weight: 750; }
    ul { display: grid; gap: 0.5rem; margin: 0; padding: 0; list-style: none; font-size: 0.9375rem; }
    li { display: flex; gap: 0.5rem; }
    .gota { flex: none; width: 0.9rem; height: 0.9rem; margin-top: 0.25rem; fill: var(--agua); }
    .suave { font-size: 0.8125rem; color: var(--tinta-suave); }
    .quando { font-size: 0.8125rem; color: var(--tinta-suave); }
  `,
})
export class PrevisaoDoTempo {
  readonly comRegas = input(false, { transform: booleanAttribute });
  protected readonly store = inject(FazendaStore);
  protected readonly tempo = inject(TempoDaFazenda);
  protected readonly agora = inject(Relogio).agora;
  protected readonly haQuantoTempo = haQuantoTempo;

  protected readonly efeito = computed(() => efeitoNaRega(
    this.store.previsao(), this.store.regras(), this.store.solos().filter((s) => this.store.irrigadorPorSolo().has(s.id))));
  protected readonly horariosDasRegas = computed(() =>
    agendamentosAtivos(this.store.agendamentos()).map((a) => Date.parse(a.proximaExecucaoEm!)));
  protected readonly sol = computed(() => resumirSol(this.store.previsao(), this.agora()));
  protected readonly chuvaDoDia = computed(() => resumirChuvaDoDia(this.store.previsao(), this.agora()));

  /** As regas das próximas 12 horas e a primeira depois delas. */
  protected readonly regas = computed(() => {
    const todas = regasDaRegua(this.store.agendamentos(), this.store.nomeDoSetor(), this.store.nomeDoSolo(), this.agora());
    const fim = this.agora() + HORAS_DO_RELOGIO * HORA;
    return {
      logo: todas.filter((r) => Date.parse(r.em) <= fim).map((r) => ({ ...r, hora: formatarHoraCurta(r.em) })),
      depois: todas.find((r) => Date.parse(r.em) > fim),
    };
  });
}
