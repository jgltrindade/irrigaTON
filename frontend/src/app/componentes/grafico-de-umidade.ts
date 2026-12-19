import { Component, ElementRef, afterNextRender, computed, input, signal, viewChild } from '@angular/core';
import { formatarHora, formatarHoraCurta, formatarNumero } from '../dados/formatos';
import { JANELA_MS, trechosComBombaLigada } from '../dados/mesclagem';
import { Leitura } from '../dados/modelos';

const MARGEM = { topo: 12, direita: 92, base: 28, esquerda: 40 };
const ALTURA = 280;
/** Sem leitura por mais que isto, a linha é interrompida: o aparelho ficou fora do ar. */
const BURACO_MS = 30_000;

/** Umidade dos últimos 30 minutos, com os trechos de bomba ligada e os limites da regra. */
@Component({
  selector: 'app-grafico-de-umidade',
  template: `
    <div class="area" #area>
      <svg [attr.width]="largura()" [attr.height]="ALTURA" role="img" [attr.aria-label]="resumo()"
           (pointermove)="apontar($event)" (pointerleave)="indice.set(null)">
        <!-- grade e eixo Y -->
        @for (v of [0, 25, 50, 75, 100]; track v) {
          <line class="grade" [attr.x1]="M.esquerda" [attr.x2]="largura() - M.direita" [attr.y1]="y(v)" [attr.y2]="y(v)" />
          <text class="eixo" [attr.x]="M.esquerda - 8" [attr.y]="y(v) + 4" text-anchor="end">{{ v }}%</text>
        }

        <!-- trechos com a bomba ligada -->
        @for (t of trechos(); track t.inicio) {
          <rect class="rega" [attr.x]="x(t.inicio)" [attr.y]="M.topo"
                [attr.width]="Math.max(3, x(t.fim) - x(t.inicio))" [attr.height]="ALTURA - M.topo - M.base" />
        }

        <!-- limites da regra, com o nome na ponta -->
        @for (l of limites(); track l.texto) {
          <line class="limite" [attr.x1]="M.esquerda" [attr.x2]="largura() - M.direita" [attr.y1]="y(l.valor)" [attr.y2]="y(l.valor)" />
          <text class="rotulo-limite" [attr.x]="largura() - M.direita + 8" [attr.y]="y(l.valor) + 4">{{ l.texto }}</text>
        }

        <!-- eixo X -->
        @for (t of marcasDeTempo(); track t) {
          <text class="eixo" [attr.x]="x(t)" [attr.y]="ALTURA - 8" text-anchor="middle">{{ horaCurta(t) }}</text>
        }

        <path class="linha" [attr.d]="caminho()" />

        @if (pontoAtual(); as p) {
          <circle class="ponto-atual" [attr.cx]="p.x" [attr.cy]="p.y" r="5" />
          <text class="rotulo-atual" [attr.x]="p.x + 10" [attr.y]="p.y + 4">{{ numero(p.valor) }}%</text>
        }

        @if (destaque(); as d) {
          <line class="mira" [attr.x1]="d.x" [attr.x2]="d.x" [attr.y1]="M.topo" [attr.y2]="ALTURA - M.base" />
          <circle class="ponto" [attr.cx]="d.x" [attr.cy]="d.y" r="5" />
        }
      </svg>

      @if (destaque(); as d) {
        <div class="dica" [style.left.px]="d.x" [style.top.px]="d.y" [class.a-esquerda]="d.x > largura() / 2">
          <strong>{{ hora(d.leitura.medidaEm) }}</strong>
          <span>Umidade {{ numero(d.leitura.umidadeSolo) }}%</span>
          <span>Temperatura {{ numero(d.leitura.temperatura) }} °C</span>
          <span>Bomba {{ d.leitura.bombaLigada ? 'ligada' : 'desligada' }}</span>
        </div>
      }
    </div>

    <p class="chave">
      <span class="amostra-linha" aria-hidden="true"></span> umidade do solo
      <span class="amostra-rega" aria-hidden="true"></span> bomba ligada
    </p>

    <details>
      <summary>Ver as últimas leituras em tabela</summary>
      <table>
        <thead><tr><th scope="col">Hora</th><th scope="col">Umidade</th><th scope="col">Temperatura</th><th scope="col">Bomba</th></tr></thead>
        <tbody>
          @for (l of ultimas(); track l.id) {
            <tr>
              <td>{{ hora(l.medidaEm) }}</td>
              <td>{{ numero(l.umidadeSolo) }}%</td>
              <td>{{ numero(l.temperatura) }} °C</td>
              <td>{{ l.bombaLigada ? 'ligada' : 'desligada' }}</td>
            </tr>
          } @empty {
            <tr><td colspan="4">Nenhuma leitura nos últimos 30 minutos.</td></tr>
          }
        </tbody>
      </table>
    </details>
  `,
  styleUrl: './grafico-de-umidade.css',
})
export class GraficoDeUmidade {
  protected readonly M = MARGEM;
  protected readonly ALTURA = ALTURA;
  protected readonly Math = Math;
  protected readonly hora = formatarHora;
  protected readonly horaCurta = formatarHoraCurta;
  protected readonly numero = formatarNumero;

  readonly leituras = input.required<Leitura[]>();
  readonly agora = input.required<number>();
  readonly minima = input(30);
  readonly critica = input(15);

  private readonly area = viewChild.required<ElementRef<HTMLElement>>('area');
  protected readonly largura = signal(640);
  protected readonly indice = signal<number | null>(null);

  constructor() {
    afterNextRender(() => {
      const elemento = this.area().nativeElement;
      new ResizeObserver(([e]) => this.largura.set(Math.max(320, Math.floor(e.contentRect.width))))
        .observe(elemento);
    });
  }

  private readonly inicio = computed(() => this.agora() - JANELA_MS);

  protected x(t: number) {
    const util = this.largura() - MARGEM.esquerda - MARGEM.direita;
    return MARGEM.esquerda + ((t - this.inicio()) / JANELA_MS) * util;
  }

  protected y(v: number) {
    return MARGEM.topo + (1 - v / 100) * (ALTURA - MARGEM.topo - MARGEM.base);
  }

  protected readonly trechos = computed(() =>
    trechosComBombaLigada(this.leituras()).filter((t) => t.fim >= this.inicio()),
  );

  protected readonly limites = computed(() => [
    { valor: this.minima(), texto: `mínima ${this.minima()}%` },
    { valor: this.critica(), texto: `crítica ${this.critica()}%` },
  ]);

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
    for (const l of this.leituras()) {
      const t = Date.parse(l.medidaEm);
      if (t < this.inicio()) continue;
      const comando = anterior === null || t - anterior > BURACO_MS ? 'M' : 'L';
      d += `${comando}${this.x(t).toFixed(1)},${this.y(l.umidadeSolo).toFixed(1)}`;
      anterior = t;
    }
    return d;
  });

  protected readonly pontoAtual = computed(() => {
    const ultima = this.leituras().at(-1);
    if (!ultima || this.indice() !== null) return null;
    return { x: this.x(Date.parse(ultima.medidaEm)), y: this.y(ultima.umidadeSolo), valor: ultima.umidadeSolo };
  });

  protected readonly destaque = computed(() => {
    const i = this.indice();
    const leitura = i === null ? undefined : this.leituras()[i];
    if (!leitura) return null;
    return { leitura, x: this.x(Date.parse(leitura.medidaEm)), y: this.y(leitura.umidadeSolo) };
  });

  protected readonly ultimas = computed(() => this.leituras().slice(-20).reverse());

  protected readonly resumo = computed(() => {
    const l = this.leituras();
    if (l.length === 0) return 'Gráfico de umidade: nenhuma leitura nos últimos 30 minutos.';
    const valores = l.map((x) => x.umidadeSolo);
    return `Gráfico de umidade dos últimos 30 minutos: de ${formatarNumero(Math.min(...valores))}% a ` +
      `${formatarNumero(Math.max(...valores))}%, agora ${formatarNumero(valores.at(-1)!)}%. ` +
      `${this.trechos().length} rega(s) no período.`;
  });

  /** A leitura mais próxima do ponteiro, na horizontal. */
  protected apontar(evento: PointerEvent) {
    const lista = this.leituras();
    if (lista.length === 0) return;
    const caixa = (evento.currentTarget as SVGElement).getBoundingClientRect();
    const px = evento.clientX - caixa.left;
    let melhor = 0;
    let menor = Infinity;
    lista.forEach((l, i) => {
      const distancia = Math.abs(this.x(Date.parse(l.medidaEm)) - px);
      if (distancia < menor) [melhor, menor] = [i, distancia];
    });
    this.indice.set(menor < 40 ? melhor : null);
  }
}
