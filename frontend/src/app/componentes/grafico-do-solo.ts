import { Component, ElementRef, afterNextRender, computed, input, signal, viewChild } from '@angular/core';
import { formatarHora, formatarHoraCurta, formatarMedida, formatarNumero } from '../dados/formatos';
import { LIMITES_PADRAO } from '../dados/limites';
import { JANELA_MS } from '../dados/mesclagem';
import { Grandeza, PontoDaSerie } from '../dados/modelos';

const MARGEM = { topo: 12, direita: 92, base: 28, esquerda: 40 };
const ALTURAS: Record<Grandeza, number> = { Umidade: 280, Ph: 220 };
/** Sem leitura por mais que isto, a linha é interrompida: os sensores ficaram fora do ar. */
const BURACO_MS = 30_000;
/** A distância entre dois rótulos da mesma coluna para um não encostar no outro. */
const ENTRE_ROTULOS = 15;

/**
 * A umidade média ou o pH dos últimos 30 minutos, com os trechos de rega. A umidade vai de 0 a 100%, com os
 * limites da regra; o pH mostra só o pedaço da escala onde ele está, com a faixa boa ao fundo.
 */
@Component({
  selector: 'app-grafico-do-solo',
  host: { '[class.de-ph]': "mede() === 'Ph'" },
  template: `
    <div class="area" #area>
      <svg [attr.width]="largura()" [attr.height]="altura()" role="img" [attr.aria-label]="resumo()"
           (pointermove)="apontar($event)" (pointerleave)="indice.set(null)">
        <!-- grade e eixo Y -->
        @for (v of marcasDeValor(); track v) {
          <line class="grade" [attr.x1]="M.esquerda" [attr.x2]="largura() - M.direita" [attr.y1]="y(v)" [attr.y2]="y(v)" />
          <text class="eixo" [attr.x]="M.esquerda - 8" [attr.y]="y(v) + 4" text-anchor="end">{{ numero(v) }}{{ mede() === 'Ph' ? '' : '%' }}</text>
        }

        @if (mede() === 'Ph') {
          <rect class="faixa-boa" [attr.x]="M.esquerda" [attr.y]="y(limites().ph.maximo)"
                [attr.width]="largura() - M.direita - M.esquerda" [attr.height]="y(limites().ph.minimo) - y(limites().ph.maximo)" />
        }

        <!-- trechos com o irrigador regando -->
        @for (t of trechos(); track t.inicio) {
          <rect class="rega" [attr.x]="x(Math.max(t.inicio, inicio()))" [attr.y]="M.topo"
                [attr.width]="Math.max(3, x(t.fim) - x(Math.max(t.inicio, inicio())))" [attr.height]="altura() - M.topo - M.base" />
        }

        <!-- limites da regra ou da faixa boa, com o nome na ponta -->
        @for (l of linhas(); track l.texto) {
          <line class="limite" [attr.x1]="M.esquerda" [attr.x2]="largura() - M.direita" [attr.y1]="y(l.valor)" [attr.y2]="y(l.valor)" />
          <text class="rotulo-limite" [attr.x]="largura() - M.direita + 8" [attr.y]="l.rotuloY + 4">{{ l.texto }}</text>
        }

        <!-- eixo X -->
        @for (t of marcasDeTempo(); track t) {
          <text class="eixo" [attr.x]="x(t)" [attr.y]="altura() - 8" text-anchor="middle">{{ horaCurta(t) }}</text>
        }

        <path class="linha" [attr.d]="caminho()" />

        @if (pontoAtual(); as p) {
          <circle class="ponto-atual" [attr.cx]="p.x" [attr.cy]="p.y" r="5" />
          <text class="rotulo-atual" [attr.x]="p.x + 10" [attr.y]="p.rotuloY + 4">{{ medida(mede(), p.valor) }}</text>
        }

        @if (destaque(); as d) {
          <line class="mira" [attr.x1]="d.x" [attr.x2]="d.x" [attr.y1]="M.topo" [attr.y2]="altura() - M.base" />
          <circle class="ponto" [attr.cx]="d.x" [attr.cy]="d.y" r="5" />
        }
      </svg>

      @if (destaque(); as d) {
        <div class="dica" [style.left.px]="d.x" [style.top.px]="d.y" [class.a-esquerda]="d.x > largura() / 2">
          <strong>{{ hora(d.ponto.em) }}</strong>
          <span>{{ mede() === 'Ph' ? medida('Ph', d.ponto.valor) : 'Umidade média ' + medida('Umidade', d.ponto.valor) }}</span>
          <span>{{ d.ponto.sensores === 1 ? '1 sensor' : d.ponto.sensores + ' sensores' }} na média</span>
          <span>{{ regando(d.ponto) ? 'Regando' : 'Sem rega' }}</span>
        </div>
      }
    </div>

    <p class="chave">
      <span class="amostra-linha" aria-hidden="true"></span> {{ mede() === 'Ph' ? 'pH do solo' : 'umidade média do solo' }}
      @if (mede() === 'Ph') { <span class="amostra-faixa" aria-hidden="true"></span> faixa boa }
      @if (comRega()) { <span class="amostra-rega" aria-hidden="true"></span> regando }
    </p>

    <details>
      <summary>Ver os últimos pontos {{ mede() === 'Ph' ? 'de pH' : 'de umidade' }} em tabela</summary>
      <table>
        <thead><tr><th scope="col">Hora</th><th scope="col">{{ mede() === 'Ph' ? 'pH' : 'Umidade média' }}</th><th scope="col">Sensores</th><th scope="col">Rega</th></tr></thead>
        <tbody>
          @for (p of ultimos(); track p.em) {
            <tr>
              <td>{{ hora(p.em) }}</td>
              <td>{{ mede() === 'Ph' ? numero(p.valor) : medida('Umidade', p.valor) }}</td>
              <td>{{ p.sensores }}</td>
              <td>{{ regando(p) ? 'regando' : 'sem rega' }}</td>
            </tr>
          } @empty {
            <tr><td colspan="4">Nenhuma leitura nos últimos 30 minutos.</td></tr>
          }
        </tbody>
      </table>
    </details>
  `,
  styleUrl: './grafico-do-solo.css',
})
export class GraficoDoSolo {
  protected readonly M = MARGEM;
  protected readonly Math = Math;
  protected readonly hora = formatarHora;
  protected readonly horaCurta = formatarHoraCurta;
  protected readonly numero = formatarNumero;
  protected readonly medida = formatarMedida;

  readonly mede = input<Grandeza>('Umidade');
  readonly pontos = input.required<PontoDaSerie[]>();
  /** Falso num solo sem irrigador: a legenda não fala de rega. */
  readonly comRega = input(true);
  readonly rega = input<{ inicio: number; fim: number }[]>([]);
  readonly agora = input.required<number>();
  readonly limites = input(LIMITES_PADRAO);

  private readonly area = viewChild.required<ElementRef<HTMLElement>>('area');
  protected readonly largura = signal(640);
  protected readonly indice = signal<number | null>(null);

  constructor() {
    afterNextRender(() => {
      const elemento = this.area().nativeElement;
      new ResizeObserver(([e]) => this.largura.set(Math.max(240, Math.floor(e.contentRect.width))))
        .observe(elemento);
    });
  }

  protected readonly altura = computed(() => ALTURAS[this.mede()]);

  /** O que o eixo Y mostra. No pH, a faixa boa e os pontos, com folga até o próximo número inteiro. */
  private readonly eixo = computed(() => {
    if (this.mede() === 'Umidade') return { de: 0, ate: 100, passo: 25 };
    const valores = this.pontos().map((p) => p.valor);
    const { minimo, maximo } = this.limites().ph;
    const de = Math.max(0, Math.floor(Math.min(minimo, ...valores) - 0.25));
    const ate = Math.min(14, Math.ceil(Math.max(maximo, ...valores) + 0.25));
    return { de, ate, passo: ate - de <= 3 ? 0.5 : ate - de <= 6 ? 1 : 2 };
  });

  protected readonly marcasDeValor = computed(() => {
    const { de, ate, passo } = this.eixo();
    return Array.from({ length: Math.floor((ate - de) / passo) + 1 }, (_, i) => de + i * passo);
  });

  protected readonly inicio = computed(() => this.agora() - JANELA_MS);

  protected x(t: number) {
    const util = this.largura() - MARGEM.esquerda - MARGEM.direita;
    return MARGEM.esquerda + ((t - this.inicio()) / JANELA_MS) * util;
  }

  protected y(v: number) {
    const { de, ate } = this.eixo();
    return MARGEM.topo + (1 - (v - de) / (ate - de)) * (this.altura() - MARGEM.topo - MARGEM.base);
  }

  protected readonly trechos = computed(() => this.rega().filter((t) => t.fim >= this.inicio()));

  protected regando(p: PontoDaSerie) {
    const t = Date.parse(p.em);
    return this.trechos().some((r) => t >= r.inicio && t <= r.fim);
  }

  /** As linhas dos limites, de cima para baixo. Com limites próximos, os rótulos se afastam. */
  protected readonly linhas = computed(() => {
    const { umidade, ph } = this.limites();
    const linhas = this.mede() === 'Ph'
      ? [
          { valor: ph.maximo, texto: `máximo ${formatarNumero(ph.maximo)}` },
          { valor: ph.minimo, texto: `mínimo ${formatarNumero(ph.minimo)}` },
        ]
      : [
          ...(umidade.maxima === null ? [] : [{ valor: umidade.maxima, texto: `máxima ${formatarNumero(umidade.maxima)}%` }]),
          { valor: umidade.minima, texto: `mínima ${formatarNumero(umidade.minima)}%` },
          { valor: umidade.critica, texto: `crítica ${formatarNumero(umidade.critica)}%` },
        ];
    // Sobe quem está perto demais do de baixo; o último fica na própria linha
    const alturas = linhas.map((l) => this.y(l.valor));
    for (let i = alturas.length - 2; i >= 0; i--) alturas[i] = Math.min(alturas[i], alturas[i + 1] - ENTRE_ROTULOS);
    return linhas.map((l, i) => ({ ...l, rotuloY: alturas[i] }));
  });

  /** Uma marca a cada 5 minutos, em horários redondos. */
  protected readonly marcasDeTempo = computed(() => {
    const passo = 5 * 60 * 1000;
    const marcas: number[] = [];
    for (let t = Math.ceil(this.inicio() / passo) * passo; t <= this.agora(); t += passo) marcas.push(t);
    return this.largura() < 520 ? marcas.filter((_, i) => i % 2 === 0) : marcas;
  });

  protected readonly caminho = computed(() => {
    let d = '';
    let anterior: number | null = null;
    for (const p of this.pontos()) {
      const t = Date.parse(p.em);
      if (t < this.inicio()) continue;
      const comando = anterior === null || t - anterior > BURACO_MS ? 'M' : 'L';
      d += `${comando}${this.x(t).toFixed(1)},${this.y(p.valor).toFixed(1)}`;
      anterior = t;
    }
    return d;
  });

  protected readonly pontoAtual = computed(() => {
    const ultimo = this.pontos().at(-1);
    if (!ultimo || this.indice() !== null) return null;
    const y = this.y(ultimo.valor);
    // O rótulo do valor fica na mesma coluna dos rótulos dos limites: vai para o lugar livre mais perto dele
    const ocupados = this.linhas().map((l) => l.rotuloY);
    const rotuloY = [y, ...ocupados.flatMap((o) => [o - ENTRE_ROTULOS, o + ENTRE_ROTULOS])]
      .filter((c) => ocupados.every((o) => Math.abs(c - o) >= ENTRE_ROTULOS - 0.01))
      .sort((a, b) => Math.abs(a - y) - Math.abs(b - y))[0] ?? y;
    return { x: this.x(Date.parse(ultimo.em)), y, rotuloY, valor: ultimo.valor };
  });

  protected readonly destaque = computed(() => {
    const i = this.indice();
    const ponto = i === null ? undefined : this.pontos()[i];
    if (!ponto) return null;
    return { ponto, x: this.x(Date.parse(ponto.em)), y: this.y(ponto.valor) };
  });

  protected readonly ultimos = computed(() => this.pontos().slice(-20).reverse());

  protected readonly resumo = computed(() => {
    const l = this.pontos();
    const mede = this.mede();
    if (l.length === 0) return `Gráfico de ${mede === 'Ph' ? 'pH' : 'umidade'}: nenhuma leitura nos últimos 30 minutos.`;
    const valores = l.map((x) => x.valor);
    const dizer = (v: number) => (mede === 'Ph' ? formatarNumero(v) : formatarMedida(mede, v));
    return `Gráfico ${mede === 'Ph' ? 'do pH' : 'da umidade média'} dos últimos 30 minutos: de ${dizer(Math.min(...valores))} a ` +
      `${dizer(Math.max(...valores))}, agora ${dizer(valores.at(-1)!)}. ` +
      `${this.trechos().length} rega(s) no período.`;
  });

  /** O ponto mais próximo do ponteiro, na horizontal. */
  protected apontar(evento: PointerEvent) {
    const lista = this.pontos();
    if (lista.length === 0) return;
    const caixa = (evento.currentTarget as SVGElement).getBoundingClientRect();
    const px = evento.clientX - caixa.left;
    let melhor = 0;
    let menor = Infinity;
    lista.forEach((p, i) => {
      const distancia = Math.abs(this.x(Date.parse(p.em)) - px);
      if (distancia < menor) [melhor, menor] = [i, distancia];
    });
    this.indice.set(menor < 40 ? melhor : null);
  }
}
