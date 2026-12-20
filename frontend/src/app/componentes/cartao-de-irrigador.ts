import { Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { FazendaStore } from '../dados/fazenda.store';
import { formatarNumero } from '../dados/formatos';
import { irrigadorLigado, umidadeMedia } from '../dados/mesclagem';
import { Irrigador, Sensor } from '../dados/modelos';
import { BotoesDeRega } from './botoes-de-rega';
import { IconeDeEstado } from './icone-de-estado';
import { descreverSensores, progressoDaRega, retornoDoComando, situacaoDoIrrigador } from './situacao';

/**
 * Um irrigador na visão da fazenda, como um aparelho num app de casa. Enquanto rega, o bloco
 * vira uma caixa enchendo de água: vazia quando a rega liga, cheia quando ela desliga.
 */
@Component({
  selector: 'app-cartao-de-irrigador',
  imports: [BotoesDeRega, IconeDeEstado, RouterLink],
  template: `
    <article [class]="classes()" [style.--cheio]="cheio()">
      <span class="agua" aria-hidden="true">
        <span class="onda de-tras"></span>
        <span class="onda"></span>
      </span>

      <a class="topo" [routerLink]="['/irrigadores', irrigador().id]">
        <span class="icone" aria-hidden="true">
          <svg viewBox="0 0 24 24"><path d="M12 2.5 18.4 12.6a7.4 7.4 0 1 1-12.8 0Z" /></svg>
        </span>
        <span class="valor">
          {{ umidade().valor === null ? '—' : numero(umidade().valor!) + '%' }}<span class="sr-only"> de umidade</span>
        </span>
        <span class="nome">{{ nome() }}</span>
        <span [class]="'situacao tom-' + situacao().tom">
          @if (situacao().tom !== 'andamento' && situacao().tom !== 'bom') {
            <app-icone-de-estado [tom]="situacao().tom" />
          }
          {{ situacao().texto }}
        </span>
        <span class="detalhe">
          {{ sensores() }}
          @if (!irrigador().regaAutomatica) { <span class="ficha">Regra desligada</span> }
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
      /* clip, e não hidden: a onda é mais larga que o bloco, e um bloco "hidden" ainda rola
         de lado quando um botão dentro dele recebe o foco */
      overflow: clip;
      display: grid;
      grid-template-rows: 1fr auto;
      height: 100%;
      min-height: 15rem;
      border-radius: var(--raio-bloco);
      background: var(--painel);
      box-shadow: var(--sombra);
      /* Quando a rega acaba, o fundo azul espera a água escoar antes de voltar ao do bloco */
      transition: background-color 600ms var(--curva) 1s, color 220ms var(--curva), box-shadow 220ms var(--curva);
    }

    /* Quem precisa de alguém ganha um contorno inteiro, nunca uma barra de um lado só */
    .pede-atencao { box-shadow: inset 0 0 0 2px var(--contorno-atencao), var(--sombra); }
    .pede-critico { box-shadow: inset 0 0 0 2px var(--contorno-critico), var(--sombra); }

    /* Regando: o bloco vira uma caixa azul-clara e a água sobe por ela, com texto escuro por cima */
    .regando {
      background: var(--enchendo-fundo);
      color: var(--enchendo-tinta);
      --rega-fundo: var(--painel);
      --rega-tinta: var(--tinta);
      --parar-fundo: var(--enchendo-tinta);
      --parar-tinta: var(--enchendo-fundo);
      transition-delay: 0s;
    }
    .agua {
      position: absolute;
      inset: auto 0 0;
      z-index: -1;
      height: 0;
      background: linear-gradient(var(--enchendo-agua), var(--enchendo-agua-funda));
      /* Quando a rega acaba, a água escoa com as ondas ainda correndo */
      transition: height 1.4s cubic-bezier(0.5, 0, 0.25, 1);
    }
    /* Um pouco de água desde o primeiro segundo, para a caixa já parecer enchendo.
       O relógio anda de segundo em segundo; a transição linear de 1 s liga um passo ao outro. */
    .regando .agua {
      height: calc(5% + var(--cheio, 0) * 0.95%);
      transition: height 1s linear;
    }
    /* A superfície: ondas curtas, de tamanho fixo, as mesmas do cubo do irrigador. A da frente
       tem a cor do topo da água, sem emenda; a de trás é a mesma água, translúcida, no sentido contrário */
    .onda {
      --periodo: 3.5rem;
      position: absolute;
      left: calc(-1 * var(--periodo));
      bottom: calc(100% - 1px);
      width: calc(100% + 2 * var(--periodo));
      height: 0.625rem;
      background: var(--enchendo-agua);
      mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 56 10' preserveAspectRatio='none'%3E%3Cpath d='M0 5Q14 0 28 5T56 5V10H0z'/%3E%3C/svg%3E") repeat-x 0 0 / var(--periodo) 100%;
      opacity: 0;
      animation: ondular 2.4s linear infinite;
      transition: opacity 400ms var(--curva) 1.2s;
    }
    .onda.de-tras {
      bottom: calc(100% + 1px);
      animation-duration: 3.8s;
      animation-direction: reverse;
    }
    .regando .onda {
      opacity: 1;
      transition: opacity 220ms var(--curva);
    }
    .regando .onda.de-tras {
      opacity: 0.45;
    }
    @keyframes ondular {
      from { transform: translateX(0); }
      to { transform: translateX(var(--periodo)); }
    }

    .topo {
      display: grid;
      grid-template-columns: auto 1fr;
      grid-template-rows: auto 1fr auto auto auto;
      gap: 0.15rem 0.75rem;
      padding: 1.1rem 1.2rem 0.5rem;
      color: inherit;
      text-decoration: none;
      border-radius: var(--raio-bloco) var(--raio-bloco) 0 0;
    }
    .topo:focus-visible { outline-offset: -3px; }

    .icone {
      display: grid;
      place-items: center;
      width: 2.75rem;
      height: 2.75rem;
      border-radius: 50%;
      background: var(--painel-2);
      color: var(--tinta-suave);
    }
    .icone svg { width: 1.3rem; height: 1.3rem; fill: currentColor; }
    .pede-atencao .icone { background: var(--atencao-fundo); color: var(--contorno-atencao); }
    .pede-critico .icone { background: var(--critico-fundo); color: var(--contorno-critico); }
    .regando .icone { background: color-mix(in srgb, var(--painel) 70%, transparent); color: var(--agua); }

    .valor {
      justify-self: end;
      align-self: start;
      font-size: 1.75rem;
      font-weight: 800;
      letter-spacing: -0.03em;
      line-height: 1.1;
    }

    .nome {
      grid-column: 1 / -1;
      grid-row: 3;
      margin-top: 1rem;
      font-size: 1.125rem;
      font-weight: 800;
      overflow-wrap: anywhere;
    }
    .topo:hover .nome { text-decoration: underline; text-underline-offset: 0.2em; }

    .situacao {
      grid-column: 1 / -1;
      grid-row: 4;
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
      font-weight: 650;
      color: var(--tinta-suave);
    }
    .situacao.tom-atencao { color: var(--atencao); }
    .situacao.tom-critico { color: var(--critico); }
    .regando .situacao { color: var(--enchendo-tinta); }

    .detalhe {
      grid-column: 1 / -1;
      grid-row: 5;
      margin-top: 0.2rem;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.25rem 0.5rem;
      font-size: 0.8125rem;
      color: var(--tinta-suave);
    }
    .regando .detalhe { color: var(--enchendo-tinta-suave); }
    .ficha {
      padding: 0.1rem 0.55rem;
      border-radius: 999px;
      background: var(--atencao-fundo);
      color: var(--atencao);
      font-weight: 700;
    }

    .offline .valor, .offline .icone, .offline .nome { opacity: 0.55; }

    .acao { padding: 0.25rem 1.2rem 0.9rem; }
    .retorno { margin-top: 0.4rem; font-size: 0.8125rem; font-weight: 600; min-height: 1lh; }
    .tom-bom { color: var(--bom); }
    .tom-critico { color: var(--critico); }
    .tom-atencao { color: var(--atencao); }
    .tom-andamento { color: var(--agua); }
    .regando .retorno { color: var(--enchendo-tinta-suave); }

    @media (prefers-reduced-motion: reduce) {
      .agua, .regando .agua { transition: none; }
      .onda { animation: none; }
    }

    /* Em uma coluna só, o bloco não precisa reservar altura */
    @media (max-width: 600px) {
      article { min-height: 0; }
      .nome { margin-top: 0.75rem; }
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
  /** A pendência mais grave deste irrigador, se houver. */
  readonly pendencia = input<'critico' | 'atencao' | null>(null);

  protected readonly numero = formatarNumero;

  protected readonly nome = computed(() => this.irrigador().nome || this.irrigador().id);
  protected readonly umidade = computed(() => umidadeMedia(this.sensoresDoIrrigador(), this.agora(), this.validadeMs()));
  protected readonly regando = computed(() => irrigadorLigado(this.irrigador(), this.agora()));
  protected readonly situacao = computed(() =>
    situacaoDoIrrigador(this.irrigador(), this.umidade(), this.agora(), this.minima(), this.critica()));
  protected readonly sensores = computed(() => descreverSensores(this.umidade()));
  protected readonly retorno = computed(() =>
    retornoDoComando(this.store.ultimoComando().get(this.irrigador().id), this.agora()));

  protected readonly classes = computed(() => [
    this.regando() ? 'regando' : '',
    this.irrigador().online ? '' : 'offline',
    this.pendencia() ? `pede-${this.pendencia()}` : '',
  ].join(' '));

  /**
   * Quanto a caixa está cheia, de 0 a 100: a parte da rega que já passou.
   * Sem saber a duração (uma rega sem pedido conhecido), a água fica na umidade do solo.
   */
  protected readonly cheio = computed(() => {
    const progresso = progressoDaRega(this.irrigador(), this.store.ultimoComando().get(this.irrigador().id), this.agora());
    const valor = progresso === null ? this.umidade().valor ?? 0 : progresso * 100;
    return Math.max(0, Math.min(100, valor));
  });
}
