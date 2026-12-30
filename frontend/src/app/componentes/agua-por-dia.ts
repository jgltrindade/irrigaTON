import { Component, computed, input, model } from '@angular/core';
import { descreverAgua, somar } from '../dados/consumo';
import { formatarTempo } from '../dados/formatos';
import { ConsumoDoDia } from '../dados/modelos';

const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

/** Um dia da lista ("2026-12-18"), ou todos juntos. Nulo é hoje, que muda à meia-noite. */
export type Periodo = string | 'semana' | null;

/** A água dia a dia: o total do período escolhido e uma coluna por dia. Tocar numa coluna escolhe o dia. */
@Component({
  selector: 'app-agua-por-dia',
  template: `
    <div class="total">
      <p>
        <strong>{{ agua(escolhido()) }}</strong>
        <span>{{ quando() }}</span>
      </p>
      <button type="button" class="semana" [class.ativo]="periodo() === 'semana'" [attr.aria-pressed]="periodo() === 'semana'"
              (click)="periodo.set(periodo() === 'semana' ? null : 'semana')">{{ dias().length }} dias</button>
    </div>
    <div class="colunas" role="group" aria-label="Água por dia">
      @for (c of colunas(); track c.dia) {
        <button type="button" [class.ativo]="c.ativo" [attr.aria-pressed]="c.ativo" [title]="c.descricao"
                [attr.aria-label]="c.descricao" (click)="periodo.set(c.hoje ? null : c.dia)">
          <span class="trilho" aria-hidden="true"><span class="coluna" [style.height.%]="c.altura"></span></span>
          <span class="dia" aria-hidden="true">{{ c.rotulo }}</span>
        </button>
      }
    </div>
  `,
  styles: `
    :host { display: block; }

    .total { display: flex; align-items: flex-start; justify-content: space-between; gap: 0.75rem; }
    .total p { display: grid; min-width: 0; }
    .total strong { font-size: 1.75rem; font-weight: 800; letter-spacing: -0.025em; line-height: 1.2; }
    .total span { color: var(--tinta-suave); font-size: 0.875rem; }

    .semana {
      flex: none;
      min-height: 2.25rem;
      padding: 0.3rem 0.9rem;
      border: 0;
      border-radius: 999px;
      background: var(--painel-2);
      color: var(--tinta);
      font-size: 0.875rem;
      font-weight: 700;
      cursor: pointer;
    }
    .semana.ativo { background: var(--selecionado); color: var(--sobre-selecionado); }

    .colunas { display: flex; gap: 0.25rem; margin: 0.75rem -0.25rem 0; }
    @media (max-width: 350px) { .colunas { gap: 0; } }
    .colunas button {
      flex: 1 1 0;
      min-width: 0;
      display: grid;
      gap: 0.35rem;
      padding: 0.35rem 0.15rem 0.25rem;
      border: 0;
      border-radius: 10px;
      background: none;
      color: var(--tinta-suave);
      font-size: 0.8125rem;
      font-weight: 600;
      cursor: pointer;
    }
    .colunas button:hover { background: var(--painel-2); }

    .trilho { display: flex; align-items: flex-end; justify-content: center; height: 5rem; border-bottom: 1px solid var(--linha); }
    .coluna {
      width: min(1.5rem, 70%);
      min-height: 2px;
      border-radius: 4px 4px 0 0;
      background: color-mix(in srgb, var(--agua) 38%, var(--painel));
      transition: height 320ms var(--curva), background-color 160ms var(--curva);
    }
    .ativo .coluna { background: var(--agua); }
    .colunas .ativo { color: var(--tinta); font-weight: 750; }

    @media (prefers-reduced-motion: reduce) { .coluna { transition: none; } }
  `,
})
export class AguaPorDia {
  /** Do mais antigo até hoje. */
  readonly dias = input.required<readonly ConsumoDoDia[]>();
  readonly periodo = model<Periodo>(null);

  protected readonly agua = descreverAgua;

  private readonly hoje = computed(() => this.dias().at(-1)?.dia);
  private readonly atual = computed(() => this.periodo() ?? this.hoje());

  protected readonly escolhido = computed(() =>
    somar(this.dias().filter((d) => this.atual() === 'semana' || d.dia === this.atual())));

  protected readonly quando = computed(() => {
    const p = this.atual();
    if (p === 'semana') return `nos últimos ${this.dias().length} dias`;
    return p === this.hoje() ? 'hoje, até agora' : this.porExtenso(p!);
  });

  protected readonly colunas = computed(() => {
    // Em litros, a não ser que ninguém tenha informado a vazão: aí as colunas comparam o tempo de rega
    const emLitros = this.dias().some((d) => d.litros > 0);
    const medida = (d: ConsumoDoDia) => (emLitros ? d.litros : d.segundos);
    const maior = Math.max(...this.dias().map(medida), 1);
    return this.dias().map((d) => {
      const hoje = d.dia === this.hoje();
      return {
        dia: d.dia, hoje,
        ativo: this.atual() === 'semana' || d.dia === this.atual(),
        altura: (medida(d) / maior) * 100,
        rotulo: hoje ? 'hoje' : DIAS[this.semana(d.dia)].slice(0, 3),
        descricao: `${hoje ? 'Hoje' : this.porExtenso(d.dia)}: ${descreverAgua(d)}, ${formatarTempo(d.segundos)} de rega`,
      };
    });
  });

  /** O dia da semana de "2026-12-18", sem depender do fuso do navegador. */
  private semana(dia: string) {
    return new Date(`${dia}T12:00:00Z`).getUTCDay();
  }

  /** "sexta, 18/12" */
  private porExtenso(dia: string) {
    const [, mes, d] = dia.split('-');
    return `${DIAS[this.semana(dia)]}, ${d}/${mes}`;
  }
}
