import { Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { FazendaStore } from '../dados/fazenda.store';
import { formatarNumero } from '../dados/formatos';
import { irrigadorLigado, phMedio, umidadeMedia } from '../dados/mesclagem';
import { FaixaDePh, Irrigador, Sensor } from '../dados/modelos';
import { BolhasDaAgua } from './bolhas-da-agua';
import { BotoesDeRega } from './botoes-de-rega';
import { CuboDeTerra } from './cubo-de-terra';
import { IconeDeEstado } from './icone-de-estado';
import { SuperficieDaAgua } from './superficie-da-agua';
import { descreverSensoresDoSolo, progressoDaRega, retornoDoComando, situacaoDoIrrigador, situacaoDoPh } from './situacao';

/**
 * Um irrigador na visão da fazenda, como um aparelho num app de casa: no topo, o cubo de terra com a
 * umidade; embaixo, o nome, o número e os botões de rega. Enquanto rega, o irrigador desce sobre o cubo
 * e o palco dele vira uma caixa enchendo de água com bolhas: vazia quando a rega liga, cheia quando ela
 * desliga. A água fica só no palco; os dados e os botões não mudam de cor.
 *
 * Um solo pode ter sensores de umidade, de pH ou dos dois. Com os dois, o número grande é a umidade e o pH
 * vem embaixo; só com pH, o número grande é o pH e o cubo fica sem o nível de água.
 */
@Component({
  selector: 'app-cartao-de-irrigador',
  imports: [BolhasDaAgua, BotoesDeRega, CuboDeTerra, IconeDeEstado, RouterLink, SuperficieDaAgua],
  template: `
    <article [class]="classes()" [style.--cheio]="cheio()">
      <a class="topo" [routerLink]="['/irrigadores', irrigador().id]">
        <!-- O cubo é enfeite: o número ao lado do nome diz a mesma coisa -->
        <span class="palco">
          <span class="agua" aria-hidden="true">
            <app-bolhas-da-agua [ativa]="regando()" />
            <app-superficie-da-agua class="onda" [ativa]="regando()" />
          </span>
          <app-cubo-de-terra [umidade]="umidade().valor" [regando]="regando()" [progresso]="progresso()" />
        </span>
        <span class="nome">{{ nome() }}</span>
        @if (soPh()) {
          <span class="valor"><small>pH</small> {{ ph().valor === null ? '—' : numero(ph().valor!) }}</span>
        } @else {
          <span class="valor">
            {{ umidade().valor === null ? '—' : numero(umidade().valor!) + '%' }}<span class="sr-only"> de umidade</span>
          </span>
          @if (ph().total) {
            <span class="ph">
              <span>pH <b>{{ ph().valor === null ? '—' : numero(ph().valor!) }}</b></span>
              @if (situacaoPh().tom === 'atencao') {
                <span class="tom-atencao">{{ situacaoPh().texto }}</span>
              }
            </span>
          }
        }
        <span [class]="'situacao tom-' + situacao().tom">
          @if (situacao().tom !== 'andamento' && situacao().tom !== 'bom') {
            <app-icone-de-estado [tom]="situacao().tom" />
          }
          {{ situacao().texto }}
        </span>
        <span class="detalhe">
          {{ sensores() }}
          @if (soPh()) { <span class="ficha neutra">Sem umidade, a regra não rega</span> }
          @else if (!irrigador().regaAutomatica) { <span class="ficha">Regra desligada</span> }
        </span>
      </a>

      <div class="acao">
        <app-botoes-de-rega [irrigadorId]="irrigador().id" [nome]="nome()" [online]="irrigador().online"
                            [comEstado]="false" />
        <!-- A linha fica reservada, para o bloco não crescer quando o retorno aparece -->
        <p [class]="'retorno tom-' + (retorno()?.tom ?? 'neutro')" role="status">{{ retorno()?.texto }}</p>
      </div>
    </article>
  `,
  styles: `
    :host { display: block; height: 100%; }

    article {
      position: relative;
      isolation: isolate;
      /* Recorta o palco nos cantos redondos. clip, e não hidden: um bloco "hidden" ainda rola
         quando um botão dentro dele recebe o foco */
      overflow: clip;
      display: grid;
      grid-template-rows: 1fr auto;
      height: 100%;
      min-height: 15rem;
      border-radius: var(--raio-bloco);
      background: var(--painel);
      box-shadow: var(--sombra);
    }

    /* Quem precisa de alguém ganha um contorno inteiro, nunca uma barra de um lado só.
       Ele fica por cima de tudo, para a água do palco não cobrir a parte de cima. */
    article::after {
      content: '';
      position: absolute;
      inset: 0;
      border-radius: inherit;
      pointer-events: none;
      transition: box-shadow 220ms var(--curva);
    }
    .pede-atencao::after { box-shadow: inset 0 0 0 2px var(--contorno-atencao); }
    .pede-critico::after { box-shadow: inset 0 0 0 2px var(--contorno-critico); }

    .agua {
      position: absolute;
      inset: auto 0 0;
      z-index: -1;
      height: 0;
      background: linear-gradient(var(--enchendo-agua), var(--enchendo-agua-funda));
      /* Quando a rega acaba, o irrigador sai de dentro da água e só então ela escoa, com as ondas ainda correndo */
      transition: height 1.4s cubic-bezier(0.5, 0, 0.25, 1) 0.4s;
    }
    /* Um pouco de água desde o primeiro segundo, para a caixa já parecer enchendo.
       O relógio anda de segundo em segundo; a transição linear de 1 s liga um passo ao outro. */
    .regando .agua {
      height: calc(5% + var(--cheio, 0) * 0.95%);
      transition: height 1s linear;
    }
    /* A superfície (app-superficie-da-agua) aparece com a rega e some depois que a água escoa */
    .onda {
      opacity: 0;
      transition: opacity 400ms var(--curva) 1.6s;
    }
    .regando .onda {
      opacity: 1;
      transition: opacity 220ms var(--curva);
    }

    .topo {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      grid-template-rows: auto auto auto auto 1fr;
      gap: 0.15rem 0.75rem;
      padding: 0 1.2rem 0.5rem;
      color: inherit;
      text-decoration: none;
      border-radius: var(--raio-bloco) var(--raio-bloco) 0 0;
    }
    .topo:focus-visible { outline-offset: -3px; }

    /* O palco do cubo, na largura do bloco: a ponta de baixo do cubo some na linha que separa os dados.
       Ele isola o empilhamento: a água (-1) cobre o irrigador que desce (-2) e fica atrás do cubo.
       Entre o palco e o cubo, nada pode criar outro contexto. */
    .palco {
      position: relative;
      isolation: isolate;
      grid-column: 1 / -1;
      display: block;
      height: 13.5rem;
      margin: 0 -1.2rem 0.85rem;
      padding-top: 3rem;
      overflow: clip;
      border-bottom: 1px solid var(--linha);
      background: var(--painel);
      /* Quando a rega acaba, o fundo azul espera o irrigador subir e a água escoar antes de voltar ao do bloco */
      transition: background-color 600ms var(--curva) 1.4s;
    }
    .palco app-cubo-de-terra { width: 12rem; margin: 0 auto; }
    .regando .palco {
      background: var(--enchendo-fundo);
      transition-delay: 0s;
    }

    .valor {
      grid-column: 2;
      grid-row: 2;
      justify-self: end;
      align-self: baseline;
      font-size: 1.75rem;
      font-weight: 800;
      letter-spacing: -0.03em;
      line-height: 1.1;
    }

    .valor small { font-size: 0.6em; letter-spacing: 0; color: var(--ph); }

    /* O pH ao lado dos sensores, e a palavra embaixo quando o solo pede cuidado */
    .ph {
      grid-column: 2;
      grid-row: 4;
      justify-self: end;
      align-self: start;
      margin-top: 0.1rem;
      display: grid;
      justify-items: end;
      font-weight: 700;
      color: var(--ph);
    }
    .ph b { color: var(--tinta); font-weight: 800; }
    .ph .tom-atencao { font-size: 0.8125rem; }

    .nome {
      grid-column: 1;
      grid-row: 2;
      align-self: baseline;
      font-size: 1.125rem;
      font-weight: 800;
      overflow-wrap: anywhere;
    }
    .topo:hover .nome { text-decoration: underline; text-underline-offset: 0.2em; }

    .situacao {
      grid-column: 1 / -1;
      grid-row: 3;
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
      font-weight: 650;
      color: var(--tinta-suave);
    }
    .situacao.tom-atencao { color: var(--atencao); }
    .situacao.tom-critico { color: var(--critico); }

    .detalhe {
      grid-column: 1;
      grid-row: 4;
      margin-top: 0.2rem;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.25rem 0.5rem;
      font-size: 0.8125rem;
      color: var(--tinta-suave);
    }
    .ficha {
      padding: 0.1rem 0.55rem;
      border-radius: 999px;
      background: var(--atencao-fundo);
      color: var(--atencao);
      font-weight: 700;
    }

    .ficha.neutra { background: var(--painel-2); color: var(--tinta-suave); }

    /* Sem o pH do lado, os sensores usam a largura toda */
    .topo:not(:has(.ph)) .detalhe { grid-column: 1 / -1; }

    .offline .valor, .offline .ph, .offline .palco, .offline .nome { opacity: 0.55; }

    .acao { padding: 0.25rem 1.2rem 0.9rem; }
    .retorno { margin-top: 0.4rem; font-size: 0.8125rem; font-weight: 600; min-height: 1lh; }
    .tom-bom { color: var(--bom); }
    .tom-critico { color: var(--critico); }
    .tom-atencao { color: var(--atencao); }
    .tom-andamento { color: var(--agua); }

    @media (prefers-reduced-motion: reduce) {
      .agua, .regando .agua { transition: none; }
    }

    /* Em uma coluna só, o bloco não precisa reservar altura */
    @media (max-width: 600px) {
      article { min-height: 0; }
    }
  `,
})
export class CartaoDeIrrigador {
  private readonly store = inject(FazendaStore);

  readonly irrigador = input.required<Irrigador>();
  readonly sensoresDoIrrigador = input.required<readonly Sensor[]>();
  readonly agora = input.required<number>();
  readonly validadeMs = input(120_000);
  readonly minima = input(30);
  readonly critica = input(15);
  readonly faixaDePh = input<FaixaDePh>({ minimo: 5.5, maximo: 6.5 });
  /** A pendência mais grave deste irrigador, se houver. */
  readonly pendencia = input<'critico' | 'atencao' | null>(null);

  protected readonly numero = formatarNumero;

  protected readonly nome = computed(() => this.irrigador().nome || this.irrigador().id);
  protected readonly umidade = computed(() => umidadeMedia(this.sensoresDoIrrigador(), this.agora(), this.validadeMs()));
  protected readonly ph = computed(() => phMedio(this.sensoresDoIrrigador(), this.agora(), this.validadeMs()));
  /** O solo só tem sensores de pH: nada de umidade a mostrar. */
  protected readonly soPh = computed(() => this.umidade().total === 0 && this.ph().total > 0);
  protected readonly situacaoPh = computed(() => situacaoDoPh(this.ph().valor, this.faixaDePh()));
  protected readonly regando = computed(() => irrigadorLigado(this.irrigador(), this.agora()));
  protected readonly situacao = computed(() =>
    situacaoDoIrrigador(
      this.irrigador(), this.umidade(), this.ph(), this.agora(), this.minima(), this.critica(), this.faixaDePh()));
  protected readonly sensores = computed(() => descreverSensoresDoSolo(this.umidade(), this.ph()));
  protected readonly retorno = computed(() =>
    retornoDoComando(this.store.ultimoComando().get(this.irrigador().id), this.agora()));

  protected readonly classes = computed(() => [
    this.regando() ? 'regando' : '',
    this.irrigador().online ? '' : 'offline',
    this.pendencia() ? `pede-${this.pendencia()}` : '',
  ].join(' '));

  /** Quanto da rega já passou, de 0 a 1; nulo quando não se sabe a duração. */
  protected readonly progresso = computed(() =>
    progressoDaRega(this.irrigador(), this.store.ultimoComando().get(this.irrigador().id), this.agora()));

  /**
   * Quanto a caixa está cheia, de 0 a 100: a parte da rega que já passou.
   * Sem saber a duração (uma rega sem pedido conhecido), a água fica na umidade do solo.
   */
  protected readonly cheio = computed(() => {
    const progresso = this.progresso();
    const valor = progresso === null ? this.umidade().valor ?? 0 : progresso * 100;
    return Math.max(0, Math.min(100, valor));
  });
}
