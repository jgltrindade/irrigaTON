import { Component, computed, input } from '@angular/core';
import { formatarNumero } from '../dados/formatos';
import { IconeDeEstado, Tom } from './icone-de-estado';

// Geometria do vaso, em unidades do viewBox. O solo vai de FUNDO (0%) a TOPO (100%).
const TOPO = 58;
const FUNDO = 238;
const ALTURA = FUNDO - TOPO;

/**
 * O vaso em corte: a parte úmida do solo sobe e desce com a leitura,
 * com as marcas da umidade mínima e crítica desenhadas na própria terra.
 */
@Component({
  selector: 'app-medidor-de-solo',
  imports: [IconeDeEstado],
  template: `
    <figure class="medidor">
      <svg viewBox="0 0 300 260" role="img" [attr.aria-label]="descricao()">
        <defs>
          <clipPath id="interior-do-vaso">
            <path d="M28 52 H172 L154 238 H46 Z" />
          </clipPath>
          <pattern id="graos" width="9" height="9" patternUnits="userSpaceOnUse">
            <circle cx="2" cy="3" r="0.9" class="grao" />
            <circle cx="6.5" cy="7" r="0.7" class="grao" />
          </pattern>
        </defs>

        @if (bombaLigada()) {
          <g class="rega" aria-hidden="true">
            <path class="bico" d="M84 6 H124 V14 H108 V26 H100 V14 H84 Z" />
            @for (gota of [0, 1, 2]; track gota) {
              <path class="gota" [style.animation-delay.ms]="gota * 280" d="M104 30 q-4 6 0 9 q4 -3 0 -9 Z" />
            }
          </g>
        }

        <g clip-path="url(#interior-do-vaso)">
          <rect class="terra-seca" x="0" y="0" width="200" height="260" />
          <g class="umida" [style.transform]="'translateY(' + deslocamento() + 'px)'">
            <rect class="terra-molhada" x="0" [attr.y]="TOPO" width="200" height="400" />
            <rect class="frente" x="0" [attr.y]="TOPO - 1.5" width="200" height="3" />
          </g>
          <rect x="0" y="0" width="200" height="260" fill="url(#graos)" />

          @for (marca of marcas(); track marca.nome) {
            <line class="marca" x1="0" x2="200" [attr.y1]="marca.y" [attr.y2]="marca.y" />
          }
        </g>

        <path class="vaso" d="M28 52 H172 L154 238 H46 Z" />
        <rect class="borda" x="18" y="40" width="164" height="14" rx="3" />

        @for (marca of marcas(); track marca.nome) {
          <line class="marca-fora" x1="176" x2="196" [attr.y1]="marca.y" [attr.y2]="marca.y" />
          <text class="rotulo" x="202" [attr.y]="marca.y + 4">{{ marca.texto }}</text>
        }
      </svg>

      <figcaption>
        <p class="valor">{{ valor() }}</p>
        <p class="legenda">umidade do solo</p>
        <span class="estado" [class]="'estado estado-' + situacao().tom">
          <app-icone-de-estado [tom]="situacao().tom" />
          {{ situacao().texto }}
        </span>
      </figcaption>
    </figure>
  `,
  styleUrl: './medidor-de-solo.css',
})
export class MedidorDeSolo {
  protected readonly TOPO = TOPO;

  readonly umidade = input<number | null>(null);
  readonly minima = input(30);
  readonly critica = input(15);
  readonly bombaLigada = input(false);
  readonly online = input(true);

  private readonly y = (pct: number) => FUNDO - (Math.min(100, Math.max(0, pct)) / 100) * ALTURA;

  protected readonly deslocamento = computed(() => this.y(this.umidade() ?? 0) - TOPO);

  protected readonly marcas = computed(() => [
    { nome: 'minima', y: this.y(this.minima()), texto: `${this.minima()}% mínima` },
    { nome: 'critica', y: this.y(this.critica()), texto: `${this.critica()}% crítica` },
  ]);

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
    if (u === null) return 'Vaso sem leitura recente de umidade';
    return `Vaso com ${formatarNumero(u)}% de umidade no solo. Mínima ${this.minima()}%, crítica ${this.critica()}%.` +
      (this.bombaLigada() ? ' A bomba está ligada.' : '');
  });
}
