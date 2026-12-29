import {
  Component, DestroyRef, ElementRef, afterNextRender, computed, effect, inject, input, signal, viewChild, viewChildren,
} from '@angular/core';
import { LIMITES_PADRAO } from '../dados/limites';
import { Grandeza } from '../dados/modelos';
import { AguaDoCubo, CAMADAS_DA_FRENTE, CaixaDaAgua } from './agua-do-cubo';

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

/** O palco do cartão da Fazenda (13.5rem de altura, com o cubo a 3rem do alto e 12rem de largura), em unidades do viewBox. */
const CAIXA_DO_CARTAO: CaixaDaAgua = { altura: 301.5, abaixo: 16.5 };

let proximo = 0;

/**
 * Um bloco de terra em 3D, com grama em cima. A terra molhada sobe pelas faces até a umidade; enquanto
 * rega, a linha da água ondula, a água desce da grama escurecendo a terra até entrar na linha, e um
 * irrigador desce do alto e espalha jatos pela grama. A água que enche o bloco em volta também sobe dentro
 * da terra, na mesma altura, mas só até a linha da umidade. O movimento da água fica em AguaDoCubo.
 *
 * O irrigador fica atrás de tudo (z-index -2): o bloco em volta do cubo, que enche de água com z-index -1,
 * o cobre quando a água sobe. Por isso nada entre o cubo e esse bloco pode criar um contexto de
 * empilhamento (opacity, transform, filter, isolation).
 *
 * Detalhado: com a linha de gotejamento e os sensores do solo e, na página dele, as linhas dos limites e o
 * número de cada sensor.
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
        <clipPath [attr.id]="id + '-faces'">
          <polygon [attr.points]="faceEsquerda" />
          <polygon [attr.points]="faceDireita" />
        </clipPath>
      </defs>

      <polygon class="seca" [attr.points]="faceEsquerda" />
      <polygon class="seca-clara" [attr.points]="faceDireita" />

      <!-- A água: a frente que desce da grama (camadas, da mais fraca para a mais forte) e a terra molhada até o
           nível, com a mesma cor em cada face. Os caminhos são escritos quadro a quadro. -->
      <g [attr.clip-path]="'url(#' + id + '-faces)'">
        @for (c of camadasDaFrente; track $index) {
          <path #encharcada class="molhada" [attr.fill-opacity]="c.opacidade" />
          <path #encharcada class="molhada-clara" [attr.fill-opacity]="c.opacidade" />
        }
        <path #molhada class="molhada" />
        <path #molhada class="molhada-clara" />
        <path #subindo class="subindo-atras" />
        <path #subindo class="subindo" />
      </g>

      <polygon [attr.points]="faceEsquerda" [attr.fill]="'url(#' + id + '-pedras)'" />
      <polygon [attr.points]="faceDireita" [attr.fill]="'url(#' + id + '-pedras)'" />
      @for (c of camadas; track c) {
        <polyline class="camada" [attr.points]="c" />
      }

      @if (detalhado() && comLimites()) {
        @for (marca of marcas(); track marca.nome) {
          <polyline class="marca" [class.na-molhada]="marca.molhada" [attr.points]="marca.pontos" />
        }
      }

      <!-- Recortada nas faces, para as pontas redondas da linha não passarem do cubo -->
      <g [attr.clip-path]="'url(#' + id + '-faces)'">
        <path #linha class="linha-da-agua" />
      </g>

      <!-- o topo: grama, capim e, no detalhado, a linha de gotejamento e os sensores -->
      <polygon class="grama" [class.regada]="regando()" [attr.points]="topo" />
      <polyline class="quina" [attr.points]="quina" />
      @for (t of tufos; track t) {
        <path class="capim" [attr.d]="t" />
      }

      @if (detalhado()) {
        @if (comIrrigador()) {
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
        }

        @for (s of posicoes(); track s.numero) {
          <g [class.sem-sinal]="s.semSinal" [attr.transform]="s.escala">
          @if (comNumeros()) { <line class="haste-do-sensor" [attr.x1]="s.x" [attr.y1]="s.y - 24" [attr.x2]="s.x" [attr.y2]="s.y - 33" /> }
          @if (s.mede === 'Ph') {
            <!-- A sonda de pH: um bastão com a ponta de vidro para dentro da terra -->
            <circle class="vidro" [attr.cx]="s.x" [attr.cy]="s.y - 2" r="5" />
            <rect class="sonda" [attr.x]="s.x - 6" [attr.y]="s.y - 27" width="12" height="23" rx="4" />
          } @else {
            <rect class="sensor" [attr.x]="s.x - 10" [attr.y]="s.y - 24" width="20" height="24" rx="6" />
            <circle class="luz" [attr.cx]="s.x" [attr.cy]="s.y - 15" r="2.8" />
          }
          @if (comNumeros()) {
            <circle class="numero" [class.de-ph]="s.mede === 'Ph'" [attr.cx]="s.x" [attr.cy]="s.y - 44" r="11" />
            <text class="numero-texto" [attr.x]="s.x" [attr.y]="s.y - 39.8" text-anchor="middle">{{ s.numero }}</text>
          }
          </g>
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

    .subindo { fill: var(--gota); fill-opacity: 0.5; }
    .subindo-atras { fill: var(--gota); fill-opacity: 0.2; }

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
    .sem-sinal { opacity: 0.45; }
    .sem-sinal .luz { fill: var(--critico); }
    .sonda { fill: var(--ph); }
    .vidro { fill: var(--ph-clara); stroke: var(--ph); stroke-width: 1.5; }
    .numero { fill: var(--tinta); }
    .numero.de-ph { fill: var(--ph); }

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
      .irrigador, .irrigador.descido { transition: none; }
    }
  `,
})
export class CuboDeTerra {
  readonly umidade = input<number | null>(null);
  readonly regando = input(false);
  /** Quanto da rega já passou, de 0 a 1; nulo quando não se sabe a duração. */
  readonly progresso = input<number | null>(null);
  /** O bloco que enche de água atrás do cubo, para a água na terra ficar na mesma altura. */
  readonly caixa = input(CAIXA_DO_CARTAO);
  /** Com a linha de gotejamento, as linhas da regra e os sensores. */
  readonly detalhado = input(false);
  readonly limites = input(LIMITES_PADRAO.umidade);
  /** As linhas da mínima, da crítica e da máxima, se houver (só no detalhado): sem sensor de umidade, elas não dizem nada. */
  readonly comLimites = input(true);
  /** A linha de gotejamento no topo (só no detalhado): um solo sem irrigador não tem. */
  readonly comIrrigador = input(true);
  /** Os sensores a desenhar no topo, pelo que cada um mede (só no detalhado). */
  readonly sensores = input<readonly Grandeza[]>([]);
  /** O número em cima de cada sensor, para achar o dele na lista (só no detalhado). */
  readonly comNumeros = input(true);
  /** Quais dos sensores estão offline ou sem leitura recente, na mesma ordem. */
  readonly semSinal = input<readonly boolean[]>([]);
  /** A descrição para leitores de tela; vazio deixa o desenho como enfeite. */
  readonly rotulo = input('');

  protected readonly id = `cubo-${proximo++}`;

  // O que não muda: as faces, o topo, as camadas, a mangueira, os tufos, o irrigador
  protected readonly faceEsquerda = pts(ESQ, FRENTE, FRENTE_BAIXO, ESQ_BAIXO);
  protected readonly faceDireita = pts(FRENTE, DIR, DIR_BAIXO, FRENTE_BAIXO);
  protected readonly topo = pts(ESQ, FUNDO_DO_TOPO, DIR, FRENTE);
  protected readonly quina = pts(ESQ, FRENTE, DIR);
  protected readonly camadas = [0.38, 0.72].map((f) => contorno(f * PROFUNDIDADE));
  protected readonly camadasDaFrente = CAMADAS_DA_FRENTE;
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

  private readonly host: HTMLElement = inject(ElementRef).nativeElement;
  private readonly caminhoDaLinha = viewChild<ElementRef<SVGPathElement>>('linha');
  private readonly caminhosDaMolhada = viewChildren<ElementRef<SVGPathElement>>('molhada');
  private readonly caminhosDaEncharcada = viewChildren<ElementRef<SVGPathElement>>('encharcada');
  private readonly caminhosSubindo = viewChildren<ElementRef<SVGPathElement>>('subindo');
  private readonly agua = new AguaDoCubo(
    { cx: CX, topo: TOPO, meiaLargura: MEIA_LARGURA, meiaAltura: MEIA_ALTURA, profundidade: PROFUNDIDADE },
    Math.random() * 600,
  );
  private visivel = true;
  private pronto = false;
  private anterior = 0;
  private pedido = 0;

  constructor() {
    const consulta = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
    this.reduzir.set(consulta?.matches ?? false);
    const mudou = (e: MediaQueryListEvent) => this.reduzir.set(e.matches);
    consulta?.addEventListener('change', mudou);

    const observador = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(([e]) => {
      this.visivel = e.isIntersecting;
      this.seguir();
    }, { rootMargin: '120px 0px' });

    effect(() => {
      this.agua.caixa = this.caixa();
      this.agua.atualizar({ umidade: this.umidade(), regando: this.regando(), progresso: this.progresso() });
      if (this.reduzir()) this.agua.assentar();
      this.desenhar();
      this.seguir();
    });
    afterNextRender(() => {
      this.pronto = true;
      observador?.observe(this.host);
      this.desenhar();
      this.seguir();
    });

    inject(DestroyRef).onDestroy(() => {
      cancelAnimationFrame(this.pedido);
      observador?.disconnect();
      consulta?.removeEventListener('change', mudou);
    });
  }

  /** Pede o próximo quadro; para sozinho quando a água assenta ou o cubo sai da tela. */
  private seguir() {
    if (this.pedido || !this.pronto || !this.visivel || this.reduzir()) return;
    this.pedido = requestAnimationFrame((agora) => {
      this.pedido = 0;
      const mexendo = this.agua.avancar(this.anterior ? Math.max(0, agora - this.anterior) / 1000 : 0);
      this.desenhar();
      this.anterior = mexendo ? agora : 0;
      if (mexendo) this.seguir();
    });
  }

  private desenhar() {
    const linha = this.caminhoDaLinha();
    if (!linha) return;
    const quadro = this.agua.desenhar();
    linha.nativeElement.setAttribute('d', quadro.linha);
    this.caminhosDaMolhada().forEach((p, i) => p.nativeElement.setAttribute('d', quadro.molhada[i]));
    this.caminhosSubindo().forEach((p, i) => p.nativeElement.setAttribute('d', quadro.subindo[i]));
    const encharcada = quadro.encharcada.flat();
    this.caminhosDaEncharcada().forEach((p, i) => p.nativeElement.setAttribute('d', encharcada[i]));
  }

  protected readonly animada = computed(() => this.regando() && !this.reduzir());

  /** Os jatos param pouco antes de a água que enche o bloco chegar ao irrigador. */
  protected readonly forcaDoJato = computed(() => {
    const p = this.progresso();
    return p === null ? 1 : Math.max(0, Math.min(1, (0.9 - p) / 0.1));
  });

  protected readonly marcas = computed(() => {
    const u = this.umidade() ?? 0;
    const { minima, critica, maxima } = this.limites();
    return [
      { nome: 'minima', pct: minima },
      { nome: 'critica', pct: critica },
      ...(maxima === null ? [] : [{ nome: 'maxima', pct: maxima }]),
    ].map((m) => ({ ...m, pontos: contorno((m.pct / 100) * PROFUNDIDADE), molhada: m.pct < u }));
  });

  /** Os sensores numa linha do topo, longe da mangueira, com o número de cada um. */
  protected readonly posicoes = computed(() => {
    const sensores = this.sensores();
    const n = sensores.length;
    return sensores.map((mede, i) => {
      const b = n === 1 ? 0.5 : 0.85 - (0.7 * i) / (n - 1);
      const [x, y] = noTopo(0.76, b);
      // Sem número, o aparelho fica um pouco maior, para se ver num cubo pequeno
      const k = this.comNumeros() ? 1 : n > 3 ? 1.1 : 1.3;
      return { numero: i + 1, mede, x, y, semSinal: this.semSinal()[i] ?? false, escala: k === 1 ? null : `translate(${x * (1 - k)} ${y * (1 - k)}) scale(${k})` };
    });
  });
}
