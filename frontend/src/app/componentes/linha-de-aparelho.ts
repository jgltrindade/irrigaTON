import { Component, computed, inject, input } from '@angular/core';
import { Aparelho, chamar, comMaiuscula, leituraRecente, oQueE, tipoDe } from '../dados/cadastro';
import { FazendaStore } from '../dados/fazenda.store';
import { formatarMedida, formatarNumero, haQuantoTempo } from '../dados/formatos';
import { ultimoValor } from '../dados/mesclagem';
import { Relogio } from '../dados/relogio';
import { IconeDeAparelho } from './icone-de-aparelho';
import { IconeDeEstado } from './icone-de-estado';

/** Um irrigador ou sensor numa linha do Cadastro: o que é, a última leitura e se está offline. */
@Component({
  selector: 'button[app-linha-de-aparelho]',
  imports: [IconeDeAparelho, IconeDeEstado],
  host: { type: 'button' },
  styleUrl: './linha-do-cadastro.css',
  template: `
    <span class="bola" [class.de-umidade]="tipo() === 'Umidade'" [class.de-ph]="tipo() === 'Ph'"><app-icone-de-aparelho [tipo]="tipo()" /></span>
    <span class="quem">
      <strong>{{ nome() }}</strong><span class="sr-only">, {{ oQueE(aparelho()) }}</span>
      @if (onde() === 'escolher') {
        <span class="detalhe">{{ comMaiuscula(oQueE(aparelho())) }}{{ solo() ? ', hoje em ' + solo() : '' }}</span>
      } @else if (onde() === 'mostrar') {
        <span class="detalhe" [class.sem-solo]="!solo()">{{ solo() ?? 'Sem solo' }}</span>
      }
    </span>
    @if (onde() === 'escolher') {
      <svg class="seta mais" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
    } @else {
      <span class="agora">
        @if (!aparelho().online) {
          <span class="estado estado-critico"><app-icone-de-estado tom="critico" /> Offline</span>
        } @else if (medida()) {
          <span class="medida" [class.de-ph]="tipo() === 'Ph'" [class.velha]="parado() || tipo() === 'Irrigador'">{{ medida() }}</span>
        }
        @if (parado(); as p) { <small><span class="sr-only">Última leitura: </span>{{ p }}</small> }
      </span>
      <svg class="seta" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7" /></svg>
    }
  `,
  styles: `
    .bola { display: grid; place-items: center; flex: none; width: 2.5rem; height: 2.5rem; border-radius: 50%; background: var(--painel-2); }
    .bola.de-umidade { background: var(--agua-clara); }
    .bola.de-ph { background: var(--ph-clara); }
    .sem-solo { color: var(--atencao); font-weight: 700; }
    .medida { font-size: 0.9375rem; font-weight: 750; white-space: nowrap; }
    .medida.de-ph { color: var(--ph); }
    .medida.velha { color: var(--tinta-suave); font-weight: 650; font-size: 0.875rem; }
    .mais { color: var(--agua); }
  `,
})
export class LinhaDeAparelho {
  private readonly store = inject(FazendaStore);
  private readonly agora = inject(Relogio).agora;
  readonly aparelho = input.required<Aparelho>();
  /** "mostrar" diz em que solo está; "escolher" é a linha de uma lista para associar. */
  readonly onde = input<'nada' | 'mostrar' | 'escolher'>('nada');

  protected readonly oQueE = oQueE;
  protected readonly comMaiuscula = comMaiuscula;
  protected readonly nome = computed(() => chamar(this.aparelho()));
  protected readonly tipo = computed(() => tipoDe(this.aparelho()));
  protected readonly solo = computed(() => this.store.nomeDoSolo().get(this.aparelho().soloId ?? NaN) ?? null);

  protected readonly medida = computed(() => {
    const a = this.aparelho();
    if (a.tipo === 'Irrigador') return a.vazaoLitrosPorMinuto === null ? '' : `${formatarNumero(a.vazaoLitrosPorMinuto)} L/min`;
    const valor = ultimoValor(a);
    return valor === null ? '' : formatarMedida(a.mede, valor);
  });

  /** Há quanto tempo um sensor está sem mandar leitura; nulo quando está em dia. */
  protected readonly parado = computed(() => {
    const a = this.aparelho();
    if (a.tipo === 'Irrigador' || leituraRecente(a, this.agora(), this.store.validadeMs())) return null;
    return a.ultimaLeituraEm ? haQuantoTempo(a.ultimaLeituraEm, this.agora()) : 'nunca leu';
  });
}
