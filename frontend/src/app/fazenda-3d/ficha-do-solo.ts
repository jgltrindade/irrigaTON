import { Component, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AbaDeAvisos } from '../componentes/aba-de-avisos';
import { BotoesDeRega } from '../componentes/botoes-de-rega';
import { IconeDeEstado } from '../componentes/icone-de-estado';
import { MedidaDoSolo, Retorno } from '../componentes/situacao';
import { Irrigador, Solo } from '../dados/modelos';
import { Pendencia } from '../dados/pendencias';

export interface SoloAberto {
  solo: Solo;
  setor: string;
  irrigador: Irrigador | null;
  medidas: readonly MedidaDoSolo[];
  nota: string | null;
  avisos: readonly Pendencia[];
  linha: Retorno | null;
}

/** O solo aberto na fazenda em 3D: o mesmo que o card dele diz e faz, embaixo da cena. O nome leva à página do solo. */
@Component({
  selector: 'app-ficha-do-solo',
  imports: [AbaDeAvisos, BotoesDeRega, IconeDeEstado, RouterLink],
  template: `
    @let a = aberto();
    <section tabindex="-1" [attr.aria-label]="a.solo.nome" [class.com-correcao]="a.irrigador?.correcao?.sentido">
      <app-aba-de-avisos class="aba" [avisos]="a.avisos" />
      <div class="corpo" [class.com-aviso]="a.avisos.length">
        <header>
          <div>
            <h2><a [routerLink]="['/solos', a.solo.id]">{{ a.solo.nome }}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5.5 6.5 6.5L9 18.5" /></svg></a></h2>
            <p>{{ a.setor }}@if (a.solo.cultura) {, {{ a.solo.cultura.toLowerCase() }}}</p>
          </div>
          <button type="button" class="fechar" aria-label="Fechar" (click)="fechar.emit()"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button>
        </header>
        <div class="medidas">
          @for (m of a.medidas; track m.rotulo) {
            <div class="medida">
              <span class="rotulo">{{ m.rotulo }}</span>
              <span class="valor">{{ m.valor }}</span>
              <span [class]="'situacao tom-' + m.situacao.tom"><app-icone-de-estado [tom]="m.situacao.tom" />{{ m.situacao.curto }}</span>
              @if (m.falta) { <span class="sr-only">{{ m.falta }}</span> }
            </div>
          }
          @if (a.nota; as n) { <p class="nota">{{ n }}</p> }
        </div>
        @if (a.irrigador) {
          <p class="retorno" role="status" [title]="a.linha?.texto ?? ''">
            @if (a.linha; as l) { <span [class]="'curto tom-' + l.tom" aria-hidden="true" animate.leave="sumindo">{{ l.curto }}</span><span class="sr-only">{{ l.texto }}</span> }
          </p>
        }
      </div>
      @if (a.irrigador; as i) {
        <app-botoes-de-rega class="bandeja" [irrigadorId]="i.id" [nome]="a.solo.nome" [online]="i.online" [comFalha]="false" [bandeja]="true" />
      } @else {
        <p class="bandeja sem-irrigador">
          Sem irrigador.
          <a routerLink="/cadastro" [queryParams]="{ solo: a.solo.id }" [attr.aria-label]="'Associar um irrigador a ' + a.solo.nome">Associar</a>
        </p>
      }
    </section>
  `,
  styles: `
    :host { display: block; width: 100%; max-width: 26rem; filter: drop-shadow(0 6px 22px rgb(0 0 0 / 0.16)); animation: subir 420ms var(--curva); }
    @keyframes subir { from { transform: translateY(40%); opacity: 0; } }

    /* O lugar da aba fica sempre guardado: a ficha não muda de tamanho quando um aviso chega */
    section { position: relative; isolation: isolate; padding-top: 2.1rem; pointer-events: none; }
    section:focus { outline: none; }
    .corpo, .bandeja { pointer-events: auto; }
    .aba {
      position: absolute; inset: 0 0 auto; z-index: -1; box-sizing: content-box;
      height: 2.1rem; padding: 0 1.2rem var(--raio-bloco);
      border-radius: var(--raio-bloco) var(--raio-bloco) 0 0; color: var(--tinta-na-aba);
    }
    .corpo {
      position: relative; z-index: 1; padding: 1rem 1.2rem 0.55rem;
      border-radius: var(--raio-bloco); background: var(--painel); box-shadow: var(--sombra-na-bandeja);
    }
    .com-aviso { box-shadow: var(--sombra-na-bandeja), var(--sombra-na-aba); }

    header { display: flex; align-items: flex-start; justify-content: space-between; gap: 0.75rem; }
    h2 { font-size: 1.2rem; font-weight: 800; line-height: 1.25; overflow-wrap: anywhere; }
    h2 a { color: inherit; text-decoration: none; }
    h2 a:hover { text-decoration: underline; text-underline-offset: 0.2em; }
    h2 svg { width: 0.95rem; height: 0.95rem; margin-left: 0.2rem; vertical-align: -0.1em; color: var(--tinta-suave); }
    header p { font-size: 0.875rem; color: var(--tinta-suave); }
    svg { fill: none; stroke: currentColor; stroke-width: 2.4; stroke-linecap: round; stroke-linejoin: round; }
    .fechar {
      display: grid; place-items: center; flex: none; width: 2.75rem; height: 2.75rem; margin-right: -0.3rem; padding: 0;
      border: 0; border-radius: 50%; background: var(--painel-2); cursor: pointer;
    }
    .fechar svg { width: 1.2rem; height: 1.2rem; }

    .medidas { display: grid; grid-template-columns: 1fr 1fr; min-height: 4.9rem; margin-top: 0.5rem; }
    .medidas > * + * { padding-left: 1rem; border-left: 1px solid var(--linha); }
    .medida { display: grid; justify-items: start; align-content: start; }
    .rotulo { font-size: 0.875rem; font-weight: 600; color: var(--tinta-suave); }
    .valor { font-size: 1.6rem; font-weight: 800; line-height: 1.2; letter-spacing: -0.03em; }
    .situacao { display: inline-flex; align-items: center; gap: 0.25rem; font-size: 0.875rem; font-weight: 650; white-space: nowrap; color: var(--tinta-suave); }
    .nota { display: grid; align-content: center; font-size: 0.875rem; line-height: 1.4; color: var(--tinta-suave); }
    .nota:only-child { grid-column: 1 / -1; }

    .retorno { min-height: 1lh; margin-top: 0.25rem; font-size: 0.8125rem; font-weight: 600; }
    .curto { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .tom-bom { color: var(--bom); }
    .tom-critico { color: var(--critico); }
    .tom-atencao { color: var(--atencao); }
    .tom-andamento { color: var(--agua); }
    .retorno .curto:is(.com-correcao *):is(.tom-andamento, .tom-neutro) { color: var(--ph); }

    .bandeja { display: block; margin-top: calc(-1 * var(--raio-bloco)); }
    .sem-irrigador {
      display: flex; align-items: center; gap: 0.5rem; height: calc(var(--raio-bloco) + 3.9rem); padding: var(--raio-bloco) 1.2rem 0;
      border-radius: 0 0 var(--raio-bloco) var(--raio-bloco); background: var(--painel-2); font-size: 0.875rem; color: var(--tinta-suave);
    }
    .sem-irrigador a { font-weight: 700; }
  `,
})
export class FichaDoSolo {
  readonly aberto = input.required<SoloAberto>();
  readonly fechar = output<void>();
}
