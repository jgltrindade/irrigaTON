import {
  Component, DestroyRef, ElementRef, afterNextRender, computed, effect, inject, input, signal, viewChild, viewChildren,
} from '@angular/core';
import { LIMITES_PADRAO } from '../dados/limites';
import { Grandeza } from '../dados/modelos';
import { AguaDaMangueira, FORCA_DOS_ANEIS } from './agua-da-mangueira';
import { AguaDoCubo, CAMADAS_DA_FRENTE, CaixaDaAgua } from './agua-do-cubo';
import { desenhoDaPlanta, plantaDaCultura } from './plantas';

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

/** A mangueira, da ponta da frente à de trás, e os bicos dela. */
const MANGUEIRA: readonly [Ponto, Ponto] = [[CX - 92, TOPO + MEIA_ALTURA + 18], [CX + 36, TOPO + MEIA_ALTURA - 46]];
const BICOS = [0.17, 0.49, 0.81].map((f): Ponto => [
  MANGUEIRA[0][0] + (MANGUEIRA[1][0] - MANGUEIRA[0][0]) * f,
  MANGUEIRA[0][1] + (MANGUEIRA[1][1] - MANGUEIRA[0][1]) * f,
]);

/**
 * Os canteiros da cultura, dos dois lados da mangueira, e a fila de plantas de cada um, da mais longe para a
 * mais perto: assim a de trás nunca cobre a da frente. As plantas se alternam, para não parecerem carimbo.
 */
const canteiro = (a: number) => ({
  terra: pts(noTopo(a - 0.055, 0.06), noTopo(a + 0.055, 0.06), noTopo(a + 0.055, 0.94), noTopo(a - 0.055, 0.94)),
  plantas: [0.18, 0.5, 0.82].map((b, i) => {
    const [x, y] = noTopo(a, b);
    return `translate(${x} ${y}) scale(${i % 2 ? -0.94 : 1} ${i % 2 ? 0.94 : 1})`;
  }),
});
const CANTEIRO_DE_TRAS = canteiro(0.1);
const CANTEIRO_DA_FRENTE = canteiro(0.53);

/** O palco do cartão da Fazenda (13.5rem de altura, com o cubo a 3rem do alto e 12rem de largura), em unidades do viewBox. */
const CAIXA_DO_CARTAO: CaixaDaAgua = { altura: 301.5, abaixo: 16.5 };

let proximo = 0;

/**
 * Um bloco de terra em 3D, com grama em cima. A terra molhada sobe pelas faces até a umidade; enquanto
 * rega, a linha da água ondula, a água desce da grama escurecendo a terra até entrar na linha, e os bicos da
 * mangueira espalham jatos pela grama. A água que enche o bloco em volta também sobe dentro
 * da terra, na mesma altura, mas só até a linha da umidade. O movimento da água fica em
 * AguaDoCubo, e o dos jatos em AguaDaMangueira.
 *
 * Com uma cultura, a grama ganha dois canteiros com a planta dela (o desenho fica em plantas.ts).
 *
 * Detalhado: com a linha de gotejamento e os sensores do solo e, na página dele, as linhas dos limites e o
 * número de cada sensor.
 */
@Component({
  selector: 'app-cubo-de-terra',
  host: { '[class.regando]': 'regando()' },
  template: `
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
        <clipPath [attr.id]="id + '-topo'">
          <polygon [attr.points]="topo" />
        </clipPath>
        <g [attr.id]="id + '-planta'" class="planta" [attr.transform]="'scale(' + (planta()?.escala ?? 1) + ')'">
          @for (t of planta()?.tracos ?? []; track $index) {
            <path [attr.d]="t.d" [style.fill]="t.linha ? 'none' : 'var(--planta-' + t.cor + ')'"
                  [style.stroke]="t.linha ? 'var(--planta-' + t.cor + ')' : null" [attr.stroke-width]="t.linha ?? null" />
          }
        </g>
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
      @if (detalhado() && comIrrigador()) {
        <g [attr.clip-path]="'url(#' + id + '-topo)'">
          <path #mancha class="mancha" />
          <path #mancha class="mancha" />
        </g>
      }
      @if (planta()) {
        <polygon class="canteiro" [attr.points]="canteiros[0].terra" />
        <polygon class="canteiro" [attr.points]="canteiros[1].terra" />
        @for (onde of canteiros[0].plantas; track onde) {
          <use [attr.href]="'#' + id + '-planta'" [attr.transform]="onde" />
        }
      } @else {
        @for (t of tufos; track t) {
          <path class="capim" [attr.d]="t" />
        }
      }

      @if (detalhado() && comIrrigador()) {
        <line class="mangueira" [attr.x1]="mangueira[0][0]" [attr.y1]="mangueira[0][1]" [attr.x2]="mangueira[1][0]" [attr.y2]="mangueira[1][1]" />
        <!-- A água correndo por dentro da mangueira -->
        <line class="fluxo" [class.correndo]="regando()" [attr.x1]="mangueira[0][0]" [attr.y1]="mangueira[0][1]" [attr.x2]="mangueira[1][0]" [attr.y2]="mangueira[1][1]" />
        @for (g of bicos; track g[0]) {
          <rect class="gotejador" [attr.x]="g[0] - 5" [attr.y]="g[1] - 4" width="10" height="8" rx="2" />
        }
        <!-- Os jatos: por cima da grama e atrás dos sensores, que ficam mais à frente. Escritos quadro a quadro. -->
        @for (forca of forcaDosAneis; track $index) {
          <path #anel class="anel" [attr.stroke-opacity]="forca" />
        }
        <path #fios class="fios" />
        <path #brilhos class="brilhos" />
        <path #gotas class="gotas" />
      }

      <!-- A fileira da frente: por cima da mangueira e dos jatos, atrás dos sensores -->
      @if (planta()) {
        @for (onde of canteiros[1].plantas; track onde) {
          <use [attr.href]="'#' + id + '-planta'" [attr.transform]="onde" />
        }
      }

      @if (detalhado()) {
        @for (s of posicoes(); track s.numero) {
          <!-- Uma estaca fincada na terra: a de umidade tem duas pontas e uma gota, e a de pH, uma ponta e o nome.
               A luz fica verde com sinal; sem sinal, fica vermelha e a estaca perde a cor. -->
          <g class="sensor" [class.de-ph]="s.mede === 'Ph'" [class.sem-sinal]="s.semSinal" [attr.transform]="s.onde">
            <ellipse class="sombra-do-sensor" rx="12" ry="5" />
            @if (s.mede === 'Ph') {
              <path class="ponta" d="M-3.5-16h7V0h-7Z" /><path class="ponta-na-sombra" d="M-3.5-16H-1V0h-2.5Z" />
            } @else {
              <path class="ponta" d="M-7.5-16h5V0h-5ZM2.5-16h5V0h-5Z" /><path class="ponta-na-sombra" d="M-7.5-16h1.8V0h-1.8ZM2.5-16h1.8V0H2.5Z" />
            }
            <rect class="corpo" x="-13" y="-41" width="26" height="28" rx="9" />
            <path class="lado" d="M-4-41a9 9 0 0 0-9 9v10a9 9 0 0 0 9 9h3.6a9 9 0 0 1-9-9v-10a9 9 0 0 1 9-9Z" />
            @if (s.mede === 'Ph') {
              <text class="nome" x="0.9" y="-22" text-anchor="middle">pH</text>
            } @else {
              <path class="gota-do-sensor" d="M0.8-35.3 6.3-26.7a6.4 6.4 0 1 1-11 0Z" />
            }
            <circle class="luz" cx="12" cy="-39" r="4.2" />
          </g>
          @if (comNumeros()) {
            <circle class="numero" [class.de-ph]="s.mede === 'Ph'" [attr.cx]="s.x" [attr.cy]="s.y - 52" r="11" />
            <text class="numero-texto" [attr.x]="s.x" [attr.y]="s.y - 47.8" text-anchor="middle">{{ s.numero }}</text>
          }
        }
      }
    </svg>
  `,
  styles: `
    :host {
      display: block;
      --agua-no-solo: var(--gota);
      --jato-no-solo: var(--jato);
      transition: --agua-no-solo 600ms 1.6s, --jato-no-solo 600ms 1.6s;
    }

    .cubo {
      display: block;
      width: 100%;
      height: auto;
      /* As plantas mais altas passam um pouco do alto do desenho */
      overflow: visible;
    }

    .seca { fill: var(--terra-seca); }
    .seca-clara { fill: var(--terra-seca-clara); }
    .molhada { fill: var(--terra-molhada); }
    .molhada-clara { fill: var(--terra-molhada-clara); }

    .subindo { fill: var(--agua-no-solo); fill-opacity: 0.5; }
    .subindo-atras { fill: var(--agua-no-solo); fill-opacity: 0.2; }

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
      stroke: var(--agua-no-solo);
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

    .canteiro {
      fill: var(--canteiro);
      stroke: var(--canteiro);
      stroke-width: 4;
      stroke-linejoin: round;
    }
    .planta {
      stroke-linecap: round;
      stroke-linejoin: round;
    }

    .mangueira {
      stroke: var(--mangueira);
      stroke-width: 4.5;
      stroke-linecap: round;
    }

    .gotejador { fill: var(--gotejador); }

    .fluxo {
      stroke: var(--jato-no-solo);
      stroke-width: 2;
      stroke-linecap: round;
      stroke-dasharray: 7 11;
      opacity: 0;
      transition: opacity 400ms var(--curva);
    }
    .fluxo.correndo {
      opacity: 0.9;
      animation: correr 0.7s linear infinite;
    }
    @keyframes correr {
      to { stroke-dashoffset: -18; }
    }

    .mancha { fill: var(--agua-no-solo); fill-opacity: 0.2; }

    .anel, .fios, .brilhos, .gotas {
      fill: none;
      stroke-linecap: round;
    }
    .anel { stroke: var(--jato-no-solo); stroke-width: 1.3; }
    .fios { stroke: var(--agua-no-solo); stroke-width: 2.6; stroke-opacity: 0.85; }
    .brilhos { stroke: var(--jato-no-solo); stroke-width: 1.5; }
    .gotas { stroke: var(--agua-no-solo); stroke-width: 3; }

    .sombra-do-sensor { fill: rgb(11 26 16 / 0.2); }
    .ponta { fill: var(--sensor-ponta); }
    .ponta-na-sombra { fill: var(--sensor-ponta-na-sombra); }
    .corpo { fill: var(--agua); }
    .lado { fill: rgb(11 20 48 / 0.22); }
    .gota-do-sensor { fill: var(--sobre-agua); }
    .luz { fill: var(--sensor-luz); stroke: var(--painel); stroke-width: 1.8; }
    .nome { fill: var(--painel); font-size: 14px; font-weight: 800; letter-spacing: -0.02em; }
    .de-ph .corpo { fill: var(--ph); }
    .sem-sinal .corpo { fill: var(--sensor-sem-sinal); }
    .sem-sinal .luz { fill: var(--critico); }
    .sem-sinal .gota-do-sensor, .sem-sinal .nome { fill: #fff; }
    .numero { fill: var(--tinta); }
    .numero.de-ph { fill: var(--ph); }

    .numero-texto {
      fill: var(--painel);
      font-size: 12px;
      font-weight: 800;
    }

    @media (prefers-reduced-motion: reduce) {
      .fluxo.correndo { animation: none; }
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
  /** O que está plantado; nulo deixa só a grama. */
  readonly cultura = input<string | null>(null);
  /** A descrição para leitores de tela; vazio deixa o desenho como enfeite. */
  readonly rotulo = input('');

  protected readonly id = `cubo-${proximo++}`;

  // O que não muda: as faces, o topo, as camadas, a mangueira, os tufos
  protected readonly faceEsquerda = pts(ESQ, FRENTE, FRENTE_BAIXO, ESQ_BAIXO);
  protected readonly faceDireita = pts(FRENTE, DIR, DIR_BAIXO, FRENTE_BAIXO);
  protected readonly topo = pts(ESQ, FUNDO_DO_TOPO, DIR, FRENTE);
  protected readonly quina = pts(ESQ, FRENTE, DIR);
  protected readonly camadas = [0.38, 0.72].map((f) => contorno(f * PROFUNDIDADE));
  protected readonly camadasDaFrente = CAMADAS_DA_FRENTE;
  protected readonly mangueira = MANGUEIRA;
  protected readonly bicos = BICOS;
  protected readonly canteiros = [CANTEIRO_DE_TRAS, CANTEIRO_DA_FRENTE];
  protected readonly planta = computed(() => {
    const nome = plantaDaCultura(this.cultura());
    return nome && desenhoDaPlanta(nome);
  });
  protected readonly forcaDosAneis = FORCA_DOS_ANEIS;
  protected readonly tufos = ([[CX - 70, TOPO + 70], [CX + 20, TOPO + 96], [CX + 76, TOPO + 66], [CX - 20, TOPO + 40]] as const)
    .map(([x, y]) => `M${x} ${y} q-2 -8 -6 -11 M${x} ${y} q1 -9 2 -13 M${x} ${y} q3 -7 7 -9`);

  /** Quem pediu menos movimento vê a água parada, com os fios dos jatos no lugar. */
  private readonly reduzir = signal(false);

  private readonly host: HTMLElement = inject(ElementRef).nativeElement;
  private readonly caminhoDaLinha = viewChild<ElementRef<SVGPathElement>>('linha');
  private readonly caminhosDaMolhada = viewChildren<ElementRef<SVGPathElement>>('molhada');
  private readonly caminhosDaEncharcada = viewChildren<ElementRef<SVGPathElement>>('encharcada');
  private readonly caminhosSubindo = viewChildren<ElementRef<SVGPathElement>>('subindo');
  private readonly manchas = viewChildren<ElementRef<SVGPathElement>>('mancha');
  private readonly aneis = viewChildren<ElementRef<SVGPathElement>>('anel');
  private readonly fios = viewChild<ElementRef<SVGPathElement>>('fios');
  private readonly brilhos = viewChild<ElementRef<SVGPathElement>>('brilhos');
  private readonly gotas = viewChild<ElementRef<SVGPathElement>>('gotas');
  private readonly daMangueira = new AguaDaMangueira({ cx: CX, topo: TOPO, meiaLargura: MEIA_LARGURA, meiaAltura: MEIA_ALTURA }, BICOS);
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
      this.daMangueira.atualizar(this.regando());
      if (this.reduzir()) {
        this.agua.assentar();
        this.daMangueira.assentar();
      }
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
      const dt = this.anterior ? Math.max(0, agora - this.anterior) / 1000 : 0;
      const [naTerra, naGrama] = [this.agua.avancar(dt), this.daMangueira.avancar(dt)];
      const mexendo = naTerra || naGrama;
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
    this.desenharJatos();
  }

  private desenharJatos() {
    const fios = this.fios();
    if (!fios) return;
    const jatos = this.daMangueira.desenhar();
    this.manchas().forEach((p, i) => p.nativeElement.setAttribute('d', jatos.mancha[i]));
    this.aneis().forEach((p, i) => p.nativeElement.setAttribute('d', jatos.aneis[i]));
    fios.nativeElement.setAttribute('d', jatos.fios);
    this.brilhos()?.nativeElement.setAttribute('d', jatos.brilhos);
    this.gotas()?.nativeElement.setAttribute('d', jatos.gotas);
  }

  protected readonly marcas = computed(() => {
    const u = this.umidade() ?? 0;
    const { minima, critica, maxima } = this.limites();
    return [
      { nome: 'minima', pct: minima },
      { nome: 'critica', pct: critica },
      ...(maxima === null ? [] : [{ nome: 'maxima', pct: maxima }]),
    ].map((m) => ({ ...m, pontos: contorno((m.pct / 100) * PROFUNDIDADE), molhada: m.pct < u }));
  });

  /** Os sensores numa linha perto da borda da frente, longe da mangueira e das plantas, com o número de cada um. */
  protected readonly posicoes = computed(() => {
    const sensores = this.sensores();
    const n = sensores.length;
    return sensores.map((mede, i) => {
      const b = n === 1 ? 0.5 : 0.9 - (0.78 * i) / (n - 1);
      const [x, y] = noTopo(0.88, b);
      // Sem número, o aparelho fica um pouco maior, para se ver num cubo pequeno
      const k = this.comNumeros() ? 0.86 : n > 3 ? 0.95 : 1.12;
      return { numero: i + 1, mede, x, y, semSinal: this.semSinal()[i] ?? false, onde: `translate(${x} ${y}) scale(${k})` };
    });
  });
}
