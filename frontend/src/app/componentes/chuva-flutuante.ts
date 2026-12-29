import { Component, computed, inject } from '@angular/core';
import { efeitoNaRega, resumirChuva } from '../dados/chuva';
import { FazendaStore } from '../dados/fazenda.store';
import { formatarHoraCurta, haQuantoTempo } from '../dados/formatos';
import { agendamentosAtivos, regasDaRegua } from '../dados/proximas-regas';
import { Relogio } from '../dados/relogio';
import { HORA, HORAS_DO_RELOGIO, resumirChuvaDoDia, horasDoTempo, resumirSol, tempoDeAgora, trechosDoTempo } from '../dados/tempo';
import { DesenhoDoTempo } from './desenho-do-tempo';
import { FolhaDoPe } from './folha-do-pe';
import { TrocaDeVista, VistaDoTempo } from './vista-do-tempo';

/** A previsão do tempo no celular: um botão à esquerda da cápsula das seções, que abre o tempo das próximas horas num painel. */
@Component({
  selector: 'app-chuva-flutuante',
  imports: [DesenhoDoTempo, FolhaDoPe, TrocaDeVista, VistaDoTempo],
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

    <app-folha-do-pe #folha [titulo]="trechos().length ? 'Próximas 12 horas' : chuva().titulo">
      @if (trechos().length) { <app-troca-de-vista acoes /> }
      @if (folha.montado()) {
        <div class="previsao">
          @if (trechos().length) {
            <app-vista-do-tempo [agora]="agora()" [horas]="horas()" [trechos]="trechos()" [momento]="momento()" [regas]="horariosDasRegas()" />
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
            <p>{{ chuva().detalhe }}.</p>
          }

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
          <p>{{ efeito() }}</p>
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
    .abrir svg {
      width: 1.5rem; height: 1.5rem; fill: none; stroke: currentColor;
      stroke-width: 1.9; stroke-linecap: round; stroke-linejoin: round;
    }

    .previsao { display: grid; gap: 1rem; padding: 0.25rem 1.25rem 0.5rem; }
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
export class ChuvaFlutuante {
  protected readonly store = inject(FazendaStore);
  protected readonly agora = inject(Relogio).agora;
  protected readonly haQuantoTempo = haQuantoTempo;

  protected readonly chuva = computed(() => resumirChuva(this.store.previsao()));
  protected readonly efeito = computed(() => efeitoNaRega(this.store.previsao(), this.store.regras()));
  /** O começo da hora: o que só muda de hora em hora não é refeito a cada segundo. */
  private readonly horaAtual = computed(() => Math.floor(this.agora() / HORA) * HORA);
  protected readonly trechos = computed(() => trechosDoTempo(this.store.previsao(), this.horaAtual()));
  protected readonly horas = computed(() => horasDoTempo(this.store.previsao(), this.horaAtual()));
  protected readonly horariosDasRegas = computed(() =>
    agendamentosAtivos(this.store.agendamentos()).map((a) => Date.parse(a.proximaExecucaoEm!)));
  protected readonly momento = computed(() => tempoDeAgora(this.store.previsao(), this.agora()));
  protected readonly sol = computed(() => resumirSol(this.store.previsao(), this.agora()));
  protected readonly chuvaDoDia = computed(() => resumirChuvaDoDia(this.store.previsao(), this.agora()));

  /** O tempo de agora e a chuva, para quem não vê o ícone. */
  protected readonly rotulo = computed(() => {
    const m = this.momento();
    return `Previsão do tempo. ${m ? `${m.nome} ${m.ate}`.trim() + '. ' : ''}${this.chuva().titulo}: ${this.chuva().detalhe}`;
  });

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
