import { Component, computed, input } from '@angular/core';
import { descreverOnde } from '../dados/correcao-de-ph';
import { formatarNumero } from '../dados/formatos';
import { FaixaDePh } from '../dados/modelos';

/** O pedaço da escala onde quase todo solo fica; de 0 a 14, a faixa boa viraria um risco. */
const DE = 4;
const ATE = 9;
/** As cores do papel indicador, cada uma no seu pH. */
export const CORES_DO_PH: [number, string][] = [
  [4, '#ec8a3c'], [5.1, '#efc044'], [6, '#b9cc4c'], [7, '#5cb466'], [8, '#3a9d9b'], [9, '#3f72c6'],
];

/**
 * A escala de pH do solo, nas cores do papel indicador: laranja no ácido, verde no neutro, azul no alcalino.
 * Um marcador mostra a leitura, e um traço embaixo, a faixa boa. O número e a situação ficam por conta de quem usa.
 */
@Component({
  selector: 'app-escala-de-ph',
  template: `
    <div class="escala" aria-hidden="true">
      <div class="papel" [style.background]="papel()"></div>
      @if (valor() !== null) { <i class="marcador" [style.left.%]="onde(valor()!)"></i> }
      <div class="faixa" [style.left.%]="faixaNaEscala().inicio" [style.width.%]="faixaNaEscala().largura"></div>
      @if (corrigeAbaixo() !== null) { <div class="faixa corrige" style="left: 0" [style.width.%]="onde(corrigeAbaixo()!)"></div> }
      @if (corrigeAcima() !== null) { <div class="faixa corrige" style="right: 0" [style.width.%]="100 - onde(corrigeAcima()!)"></div> }
      @for (n of numeros(); track n) { <span [style.left.%]="onde(n)">{{ n }}</span> }
    </div>
    <p>Faixa boa: de {{ numero(faixa().minimo) }} a {{ numero(faixa().maximo) }}</p>
    @if (corrigeOnde(); as onde) { <p class="onde-corrige">Corrige {{ onde }}</p> }
  `,
  styles: `
    :host { display: grid; gap: 0.5rem; }

    /* A folga dos lados é do marcador e dos números nas pontas */
    .escala {
      position: relative;
      height: 2.5rem;
      margin: 0 0.6rem;
    }

    .papel {
      position: absolute;
      inset: 0.3rem -0.6rem auto;
      height: 0.65rem;
      border-radius: 999px;
    }

    .marcador {
      position: absolute;
      top: 0.625rem;
      width: 1.2rem;
      height: 1.2rem;
      border-radius: 50%;
      background: var(--tinta);
      border: 3px solid var(--painel);
      box-shadow: 0 0 0 1.5px var(--tinta);
      transform: translate(-50%, -50%);
      transition: left 600ms var(--curva);
    }

    .faixa {
      position: absolute;
      top: 1.3rem;
      height: 3px;
      border-radius: 999px;
      background: var(--bom);
    }

    .corrige { background: var(--ph); }
    .onde-corrige { margin-top: -0.35rem; color: var(--ph); }

    span {
      position: absolute;
      bottom: 0;
      transform: translateX(-50%);
      font-size: 0.75rem;
      font-weight: 600;
      line-height: 1;
      color: var(--tinta-suave);
    }

    p {
      font-size: 0.8125rem;
      font-weight: 600;
      color: var(--tinta-suave);
    }

    @media (prefers-reduced-motion: reduce) {
      .marcador { transition: none; }
    }
  `,
})
export class EscalaDePh {
  readonly valor = input<number | null>(null);
  readonly faixa = input.required<FaixaDePh>();
  /** De onde em diante a rega leva corretor; nulo no lado que só avisa. */
  readonly corrigeAbaixo = input<number | null>(null);
  readonly corrigeAcima = input<number | null>(null);
  protected readonly corrigeOnde = computed(() => descreverOnde({ abaixo: this.corrigeAbaixo(), acima: this.corrigeAcima() }));

  protected readonly numero = formatarNumero;
  /** Abre até onde for preciso para a faixa do solo caber inteira. */
  private readonly pontas = computed(() => ({
    de: Math.min(DE, Math.floor(this.faixa().minimo)),
    ate: Math.max(ATE, Math.ceil(this.faixa().maximo)),
  }));
  protected readonly numeros = computed(() => {
    const { de, ate } = this.pontas();
    return Array.from({ length: ate - de + 1 }, (_, i) => de + i);
  });

  protected onde(ph: number) {
    const { de, ate } = this.pontas();
    return (Math.max(de, Math.min(ate, ph)) - de) / (ate - de) * 100;
  }

  // O papel passa 0,6 rem de cada lado da escala
  protected readonly papel = computed(() => `linear-gradient(90deg, ${
    CORES_DO_PH.map(([ph, cor]) => `${cor} calc(0.6rem + (100% - 1.2rem) * ${this.onde(ph) / 100})`).join(', ')})`);

  protected readonly faixaNaEscala = computed(() => {
    const inicio = this.onde(this.faixa().minimo);
    return { inicio, largura: this.onde(this.faixa().maximo) - inicio };
  });
}
