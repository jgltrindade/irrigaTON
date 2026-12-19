import { Component, computed, inject, input } from '@angular/core';
import { FazendaStore } from '../dados/fazenda.store';
import { formatarHora, haQuantoTempo } from '../dados/formatos';
import { Decisao } from '../dados/modelos';
import { IconeDeEstado, Tom } from './icone-de-estado';

/** Por que regou, ou por que não: as decisões da regra e dos agendamentos para um irrigador. */
@Component({
  selector: 'app-lista-de-decisoes',
  imports: [IconeDeEstado],
  template: `
    <ol>
      @for (d of decisoes(); track d.id) {
        <li>
          <time [attr.datetime]="d.decididaEm" [title]="hora(d.decididaEm)">{{ haQuanto(d.decididaEm, agora()) }}</time>
          <div>
            <span [class]="'estado estado-' + tom(d)">
              <app-icone-de-estado [tom]="tom(d)" />
              {{ d.regar ? 'Regou por ' + d.duracaoSegundos + ' s' : 'Não regou' }}
            </span>
            <span class="origem">{{ origem(d) }}</span>
            <p>{{ frase(d.descricao) }}</p>
          </div>
        </li>
      } @empty {
        <li class="vazio">
          Nada decidido ainda para este irrigador. A regra avalia a cada {{ intervalo() }} segundos,
          e cada agendamento deixa uma decisão aqui quando roda.
        </li>
      }
    </ol>
  `,
  styles: `
    ol { list-style: none; margin: 0; padding: 0; }
    li {
      display: grid;
      grid-template-columns: 5.5rem 1fr;
      gap: 0.75rem;
      padding: 0.75rem 0;
      border-bottom: 1px solid var(--linha);
    }
    li:last-child { border-bottom: 0; }
    time { color: var(--tinta-suave); font-size: 0.875rem; padding-top: 0.1rem; }
    .origem { margin-left: 0.5rem; font-size: 0.875rem; color: var(--tinta-suave); }
    p { margin-top: 0.3rem; max-width: 60ch; }
    .vazio { display: block; color: var(--tinta-suave); }
  `,
})
export class ListaDeDecisoes {
  private readonly store = inject(FazendaStore);

  readonly decisoes = input.required<readonly Decisao[]>();
  readonly agora = input.required<number>();

  protected readonly hora = formatarHora;
  protected readonly haQuanto = haQuantoTempo;
  protected readonly intervalo = computed(() => this.store.regras()?.intervaloDeAvaliacaoSegundos ?? 30);

  private readonly nomes = computed(() => new Map(this.store.agendamentos().map((a) => [a.id, a.nome])));

  protected origem(d: Decisao): string {
    if (d.origem === 'Regra') return 'pela regra';
    const nome = d.agendamentoId === null ? undefined : this.nomes().get(d.agendamentoId);
    return nome ? `pelo agendamento ${nome}` : 'por um agendamento';
  }

  protected tom(d: Decisao): Tom {
    if (d.regar) return d.motivo === 'UmidadeCritica' ? 'critico' : 'bom';
    return ['AparelhoOffline', 'SemLeituraRecente', 'SemSensores'].includes(d.motivo) ? 'atencao' : 'neutro';
  }

  /** A API escreve a descrição em minúscula, como continuação de frase. */
  protected frase(texto: string) {
    return texto.charAt(0).toUpperCase() + texto.slice(1) + '.';
  }
}
