import { Component, DestroyRef, computed, inject, input, signal } from '@angular/core';
import { formatarNumero } from '../dados/formatos';
import { IconeDeEstado, Tom } from './icone-de-estado';

/** Um sensor do irrigador, como o medidor mostra embaixo do cubo. */
export interface LeituraDoSensor {
  id: string;
  nome: string;
  umidade: number | null;
  /** "há 5 s", "offline" ou "fora da média" */
  detalhe: string;
  /** Fora da média: offline ou sem leitura recente. */
  fora: boolean;
  /** A explicação completa, para quem passa o mouse. */
  explicacao: string;
}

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
 * A linha da água rente à base do cubo, como onda. A onda depende só do x da tela,
 * para as duas faces se encontrarem na quina sem degrau. O nível sobe com translateY.
 */
function onda(fase: number, amplitude: number): string[] {
  const comprimento = 46;
  const saida: string[] = [];
  const face = (de: Ponto, ate: Ponto, inclui0: boolean) => {
    for (let i = inclui0 ? 0 : 1; i <= 24; i++) {
      const t = i / 24;
      const x = de[0] + (ate[0] - de[0]) * t;
      const y = de[1] + (ate[1] - de[1]) * t + amplitude * Math.sin(2 * Math.PI * (x / comprimento - fase));
      saida.push(`${x.toFixed(1)} ${y.toFixed(1)}`);
    }
  };
  face(ESQ_BAIXO, FRENTE_BAIXO, true);
  face(FRENTE_BAIXO, DIR_BAIXO, false);
  return saida;
}
const linhaDaAgua = (o: string[]) => 'M' + o.join(' L');
/**
 * A terra molhada: da onda para baixo, uma profundidade inteira além da base; as faces recortam o que sobra.
 * O desenho sobe com o nível (até PROFUNDIDADE), então o fundo dele precisa continuar abaixo da base
 * mesmo com o solo cheio: senão aparece a terra seca entre ele e a base.
 */
const FUNDO_DA_MOLHADA = FRENTE_BAIXO[1] + PROFUNDIDADE + 20;
const terraMolhada = (o: string[]) => `M${o.join(' L')} L${DIR_BAIXO[0]} ${FUNDO_DA_MOLHADA} L${ESQ_BAIXO[0]} ${FUNDO_DA_MOLHADA}Z`;

const FASES = [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1];
const AMPLITUDE_DA_REGA = 3;

let proximo = 0;

/**
 * Um bloco de terra em 3D, com grama, a linha de gotejamento e os sensores em cima.
 * A terra molhada sobe pelas faces até a umidade média; enquanto a bomba está ligada,
 * a linha da água corre como uma onda e o fundo atrás do cubo enche de água, como o bloco
 * da Fazenda: vazio quando a rega liga, cheio quando ela desliga. Embaixo, por cima da ponta do cubo, o número,
 * a situação, a leitura de cada sensor e a legenda das linhas de 30% e 15%.
 */
@Component({
  selector: 'app-medidor-de-solo',
  imports: [IconeDeEstado],
  template: `
    <figure class="medidor">
      <div class="palco" [class.enchendo]="bombaLigada()" [style.--cheio]="cheioDaCaixa()">
      <span class="agua" aria-hidden="true">
        <svg class="onda de-tras" viewBox="0 0 200 14" preserveAspectRatio="none"><path [attr.d]="superficie" /></svg>
        <svg class="onda" viewBox="0 0 200 14" preserveAspectRatio="none"><path [attr.d]="superficie" /></svg>
      </span>
      <div class="desenho">
        <svg viewBox="86 52 268 282" role="img" [attr.aria-label]="descricao()">
          <defs>
            <pattern [attr.id]="id + '-pedras'" width="22" height="18" patternUnits="userSpaceOnUse">
              <circle cx="4" cy="5" r="1.6" class="pedra" />
              <circle cx="15" cy="12" r="1.1" class="pedra" />
              <circle cx="10" cy="15" r="0.9" class="pedra-clara" />
              <ellipse cx="18" cy="3" rx="2.2" ry="1.3" class="pedra" />
            </pattern>
            <clipPath [attr.id]="id + '-esq'"><polygon [attr.points]="faceEsquerda" /></clipPath>
            <clipPath [attr.id]="id + '-dir'"><polygon [attr.points]="faceDireita" /></clipPath>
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

          <polygon [attr.points]="faceEsquerda" [attr.fill]="'url(#' + id + '-pedras)'" />
          <polygon [attr.points]="faceDireita" [attr.fill]="'url(#' + id + '-pedras)'" />
          @for (c of camadas; track c) {
            <polyline class="camada" [attr.points]="c" />
          }

          @for (marca of marcas(); track marca.nome) {
            <polyline class="marca" [class.na-molhada]="marca.molhada" [attr.points]="marca.pontos" />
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

          <!-- o topo: grama, capim, a linha de gotejamento e os sensores -->
          <polygon class="grama" [class.regada]="bombaLigada()" [attr.points]="topo" />
          <polyline class="quina" [attr.points]="quina" />
          @for (t of tufos; track t) {
            <path class="capim" [attr.d]="t" />
          }

          <line class="mangueira" [attr.x1]="mangueira[0][0]" [attr.y1]="mangueira[0][1]" [attr.x2]="mangueira[1][0]" [attr.y2]="mangueira[1][1]" />
          @for (g of gotejadores; track g[0]) {
            <rect class="gotejador" [attr.x]="g[0] - 5" [attr.y]="g[1] - 4" width="10" height="8" rx="2" />
            @if (bombaLigada()) {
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
        </svg>
      </div>
      </div>

      <!-- Fica por cima da ponta do cubo, como se o bloco continuasse terra adentro -->
      <figcaption>
        <div class="leitura">
          <div>
            <p class="valor">{{ valor() }}</p>
            <p class="legenda">{{ legenda() }}</p>
          </div>
          <span [class]="'estado estado-' + situacao().tom">
            <app-icone-de-estado [tom]="situacao().tom" />
            {{ situacao().texto }}
          </span>
        </div>

        @if (sensores().length) {
          <ol class="sensores">
            @for (s of sensores(); track s.id; let i = $index) {
              <li [class.fora]="s.fora" [title]="s.explicacao">
                <span class="numero-do-sensor" aria-hidden="true">{{ i + 1 }}</span>
                <span class="nome">
                  {{ s.nome }}
                  <small>{{ s.detalhe }}</small>
                </span>
                <b>{{ s.umidade === null ? '—' : numero(s.umidade) + '%' }}</b>
              </li>
            }
          </ol>
        }

        <p class="regra">
          <span><i aria-hidden="true"></i>{{ minima() }}% mínima</span>
          <span><i aria-hidden="true"></i>{{ critica() }}% crítica</span>
        </p>

        <ng-content />
      </figcaption>
    </figure>
  `,
  styleUrl: './medidor-de-solo.css',
})
export class MedidorDeSolo {
  readonly umidade = input<number | null>(null);
  readonly minima = input(30);
  readonly critica = input(15);
  readonly bombaLigada = input(false);
  /** Quanto da rega já passou, de 0 a 100; nulo quando não se sabe a duração. */
  readonly cheio = input<number | null>(null);
  readonly online = input(true);
  readonly legenda = input('umidade média do solo');
  readonly sensores = input<readonly LeituraDoSensor[]>([]);

  protected readonly id = `medidor-${proximo++}`;
  protected readonly numero = formatarNumero;

  // O que não muda: as faces, o topo, as camadas, a mangueira, os tufos
  protected readonly faceEsquerda = pts(ESQ, FRENTE, FRENTE_BAIXO, ESQ_BAIXO);
  protected readonly faceDireita = pts(FRENTE, DIR, DIR_BAIXO, FRENTE_BAIXO);
  protected readonly topo = pts(ESQ, FUNDO_DO_TOPO, DIR, FRENTE);
  protected readonly quina = pts(ESQ, FRENTE, DIR);
  protected readonly camadas = [0.38, 0.72].map((f) => contorno(f * PROFUNDIDADE));
  protected readonly faces = [
    { lado: 'esq', classe: 'molhada' },
    { lado: 'dir', classe: 'molhada-clara' },
  ];
  protected readonly mangueira: [Ponto, Ponto] = [[CX - 92, TOPO + MEIA_ALTURA + 18], [CX + 36, TOPO + MEIA_ALTURA - 46]];
  protected readonly gotejadores = [0.2, 0.55, 0.9].map((f): Ponto => [
    this.mangueira[0][0] + (this.mangueira[1][0] - this.mangueira[0][0]) * f,
    this.mangueira[0][1] + (this.mangueira[1][1] - this.mangueira[0][1]) * f,
  ]);
  protected readonly tufos = ([[CX - 70, TOPO + 70], [CX + 20, TOPO + 96], [CX + 76, TOPO + 66], [CX - 20, TOPO + 40]] as const)
    .map(([x, y]) => `M${x} ${y} q-2 -8 -6 -11 M${x} ${y} q1 -9 2 -13 M${x} ${y} q3 -7 7 -9`);

  /** Quem pediu menos movimento vê a linha da água parada. */
  private readonly reduzir = signal(false);

  constructor() {
    const consulta = matchMedia('(prefers-reduced-motion: reduce)');
    this.reduzir.set(consulta.matches);
    const mudou = (e: MediaQueryListEvent) => this.reduzir.set(e.matches);
    consulta.addEventListener('change', mudou);
    inject(DestroyRef).onDestroy(() => consulta.removeEventListener('change', mudou));
  }

  protected readonly animada = computed(() => this.bombaLigada() && !this.reduzir());

  /** As ondas, quadro a quadro: com a rega, ela corre; sem a rega, a linha fica reta. */
  private readonly ondas = computed(() => {
    const amplitude = this.bombaLigada() ? AMPLITUDE_DA_REGA : 0;
    return (this.animada() ? FASES : [0]).map((f) => onda(f, amplitude));
  });
  protected readonly linha = computed(() => this.ondas().map(linhaDaAgua));
  protected readonly molhada = computed(() => this.ondas().map(terraMolhada));

  /** A superfície da água atrás do cubo: a mesma onda do bloco da Fazenda, que desliza em laço. */
  protected readonly superficie = 'M0 7 Q12.5 0 25 7 T50 7 T75 7 T100 7 T125 7 T150 7 T175 7 T200 7 V14 H0Z';

  /** Sem saber a duração da rega, a água fica na umidade do solo, como no bloco da Fazenda. */
  protected readonly cheioDaCaixa = computed(() => Math.max(0, Math.min(100, this.cheio() ?? this.umidade() ?? 0)));

  protected readonly altura = computed(() => (Math.min(100, Math.max(0, this.umidade() ?? 0)) / 100) * PROFUNDIDADE);

  protected readonly marcas = computed(() => {
    const u = this.umidade() ?? 0;
    return [
      { nome: 'minima', pct: this.minima() },
      { nome: 'critica', pct: this.critica() },
    ].map((m) => ({ ...m, pontos: contorno((m.pct / 100) * PROFUNDIDADE), molhada: m.pct < u }));
  });

  /** Os sensores numa linha do topo, longe da mangueira, com o número de cada um. */
  protected readonly posicoes = computed(() => {
    const n = this.sensores().length;
    return this.sensores().map((_, i) => {
      const b = n === 1 ? 0.5 : 0.85 - (0.7 * i) / (n - 1);
      const [x, y] = noTopo(0.76, b);
      return { numero: i + 1, x, y };
    });
  });

  protected readonly valor = computed(() => {
    const u = this.umidade();
    return u === null ? '—' : `${formatarNumero(u)}%`;
  });

  protected readonly situacao = computed((): { tom: Tom; texto: string } => {
    const u = this.umidade();
    if (u === null) return { tom: 'neutro', texto: 'Sem leitura recente' };
    if (this.bombaLigada()) return { tom: 'andamento', texto: 'Regando agora' };
    if (u < this.critica()) return { tom: 'critico', texto: 'Umidade crítica' };
    if (u < this.minima()) return { tom: 'atencao', texto: 'Solo seco' };
    return { tom: 'bom', texto: 'Umidade adequada' };
  });

  protected readonly descricao = computed(() => {
    const u = this.umidade();
    if (u === null) return 'Solo sem leitura recente de umidade';
    return `Solo com ${formatarNumero(u)}% de umidade. Mínima ${this.minima()}%, crítica ${this.critica()}%.` +
      (this.bombaLigada() ? ' O irrigador está regando.' : '');
  });
}
