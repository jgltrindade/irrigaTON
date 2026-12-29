import { Component, computed, input } from '@angular/core';
import { formatarMedida, formatarNumero } from '../dados/formatos';
import { FaixaDePh, Grandeza } from '../dados/modelos';
import { BolhasDaAgua } from './bolhas-da-agua';
import { CuboDeTerra } from './cubo-de-terra';
import { EscalaDePh } from './escala-de-ph';
import { IconeDeEstado, Tom } from './icone-de-estado';
import { situacaoDoPh } from './situacao';
import { SuperficieDaAgua } from './superficie-da-agua';

/** Um sensor do irrigador, como o medidor mostra embaixo do cubo. */
export interface LeituraDoSensor {
  id: string;
  nome: string;
  mede: Grandeza;
  valor: number | null;
  /** "há 5 s", "offline" ou "fora da média" */
  detalhe: string;
  /** Fora da média: offline ou sem leitura recente. */
  fora: boolean;
  /** A explicação completa, para quem passa o mouse. */
  explicacao: string;
}

/**
 * O cubo de terra da página do irrigador (CuboDeTerra detalhado), com a linha de gotejamento e os sensores.
 * Enquanto a bomba está ligada, o irrigador desce, a água desce da grama e o fundo atrás do cubo enche
 * de água com bolhas, como o bloco da Fazenda: vazio quando a rega liga, cheio quando ela desliga. Embaixo, por cima da ponta do cubo, o número,
 * a situação, a leitura de cada sensor e a legenda das linhas de 30% e 15%.
 *
 * Umidade e pH são independentes: aparece o que o solo tem. Com os dois, o pH vem depois da umidade, menor;
 * sozinho, ele ocupa o lugar do número principal, e o cubo fica sem o nível de água e sem as linhas da regra.
 */
@Component({
  selector: 'app-medidor-de-solo',
  imports: [BolhasDaAgua, CuboDeTerra, EscalaDePh, IconeDeEstado, SuperficieDaAgua],
  template: `
    <figure class="medidor">
      <div class="palco" [class.enchendo]="bombaLigada()" [style.--cheio]="cheioDaCaixa()">
      <span class="agua" aria-hidden="true">
        <app-bolhas-da-agua [ativa]="bombaLigada()" />
        <app-superficie-da-agua class="onda" [ativa]="bombaLigada()" />
      </span>
      <div class="desenho">
        <app-cubo-de-terra [umidade]="umidade()" [regando]="bombaLigada()" [progresso]="progresso()" [detalhado]="true"
                           [minima]="minima()" [critica]="critica()" [comLimites]="!soPh()" [comIrrigador]="comIrrigador()"
                           [sensores]="grandezas()" [rotulo]="descricao()" />
      </div>
      </div>

      <!-- Fica por cima da ponta do cubo, como se o bloco continuasse terra adentro -->
      <figcaption>
        @if (!soPh()) {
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
        }

        @if (temPh()) {
          <div class="ph" [class.junto]="!soPh()">
            <div class="leitura">
              <div>
                <p class="valor"><small>pH</small> {{ ph() === null ? '—' : numero(ph()!) }}</p>
                <p class="legenda">{{ legendaDoPh() }}</p>
              </div>
              <span [class]="'estado estado-' + situacaoPh().tom">
                <app-icone-de-estado [tom]="situacaoPh().tom" />
                {{ situacaoPh().texto }}
              </span>
            </div>
            <app-escala-de-ph [valor]="ph()" [faixa]="faixaDePh()" />
          </div>
        }

        @if (sensores().length) {
          <ol class="sensores">
            @for (s of sensores(); track s.id; let i = $index) {
              <li [class.fora]="s.fora" [class.de-ph]="s.mede === 'Ph'" [title]="s.explicacao">
                <span class="numero-do-sensor" aria-hidden="true">{{ i + 1 }}</span>
                <span class="nome">
                  {{ s.nome }}
                  <small>{{ s.detalhe }}</small>
                </span>
                <b>{{ s.valor === null ? '—' : medida(s.mede, s.valor) }}</b>
              </li>
            }
          </ol>
        }

        @if (!soPh()) {
          <p class="regra">
            <span><i aria-hidden="true"></i>{{ minima() }}% mínima</span>
            <span><i aria-hidden="true"></i>{{ critica() }}% crítica</span>
          </p>
        }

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
  /** Falso num solo que só mede. */
  readonly comIrrigador = input(true);
  readonly legenda = input('umidade média do solo');
  readonly sensores = input<readonly LeituraDoSensor[]>([]);

  /** A média dos sensores de pH; nula sem leitura recente. Só aparece se houver algum. */
  readonly ph = input<number | null>(null);
  readonly faixaDePh = input<FaixaDePh>({ minimo: 5.5, maximo: 6.5 });
  readonly legendaDoPh = input('');

  protected readonly numero = formatarNumero;
  protected readonly medida = formatarMedida;

  protected readonly grandezas = computed(() => this.sensores().map((s) => s.mede));
  protected readonly temPh = computed(() => this.grandezas().includes('Ph'));
  /** O solo só tem sensores de pH: nada de umidade a mostrar. */
  protected readonly soPh = computed(() => this.temPh() && !this.grandezas().includes('Umidade'));
  protected readonly situacaoPh = computed(() => situacaoDoPh(this.ph(), this.faixaDePh()));

  /** Quanto da rega já passou, de 0 a 1, para a água que desce da grama. */
  protected readonly progresso = computed(() => {
    const c = this.cheio();
    return c === null ? null : c / 100;
  });

  /** Sem saber a duração da rega, a água fica na umidade do solo, como no bloco da Fazenda. */
  protected readonly cheioDaCaixa = computed(() => Math.max(0, Math.min(100, this.cheio() ?? this.umidade() ?? 0)));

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
    const regando = this.bombaLigada() ? ' O irrigador está regando.' : '';
    if (this.soPh()) return `Solo sem sensor de umidade.${regando}`;
    if (u === null) return 'Solo sem leitura recente de umidade';
    return `Solo com ${formatarNumero(u)}% de umidade. Mínima ${this.minima()}%, crítica ${this.critica()}%.${regando}`;
  });
}
