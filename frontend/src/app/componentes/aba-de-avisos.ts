import { Component, DestroyRef, ElementRef, afterRenderEffect, computed, inject, input, signal, viewChild, viewChildren } from '@angular/core';
import { emMeio } from '../dados/formatos';
import { Pendencia } from '../dados/pendencias';
import { IconeDeEstado } from './icone-de-estado';

/** Quantos motivos inteiros cabem na linha. Se sobrar algum, a conta do resto ("+2") também precisa de lugar. O primeiro sempre fica. */
export function quantosCabem(larguras: readonly number[], espaco: number, conta: number): number {
  const soma = (n: number) => larguras.slice(0, n).reduce((a, b) => a + b, 0);
  // Meio pixel de tolerância: as medidas vêm quebradas
  if (soma(larguras.length) <= espaco + 0.5) return larguras.length;
  let n = larguras.length - 1;
  while (n > 1 && soma(n) + conta > espaco + 0.5) n--;
  return Math.max(1, n);
}

/** O lugar do "+2" e do respiro antes dele, em px. */
const CONTA = 44;

/**
 * A aba que aparece por trás do cartão de um solo que precisa de alguém, com os motivos em sequência:
 * "Solo seco, sem resposta". O mais grave vem primeiro e dá a cor. Os que não cabem inteiros viram uma conta.
 */
@Component({
  selector: 'app-aba-de-avisos',
  imports: [IconeDeEstado],
  template: `
    <span class="sr-only">Precisa de você: {{ textos().join('') }}. </span>
    <span class="linha" aria-hidden="true">
      <app-icone-de-estado tom="atencao" />
      <span #linha class="motivos">
        @for (t of textos(); track $index) {<span #motivo class="motivo" [class.fora]="$index >= cabem()">{{ t }}</span>}
        @if (textos().length > cabem()) { <span class="conta">+{{ textos().length - cabem() }}</span> }
      </span>
    </span>
  `,
  styles: `
    :host { display: block; }
    .linha {
      display: flex;
      align-items: center;
      gap: 0.45rem;
      height: 100%;
      font-size: 0.9rem;
      font-weight: 750;
      line-height: 1.3;
    }
    .motivos {
      position: relative;
      flex: 1;
      display: flex;
      align-items: center;
      min-width: 0;
      overflow: hidden;
    }
    .motivo {
      flex: none;
      white-space: pre;
    }
    .motivo:first-child { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
    /* Fora da vista, mas ainda com largura: é por ela que se sabe quando volta a caber */
    .fora { position: absolute; visibility: hidden; }
    .conta {
      flex: none;
      margin-left: auto;
      padding: 0.05rem 0.5rem;
      border-radius: 999px;
      background: var(--aba-conta);
      font-size: 0.8rem;
      font-weight: 800;
    }
  `,
})
export class AbaDeAvisos {
  readonly avisos = input.required<readonly Pendencia[]>();

  /** Dois sensores parados são um motivo só. Do segundo em diante, a vírgula vem junto, para a largura ser a do que aparece. */
  protected readonly textos = computed(() => [...new Set(this.avisos().map((p) => p.curto))]
    .map((t, i) => (i ? `, ${emMeio(t)}` : t)));
  protected readonly cabem = signal(Infinity);

  private readonly linha = viewChild.required<ElementRef<HTMLElement>>('linha');
  private readonly motivos = viewChildren<ElementRef<HTMLElement>>('motivo');

  constructor() {
    const tamanhos = typeof ResizeObserver === 'function' ? new ResizeObserver(() => this.medir()) : null;
    inject(DestroyRef).onDestroy(() => tamanhos?.disconnect());
    // Os motivos também são observados: a largura deles muda quando a fonte chega
    afterRenderEffect({
      read: () => {
        this.textos();
        tamanhos?.disconnect();
        for (const e of [this.linha(), ...this.motivos()]) tamanhos?.observe(e.nativeElement);
        this.medir();
      },
    });
  }

  private medir() {
    // scrollWidth: o primeiro motivo pode estar encolhido, com reticências
    const larguras = this.motivos().map((m) => Math.max(m.nativeElement.scrollWidth, m.nativeElement.getBoundingClientRect().width));
    this.cabem.set(quantosCabem(larguras, this.linha().nativeElement.clientWidth, CONTA));
  }
}
