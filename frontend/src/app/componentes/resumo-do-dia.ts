import { Component, computed, inject, input } from '@angular/core';
import { AgendamentoDoDia, duracaoFalada, falarMomento, horaDe, minutosDe, quantoFalta, solosRegados, tituloDoDia } from '../dados/dia-dos-agendamentos';
import { FazendaStore } from '../dados/fazenda.store';
import { diaDe, formatarHoraCurta, plural } from '../dados/formatos';
import { descreverAlvos } from '../dados/mesclagem';
import { Agendamento } from '../dados/modelos';
import { agendamentosAtivos } from '../dados/proximas-regas';
import { PlantaDaCultura } from './planta-da-cultura';

const FAIXAS = 5;
/** Um traço para cada rega, num desenho com a largura do dia em minutos. */
const tracos = (minutos: readonly number[]) => minutos.map((m) => `M${m} 0v1`).join('');

/**
 * O dia num cartão só: hoje, quanto falta para a próxima rega; em outro dia, quantas são e qual é a primeira.
 * Embaixo, as 24 horas de cada agendamento. A faixa de um pausado fica, apagada, para o cartão não mudar de tamanho.
 */
@Component({
  selector: 'app-resumo-do-dia',
  imports: [PlantaDaCultura],
  template: `
    <p class="titulo">
      @if (minuto() !== null) {
        @if (proxima(); as p) {
          Próxima rega @if (p.falta) { em <b>{{ p.falta }}</b> } @else { <b>agora</b> }
        } @else { <b>Nenhuma rega marcada</b> }
      } @else {
        <b>{{ titulo() }}</b>, {{ total() ? plural(total(), 'rega', 'regas') : 'sem rega' }}
      }
    </p>
    <p class="detalhe">{{ detalhe() }}</p>

    @if (faixas().length) {
      <div class="faixas" aria-hidden="true">
        @for (f of faixas(); track f.id) {
          <div class="faixa" [class.apagada]="!f.ativo">
            <app-planta-da-cultura [cultura]="f.cultura" />
            <span class="dia">
              <svg viewBox="0 0 1440 1" preserveAspectRatio="none">
                <path class="foi" [attr.d]="f.passaram" /><path [attr.d]="f.faltam" />
              </svg>
              @if (minuto() !== null) { <i [style.left.%]="minuto()! / 14.4"></i> }
            </span>
          </div>
        }
        <div class="eixo">
          @for (h of [0, 6, 12, 18]; track h) { <span [style.left.%]="h / 0.24">{{ h }} h</span> }
          <span class="fim">24 h</span>
        </div>
      </div>
      @if (regam().length > faixas().length) {
        <p class="detalhe">E mais {{ plural(regam().length - faixas().length, 'agendamento', 'agendamentos') }}, nos cartões abaixo.</p>
      }
    }
  `,
  styles: `
    :host {
      display: grid; gap: 0.35rem; padding: 1.15rem 1.25rem 1rem; border-radius: var(--raio-bloco);
      background: var(--enchendo-fundo); color: var(--enchendo-tinta);
    }
    .titulo { font-size: 1.35rem; font-weight: 700; letter-spacing: -0.02em; line-height: 1.25; }
    b { font-weight: 800; }
    .detalhe { color: var(--enchendo-tinta-suave); font-size: 0.95rem; line-height: 1.45; }
    .faixas { display: grid; gap: 0.35rem; margin-top: 0.6rem; }
    .faixa { display: flex; align-items: center; gap: 0.6rem; }
    app-planta-da-cultura { width: 1.75rem; height: 1.75rem; border-radius: 9px; }
    .dia { position: relative; flex: 1; height: 1.35rem; border-radius: 7px; background: color-mix(in srgb, var(--enchendo-agua) 38%, var(--enchendo-fundo)); }
    /* O traço é centrado na hora: a folga de 1,5 px de cada lado deixa o da meia-noite inteiro */
    svg { position: absolute; left: 1.5px; width: calc(100% - 3px); height: 100%; overflow: visible; }
    path { stroke: var(--agua); stroke-width: 3; vector-effect: non-scaling-stroke; }
    .foi { opacity: 0.38; }
    .dia i { position: absolute; inset-block: -0.15rem; width: 2px; margin-left: -1px; background: var(--enchendo-tinta); }
    .apagada app-planta-da-cultura { filter: saturate(0.3); opacity: 0.6; }
    .apagada path { stroke: var(--borda-campo); opacity: 0.45; }
    .eixo { position: relative; height: 1.15rem; margin-left: 2.35rem; color: var(--enchendo-tinta-suave); font-size: 0.78rem; font-weight: 600; }
    .eixo span { position: absolute; transform: translateX(-50%); white-space: nowrap; }
    .eixo span:first-child, .eixo .fim { transform: none; }
    .eixo .fim { right: 0; }

    /* Com um nome comprido, o detalhe usa duas linhas: elas ficam reservadas, e os cartões não pulam de um dia para o outro */
    @media (max-width: 760px) { .titulo + .detalhe { min-height: 2.9em; } }
    @media (max-width: 430px) { path { stroke-width: 2; } }
    @media (min-width: 761px) { :host { padding: 1.4rem 1.6rem 1.2rem; } .titulo { font-size: 1.7rem; } }
  `,
})
export class ResumoDoDia {
  private readonly store = inject(FazendaStore);
  readonly dia = input.required<string>();
  readonly hoje = input.required<string>();
  /** O momento, de minuto em minuto. */
  readonly agora = input.required<number>();
  /** Os minutos de hoje que já passaram; nulo em outro dia, que ainda está todo pela frente. */
  readonly minuto = input.required<number | null>();
  readonly regam = input.required<readonly AgendamentoDoDia[]>();

  protected readonly plural = plural;
  protected readonly titulo = computed(() => tituloDoDia(this.dia(), this.hoje()));
  private readonly ligados = computed(() => this.regam().filter((x) => x.agendamento.ativo));
  protected readonly total = computed(() => this.ligados().reduce((n, x) => n + x.faltam.length, 0));

  /** De todos os dias: se hoje já acabou, é a de amanhã ou a de domingo. */
  protected readonly proxima = computed(() => {
    const a = agendamentosAtivos(this.store.agendamentos())[0];
    return a ? { a, em: Date.parse(a.proximaExecucaoEm!), falta: quantoFalta(Date.parse(a.proximaExecucaoEm!) - this.agora()) } : null;
  });

  protected readonly detalhe = computed(() => {
    if (this.minuto() === null) {
      const primeiro = this.ligados().find((x) => x.faltam.length);
      return primeiro ? `A primeira é às ${horaDe(primeiro.faltam[0])}: ${this.alvos(primeiro.agendamento)}` : 'Neste dia, só a regra automática e você regam.';
    }
    const p = this.proxima();
    if (!p) return 'Ligue um agendamento ou crie outro.';
    const momento = { dia: diaDe(p.em), minutos: minutosDe(formatarHoraCurta(p.em)) };
    return `${this.alvos(p.a)}, ${falarMomento(momento, this.hoje())}, por ${duracaoFalada(p.a.duracaoSegundos)}`;
  });

  protected readonly faixas = computed(() => this.regam().slice(0, FAIXAS).map(({ agendamento: a, horarios, faltam }) => ({
    id: a.id, ativo: a.ativo, cultura: solosRegados(a, this.store.solos(), this.store.irrigadorPorSolo())[0]?.cultura ?? null,
    passaram: tracos(horarios.slice(0, horarios.length - faltam.length)), faltam: tracos(faltam),
  })));

  private alvos(a: Agendamento) {
    return descreverAlvos(a, this.store.nomeDoSetor(), this.store.nomeDoSolo());
  }
}
