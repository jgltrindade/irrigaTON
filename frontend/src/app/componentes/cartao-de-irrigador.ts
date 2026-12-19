import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { formatarNumero } from '../dados/formatos';
import { irrigadorLigado, umidadeMedia } from '../dados/mesclagem';
import { Irrigador, Sensor } from '../dados/modelos';
import { IconeDeEstado } from './icone-de-estado';
import { NucleoDeSolo } from './nucleo-de-solo';
import { descreverSensores, situacaoDoIrrigador } from './situacao';

/** Um irrigador na visão da fazenda: o testemunho de solo, a umidade média e a situação. */
@Component({
  selector: 'app-cartao-de-irrigador',
  imports: [IconeDeEstado, NucleoDeSolo, RouterLink],
  template: `
    <a [routerLink]="['/irrigadores', irrigador().id]" [class.offline]="!irrigador().online">
      <app-nucleo-de-solo class="nucleo" [umidade]="umidade().valor" [minima]="minima()" [critica]="critica()"
                          [regando]="regando()" />
      <span class="nome">{{ irrigador().nome || irrigador().id }}</span>
      <span class="valor">{{ umidade().valor === null ? '—' : numero(umidade().valor!) + '%' }}</span>
      <span [class]="'estado estado-' + situacao().tom">
        <app-icone-de-estado [tom]="situacao().tom" /> {{ situacao().texto }}
      </span>
      <span class="detalhe">
        {{ sensores() }}
        @if (!irrigador().regaAutomatica) { <br />Regra automática desligada }
      </span>
    </a>
  `,
  styles: `
    :host { display: block; }
    a {
      display: grid;
      grid-template-columns: 2.5rem 1fr;
      grid-template-rows: auto auto auto 1fr;
      column-gap: 0.85rem;
      row-gap: 0.2rem;
      height: 100%;
      padding: 0.9rem 1rem 1rem 0.75rem;
      border-radius: var(--raio);
      background: var(--painel);
      color: inherit;
      text-decoration: none;
      border: 1px solid transparent;
    }
    a:hover { border-color: var(--tinta-suave); }
    .nucleo { grid-row: 1 / -1; height: 7.5rem; }
    .nome { font-weight: 650; overflow-wrap: anywhere; }
    .valor { font-size: 2rem; font-weight: 700; font-stretch: 125%; line-height: 1; letter-spacing: -0.01em; }
    .estado { justify-self: start; margin-top: 0.35rem; }
    .detalhe { font-size: 0.8125rem; color: var(--tinta-suave); align-self: end; padding-top: 0.35rem; }
    .offline .valor, .offline .nucleo { opacity: 0.5; }
  `,
})
export class CartaoDeIrrigador {
  readonly irrigador = input.required<Irrigador>();
  readonly sensoresDoIrrigador = input.required<readonly Sensor[]>();
  readonly agora = input.required<number>();
  readonly validadeMs = input(120_000);
  readonly minima = input(30);
  readonly critica = input(15);

  protected readonly numero = formatarNumero;

  protected readonly umidade = computed(() => umidadeMedia(this.sensoresDoIrrigador(), this.agora(), this.validadeMs()));
  protected readonly regando = computed(() => irrigadorLigado(this.irrigador(), this.agora()));
  protected readonly situacao = computed(() =>
    situacaoDoIrrigador(this.irrigador(), this.umidade(), this.agora(), this.minima(), this.critica()));
  protected readonly sensores = computed(() => descreverSensores(this.umidade()));
}
