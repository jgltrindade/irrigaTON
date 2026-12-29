import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { descreverAgua, porDia, somar } from '../dados/consumo';
import { FazendaStore } from '../dados/fazenda.store';
import { formatarTempo } from '../dados/formatos';
import { Solo } from '../dados/modelos';
import { AguaPorDia, Periodo } from './agua-por-dia';

/** A água da fazenda: o total por dia e, no período escolhido, quanto foi para cada setor e cada solo. */
@Component({
  selector: 'app-agua-dos-setores',
  imports: [AguaPorDia, RouterLink],
  template: `
    @if (dias().length) {
      <app-agua-por-dia [dias]="dias()" [(periodo)]="periodo" />
      @for (g of grupos(); track g.id) {
        <section [attr.aria-label]="'Água em ' + g.nome">
          <h3><span>{{ g.nome }}</span> <strong>{{ agua(g.total) }}</strong></h3>
          <ul>
            @for (s of g.solos; track s.id) {
              <li>
                <a [routerLink]="['/solos', s.id]">{{ s.nome }}</a>
                <span class="barra" aria-hidden="true"><span [style.width.%]="s.parte"></span></span>
                <span class="valor">{{ agua(s.agua) }}</span>
              </li>
            }
          </ul>
        </section>
      } @empty {
        <p class="suave">Nenhum solo tem irrigador ainda.</p>
      }
      @if (semVazao(); as tempo) {
        <p class="suave aviso">{{ tempo }} de rega sem vazão informada, fora da conta em litros. Informe a vazão do irrigador no <a routerLink="/cadastro">Cadastro</a>.</p>
      }
    } @else {
      <p class="suave">O consumo ainda não carregou.</p>
    }
  `,
  styles: `
    :host { display: block; }

    section { margin-top: 1.1rem; }
    h3 { display: flex; justify-content: space-between; gap: 0.75rem; font-size: 0.9375rem; font-weight: 750; }
    h3 span { min-width: 0; overflow-wrap: anywhere; }

    ul { list-style: none; margin: 0.35rem 0 0; padding: 0; display: grid; }
    li {
      display: grid;
      grid-template-columns: minmax(0, 6.5rem) minmax(0, 1fr) minmax(3.75rem, auto);
      align-items: center;
      gap: 0.75rem;
      min-height: 2rem;
      font-size: 0.875rem;
    }
    a { font-weight: 650; }
    li a { color: var(--tinta); text-decoration: none; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    li a:hover { text-decoration: underline; text-underline-offset: 0.2em; }

    .barra { height: 0.5rem; border-radius: 4px; background: var(--painel-2); overflow: hidden; }
    .barra span { display: block; height: 100%; border-radius: 4px; background: var(--agua); transition: width 320ms var(--curva); }
    .valor { text-align: right; color: var(--tinta-suave); font-weight: 650; white-space: nowrap; }
    .aviso { margin-top: 0.9rem; font-size: 0.8125rem; }

    @media (prefers-reduced-motion: reduce) { .barra span { transition: none; } }
  `,
})
export class AguaDosSetores {
  private readonly store = inject(FazendaStore);

  protected readonly agua = descreverAgua;
  protected readonly periodo = signal<Periodo>(null);

  /** Solos excluídos ficam de fora: a API só responde pelos que existem. */
  protected readonly dias = computed(() => {
    const consumo = this.store.consumo();
    return consumo ? porDia(consumo, () => true) : [];
  });

  /** O que cada solo gastou no período. Entram os que têm irrigador e os que já tiveram e regaram. */
  private readonly porSolo = computed(() => {
    const periodo = this.periodo() ?? this.dias().at(-1)?.dia;
    return new Map((this.store.consumo()?.solos ?? []).map((s) =>
      [s.soloId, somar(s.dias.filter((d) => periodo === 'semana' || d.dia === periodo))]));
  });

  protected readonly grupos = computed(() => {
    const porSolo = this.porSolo();
    const visiveis = this.store.solos().filter((s) =>
      this.store.irrigadorPorSolo().has(s.id) || (porSolo.get(s.id)?.segundos ?? 0) > 0);

    // As barras comparam solos da fazenda inteira na mesma unidade: litros ou, sem nenhuma vazão, tempo
    const aguas = visiveis.map((s) => porSolo.get(s.id) ?? somar([]));
    const emLitros = aguas.some((a) => a.litros > 0);
    const maior = Math.max(...aguas.map((a) => (emLitros ? a.litros : a.segundos)), 1);

    const grupo = (id: number | null, nome: string) => {
      const solos = visiveis
        .filter((s) => s.setorId === id)
        .sort((a: Solo, b: Solo) => a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true }))
        .map((s) => {
          const agua = porSolo.get(s.id) ?? somar([]);
          return { id: s.id, nome: s.nome, agua, parte: ((emLitros ? agua.litros : agua.segundos) / maior) * 100 };
        });
      return { id: id ?? 'sem', nome, solos, total: somar(solos.map((s) => s.agua)) };
    };
    return [...this.store.setores().map((s) => grupo(s.id, s.nome)), grupo(null, 'Sem setor')].filter((g) => g.solos.length);
  });

  /** O tempo que não virou litros, para o total não parecer completo sem ser. */
  protected readonly semVazao = computed(() => {
    const { segundosSemVazao } = somar(this.porSolo().values());
    return segundosSemVazao > 0 ? formatarTempo(segundosSemVazao) : null;
  });
}
