import { Component, input } from '@angular/core';
import { formatarHora, haQuantoTempo } from '../dados/formatos';
import { Decisao } from '../dados/modelos';
import { IconeDeEstado, Tom } from './icone-de-estado';

/** Por que regou, ou por que não: a sequência das decisões da regra. */
@Component({
  selector: 'app-lista-de-decisoes',
  imports: [IconeDeEstado],
  template: `
    <ol>
      @for (d of decisoes(); track d.id) {
        <li [class.regou]="d.regar">
          <time [attr.datetime]="d.decididaEm" [title]="hora(d.decididaEm)">{{ haQuanto(d.decididaEm, agora()) }}</time>
          <div>
            <span [class]="'estado estado-' + tom(d)">
              <app-icone-de-estado [tom]="tom(d)" />
              {{ d.regar ? 'Regou por ' + d.duracaoSegundos + ' s' : 'Não regou' }}
            </span>
            <p>{{ frase(d.descricao) }}</p>
          </div>
        </li>
      } @empty {
        <li class="vazio">A regra ainda não decidiu nada para este vaso. Ela avalia a cada 30 segundos.</li>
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
    p { margin-top: 0.3rem; max-width: 60ch; }
    .vazio { display: block; color: var(--tinta-suave); }
  `,
})
export class ListaDeDecisoes {
  readonly decisoes = input.required<readonly Decisao[]>();
  readonly agora = input.required<number>();

  protected readonly hora = formatarHora;
  protected readonly haQuanto = haQuantoTempo;

  protected tom(d: Decisao): Tom {
    if (d.regar) return d.motivo === 'UmidadeCritica' ? 'critico' : 'bom';
    return d.motivo === 'AparelhoOffline' || d.motivo === 'SemLeituraRecente' ? 'atencao' : 'neutro';
  }

  /** A API escreve a descrição em minúscula, como continuação de frase. */
  protected frase(texto: string) {
    return texto.charAt(0).toUpperCase() + texto.slice(1) + '.';
  }
}
