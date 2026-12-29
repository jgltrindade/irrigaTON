import { Component, computed, input } from '@angular/core';
import { formatarNumero } from '../dados/formatos';
import { FaixaDePh } from '../dados/modelos';

/** O pedaço da escala onde um solo de verdade fica; de 0 a 14, a faixa boa viraria um risco. */
const DE = 4;
const ATE = 9;
const posicao = (ph: number) => (Math.max(DE, Math.min(ATE, ph)) - DE) / (ATE - DE) * 100;

/**
 * A escala de pH do solo, nas cores do papel indicador: laranja no ácido, verde no neutro, azul no alcalino.
 * Um marcador mostra a leitura, e um traço embaixo, a faixa boa. O número e a situação ficam por conta de quem usa.
 */
@Component({
  selector: 'app-escala-de-ph',
  template: `
    <div class="escala" aria-hidden="true">
      <div class="papel"></div>
      @if (valor() !== null) { <i class="marcador" [style.left.%]="onde(valor()!)"></i> }
      <div class="faixa" [style.left.%]="faixaNaEscala().inicio" [style.width.%]="faixaNaEscala().largura"></div>
      @for (n of numeros; track n) { <span [style.left.%]="onde(n)">{{ n }}</span> }
    </div>
    <p>Faixa boa: de {{ numero(faixa().minimo) }} a {{ numero(faixa().maximo) }}</p>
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
      background: linear-gradient(90deg, #ec8a3c 0.6rem, #efc044 22%, #b9cc4c 40%, #5cb466 60%, #3a9d9b 80%, #3f72c6 calc(100% - 0.6rem));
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

  protected readonly numero = formatarNumero;
  protected readonly onde = posicao;
  protected readonly numeros = Array.from({ length: ATE - DE + 1 }, (_, i) => DE + i);

  protected readonly faixaNaEscala = computed(() => {
    const inicio = posicao(this.faixa().minimo);
    return { inicio, largura: posicao(this.faixa().maximo) - inicio };
  });
}
