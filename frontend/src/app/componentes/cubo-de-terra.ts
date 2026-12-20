import { Component, DestroyRef, computed, inject, input, signal } from '@angular/core';

// O cubo isométrico, em unidades do viewBox: o topo é um losango e as duas faces descem PROFUNDIDADE.
const CX = 220;
const TOPO = 66;
const MEIA_LARGURA = 128;
const MEIA_ALTURA = 64;
const PROFUNDIDADE = 140;

type Ponto = readonly [number, number];
const ESQ: Ponto = [CX - MEIA_LARGURA, TOPO + MEIA_ALTURA];
const FUNDO_DO_TOPO: Ponto = [CX, TOPO];
const DIR: Ponto = [CX + MEIA_LARGURA, TOPO + MEIA_ALTURA];
const FRENTE: Ponto = [CX, TOPO + 2 * MEIA_ALTURA];
const ESQ_BAIXO: Ponto = [ESQ[0], ESQ[1] + PROFUNDIDADE];
const FRENTE_BAIXO: Ponto = [FRENTE[0], FRENTE[1] + PROFUNDIDADE];
const DIR_BAIXO: Ponto = [DIR[0], DIR[1] + PROFUNDIDADE];

const pts = (...p: Ponto[]) => p.map((q) => q.join(',')).join(' ');
/** Um ponto do topo, de a (fundo → direita) e b (fundo → esquerda), de 0 a 1. */
const noTopo = (a: number, b: number): Ponto => [CX + MEIA_LARGURA * (a - b), TOPO + MEIA_ALTURA * (a + b)];
/** A mesma linha nas duas faces, d unidades acima da base. */
const contorno = (d: number) => pts([ESQ_BAIXO[0], ESQ_BAIXO[1] - d], [FRENTE_BAIXO[0], FRENTE_BAIXO[1] - d], [DIR_BAIXO[0], DIR_BAIXO[1] - d]);

/**
 * Uma linha em onda pelas duas faces, de `de` até `ate` passando pela quina `meio`. A onda depende
 * só do x da tela, para as duas faces se encontrarem na quina sem degrau.
 */
function onda(fase: number, amplitude: number, de: Ponto, meio: Ponto, ate: Ponto): string[] {
  const comprimento = 46;
  const saida: string[] = [];
  const face = (a: Ponto, b: Ponto, inclui0: boolean) => {
    for (let i = inclui0 ? 0 : 1; i <= 24; i++) {
      const t = i / 24;
      const x = a[0] + (b[0] - a[0]) * t;
      const y = a[1] + (b[1] - a[1]) * t + amplitude * Math.sin(2 * Math.PI * (x / comprimento - fase));
      saida.push(`${x.toFixed(1)} ${y.toFixed(1)}`);
    }
  };
  face(de, meio, true);
  face(meio, ate, false);
  return saida;
}

/**
 * A terra molhada: da onda da base para baixo, uma profundidade inteira além da base; as faces recortam
 * o que sobra. O desenho sobe com o nível (até PROFUNDIDADE), então o fundo dele precisa continuar abaixo
 * da base mesmo com o solo cheio: senão aparece a terra seca entre ele e a base.
 */
const FUNDO_DA_MOLHADA = FRENTE_BAIXO[1] + PROFUNDIDADE + 20;
const linhaDaAgua = (o: string[]) => 'M' + o.join(' L');
const terraMolhada = (o: string[]) => `M${o.join(' L')} L${DIR_BAIXO[0]} ${FUNDO_DA_MOLHADA} L${ESQ_BAIXO[0]} ${FUNDO_DA_MOLHADA}Z`;

/**
 * A água que desce da grama enquanto rega: da onda rente ao topo das faces para cima. O desenho desce
 * com translateY, e as faces recortam o que fica acima delas.
 */
const ACIMA_DO_CUBO = TOPO - PROFUNDIDADE - 40;
const encharcando = (o: string[]) => `M${o.join(' L')} L${DIR[0]} ${ACIMA_DO_CUBO} L${ESQ[0]} ${ACIMA_DO_CUBO}Z`;

const FASES = [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1];
const AMPLITUDE_DA_REGA = 3;
const AMPLITUDE_DA_FRENTE = 2.2;
/** Três faixas, uma por cima da outra, borradas: a frente da água desce sem uma borda dura. */
const FRENTES = [
  { fator: 1, opacidade: 0.55 },
  { fator: 0.8, opacidade: 0.35 },
  { fator: 0.55, opacidade: 0.25 },
];

/** O bocal do irrigador que desce: logo acima da ponta de trás da grama. */
const BOCAL: Ponto = [CX, TOPO - 7];
/** Os jatos do irrigador caem espalhados pela grama, cada um num ponto do topo. */
const JATOS = ([[0.5, 0.5], [0.25, 0.75], [0.75, 0.25], [0.15, 0.45], [0.45, 0.15], [0.45, 0.85], [0.85, 0.45], [0.65, 0.7]] as const)
  .map(([a, b], j) => {
    const [x, y] = noTopo(a, b);
    // Sai do bocal um pouco para cima e cai na grama: uma curva só, com o ponto de controle acima do bocal
    const controle: Ponto = [BOCAL[0] + (x - BOCAL[0]) * 0.55, BOCAL[1] - 10];
    return { x, y, caminho: `M${BOCAL[0]} ${BOCAL[1]} Q${controle[0]} ${controle[1]} ${x} ${y}`, atraso: (j * 0.137) % 0.9 };
  });
const DURACAO_DO_PINGO = 0.9;

/** Uma curva suave para 0 → 1. */
const suave = (x: number) => x * x * (3 - 2 * x);

let proximo = 0;

/**
 * Um bloco de terra em 3D, com grama em cima. A terra molhada sobe pelas faces até a umidade; enquanto
 * rega, a linha da água corre como onda, a água desce da grama escurecendo a terra até encontrar o nível,
 * e um irrigador desce do alto e espalha jatos pela grama.
 *
 * O irrigador fica atrás de tudo (z-index -2): o bloco em volta do cubo, que enche de água com z-index -1,
 * o cobre quando a água sobe. Por isso nada entre o cubo e esse bloco pode criar um contexto de
 * empilhamento (opacity, transform, filter, isolation).
 *
 * Detalhado (na página do irrigador): com a linha de gotejamento, as linhas de 30% e 15% e os sensores.
 */
@Component({
  selector: 'app-cubo-de-terra',
  template: `
    <svg class="irrigador" [class.descido]="regando()" viewBox="86 52 268 282" aria-hidden="true">
      <line class="cano" [attr.x1]="bocal[0]" y1="-600" [attr.x2]="bocal[0]" [attr.y2]="bocal[1] - 14" />
      <rect class="corpo" [attr.x]="bocal[0] - 9" [attr.y]="bocal[1] - 17" width="18" height="12" rx="4" />
      <rect class="brilho" [attr.x]="bocal[0] - 6" [attr.y]="bocal[1] - 15" width="5" height="3" rx="1.5" />
      <path class="bocal" [attr.d]="'M' + (bocal[0] - 5) + ' ' + (bocal[1] - 5) + ' h10 l-2 5 h-6Z'" />
    </svg>

    <svg class="cubo" viewBox="86 52 268 282" [attr.role]="rotulo() ? 'img' : null"
         [attr.aria-label]="rotulo() || null" [attr.aria-hidden]="rotulo() ? null : 'true'">
      <defs>
        <pattern [attr.id]="id + '-pedras'" width="22" height="18" patternUnits="userSpaceOnUse">
          <circle cx="4" cy="5" r="1.6" class="pedra" />
          <circle cx="15" cy="12" r="1.1" class="pedra" />
          <circle cx="10" cy="15" r="0.9" class="pedra-clara" />
          <ellipse cx="18" cy="3" rx="2.2" ry="1.3" class="pedra" />
        </pattern>
        <clipPath [attr.id]="id + '-esq'"><polygon [attr.points]="faceEsquerda" /></clipPath>
        <clipPath [attr.id]="id + '-dir'"><polygon [attr.points]="faceDireita" /></clipPath>
        <clipPath [attr.id]="id + '-faces'">
          <polygon [attr.points]="faceEsquerda" />
          <polygon [attr.points]="faceDireita" />
        </clipPath>
        <filter [attr.id]="id + '-borrar'" filterUnits="userSpaceOnUse" x="86" y="52" width="268" height="282">
          <feGaussianBlur stdDeviation="3.2" />
        </filter>
      </defs>

      <polygon class="seca" [attr.points]="faceEsquerda" />
      <polygon class="seca-clara" [attr.points]="faceDireita" />

      @if (umidade() !== null) {
        @for (face of faces; track face.lado) {
          <g [attr.clip-path]="'url(#' + id + '-' + face.lado + ')'">
            <g class="nivel" [style.transform]="'translateY(' + -altura() + 'px)'">
              <path [class]="face.classe" [attr.d]="molhada()[0]">
                @if (animada()) {
                  <animate attributeName="d" dur="1.8s" repeatCount="indefinite" [attr.values]="molhada().join(';')" />
                }
              </path>
            </g>
          </g>
        }
      }

      <!-- A água descendo da grama: escurece a terra de cima até encontrar o nível -->
      <g [attr.clip-path]="'url(#' + id + '-faces)'">
        <g class="encharcando" [class.ligado]="regando()" [attr.filter]="'url(#' + id + '-borrar)'">
          @for (f of frentes; track f.fator) {
            <path class="frente-da-agua" [attr.opacity]="f.opacidade" [attr.d]="frente()[0]"
                  [style.transform]="'translateY(' + desce() * f.fator + 'px)'">
              @if (animada()) {
                <animate attributeName="d" dur="2.6s" repeatCount="indefinite" [attr.values]="frente().join(';')" />
              }
            </path>
          }
        </g>
      </g>

      <polygon [attr.points]="faceEsquerda" [attr.fill]="'url(#' + id + '-pedras)'" />
      <polygon [attr.points]="faceDireita" [attr.fill]="'url(#' + id + '-pedras)'" />
      @for (c of camadas; track c) {
        <polyline class="camada" [attr.points]="c" />
      }

      @if (detalhado()) {
        @for (marca of marcas(); track marca.nome) {
          <polyline class="marca" [class.na-molhada]="marca.molhada" [attr.points]="marca.pontos" />
        }
      }

      @if (umidade() !== null) {
        <g class="nivel" [style.transform]="'translateY(' + -altura() + 'px)'">
          <path class="linha-da-agua" [attr.d]="linha()[0]">
            @if (animada()) {
              <animate attributeName="d" dur="1.8s" repeatCount="indefinite" [attr.values]="linha().join(';')" />
            }
          </path>
        </g>
      }

      <!-- o topo: grama, capim e, no detalhado, a linha de gotejamento e os sensores -->
      <polygon class="grama" [class.regada]="regando()" [attr.points]="topo" />
      <polyline class="quina" [attr.points]="quina" />
      @for (t of tufos; track t) {
        <path class="capim" [attr.d]="t" />
      }

      @if (detalhado()) {
        <line class="mangueira" [attr.x1]="mangueira[0][0]" [attr.y1]="mangueira[0][1]" [attr.x2]="mangueira[1][0]" [attr.y2]="mangueira[1][1]" />
        @for (g of gotejadores; track g[0]) {
          <rect class="gotejador" [attr.x]="g[0] - 5" [attr.y]="g[1] - 4" width="10" height="8" rx="2" />
          @if (regando()) {
            <ellipse class="molhado-em-volta" [attr.cx]="g[0]" [attr.cy]="g[1] + 6" rx="18" ry="8" />
            @for (k of [0, 1]; track k) {
              <path class="gota" [style.animation-delay.ms]="k * 450" [attr.d]="'M' + g[0] + ' ' + (g[1] - 22) + ' q-3 5 0 7 q3 -2 0 -7Z'" />
            }
          }
        }

        @for (s of posicoes(); track s.numero) {
          <line class="haste-do-sensor" [attr.x1]="s.x" [attr.y1]="s.y - 24" [attr.x2]="s.x" [attr.y2]="s.y - 33" />
          <rect class="sensor" [attr.x]="s.x - 10" [attr.y]="s.y - 24" width="20" height="24" rx="6" />
          <circle class="luz" [attr.cx]="s.x" [attr.cy]="s.y - 15" r="2.8" />
          <circle class="numero" [attr.cx]="s.x" [attr.cy]="s.y - 44" r="11" />
          <text class="numero-texto" [attr.x]="s.x" [attr.y]="s.y - 39.8" text-anchor="middle">{{ s.numero }}</text>
        }
      }

      <!-- Os jatos do irrigador que desceu: por cima da grama. Somem quando a água chega perto dele. -->
      @if (animada()) {
        <g class="jato" [style.opacity]="forcaDoJato()">
          <g class="jato-ligando">
            @for (j of jatos; track $index) {
              @for (k of [0, 1, 2]; track k) {
                <circle class="pingo" r="2.6" cx="0" cy="0">
                  <animateMotion [attr.dur]="duracao + 's'" repeatCount="indefinite" [attr.path]="j.caminho"
                                 [attr.begin]="-(j.atraso + (k * duracao) / 3) + 's'" />
                  <animate attributeName="opacity" values="0;0.95;0.95;0" keyTimes="0;0.12;0.85;1" [attr.dur]="duracao + 's'"
                           repeatCount="indefinite" [attr.begin]="-(j.atraso + (k * duracao) / 3) + 's'" />
                </circle>
              }
              <ellipse class="respingo" [attr.cx]="j.x" [attr.cy]="j.y" rx="1" ry="0.5">
                <animate attributeName="rx" values="1;9" [attr.dur]="duracao / 1.5 + 's'" repeatCount="indefinite" [attr.begin]="-j.atraso + 's'" />
                <animate attributeName="ry" values="0.5;4.5" [attr.dur]="duracao / 1.5 + 's'" repeatCount="indefinite" [attr.begin]="-j.atraso + 's'" />
                <animate attributeName="opacity" values="0.7;0" [attr.dur]="duracao / 1.5 + 's'" repeatCount="indefinite" [attr.begin]="-j.atraso + 's'" />
              </ellipse>
            }
          </g>
        </g>
      }
    </svg>
  `,
  styles: `
    :host {
      display: block;
      position: relative;
    }

    .cubo {
      display: block;
      width: 100%;
      height: auto;
    }

    .seca { fill: var(--terra-seca); }
    .seca-clara { fill: var(--terra-seca-clara); }
    .molhada { fill: var(--terra-molhada); }
    .molhada-clara { fill: var(--terra-molhada-clara); }

    /* O nível sobe e desce devagar quando a leitura muda */
    .nivel {
      transition: transform 1.2s cubic-bezier(0.3, 0.7, 0.2, 1);
    }

    /* A água descendo da grama: aparece com a rega, desce de segundo em segundo com ela, e quando a rega
       acaba some devagar no lugar; só depois de sumir volta para cima */
    .encharcando {
      opacity: 0;
      transition: opacity 1.6s cubic-bezier(0.4, 0, 0.6, 1) 0.3s;
    }
    .encharcando.ligado {
      opacity: 1;
      transition: opacity 400ms var(--curva);
    }
    .frente-da-agua {
      fill: var(--terra-encharcando);
      transition: transform 0s 2s;
    }
    .ligado .frente-da-agua {
      transition: transform 1s linear;
    }

    .pedra { fill: rgb(0 0 0 / 0.11); }
    .pedra-clara { fill: rgb(255 255 255 / 0.18); }

    .camada {
      fill: none;
      stroke: rgb(0 0 0 / 0.1);
      stroke-width: 1.5;
    }

    /* 30% e 15%: tracejadas em volta do cubo, claras na terra molhada e escuras na seca */
    .marca {
      fill: none;
      stroke: var(--marca-na-seca);
      stroke-width: 1.6;
      stroke-dasharray: 5 4;
    }
    .marca.na-molhada {
      stroke: var(--marca-na-molhada);
    }

    .linha-da-agua {
      fill: none;
      stroke: var(--gota);
      stroke-width: 3;
      stroke-linejoin: round;
      stroke-linecap: round;
    }

    .grama { fill: var(--grama); transition: fill 400ms var(--curva); }
    .grama.regada { fill: var(--grama-regada); }

    .quina {
      fill: none;
      stroke: rgb(0 0 0 / 0.12);
      stroke-width: 2;
    }

    .capim {
      fill: none;
      stroke: var(--capim);
      stroke-width: 2.2;
      stroke-linecap: round;
    }

    .mangueira {
      stroke: var(--mangueira);
      stroke-width: 4.5;
      stroke-linecap: round;
    }

    .gotejador { fill: var(--gotejador); }

    .molhado-em-volta {
      fill: var(--gota);
      opacity: 0.35;
    }

    .gota {
      fill: var(--gota);
      animation: cair 0.9s ease-in infinite;
    }

    @keyframes cair {
      from {
        transform: translateY(0);
        opacity: 1;
      }
      to {
        transform: translateY(24px);
        opacity: 0;
      }
    }

    .haste-do-sensor {
      stroke: var(--tinta-suave);
      stroke-width: 1.5;
    }

    .sensor { fill: var(--sensor); }
    .luz { fill: var(--sensor-luz); }
    .numero { fill: var(--tinta); }

    .numero-texto {
      fill: var(--painel);
      font-size: 12px;
      font-weight: 800;
    }

    /* O irrigador: escondido acima do bloco; desce com uma molinha quando a rega liga e sobe rápido
       quando ela acaba, antes de a água escoar */
    .irrigador {
      position: absolute;
      inset: 0;
      z-index: -2;
      width: 100%;
      height: 100%;
      overflow: visible;
      pointer-events: none;
      opacity: 0;
      transform: translateY(-6rem);
      transition: transform 400ms cubic-bezier(0.5, 0, 0.75, 0), opacity 250ms linear 150ms;
    }
    .irrigador.descido {
      opacity: 1;
      transform: none;
      transition: transform 900ms cubic-bezier(0.34, 1.45, 0.64, 1), opacity 150ms linear;
    }
    .cano {
      stroke: var(--mangueira);
      stroke-width: 3;
      stroke-linecap: round;
    }
    .corpo { fill: var(--gotejador); }
    .bocal { fill: var(--mangueira); }
    .brilho { fill: rgb(255 255 255 / 0.25); }

    /* Os jatos ligam quando o irrigador termina de descer. Com visibility, e não opacity: uma animação
       de opacidade que fica valendo põe o grupo numa camada própria, e o navegador para de redesenhar
       os pingos que andam (animateMotion) dentro dela */
    .jato { transition: opacity 1s linear; }
    .jato-ligando { animation: ligar 650ms step-end both; }
    @keyframes ligar {
      from { visibility: hidden; }
      to { visibility: visible; }
    }
    .pingo { fill: var(--gota); }
    .respingo {
      fill: none;
      stroke: var(--gota);
      stroke-width: 1.2;
    }

    @media (prefers-reduced-motion: reduce) {
      .gota { animation: none; }
      .nivel, .frente-da-agua, .irrigador, .irrigador.descido { transition: none; }
    }
  `,
})
export class CuboDeTerra {
  readonly umidade = input<number | null>(null);
  readonly regando = input(false);
  /** Quanto da rega já passou, de 0 a 1; nulo quando não se sabe a duração. */
  readonly progresso = input<number | null>(null);
  /** Com a linha de gotejamento, as linhas da regra e os sensores. */
  readonly detalhado = input(false);
  readonly minima = input(30);
  readonly critica = input(15);
  /** Quantos sensores desenhar no topo (só no detalhado). */
  readonly sensores = input(0);
  /** A descrição para leitores de tela; vazio deixa o desenho como enfeite. */
  readonly rotulo = input('');

  protected readonly id = `cubo-${proximo++}`;

  // O que não muda: as faces, o topo, as camadas, a mangueira, os tufos, o irrigador
  protected readonly faceEsquerda = pts(ESQ, FRENTE, FRENTE_BAIXO, ESQ_BAIXO);
  protected readonly faceDireita = pts(FRENTE, DIR, DIR_BAIXO, FRENTE_BAIXO);
  protected readonly topo = pts(ESQ, FUNDO_DO_TOPO, DIR, FRENTE);
  protected readonly quina = pts(ESQ, FRENTE, DIR);
  protected readonly camadas = [0.38, 0.72].map((f) => contorno(f * PROFUNDIDADE));
  protected readonly faces = [
    { lado: 'esq', classe: 'molhada' },
    { lado: 'dir', classe: 'molhada-clara' },
  ];
  protected readonly frentes = FRENTES;
  protected readonly mangueira: [Ponto, Ponto] = [[CX - 92, TOPO + MEIA_ALTURA + 18], [CX + 36, TOPO + MEIA_ALTURA - 46]];
  protected readonly gotejadores = [0.2, 0.55, 0.9].map((f): Ponto => [
    this.mangueira[0][0] + (this.mangueira[1][0] - this.mangueira[0][0]) * f,
    this.mangueira[0][1] + (this.mangueira[1][1] - this.mangueira[0][1]) * f,
  ]);
  protected readonly tufos = ([[CX - 70, TOPO + 70], [CX + 20, TOPO + 96], [CX + 76, TOPO + 66], [CX - 20, TOPO + 40]] as const)
    .map(([x, y]) => `M${x} ${y} q-2 -8 -6 -11 M${x} ${y} q1 -9 2 -13 M${x} ${y} q3 -7 7 -9`);
  protected readonly bocal = BOCAL;
  protected readonly jatos = JATOS;
  protected readonly duracao = DURACAO_DO_PINGO;

  /** Quem pediu menos movimento vê a água parada e o irrigador sem jatos. */
  private readonly reduzir = signal(false);

  constructor() {
    const consulta = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!consulta) return;
    this.reduzir.set(consulta.matches);
    const mudou = (e: MediaQueryListEvent) => this.reduzir.set(e.matches);
    consulta.addEventListener('change', mudou);
    inject(DestroyRef).onDestroy(() => consulta.removeEventListener('change', mudou));
  }

  protected readonly animada = computed(() => this.regando() && !this.reduzir());

  /** As ondas da base, quadro a quadro: com a rega, ela corre; sem a rega, a linha fica reta. */
  private readonly ondas = computed(() => {
    const amplitude = this.regando() ? AMPLITUDE_DA_REGA : 0;
    return (this.animada() ? FASES : [0]).map((f) => onda(f, amplitude, ESQ_BAIXO, FRENTE_BAIXO, DIR_BAIXO));
  });
  protected readonly linha = computed(() => this.ondas().map(linhaDaAgua));
  protected readonly molhada = computed(() => this.ondas().map(terraMolhada));

  /** A borda de baixo da água que desce da grama, rente ao topo das faces. */
  protected readonly frente = computed(() =>
    (this.animada() ? FASES : [0]).map((f) => encharcando(onda(f * 0.6, AMPLITUDE_DA_FRENTE, ESQ, FRENTE, DIR))));

  protected readonly altura = computed(() => (Math.min(100, Math.max(0, this.umidade() ?? 0)) / 100) * PROFUNDIDADE);

  /**
   * Até onde a água desceu da grama: chega ao nível com três quartos da rega. Sem saber a duração,
   * ela já desce até o nível.
   */
  protected readonly desce = computed(() => {
    if (!this.regando()) return 0;
    const p = this.progresso();
    const quanto = p === null ? 1 : suave(Math.min(1, p / 0.75));
    return quanto * (PROFUNDIDADE - this.altura());
  });

  /** Os jatos param pouco antes de a água que enche o bloco chegar ao irrigador. */
  protected readonly forcaDoJato = computed(() => {
    const p = this.progresso();
    return p === null ? 1 : Math.max(0, Math.min(1, (0.9 - p) / 0.1));
  });

  protected readonly marcas = computed(() => {
    const u = this.umidade() ?? 0;
    return [
      { nome: 'minima', pct: this.minima() },
      { nome: 'critica', pct: this.critica() },
    ].map((m) => ({ ...m, pontos: contorno((m.pct / 100) * PROFUNDIDADE), molhada: m.pct < u }));
  });

  /** Os sensores numa linha do topo, longe da mangueira, com o número de cada um. */
  protected readonly posicoes = computed(() => {
    const n = this.sensores();
    return Array.from({ length: n }, (_, i) => {
      const b = n === 1 ? 0.5 : 0.85 - (0.7 * i) / (n - 1);
      const [x, y] = noTopo(0.76, b);
      return { numero: i + 1, x, y };
    });
  });
}
