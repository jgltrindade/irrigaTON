import { Component, computed, input } from '@angular/core';
import { formatarNumero } from '../dados/formatos';
import { IconeDeEstado, Tom } from './icone-de-estado';

// Geometria do perfil, em unidades do viewBox. O solo vai de FUNDO (0%) a TOPO (100%).
const TOPO = 58;
const FUNDO = 238;
const ALTURA = FUNDO - TOPO;

/**
 * O solo em corte: a parte úmida do solo sobe e desce com a leitura,
 * com as marcas da umidade mínima e crítica desenhadas na própria terra.
 */
@Component({
  selector: 'app-medidor-de-solo',
  imports: [IconeDeEstado],
  template: `
    <figure class="medidor">
      <svg viewBox="0 0 300 260" role="img" [attr.aria-label]="descricao()">
        <defs>
          <clipPath id="perfil-do-solo">
            <rect x="24" y="56" width="152" height="182" />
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

        <g clip-path="url(#perfil-do-solo)">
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

        <!-- o corte do terreno: laterais e fundo; em cima, a superfície com capim -->
        <path class="perfil" d="M24 56 V238 H176 V56" />
        <path class="superficie" d="M14 56 H186" />
        <path class="capim" d="M34 56 l-4 -10 M38 56 l1 -13 M42 56 l5 -9 M146 56 l-5 -9 M151 56 l0 -12 M155 56 l4 -10 M162 56 l3 -7" />

        @for (marca of marcas(); track marca.nome) {
          <line class="marca-fora" x1="176" x2="196" [attr.y1]="marca.y" [attr.y2]="marca.y" />
          <text class="rotulo" x="202" [attr.y]="marca.y + 4">{{ marca.texto }}</text>
        }
      </svg>

      <figcaption>
        <p class="valor">{{ valor() }}</p>
        <p class="legenda">{{ legenda() }}</p>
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
  readonly legenda = input('umidade média do solo');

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
    if (u === null) return 'Solo sem leitura recente de umidade';
    return `Solo com ${formatarNumero(u)}% de umidade. Mínima ${this.minima()}%, crítica ${this.critica()}%.` +
      (this.bombaLigada() ? ' O irrigador está regando.' : '');
  });
}
