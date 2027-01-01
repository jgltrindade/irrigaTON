import { Component, ElementRef, Injector, afterNextRender, computed, effect, inject, input, signal, untracked, viewChild } from '@angular/core';
import { FazendaStore } from '../dados/fazenda.store';
import { Relogio } from '../dados/relogio';
import { AguaNaBarra } from './agua-na-barra';
import { Arrasto, FundoQueDesliza } from './fundo-que-desliza';

/** "10 s", "30 s", "1 min", "1 min 30 s". */
export function formatarDuracao(segundos: number): string {
  if (segundos < 60) return `${segundos} s`;
  const resto = segundos % 60;
  return `${Math.floor(segundos / 60)} min${resto ? ` ${resto} s` : ''}`;
}

/** O que falta da rega: "Faltam 12 s", "Falta 1 min 5 s". */
export function quantoFalta(desligaEm: string, agora: number): string {
  const segundos = Math.max(1, Math.ceil((Date.parse(desligaEm) - agora) / 1000));
  return `${segundos === 1 || (segundos >= 60 && segundos < 120) ? 'Falta' : 'Faltam'} ${formatarDuracao(segundos)}`;
}

/** A duração que já vem escolhida, se o irrigador aceitar. */
const DE_COSTUME = 30;

/**
 * A barra de rega: a pessoa escolhe a duração, com um toque ou arrastando a cápsula, e a água enche a barra até ela; "Regar" manda. Durante a rega, no
 * mesmo lugar, a água escoa com o tempo que falta e o botão vira "Parar".
 * Serve para um irrigador ou para um setor inteiro. No setor, a barra segue oferecendo as durações, e "Parar" fica ao lado.
 */
@Component({
  selector: 'app-botoes-de-rega',
  imports: [AguaNaBarra, FundoQueDesliza],
  template: `
    <div class="controle" [class.grande]="grande()" [class.bandeja]="bandeja()">
      @if (setorId() !== null && algumRegando()) {
        <button type="button" class="parar ao-lado" (click)="parar()" [disabled]="ocupado()" [attr.aria-label]="'Parar ' + nome()">Parar</button>
      }
      <div class="barra" [class.regando]="regandoAgora()" [class.offline]="!online()">
        <app-agua-na-barra [opcoes]="opcoes" [duracoes]="store.duracoes()" [escolhida]="escolhida()" [arrasto]="meioDaCapsula(opcoes.offsetLeft)"
                           [regando]="regandoAgora()" [desligaEm]="irrigador()?.desligaEm ?? null" />
        <span #opcoes class="opcoes" appFundoQueDesliza [arrastavel]="true" (arrasto)="arrastar($event)" role="group" [attr.aria-label]="'Duração da rega: ' + nome()">
          @for (s of store.duracoes(); track s) {
            <button type="button" [attr.aria-pressed]="s === escolhida()" (click)="escolha.set(s)" [disabled]="!online()">{{ duracao(s) }}</button>
          }
        </span>
        <!-- O texto que a cápsula cobre no meio do caminho, na cor de quem está sobre ela -->
        @if (arrasto(); as a) {
          <span class="opcoes coberto" aria-hidden="true" [style.clip-path]="'inset(0 calc(100% - ' + a.direita + 'px) 0 ' + a.esquerda + 'px round 999px)'">
            @for (s of store.duracoes(); track s) { <span>{{ duracao(s) }}</span> }
          </span>
        }
        <button #botaoRegar type="button" class="regar" (click)="regar()" [disabled]="!online()" [attr.aria-disabled]="ocupado() || null"
                [attr.aria-label]="'Regar ' + nome() + ' por ' + duracao(escolhida())">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path [attr.d]="gota" /></svg>Regar
        </button>
        @if (irrigadorId() !== null) {
          <span class="falta">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path [attr.d]="gota" /></svg>
            @if (falta(); as f) { <span><span class="sr-only">Regando. </span>{{ f }}</span> }
          </span>
          <button #botaoParar type="button" class="parar" (click)="parar()" [disabled]="!online()" [attr.aria-disabled]="ocupado() || null"
                  [attr.aria-label]="'Parar ' + nome()">Parar</button>
        }
      </div>
    </div>
    @if (comFalha() && falha(); as f) {
      <p class="falha" role="alert">{{ f }}</p>
    }
  `,
  styles: `
    :host { display: block; }
    .controle { --altura: 3.25rem; --botao: 6rem; display: flex; align-items: center; justify-content: flex-end; gap: 0.5rem; font-size: 0.9375rem; }
    .grande { --altura: 3.5rem; --botao: 7rem; font-size: 1rem; justify-content: flex-start; }

    .barra {
      container-type: inline-size;
      position: relative;
      isolation: isolate;
      flex: 1;
      max-width: 23rem;
      height: var(--altura);
      overflow: clip;
      border-radius: 999px;
      background: var(--agua-clara);
      color: var(--enchendo-tinta);
      font-weight: 700;
      font-variant-numeric: tabular-nums;
    }
    /* No bloco de um solo, a barra é a bandeja que sai de baixo dele, de lado a lado. O alto dela (--raio-bloco)
       fica escondido atrás dos cantos redondos do bloco; o que se usa é o resto. */
    .bandeja { --visivel: var(--altura-da-bandeja, 3.9rem); --altura: calc(var(--raio-bloco) + var(--visivel)); --botao: 7rem; font-size: 1rem; }
    .bandeja .barra { --sombra-da-barra: none; max-width: none; border-radius: 0 0 var(--raio-bloco) var(--raio-bloco); }

    /* Um sombreado por dentro, no alto: a barra parece funda, como um cano */
    .barra::after { content: ''; position: absolute; inset: 0; border-radius: inherit; box-shadow: var(--sombra-da-barra); pointer-events: none; }
    .offline { opacity: 0.55; }

    button { border: 0; padding: 0; background: none; color: inherit; font: inherit; white-space: nowrap; cursor: pointer; }
    button:disabled { cursor: not-allowed; }
    .barra button:focus-visible { outline-offset: -3px; }

    .opcoes {
      --cor-do-fundo: var(--capsula-na-agua);
      --sombra-do-fundo: drop-shadow(0 1px 2px rgb(11 36 71 / 0.28));
      position: absolute;
      inset: 0.3rem calc(var(--botao) + 0.4rem) 0.3rem 0.3rem;
      display: flex;
      /* De lado, o dedo leva a cápsula; para cima e para baixo, continua rolando a página */
      touch-action: pan-y;
      user-select: none;
      -webkit-user-select: none;
      -webkit-touch-callout: none;
    }
    .bandeja .opcoes { inset: calc(var(--raio-bloco) + 0.5rem) calc(var(--botao) + 1.1rem) 0.5rem 0.6rem; }
    .opcoes button[aria-pressed='true']:not(:disabled) { cursor: grab; }
    .arrastando { --sombra-do-fundo: drop-shadow(0 2px 5px rgb(11 36 71 / 0.38)); }
    .arrastando button { cursor: grabbing !important; }
    .coberto { color: var(--texto-na-capsula); pointer-events: none; }
    .coberto span { flex: 1; display: grid; place-items: center; }
    .opcoes button { flex: 1; border-radius: 999px; transition: color 180ms 50ms; }
    .opcoes:not(.arrastando) button[aria-pressed='true'] { color: var(--texto-na-capsula); }

    .regar, .parar {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 0.3rem;
      border-radius: 999px;
    }
    .barra > .regar, .barra > .parar { position: absolute; z-index: 1; inset: 0.25rem 0.25rem 0.25rem auto; width: var(--botao); }
    .bandeja .barra > :is(.regar, .parar) { inset: calc(var(--raio-bloco) + 0.5rem) 0.6rem 0.5rem auto; }
    .regar { background: var(--agua); color: var(--sobre-agua); }
    .regar:hover:not(:disabled) { background: var(--agua-funda); }
    .parar { background: var(--tinta); color: var(--painel); }
    .regar:active:not(:disabled), .parar:active:not(:disabled) { transform: scale(0.96); }
    .ao-lado { flex: none; min-height: 2.75rem; padding: 0 1rem; font-size: 0.875rem; font-weight: 700; }
    .ao-lado:disabled { opacity: 0.45; }

    .falta {
      position: absolute;
      inset: 0 calc(var(--botao) + 0.4rem) 0 1.15rem;
      display: flex;
      align-items: center;
      gap: 0.5rem;
      white-space: nowrap;
    }
    .bandeja .falta { top: var(--raio-bloco); }
    svg { flex: none; width: 15px; height: 15px; fill: currentColor; }

    /* Os dois estados moram no mesmo lugar e se trocam: a barra não muda de tamanho. Quem chega fica visível
       na hora, para poder receber o foco; quem sai espera esmaecer */
    .opcoes, .regar, .falta, .barra > .parar {
      transition: opacity 250ms var(--curva), visibility 0s var(--espera, 0s), transform 350ms var(--curva), background-color 160ms var(--curva);
    }
    .regando > .opcoes, .regando > .regar, .barra:not(.regando) > :is(.falta, .parar) { --espera: 250ms; opacity: 0; visibility: hidden; }
    .regando > .regar, .barra:not(.regando) > .parar { transform: scale(0.9); }
    .barra:not(.regando) > .falta { transform: translateX(-0.6rem); }

    @container (max-width: 320px) {
      :where(.bandeja) :is(.opcoes, .regar, .falta, .parar) { --botao: 5.9rem; font-size: 0.9375rem; }
    }
    @container (max-width: 265px) {
      .opcoes, .regar, .falta, .parar { --botao: 3.9rem; font-size: 0.8125rem; }
      .regar svg { display: none; }
      .falta { left: 0.8rem; gap: 0.3rem; }
    }

    .falha { margin-top: 0.35rem; font-size: 0.8125rem; font-weight: 600; color: var(--critico); }
  `,
})
export class BotoesDeRega {
  protected readonly store = inject(FazendaStore);
  private readonly agora = inject(Relogio).agora;
  private readonly injetor = inject(Injector);

  readonly irrigadorId = input<string | null>(null);
  readonly setorId = input<number | null>(null);
  readonly nome = input('');
  readonly online = input(true);
  readonly grande = input(false);
  /** No bloco de um solo: a barra ocupa a largura toda e sai de baixo dele. */
  readonly bandeja = input(false);
  /** Mostra o erro embaixo dos botões. Num cartão, ele fica no balão do alto e na linha reservada, para o cartão não crescer. */
  readonly comFalha = input(true);

  protected readonly duracao = formatarDuracao;
  protected readonly gota = 'M12 2C8.2 7 5 11 5 14.8a7 7 0 0 0 14 0C19 11 15.8 7 12 2Z';

  /** A duração que a pessoa tocou; antes disso, a de costume ou a mais próxima que o irrigador aceita. */
  protected readonly escolha = signal<number | null>(null);
  protected readonly escolhida = computed(() => {
    const opcoes = this.store.duracoes();
    const escolha = this.escolha() ?? DE_COSTUME;
    return opcoes.includes(escolha) ? escolha : opcoes[opcoes.length - 1] ?? 0;
  });

  /** A cápsula na mão da pessoa. */
  protected readonly arrasto = signal<Arrasto | null>(null);

  /** O meio dela, em px a partir do começo da barra: é onde a água para. */
  protected meioDaCapsula(comeco: number) {
    const a = this.arrasto();
    return a && comeco + (a.esquerda + a.direita) / 2;
  }

  protected arrastar(a: Arrasto | null) {
    this.arrasto.set(a);
    if (a) this.escolha.set(this.store.duracoes()[a.indice]);
  }

  private readonly botaoRegar = viewChild.required<ElementRef<HTMLButtonElement>>('botaoRegar');
  private readonly botaoParar = viewChild<ElementRef<HTMLButtonElement>>('botaoParar');

  private readonly alvo = computed(() =>
    this.irrigadorId() ? `irrigador:${this.irrigadorId()}` : `setor:${this.setorId()}`);
  protected readonly ocupado = computed(() => this.store.enviando().has(this.alvo()));
  protected readonly falha = computed(() => this.store.falhas()[this.alvo()] ?? null);

  protected readonly irrigador = computed(() => this.store.irrigadores().find((i) => i.id === this.irrigadorId()) ?? null);

  /** Para um irrigador: está regando? Para um setor, o controle segue oferecendo as durações. */
  protected readonly regandoAgora = computed(() => {
    const id = this.irrigadorId();
    return id !== null && this.store.regando().some((i) => i.id === id);
  });

  protected readonly algumRegando = computed(() => {
    const setores = this.store.setorDoIrrigador();
    return this.store.regando().some((i) => setores.get(i.id) === this.setorId());
  });

  protected readonly falta = computed(() => {
    if (!this.regandoAgora()) return null;
    const fim = this.irrigador()?.desligaEm;
    return fim ? quantoFalta(fim, this.agora()) : 'Regando';
  });

  constructor() {
    // "Regar" e "Parar" trocam de lugar: quem está no teclado continua no botão que ficou
    effect(() => {
      const regando = this.regandoAgora();
      untracked(() => {
        const [regar, parar] = [this.botaoRegar().nativeElement, this.botaoParar()?.nativeElement];
        const [some, fica] = regando ? [regar, parar] : [parar, regar];
        if (some && document.activeElement === some) afterNextRender(() => fica?.focus({ preventScroll: true }), { injector: this.injetor });
      });
    });
  }

  // Enquanto o pedido vai, os botões da barra só ficam surdos: desligados, perderiam o foco do teclado
  protected regar() {
    if (this.ocupado()) return;
    const id = this.irrigadorId();
    if (id) void this.store.regar(id, this.escolhida());
    else if (this.setorId() !== null) void this.store.comandarSetor(this.setorId()!, 'Ligar', this.escolhida());
  }

  protected parar() {
    if (this.ocupado()) return;
    const id = this.irrigadorId();
    if (id) void this.store.parar(id);
    else if (this.setorId() !== null) void this.store.comandarSetor(this.setorId()!, 'Desligar');
  }
}
