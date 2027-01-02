import { Component, computed, input, output, signal, viewChild } from '@angular/core';
import { diaCurto, diaPorExtenso, diasDoMes, quantosRegam, somarDias } from '../dados/dia-dos-agendamentos';
import { plural } from '../dados/formatos';
import { Agendamento } from '../dados/modelos';
import { FolhaDoPe } from './folha-do-pe';
import { FundoQueDesliza } from './fundo-que-desliza';

const MESES_A_FRENTE = 11;
/** Mais pontos do que isto não cabem embaixo do número; o leitor de tela ouve a conta inteira. */
const PONTOS = 4;

/** O dia que a página de Agendamentos mostra: hoje e amanhã num toque, e qualquer outra data no calendário. */
@Component({
  selector: 'app-escolha-do-dia',
  imports: [FolhaDoPe, FundoQueDesliza],
  template: `
    <div class="dias" appFundoQueDesliza role="group" aria-label="Dia">
      <button type="button" [attr.aria-pressed]="dia() === hoje()" (click)="escolheu.emit(hoje())">Hoje</button>
      <button type="button" [attr.aria-pressed]="dia() === amanha()" (click)="escolheu.emit(amanha())">Amanhã</button>
      <button type="button" class="outro" aria-haspopup="dialog" [attr.aria-pressed]="longe()"
              [attr.aria-label]="longe() ? extenso(dia()) + '. Trocar no calendário' : 'Outro dia, no calendário'" (click)="abrir()">
        <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15.5" rx="3" /><path d="M3.5 10h17M8 3v4M16 3v4" /></svg>
        {{ longe() ? curto() : 'Outro dia' }}
      </button>
    </div>

    <app-folha-do-pe #folha titulo="Escolher o dia">
      @if (folha.montado()) {
        <div class="calendario">
          <div class="mes">
            <button type="button" aria-label="Mês anterior" [disabled]="aFrente() === 0" (click)="aFrente.set(aFrente() - 1)">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7" /></svg>
            </button>
            <strong aria-live="polite">{{ mes().titulo }}</strong>
            <button type="button" aria-label="Próximo mês" [disabled]="aFrente() === ultimoMes" (click)="aFrente.set(aFrente() + 1)">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7" /></svg>
            </button>
          </div>
          <div class="folhinha">
            @for (d of ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb']; track d) { <span class="semana" aria-hidden="true">{{ d }}</span> }
            @for (d of mes().dias; track d.dia) {
              <button type="button" [style.grid-column]="$first ? mes().vazios + 1 : null" [class.hoje]="d.dia === hoje()" [disabled]="d.passou"
                      [attr.aria-pressed]="d.dia === dia()" [attr.aria-label]="d.rotulo" (click)="escolher(d.dia)">
                <b>{{ d.numero }}</b>
                <span class="pontos" aria-hidden="true">@for (p of d.pontos; track $index) { <i></i> }</span>
              </button>
            }
          </div>
          <p>Cada ponto é um agendamento que rega no dia.</p>
        </div>
      }
    </app-folha-do-pe>
  `,
  styles: `
    :host { display: block; }

    /* Três partes iguais: a do meio fica no meio da tela */
    .dias {
      display: grid; grid-template-columns: repeat(3, 1fr); width: 100%; max-width: 26rem; margin-inline: auto;
      padding: 0.25rem; border-radius: 99px; background: var(--painel); box-shadow: var(--sombra);
    }
    button { padding: 0; border: 0; background: none; color: inherit; cursor: pointer; }
    button:disabled { opacity: 0.4; cursor: default; }
    .dias button {
      display: flex; align-items: center; justify-content: center; gap: 0.4rem; min-height: 2.75rem; border-radius: 99px;
      font-weight: 750; white-space: nowrap; transition: color 180ms 50ms;
    }
    .dias [aria-pressed='true'] { color: var(--sobre-selecionado); }
    svg { flex: none; width: 1.05rem; height: 1.05rem; fill: none; stroke: currentColor; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; }

    .calendario { display: grid; gap: 1rem; padding: 0.25rem 1.25rem 0.5rem; }
    .mes { display: flex; align-items: center; justify-content: space-between; font-size: 1.1rem; }
    .mes strong { font-weight: 800; }
    .mes button { display: grid; place-items: center; width: 2.75rem; height: 2.75rem; border-radius: 50%; background: var(--painel-2); }
    .folhinha { display: grid; grid-template-columns: repeat(7, 1fr); gap: 0.2rem; }
    .semana { padding-bottom: 0.25rem; color: var(--tinta-suave); font-size: 0.85rem; font-weight: 650; text-align: center; }
    .folhinha button { display: grid; justify-items: center; align-content: center; gap: 0.2rem; height: 3.1rem; border-radius: 16px; }
    .folhinha b { font-size: 1.05rem; font-weight: 750; line-height: 1.1; }
    .folhinha .hoje b { color: var(--agua); }
    .pontos { display: flex; gap: 3px; height: 5px; }
    .pontos i { width: 5px; height: 5px; border-radius: 50%; background: var(--agua); }
    .folhinha [aria-pressed='true'] { background: var(--selecionado); color: var(--sobre-selecionado); }
    .folhinha [aria-pressed='true'] b { color: inherit; }
    .folhinha [aria-pressed='true'] i { background: currentColor; }
    p { color: var(--tinta-suave); font-size: 0.875rem; }

    @media (hover: hover) {
      .folhinha button:not(:disabled, [aria-pressed='true']):hover { background: var(--painel-2); }
    }
    /* Com a data de outro mês escolhida, o texto precisa do lugar do ícone */
    @media (max-width: 400px) {
      .dias button { font-size: 0.95rem; }
      .outro[aria-pressed='true'] svg { display: none; }
    }
    @media (max-width: 360px) { .dias button { gap: 0.3rem; font-size: 0.875rem; } }
  `,
})
export class EscolhaDoDia {
  readonly dia = input.required<string>();
  readonly hoje = input.required<string>();
  readonly agendamentos = input.required<readonly Agendamento[]>();
  readonly escolheu = output<string>();

  private readonly folha = viewChild.required(FolhaDoPe);
  protected readonly ultimoMes = MESES_A_FRENTE;
  protected readonly extenso = diaPorExtenso;
  protected readonly aFrente = signal(0);

  protected readonly amanha = computed(() => somarDias(this.hoje(), 1));
  protected readonly longe = computed(() => this.dia() > this.amanha());
  protected readonly curto = computed(() => diaCurto(this.dia(), this.hoje()));
  protected readonly mes = computed(() => {
    const mes = diasDoMes(this.hoje(), this.aFrente());
    return {
      ...mes,
      dias: mes.dias.map((d) => {
        const regam = d.passou ? 0 : quantosRegam(this.agendamentos(), d.dia);
        return {
          ...d, pontos: Array.from({ length: Math.min(regam, PONTOS) }),
          rotulo: `${diaPorExtenso(d.dia)}, ${regam ? plural(regam, 'agendamento', 'agendamentos') : 'sem rega'}`,
        };
      }),
    };
  });

  /** O calendário abre no mês do dia que está na página. */
  protected abrir() {
    const [dia, hoje] = [this.dia(), this.hoje()];
    const meses = (Number(dia.slice(0, 4)) - Number(hoje.slice(0, 4))) * 12 + Number(dia.slice(5, 7)) - Number(hoje.slice(5, 7));
    this.aFrente.set(Math.min(meses, MESES_A_FRENTE));
    this.folha().abrir();
  }

  protected escolher(dia: string) {
    this.folha().fechar();
    this.escolheu.emit(dia);
  }
}
