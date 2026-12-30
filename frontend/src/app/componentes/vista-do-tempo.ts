import {
  Component, DestroyRef, ElementRef, Injectable, Injector, afterNextRender, effect, inject, input, signal, untracked, viewChild,
} from '@angular/core';
import { HORA, HoraDoTempo, Trecho, tempoDeAgora } from '../dados/tempo';
import { CapsulasDoTempo } from './capsulas-do-tempo';
import { Caixa, MOSTRADOR, Palco, Peca, abertura, camadas, casasDaTroca, faltaDeslizar } from './do-relogio-a-capsula';
import { RelogioDoTempo, depoisDoTopo } from './relogio-do-tempo';

export type Vista = 'relogio' | 'capsulas';
export const CHAVE_DA_VISTA = 'irrigaton.vista-do-tempo';
const DURACAO_MS = 1100;
/** A fita sai devagar, corre e chega devagar; `quando` é a conta ao contrário. */
const ritmo = (p: number) => (1 - Math.cos(Math.PI * p)) / 2;
const quando = (s: number) => Math.acos(1 - 2 * Math.min(1, s)) / Math.PI;

/** Relógio ou cápsulas: a escolha vale neste navegador. */
@Injectable({ providedIn: 'root' })
export class VistaEscolhida {
  private readonly escolhida = signal<Vista>(ler());
  readonly vista = this.escolhida.asReadonly();

  escolher(vista: Vista) {
    this.escolhida.set(vista);
    try {
      localStorage.setItem(CHAVE_DA_VISTA, vista);
    } catch {
      // Sem armazenamento (navegação privada restrita): vale só até fechar a aba.
    }
  }
}

function ler(): Vista {
  try {
    return localStorage.getItem(CHAVE_DA_VISTA) === 'capsulas' ? 'capsulas' : 'relogio';
  } catch {
    return 'relogio';
  }
}

/** Os dois botões que trocam a vista, com o fundo que desliza de um para o outro. */
@Component({
  selector: 'app-troca-de-vista',
  template: `
    <div role="group" aria-label="Ver a previsão como" [class.capsulas]="escolha.vista() === 'capsulas'">
      <button type="button" aria-label="Relógio" [attr.aria-pressed]="escolha.vista() === 'relogio'" (click)="escolha.escolher('relogio')">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.2" /><path d="M12 7.6V12l3 2" /></svg>
      </button>
      <button type="button" aria-label="Hora a hora" [attr.aria-pressed]="escolha.vista() === 'capsulas'" (click)="escolha.escolher('capsulas')">
        <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.4" y="4" width="4.4" height="16" rx="2.2" /><rect x="9.8" y="4" width="4.4" height="16" rx="2.2" /><rect x="16.2" y="4" width="4.4" height="16" rx="2.2" /></svg>
      </button>
    </div>
  `,
  styles: `
    div { position: relative; display: flex; border-radius: 99px; background: var(--painel-2); }
    div::before {
      content: ''; position: absolute; inset: 4px auto 4px 4px; width: calc(2.75rem - 8px); border-radius: 99px;
      background: var(--selecionado); transition: transform 420ms var(--curva);
    }
    div.capsulas::before { transform: translateX(2.75rem); }
    button {
      position: relative; display: grid; place-items: center; width: 2.75rem; height: 2.75rem; padding: 0;
      border: 0; border-radius: 99px; background: none; color: var(--tinta-suave); cursor: pointer; transition: color 240ms;
    }
    button[aria-pressed='true'] { color: var(--sobre-selecionado); }
    svg { width: 1.3rem; height: 1.3rem; fill: none; stroke: currentColor; stroke-width: 1.9; stroke-linecap: round; stroke-linejoin: round; }
    @media (prefers-reduced-motion: reduce) { div::before, button { transition: none; } }
  `,
})
export class TrocaDeVista {
  protected readonly escolha = inject(VistaEscolhida);
}

/**
 * O tempo das próximas 12 horas, no relógio ou em cápsulas. Na troca, o anel se desenrola como uma fita e cada
 * hora dele vira a sua cápsula; na volta, a fita se enrola. Tocar de novo no meio inverte dali mesmo.
 */
@Component({
  selector: 'app-vista-do-tempo',
  imports: [CapsulasDoTempo, RelogioDoTempo],
  template: `
    @if (trocando()) {
      <svg #desenrolar class="desenrolar" aria-hidden="true">
        @for (h of horas(); track h.inicio) { <path /><path /><path /> }
      </svg>
    }
    @if (vista() === 'relogio' || trocando()) {
      <app-relogio-do-tempo [class.desenrolando]="trocando()" [agora]="agora()" [trechos]="trechos()" [momento]="momento()" />
    }
    @if (vista() === 'capsulas' || trocando()) {
      <app-capsulas-do-tempo [horas]="horas()" [regas]="regas()" />
    }
  `,
  styles: `
    /* As duas vistas têm a mesma altura: a troca não empurra o que vem embaixo */
    :host { position: relative; display: block; aspect-ratio: 370 / 318; width: 100%; max-height: calc(24rem * 318 / 370); }
    .desenrolar { position: absolute; inset: 0 -1.25rem; width: calc(100% + 2.5rem); height: 100%; }
    app-relogio-do-tempo { position: absolute; inset: 0; }
    app-capsulas-do-tempo { position: absolute; inset: 0 -1.25rem; }
    :host(.trocando) { pointer-events: none; }
  `,
  host: { '[class.trocando]': 'trocando()' },
})
export class VistaDoTempo {
  readonly agora = input.required<number>();
  readonly horas = input.required<readonly HoraDoTempo[]>();
  readonly trechos = input.required<readonly Trecho[]>();
  readonly momento = input<ReturnType<typeof tempoDeAgora>>(null);
  readonly regas = input<readonly number[]>([]);

  private readonly raiz = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly injector = inject(Injector);
  private readonly capsulas = viewChild(CapsulasDoTempo);
  private readonly desenho = viewChild<ElementRef<SVGSVGElement>>('desenrolar');
  protected readonly vista = inject(VistaEscolhida).vista;
  protected readonly trocando = signal(false);

  private mostrada = this.vista();
  /** Onde a troca está: 0 no relógio, 1 nas cápsulas. */
  private posicao = this.mostrada === 'capsulas' ? 1 : 0;
  private quadro = 0;

  constructor() {
    effect(() => {
      const vista = this.vista();
      if (vista === this.mostrada) return;
      this.mostrada = vista;
      untracked(() => this.trocar());
    });
    inject(DestroyRef).onDestroy(() => cancelAnimationFrame(this.quadro));
  }

  private trocar() {
    // No meio de uma troca, os quadros em andamento já seguem a vista nova
    if (this.trocando()) return;
    // Escondida (no celular, o cartão da página), não há o que medir: troca na hora, como com movimento reduzido
    if (!this.raiz.offsetWidth || typeof matchMedia !== 'function' || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.posicao = this.mostrada === 'capsulas' ? 1 : 0;
      return;
    }
    this.trocando.set(true);
    afterNextRender(() => this.animar(), { injector: this.injector });
  }

  private animar() {
    const relogio = this.raiz.querySelector<HTMLElement>('app-relogio-do-tempo')!;
    const fila = this.raiz.querySelector<HTMLElement>('app-capsulas-do-tempo')!;
    const caminhos = [...this.desenho()!.nativeElement.querySelectorAll('path')];
    const { pecas, palco } = this.medir(relogio);
    const casas = casasDaTroca(pecas, palco);
    const itens = [...fila.querySelectorAll<HTMLElement>('li')];
    // O sol e a água de cada cápsula entram quando a fita acaba de deixá-la no lugar
    if (this.mostrada === 'capsulas') itens.forEach((li, i) => li.style.setProperty('--espera', `${Math.round(DURACAO_MS * quando((pecas[i].casa + 1.4) / casas))}ms`));

    // Na volta, o que se move na roda entra quando a fita já se enrolou
    else relogio.style.setProperty('--espera', `${Math.round(DURACAO_MS * 0.85)}ms`);

    let antes = performance.now();
    const quadro = (agora: number) => {
      const passo = Math.min(agora - antes, 40) / DURACAO_MS;
      antes = agora;
      const p = this.posicao = Math.min(1, Math.max(0, this.posicao + (this.mostrada === 'capsulas' ? passo : -passo)));
      const andou = casas * ritmo(p);
      const deslize = `translateX(${faltaDeslizar(andou, pecas[0], palco).toFixed(1)}px)`;
      pecas.forEach((peca, i) => {
        // As primeiras horas ficam por cima: elas crescem na frente do anel
        const daPeca = (pecas.length - 1 - i) * 3;
        camadas(peca, andou, pecas[0], palco).forEach((c, n) => {
          caminhos[daPeca + n]?.setAttribute('d', c.d);
          caminhos[daPeca + n]?.setAttribute('fill', c.cor);
        });
        itens[i].style.opacity = String(Math.max(0, (abertura(peca, andou) - 0.8) / 0.2));
        itens[i].style.transform = deslize;
      });
      relogio.style.opacity = String(Math.max(0, 1 - p / 0.2));

      if (p !== (this.mostrada === 'capsulas' ? 1 : 0)) {
        this.quadro = requestAnimationFrame(quadro);
        return;
      }
      // Só a vista que fica volta ao normal: a que sai ainda pode ser pintada antes de o Angular a remover
      if (this.mostrada === 'capsulas') itens.forEach((li) => (li.style.opacity = li.style.transform = ''));
      else relogio.style.opacity = '';
      this.trocando.set(false);
    };
    quadro(antes);
  }

  private medir(relogio: HTMLElement): { pecas: Peca[]; palco: Palco } {
    const origem = this.desenho()!.nativeElement.getBoundingClientRect();
    const svg = relogio.querySelector('svg')!.getBoundingClientRect();
    const escala = svg.width / MOSTRADOR.largura;
    const horas = this.horas();
    const [agora, b = agora, c = b] = this.capsulas()!.caixas().map(({ x, y, width, height }): Caixa =>
      ({ x: x - origem.x + width / 2, y: y - origem.y + height / 2, largura: width, altura: height }));
    const passo = c.x - b.x;

    const primeira = depoisDoTopo(horas[0].inicio, this.agora()) + 0.5;
    const seguidas = (i: number) => horas[i - 1]?.tempo === horas[i]?.tempo && horas[i - 1]?.inicio + HORA === horas[i]?.inicio;
    return {
      pecas: horas.map((h, i) => ({ tempo: h.tempo, casa: primeira + i, vaoAntes: !seguidas(i), vaoDepois: !seguidas(i + 1) })),
      palco: {
        largura: origem.width,
        dial: { x: svg.x - origem.x - MOSTRADOR.esquerda * escala, y: svg.y - origem.y, escala },
        fila: { ...b, x: b.x - passo, passo },
        agora,
      },
    };
  }
}
