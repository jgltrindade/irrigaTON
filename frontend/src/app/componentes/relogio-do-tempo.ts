import { Component, computed, input } from '@angular/core';
import { HORA, NOMES_DO_TEMPO, Trecho, comHora, horaCheia, tempoDeAgora } from '../dados/tempo';
import { DesenhoDoTempo } from './desenho-do-tempo';
import { CORES, MOSTRADOR, VAO, ponta } from './do-relogio-a-capsula';

const { cx: CX, cy: CY, dentro: DENTRO, sombra: SOMBRA, fora: FORA } = MOSTRADOR;

/** Um ponto a r do centro, h horas depois do topo. */
function ponto(r: number, h: number): [number, number] {
  const angulo = (h / 12) * 2 * Math.PI - Math.PI / 2;
  return [CX + r * Math.cos(angulo), CY + r * Math.sin(angulo)];
}

/** Uma fatia do anel entre dois raios. As divisórias têm uma ponta no sentido do tempo; em cima, no agora, são retas. */
function arco(r0: number, r1: number, de: number, horas: number) {
  const ate = de + horas;
  const borda = (h: number, vao: number) => (r: number) =>
    ponto(r, h + vao + (h > 0 && h < 12 ? ponta(r) : 0)).map((v) => v.toFixed(2)).join(' ');
  const [a, b] = [borda(de, VAO), borda(ate, -VAO)];
  const meio = (DENTRO + FORA) / 2;
  const passa = r0 < meio && meio < r1;
  const grande = horas - 2 * VAO > 6 ? 1 : 0;
  return `M${a(r1)}A${r1} ${r1} 0 ${grande} 1 ${b(r1)}${passa ? `L${b(meio)}` : ''}L${b(r0)}A${r0} ${r0} 0 ${grande} 0 ${a(r0)}${passa ? `L${a(meio)}` : ''}Z`;
}

/** A água de um trecho de chuva: da beirada de dentro até uma onda a r do centro. Passa dos lados, para o balanço não mostrar o fim. */
function onda(r: number, amplitude: number, fase: number, de: number, horas: number) {
  const pontos: string[] = [];
  for (let h = de - 0.5; h <= de + horas + 0.6; h += 0.06) {
    pontos.push(ponto(r + amplitude * Math.sin((h + fase) * 2 * Math.PI * 1.2), h).map((v) => v.toFixed(1)).join(' '));
  }
  // Por dentro basta voltar em cordas: o recorte da fatia esconde o que passa do anel
  for (let h = de + horas + 0.6; h >= de - 0.5; h -= 0.3) pontos.push(ponto(DENTRO - 8, h).map((v) => v.toFixed(1)).join(' '));
  return `M${pontos.join('L')}Z`;
}

/** As gotas que cobrem um trecho: fileiras a cada 20, cada uma 5 para a esquerda da de cima, o passo da animação. */
function chuvisco(de: number, horas: number) {
  const cantos: [number, number][] = [];
  for (let h = de; h <= de + horas; h += 0.25) cantos.push(ponto(DENTRO, h), ponto(FORA, h));
  const [xs, ys] = [cantos.map((c) => c[0]), cantos.map((c) => c[1])];
  const [x0, y0, x1, y1] = [Math.min(...xs), Math.min(...ys) - 30, Math.max(...xs) + 13, Math.max(...ys)];
  let d = '';
  for (let l = 0; y0 + l * 20 < y1; l++) {
    // Cada fileira recomeça na beirada da esquerda, no mesmo compasso
    for (let x = x0 - ((l * 5) % 13), c = -Math.floor((l * 5) / 13); x < x1; x += 13, c++) d += `M${x.toFixed(1)} ${(y0 + l * 20 + (c % 2 ? 9 : 0)).toFixed(1)}l-1.9 7.5`;
  }
  return d;
}

/** Quantas horas depois do topo da roda fica um momento. O topo é sempre a hora de agora, como a primeira cápsula. */
export const depoisDoTopo = (ms: number, agora: number) => (ms - Math.floor(agora / HORA) * HORA) / HORA;

let proximo = 0;

/** As próximas 12 horas numa roda que começa em cima, no agora, e segue para a direita: cada trecho na cor do tempo e, no meio, o tempo de agora. */
@Component({
  selector: 'app-relogio-do-tempo',
  imports: [DesenhoDoTempo],
  template: `
    <svg viewBox="-10 0 370 318" role="img" [attr.aria-label]="descricao()">
      <circle class="trilho" [attr.cx]="cx" [attr.cy]="cy" r="112" />
      @for (t of fatias(); track t.inicio) {
        <g [class]="'fatia ' + t.tempo" [style.--i]="$index">
          <path [attr.fill]="t.cores[0]" [attr.d]="t.claro" />
          <path [attr.fill]="t.cores[1]" [attr.d]="t.escuro" />
          @if (t.chuva; as c) {
            <clipPath [attr.id]="id + '-' + t.inicio"><path [attr.d]="t.claro" /></clipPath>
            <g [attr.clip-path]="'url(#' + id + '-' + t.inicio + ')'">
              <g class="chegando"><path class="caindo" [attr.d]="c.gotas" /></g>
              <g class="agua">
                <path class="onda ao-contrario" [attr.fill]="t.cores[1]" fill-opacity="0.5" [attr.d]="c.fundo" />
                <path class="onda" [attr.fill]="t.cores[1]" [attr.d]="c.frente" />
              </g>
            </g>
          }
          @for (e of t.estrelas; track $index) { <circle class="estrela" [attr.cx]="e[0]" [attr.cy]="e[1]" [attr.r]="$index % 2 ? 1.3 : 1.9" /> }
          <g class="astro">
            <g [attr.transform]="t.onde">
              @switch (t.tempo) {
                @case ('parcial') {
                  <g app-desenho-do-tempo="sol" transform="translate(6 -6) scale(0.78)" />
                  <g class="brisa"><g app-desenho-do-tempo="nuvem" transform="translate(-2 6) scale(0.85)" /></g>
                }
                @case ('nublado') { <g class="brisa"><g app-desenho-do-tempo="nuvem" /></g> }
                @case ('chuva') { <g class="brisa"><g app-desenho-do-tempo="nublado" /></g> }
                @default { <g [app-desenho-do-tempo]="t.tempo" /> }
              }
            </g>
          </g>
        </g>
      }

      @if (momento(); as m) {
        <clipPath [attr.id]="id"><path d="M91 153A84 84 0 0 1 259 153q-16.8 6-33.6 0t-33.6 0t-33.6 0t-33.6 0t-33.6 0Z" /></clipPath>
        <g [class]="'cena ' + m.tempo" [attr.clip-path]="'url(#' + id + ')'">
          <rect class="ceu-1" x="91" y="74" width="168" height="168" />
          <circle class="ceu-2" cx="175" cy="116" r="74" />
          <circle class="ceu-3" cx="175" cy="116" r="52" />
          @switch (m.tempo) {
            @case ('sol') {
              <g class="nascente"><g app-desenho-do-tempo="sol" transform="translate(175 116) scale(2)" /></g>
              <g class="vento"><g app-desenho-do-tempo="nuvem" transform="translate(224 130) scale(1.25)" /></g>
              <g class="vento ao-contrario"><g app-desenho-do-tempo="nuvem" transform="translate(122 108) scale(0.95)" /></g>
            }
            @case ('parcial') {
              <g class="nascente"><g app-desenho-do-tempo="sol" transform="translate(190 108) scale(1.8)" /></g>
              <g class="vento"><g app-desenho-do-tempo="nuvem" transform="translate(160 128) scale(2)" /></g>
              <g class="vento ao-contrario"><g app-desenho-do-tempo="nuvem" transform="translate(231 124) scale(0.95)" /></g>
            }
            @case ('nublado') {
              <g class="vento ao-contrario"><g app-desenho-do-tempo="nuvem" transform="translate(208 106) scale(1.5)" /></g>
              <g class="vento"><g app-desenho-do-tempo="nublado" transform="translate(156 124) scale(2)" /></g>
            }
            @case ('chuva') {
              <g class="caindo"><path [attr.d]="gotas" /></g>
              <g class="vento"><g app-desenho-do-tempo="nublado" transform="translate(175 113) scale(1.9)" /></g>
            }
            @case ('noite') {
              @for (e of estrelas; track $index) { <circle class="estrela" [attr.cx]="e[0]" [attr.cy]="e[1]" [attr.r]="$index % 2 ? 1.4 : 2" /> }
              <g app-desenho-do-tempo="noite" transform="translate(175 114) scale(2)" />
            }
          }
        </g>
        <text class="nome" [class.comprido]="m.nome.length > 9" [attr.x]="cx" y="185">{{ m.nome }}</text>
        <text class="ate" [attr.x]="cx" y="206">{{ m.ate }}</text>
      }

      <path class="vao-do-ponteiro" d="M175 24v34" />
      <path class="ponteiro" d="M175 20v44" />
      @for (r of rotulos(); track r.texto) {
        <text class="hora" [class.forte]="r.forte" [attr.x]="r.x" [attr.y]="r.y" [attr.text-anchor]="r.ancora">{{ r.texto }}</text>
      }
    </svg>
  `,
  styles: `
    :host { display: block; }
    svg { display: block; height: 100%; aspect-ratio: 370 / 318; margin: 0 auto; }

    .trilho { fill: none; stroke: var(--painel-2); stroke-width: 40; }
    .fatia .caindo { stroke: #e3f0ff; stroke-width: 2; stroke-opacity: 0.75; }
    .astro, .agua, .onda { transform-origin: 175px 158px; }
    /* No anel amarelo, o sol se destaca num halo branco */
    .fatia.sol, .fatia.parcial { --halo-do-sol: #fff; --forca-do-halo: 0.75; }
    /* Na troca de vista, quem desenha o anel é a fita que se desenrola */
    :host(.desenrolando) :is(.trilho, .fatia > path) { visibility: hidden; }
    .estrela { fill: #dfe8ff; }

    /* O céu em degraus, no lugar de um degradê */
    .ceu-1 { fill: #b9daff; }
    .ceu-2 { fill: #cfe6ff; }
    .ceu-3 { fill: #e4f1ff; }
    .nublado .ceu-1 { fill: #b4c2d5; }
    .nublado .ceu-2 { fill: #c6d2e1; }
    .nublado .ceu-3 { fill: #d6dfea; }
    .chuva .ceu-1 { fill: #8fa3c2; }
    .chuva .ceu-2 { fill: #a5b6cf; }
    .chuva .ceu-3 { fill: #bccadd; }
    .noite .ceu-1 { fill: #1b2850; }
    .noite .ceu-2 { fill: #22305a; }
    .noite .ceu-3 { fill: #2d3d6d; }
    .caindo { fill: none; stroke: var(--gota); stroke-width: 3; stroke-linecap: round; }

    text { font-family: inherit; fill: var(--tinta); }
    .nome, .ate { text-anchor: middle; }
    .nome { font-size: 28px; font-weight: 800; letter-spacing: -0.02em; }
    .nome.comprido { font-size: 22px; }
    .ate { font-size: 14px; font-weight: 650; fill: var(--tinta-suave); }
    .hora { font-size: 13px; font-weight: 700; fill: var(--tinta-suave); }
    .hora.forte { font-weight: 800; fill: var(--tinta); }

    .ponteiro, .vao-do-ponteiro { stroke-linecap: round; }
    .ponteiro { stroke: var(--tinta); stroke-width: 4.5; }
    .vao-do-ponteiro { stroke: var(--painel); stroke-width: 10; }

    @media (prefers-reduced-motion: no-preference) {
      .vento { animation: ventar 9s ease-in-out infinite alternate; }
      .vento.ao-contrario { animation-direction: alternate-reverse; animation-duration: 12s; }
      .caindo { animation: cair 900ms linear infinite; }
      .brisa { animation: soprar 5s ease-in-out infinite alternate; }
      .onda { animation: balancar 3.4s ease-in-out infinite alternate; }
      .onda.ao-contrario { animation-direction: alternate-reverse; animation-duration: 4.6s; }
      /* Ao abrir, cada tempo chega ao lugar dele no sentido da roda, um depois do outro, e a água sobe da faixa escura */
      .astro { animation: chegar 620ms var(--curva) calc(var(--espera, 120ms) + var(--i) * 90ms) backwards; }
      .agua { animation: encher 900ms var(--curva) calc(var(--espera, 120ms) + var(--i) * 90ms) backwards; }
      .chegando { animation: surgir 620ms ease-out calc(var(--espera, 120ms) + var(--i) * 90ms) backwards; }
      .nascente { animation: nascer 760ms var(--curva) var(--espera, 120ms) backwards; }
    }
    @keyframes soprar { from { transform: translateX(-2.5px); } to { transform: translateX(2.5px); } }
    @keyframes balancar { from { transform: rotate(-4deg); } to { transform: rotate(4deg); } }
    @keyframes chegar { from { transform: rotate(-22deg); opacity: 0; } }
    @keyframes encher { from { transform: scale(0.88); } }
    @keyframes surgir { from { opacity: 0; } }
    @keyframes nascer { from { transform: translateY(46px); opacity: 0; } }
    @keyframes ventar { from { transform: translateX(-5px); } to { transform: translateX(5px); } }
    /* Uma fileira de gotas por volta: a de baixo entra no lugar da seguinte, sem pulo */
    @keyframes cair { to { transform: translate(-5px, 20px); } }
  `,
})
export class RelogioDoTempo {
  readonly agora = input.required<number>();
  readonly trechos = input.required<readonly Trecho[]>();
  readonly momento = input<ReturnType<typeof tempoDeAgora>>(null);

  protected readonly id = `relogio-${proximo++}`;
  protected readonly cx = CX;
  protected readonly cy = CY;
  protected readonly estrelas = [[112, 112], [130, 92], [146, 128], [208, 88], [222, 120], [238, 104]];
  /** Fileiras a cada 20, cada uma 5 para a esquerda da de cima: o passo da animação. */
  protected readonly gotas = [0, 1, 2, 3].flatMap((l) => [0, 1, 2, 3].map((c) => `M${158 + c * 13 - l * 5} ${96 + l * 20 + (c % 2) * 9}l-2.5 10`)).join('');

  protected readonly fatias = computed(() => this.trechos().map((t) => {
    const de = depoisDoTopo(t.inicio, this.agora());
    const horas = (t.fim - t.inicio) / HORA;
    const [x, y] = ponto(116, de + horas / 2);
    return {
      ...t,
      cores: CORES[t.tempo].anel,
      claro: arco(DENTRO, FORA, de, horas),
      escuro: arco(DENTRO, SOMBRA, de, horas),
      chuva: t.tempo === 'chuva'
        ? { gotas: chuvisco(de, horas), fundo: onda(SOMBRA + 5, 2.6, 0.35, de, horas), frente: onda(SOMBRA + 2.6, 2.4, 0, de, horas) } : null,
      onde: `translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(0.78)`,
      estrelas: t.tempo === 'noite' && horas >= 4
        ? [ponto(122, de + horas / 2 - 1.3), ponto(112, de + horas / 2 - 1), ponto(120, de + horas / 2 + 1.1), ponto(113, de + horas / 2 + 1.4)]
        : [],
    };
  }));

  /** O agora em cima e as horas em que o tempo muda. Onde ele demora a mudar, a hora de cada quarto de volta. */
  protected readonly rotulos = computed(() => {
    const topo = Math.floor(this.agora() / HORA) * HORA;
    const mudancas = this.trechos().map((t) => depoisDoTopo(t.inicio, topo)).filter((h) => h >= 1 && h <= 11);
    const quartos = [3, 6, 9].filter((q) => mudancas.every((h) => Math.abs(h - q) > 1.2));
    const horas = [...mudancas, ...quartos].map((h) => {
      const [x, y] = ponto(146, h);
      const lado = x - CX;
      return {
        texto: horaCheia(topo + h * HORA), forte: !quartos.includes(h),
        ...(lado > 30 ? { x: x - 7, y: y + 5, ancora: 'start' } : lado < -30 ? { x: x + 7, y: y + 5, ancora: 'end' } : { x, y: y + 8, ancora: 'middle' }),
      };
    });
    return [{ texto: 'agora', forte: true, x: CX, y: 14, ancora: 'middle' }, ...horas];
  });

  protected readonly descricao = computed(() =>
    'Próximas 12 horas: ' + this.trechos().map((t) => `${NOMES_DO_TEMPO[t.tempo].toLowerCase()} ${comHora('até as', t.fim)}`).join(', '));
}
