import { Component, ElementRef, computed, inject, input } from '@angular/core';
import { formatarHoraCurta, formatarNumero } from '../dados/formatos';
import { HORA, HoraDoTempo, NOMES_DO_TEMPO, horaCheia } from '../dados/tempo';
import { DesenhoDoTempo } from './desenho-do-tempo';
import { CORES, DEGRAUS } from './do-relogio-a-capsula';

const LARGURA = 44;
const ALTURA = 260;
/** Quanto a lateral aparece embaixo do corpo. */
const LATERAL = 4;
/** Quanto as ondas passam dos lados, para o deslize das camadas não mostrar o fim delas. */
const SOBRA = 16;

/** Uma onda na largura da cápsula, com tudo abaixo dela preenchido. */
function onda(y: number, amplitude: number, comprimento: number, fase: number) {
  const pontos: string[] = [];
  for (let x = -SOBRA; x <= LARGURA + SOBRA; x += 3) {
    pontos.push(`${x} ${(y + amplitude * Math.sin(((x + fase) / comprimento) * 2 * Math.PI)).toFixed(1)}`);
  }
  return `M${pontos.join('L')}V${ALTURA + 40}H${-SOBRA}Z`;
}

/** A água sobe rápido nas chuvas fracas e devagar nas fortes, para caber sempre na cápsula. */
const nivelDaAgua = (mm: number) => 34 + 130 * (1 - Math.exp(-mm / 2.2));

/** A altura do sol ou da lua: sobe até o meio do dia, ou da noite, e desce. */
function alturaDoAstro(inicio: number, noite: boolean) {
  const hora = Number(formatarHoraCurta(inicio).slice(0, 2)) + 0.5;
  const parte = noite ? ((hora + 6) % 24) / 12 : (hora - 6) / 12.5;
  return 186 - 134 * Math.max(0, Math.sin(Math.PI * parte));
}

const NUVENS_AO_LONGE = [[33, 92], [10, 64], [36, 118], [8, 104]];
const NUVENS_DE_PERTO = [[8, 212], [36, 200], [14, 222], [38, 216]];
const ESTRELAS = [[[31, 128], [14, 168], [30, 206], [34, 34]], [[13, 134], [29, 176], [12, 214], [32, 24]], [[33, 146], [11, 156], [24, 196], [30, 38]]];

let proximo = 0;

/**
 * As próximas 12 horas em cápsulas, uma por hora: o sol sobe e desce no céu e a chuva enche a dela.
 * A profundidade vem da lateral, da borda na sombra e das camadas do céu, que andam em velocidades diferentes ao rolar.
 */
@Component({
  selector: 'app-capsulas-do-tempo',
  imports: [DesenhoDoTempo],
  template: `
    <ol tabindex="0" aria-label="O tempo hora a hora" (scroll)="deslizar($event)" (pointerdown)="arrastar($event)">
      @for (c of capsulas(); track c.inicio) {
        <li [class.agora]="$first" [style.--i]="$index">
          <svg class="capsula" viewBox="0 0 44 264" role="img" [attr.aria-label]="c.descricao">
            <clipPath [attr.id]="id + c.inicio"><rect width="44" height="260" rx="22" /></clipPath>
            <rect y="4" width="44" height="260" rx="22" [attr.fill]="c.cores.lateral" />
            <g [attr.clip-path]="'url(#' + id + c.inicio + ')'">
              <rect width="44" height="260" [attr.fill]="c.cores.ceu[0]" />
              @if (c.aoLonge; as n) { <g class="longe"><g app-desenho-do-tempo="nuvem" opacity="0.75" [attr.transform]="'translate(' + n[0] + ' ' + n[1] + ') scale(0.6)'" /></g> }

              <g class="longe"><path [attr.fill]="c.cores.ceu[1]" [attr.d]="c.ondas[0]" /></g>
              @if (c.astro; as a) { <g class="astro"><g [app-desenho-do-tempo]="a.desenho" [attr.transform]="'translate(22 ' + a.y + ')'" /></g> }
              <g class="meio"><path [attr.fill]="c.cores.ceu[2]" [attr.d]="c.ondas[1]" /></g>
              @for (e of c.estrelas; track $index) { <circle class="estrela" [attr.cx]="e[0]" [attr.cy]="e[1]" [attr.r]="$index % 2 ? 1.1 : 1.6" /> }

              @if (c.tempo === 'chuva') { <svg y="50" width="44" height="210"><g class="caindo"><path [attr.d]="gotas" /></g></svg> }
              @for (n of c.dePerto; track $index) {
                <g class="perto"><g [app-desenho-do-tempo]="n.desenho" [attr.transform]="'translate(' + n.x + ' ' + n.y + ') scale(' + n.escala + ')'" /></g>
              }
              @if (c.agua; as a) {
                <g class="agua">
                  <path class="sombra" transform="translate(0 -5)" [attr.d]="a.fundo" />
                  <g class="onda ao-contrario"><path fill="#69a9ff" [attr.d]="a.fundo" /></g>
                  <g class="onda"><path fill="#2471db" [attr.d]="a.frente" /></g>
                  <text x="22" y="240">{{ a.mm }}</text>
                </g>
              }

              <!-- A borda de baixo e da direita, na sombra -->
              <path class="curva" fill-rule="evenodd" d="M-9-9H60V280H-9ZM-5 17a22 22 0 0 1 44 0V233a22 22 0 0 1-44 0Z" />
            </g>
          </svg>
          <span aria-hidden="true">{{ $first ? 'agora' : c.hora }}</span>
          <svg class="gota" [class.rega]="c.rega" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5 18.4 12.6a7.4 7.4 0 1 1-12.8 0Z" /></svg>
        </li>
      }
    </ol>
  `,
  styles: `
    :host { display: block; height: 100%; }
    ol {
      --rolagem: 0;
      display: flex; gap: 0.4375rem; box-sizing: border-box; height: 100%; margin: 0; padding: 4px 1.25rem 0;
      list-style: none; overflow-x: auto; overscroll-behavior-x: contain; scrollbar-width: none;
    }
    ol::-webkit-scrollbar { display: none; }
    @media (hover: hover) { ol { cursor: grab; } ol.arrastando { cursor: grabbing; user-select: none; } }
    ol:focus-visible { outline-offset: -2px; }
    li { flex: none; display: grid; grid-template-rows: minmax(0, 1fr) auto auto; justify-items: center; height: 100%; }
    /* A de agora se destaca no tamanho: as outras são um pouco menores, com o pé na mesma linha */
    .capsula { display: block; align-self: end; height: 91%; min-height: 0; aspect-ratio: 44 / 264; }
    .agora .capsula { height: 100%; }
    /* O sol com o mesmo halo branco do anel */
    .astro { --halo-do-sol: #fff; --forca-do-halo: 0.75; }
    span { margin-top: 0.25rem; font-size: 0.8125rem; font-weight: 700; line-height: 1.3; color: var(--tinta-suave); }
    .agora span { font-weight: 800; color: var(--tinta); }
    .gota { width: 0.8rem; height: 0.8rem; margin-top: 0.125rem; fill: none; }
    .gota.rega { fill: var(--agua); }

    .estrela { fill: #dfe8ff; }
    .sombra { fill: #0b2447; fill-opacity: 0.1; }
    .curva { fill: #0b2447; fill-opacity: 0.09; }
    .caindo { fill: none; stroke: var(--gota); stroke-width: 2.6; stroke-linecap: round; }
    text { font: 800 13px var(--fonte); fill: #fff; text-anchor: middle; }

    /* O que está perto anda mais do que o que está longe */
    .longe { transform: translateX(calc(var(--rolagem) * -0.02px)); }
    .meio { transform: translateX(calc(var(--rolagem) * -0.04px)); }
    .perto { transform: translateX(calc(var(--rolagem) * -0.06px)); }

    @media (prefers-reduced-motion: reduce) { .longe, .meio, .perto { transform: none; } }
    @media (prefers-reduced-motion: no-preference) {
      .caindo { animation: cair 900ms linear infinite; }
      .onda { animation: balancar 3.4s ease-in-out infinite alternate; }
      .onda.ao-contrario { animation-direction: alternate-reverse; animation-duration: 4.6s; }
      /* Ao chegar, o astro sobe para o lugar dele e a água enche, uma cápsula depois da outra */
      .astro { animation: subir 620ms var(--curva) var(--espera, calc(120ms + var(--i) * 35ms)) backwards; }
      .agua { animation: encher 900ms var(--curva) var(--espera, calc(120ms + var(--i) * 35ms)) backwards; }
    }
    @keyframes cair { to { transform: translate(-5px, 20px); } }
    @keyframes balancar { from { transform: translateX(-7px); } to { transform: translateX(7px); } }
    @keyframes subir { from { transform: translateY(46px); opacity: 0; } }
    @keyframes encher { from { transform: translateY(170px); } }
  `,
})
export class CapsulasDoTempo {
  private readonly raiz = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly horas = input.required<readonly HoraDoTempo[]>();
  /** Quando começam as regas agendadas, em ms. */
  readonly regas = input<readonly number[]>([]);

  protected readonly id = `capsula-${proximo++}-`;
  /** Fileiras a cada 20, cada uma 5 para a esquerda da de cima: o passo da animação. */
  protected readonly gotas = Array.from({ length: 12 }, (_, l) => [0, 1, 2, 3, 4, 5, 6, 7]
    .map((c) => `M${10 + c * 13 - l * 5} ${l * 20 - 20 + (c % 2) * 9}l-2.4 9.5`).join('')).join('');

  protected readonly capsulas = computed(() => this.horas().map((h, i) => {
    const { tempo, inicio, chuvaMm } = h;
    const rega = this.regas().some((r) => r >= inicio && r < inicio + HORA);
    const astro = tempo === 'sol' || tempo === 'parcial' ? { desenho: 'sol' as const, y: alturaDoAstro(inicio, false) }
      : tempo === 'noite' ? { desenho: 'noite' as const, y: alturaDoAstro(inicio, true) } : null;
    const nivel = ALTURA - nivelDaAgua(chuvaMm);
    const nuvem = (x: number, y: number, escala: number, desenho: 'nuvem' | 'nublado' = 'nuvem') => ({ x, y, escala, desenho });
    const [px, py] = NUVENS_DE_PERTO[i % 4];
    return {
      inicio, tempo, rega, astro,
      hora: horaCheia(inicio),
      cores: CORES[tempo],
      // As ondas continuam de uma cápsula para a outra, como janelas para o mesmo céu
      ondas: DEGRAUS.map((d, n) => onda(d * ALTURA, 3.5, 88, i * LARGURA + n * 30)),
      // Sem as que cairiam em cima da lua
      estrelas: tempo === 'noite' ? ESTRELAS[i % 3].filter(([x, y]) => Math.hypot(x - LARGURA / 2, y - astro!.y) > 18) : [],
      aoLonge: tempo === 'nublado' ? NUVENS_AO_LONGE[i % 4] : null,
      dePerto: {
        sol: i % 2 ? [nuvem(px, py, 0.7)] : [],
        parcial: [nuvem(29, (astro?.y ?? 0) + 15, 0.85)],
        nublado: [nuvem(30, 66, 1), nuvem(12, 118, 1.1, 'nublado')],
        chuva: [nuvem(22, 48, 1.05, 'nublado')],
        noite: [],
      }[tempo],
      agua: tempo === 'chuva'
        ? { mm: formatarNumero(chuvaMm), fundo: onda(nivel - 4, 3, 38, 8), frente: onda(nivel + 3, 3, 44, 0) } : null,
      descricao: `${horaCheia(inicio)}: ${NOMES_DO_TEMPO[tempo].toLowerCase()}${tempo === 'chuva' ? `, ${formatarNumero(chuvaMm)} mm` : ''}${rega ? ', com rega agendada' : ''}`,
    };
  }));

  /** Onde está o corpo de cada cápsula na tela, sem a lateral. */
  caixas(): DOMRect[] {
    return [...this.raiz.nativeElement.querySelectorAll('.capsula')].map((c) => {
      const { x, y, width, height } = c.getBoundingClientRect();
      return new DOMRect(x, y, width, (height * ALTURA) / (ALTURA + LATERAL));
    });
  }

  protected deslizar(e: Event) {
    const lista = e.currentTarget as HTMLElement;
    lista.style.setProperty('--rolagem', String(lista.scrollLeft));
  }

  /** O mouse puxa a fila para o lado, como o dedo já faz: a barra de rolagem fica escondida. */
  protected arrastar(e: PointerEvent) {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    const lista = e.currentTarget as HTMLElement;
    const inicio = lista.scrollLeft + e.clientX;
    const solta = new AbortController();
    lista.setPointerCapture(e.pointerId);
    lista.classList.add('arrastando');
    lista.addEventListener('pointermove', (m) => (lista.scrollLeft = inicio - m.clientX), { signal: solta.signal });
    lista.addEventListener('lostpointercapture', () => {
      solta.abort();
      lista.classList.remove('arrastando');
    }, { signal: solta.signal });
  }
}
