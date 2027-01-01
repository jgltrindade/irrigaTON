import { AnimationCallbackEvent, Component, DestroyRef, ElementRef, afterRenderEffect, computed, inject, input, linkedSignal, signal, viewChild, viewChildren } from '@angular/core';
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

/** Passa um pouco do ponto e volta, como algo com peso. */
const MOLA = 'cubic-bezier(0.3, 1.4, 0.5, 1)';

function animar(e: Element, quadros: Keyframe[], opcoes: KeyframeAnimationOptions): Animation | null {
  if (typeof e.animate !== 'function' || matchMedia('(prefers-reduced-motion: reduce)').matches) return null;
  return e.animate(quadros, opcoes);
}

/**
 * A aba que aparece por trás do cartão de um solo que precisa de alguém, com os motivos em sequência:
 * "Solo seco, sem resposta". O mais grave vem primeiro e dá a cor. Os que não cabem inteiros viram uma conta.
 *
 * Ela está sempre lá, escondida enquanto não há aviso: assim abre e fecha por transição, e pode mudar de ideia no
 * meio do caminho. Ao fechar, guarda os últimos motivos, para não esvaziar à vista. Aberta, os motivos que ficam
 * deslizam para o lugar novo, e só os que mudaram entram ou saem.
 */
@Component({
  selector: 'app-aba-de-avisos',
  imports: [IconeDeEstado],
  host: { '[class.aberta]': 'aberta()', '[class.critico]': `tom() === 'critico'` },
  template: `
    <span class="sr-only">Precisa de você: {{ frase() }}. </span>
    <span class="linha" aria-hidden="true">
      <span #icone class="icone"><app-icone-de-estado tom="atencao" /></span>
      <span #linha class="motivos">
        @for (m of textos(); track m.chave) {<span #motivo class="motivo" [class.primeiro]="$first" [class.fora]="$index >= cabem()" (animate.leave)="sair($event, m.chave)">{{ m.texto }}</span>}
        @if (textos().length > cabem()) { <span class="conta">+{{ textos().length - cabem() }}</span> }
      </span>
    </span>
  `,
  styles: `
    :host {
      display: block;
      visibility: hidden;
      background: var(--aba-atencao);
      /* Some só depois de o bloco terminar de cobri-la */
      transition: visibility 0s calc(480ms * var(--vivo, 1));
    }
    :host(.critico) { background: var(--aba-critico); }
    :host(.aberta) { visibility: visible; transition-delay: 0s; }
    .linha {
      display: flex;
      align-items: center;
      gap: 0.45rem;
      height: 100%;
      font-size: 0.9rem;
      font-weight: 750;
      line-height: 1.3;
      /* Os motivos sobem de trás do bloco enquanto ele desce, e voltam para lá antes de ele subir */
      transform: translateY(85%);
      opacity: 0;
      transition: transform calc(340ms * var(--vivo, 1)) cubic-bezier(0.5, 0, 0.75, 0.4),
        opacity calc(200ms * var(--vivo, 1)) calc(100ms * var(--vivo, 1));
    }
    :host(.aberta) .linha {
      transform: none;
      opacity: 1;
      transition: transform calc(560ms * var(--vivo, 1)) cubic-bezier(0.3, 1.4, 0.5, 1) calc(110ms * var(--vivo, 1)),
        opacity calc(200ms * var(--vivo, 1)) calc(110ms * var(--vivo, 1));
    }
    .icone { display: inline-flex; transform-origin: 50% 70%; }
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
    .motivo.primeiro { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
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
    @media (prefers-reduced-motion: reduce) {
      :host, .linha, :host(.aberta) .linha { transition: none; }
    }
  `,
})
export class AbaDeAvisos {
  readonly avisos = input.required<readonly Pendencia[]>();
  protected readonly aberta = computed(() => this.avisos().length > 0);
  /** Os avisos de agora ou, se acabaram, os últimos que houve. */
  private readonly mostrados = linkedSignal<readonly Pendencia[], readonly Pendencia[]>({
    source: this.avisos,
    computation: (agora, antes) => (agora.length ? agora : antes?.value ?? agora),
  });

  /** Dois sensores parados são um motivo só. Do segundo em diante, a vírgula vem junto, para a largura ser a do que aparece. */
  protected readonly textos = computed(() => [...new Set(this.mostrados().map((p) => p.curto))]
    .map((t, i) => ({ chave: t, texto: i ? `, ${emMeio(t)}` : t })));
  protected readonly frase = computed(() => this.textos().map((m) => m.texto).join(''));
  protected readonly tom = computed(() => this.mostrados()[0]?.tom ?? 'atencao');
  protected readonly cabem = signal(Infinity);

  private readonly linha = viewChild.required<ElementRef<HTMLElement>>('linha');
  private readonly icone = viewChild.required<ElementRef<HTMLElement>>('icone');
  private readonly aba: HTMLElement = inject(ElementRef).nativeElement;
  /** O que estava à vista na última vez; nulo antes da primeira, que não se anima. */
  private antes: { aberta: boolean; tom: string; lugares: Map<string, number> } | null = null;

  private readonly motivos = viewChildren<ElementRef<HTMLElement>>('motivo');

  constructor() {
    const tamanhos = typeof ResizeObserver === 'function' ? new ResizeObserver(() => {
      const lugares = this.medir();
      if (this.antes) this.antes.lugares = lugares;
    }) : null;
    inject(DestroyRef).onDestroy(() => tamanhos?.disconnect());
    // Os motivos também são observados: a largura deles muda quando a fonte chega
    afterRenderEffect({
      read: () => {
        this.textos();
        tamanhos?.disconnect();
        for (const e of [this.linha(), ...this.motivos()]) tamanhos?.observe(e.nativeElement);
        this.acompanhar(this.medir());
      },
    });
  }

  /** Anima a diferença entre o que estava à vista e o que está agora. */
  private acompanhar(lugares: Map<string, number>) {
    const [aberta, tom] = [this.aberta(), this.tom()];
    const elementos = this.motivos().map((m) => m.nativeElement);
    const antes = this.antes;
    this.antes = { aberta, tom, lugares };
    if (!antes || !aberta) return;

    if (!antes.aberta) {
      this.balancar(300);
      return;
    }
    if (tom !== antes.tom) animar(this.aba, [{ backgroundColor: `var(--aba-${antes.tom})` }, {}], { duration: 500, easing: 'ease' });
    // Se alguém saiu, quem fica espera o lugar vagar, para os textos não se cruzarem
    const espera = [...antes.lugares.keys()].some((k) => !lugares.has(k)) ? 150 : 0;
    let chegou = false;
    [...lugares].forEach(([chave, para], i) => {
      const de = antes.lugares.get(chave);
      if (de === undefined) {
        chegou = true;
        animar(elementos[i], [{ transform: 'translateY(90%)', opacity: 0 }, {}], { duration: 460, delay: 100 + espera, easing: MOLA, fill: 'backwards' });
      } else if (Math.abs(de - para) > 1) {
        animar(elementos[i], [{ transform: `translateX(${de - para}px)` }, {}], { duration: 460, delay: espera, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'backwards' });
      }
    });
    if (chegou) this.balancar(100 + espera);
  }

  private balancar(delay: number) {
    const giros = [0, -14, 11, -7, 3, 0].map((g) => ({ transform: `rotate(${g}deg)` }));
    animar(this.icone().nativeElement, giros, { duration: 620, delay, easing: 'ease-in-out' });
  }

  /** Um motivo que acabou desce para trás do bloco, do lugar onde estava. */
  protected sair(e: AnimationCallbackEvent, chave: string) {
    const alvo = e.target as HTMLElement;
    const lugar = this.antes?.aberta ? this.antes.lugares.get(chave) : undefined;
    if (lugar !== undefined) Object.assign(alvo.style, { position: 'absolute', left: `${lugar}px` });
    const saida = lugar === undefined ? null : animar(alvo, [{}, { transform: 'translateY(90%)', opacity: 0 }], { duration: 200, easing: 'ease-in', fill: 'forwards' });
    if (saida) saida.onfinish = saida.oncancel = () => e.animationComplete();
    else e.animationComplete();
  }

  /** Quantos motivos cabem e onde fica cada um deles, em px. */
  private medir(): Map<string, number> {
    // scrollWidth: o primeiro motivo pode estar encolhido, com reticências
    const larguras = this.motivos().map((m) => Math.max(m.nativeElement.scrollWidth, m.nativeElement.getBoundingClientRect().width));
    const cabem = quantosCabem(larguras, this.linha().nativeElement.clientWidth, CONTA);
    this.cabem.set(cabem);
    // Pela soma, e não pelo elemento: um que acabou de caber ainda não foi para o lugar dele
    let x = 0;
    return new Map(this.textos().slice(0, cabem).map((m, i) => [m.chave, (x += larguras[i]) - larguras[i]]));
  }
}
