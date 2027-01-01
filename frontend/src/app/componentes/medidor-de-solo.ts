import { Component, computed, input } from '@angular/core';
import { formatarMedida, formatarNumero } from '../dados/formatos';
import { LIMITES_PADRAO, descreverUmidade } from '../dados/limites';
import { Grandeza } from '../dados/modelos';
import { BolhasDaAgua } from './bolhas-da-agua';
import { CuboDeTerra } from './cubo-de-terra';
import { EscalaDePh } from './escala-de-ph';
import { IconeDeEstado, Tom } from './icone-de-estado';
import { situacaoDaUmidade, situacaoDoPh } from './situacao';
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
 * Enquanto a bomba está ligada, a mangueira espalha jatos, a água desce da grama e o fundo atrás do cubo enche
 * de água com bolhas, como o bloco da Fazenda: vazio quando a rega liga, cheio quando ela desliga. Embaixo, por cima da ponta do cubo, o número,
 * a situação, a leitura de cada sensor e a legenda das linhas dos limites do solo.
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
                           [caixa]="caixa" [limites]="limites().umidade" [comLimites]="!soPh()" [comIrrigador]="comIrrigador()"
                           [sensores]="grandezas()" [semSinal]="semSinal()" [cultura]="cultura()" [rotulo]="descricao()" />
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
            <app-escala-de-ph [valor]="ph()" [faixa]="limites().ph" [corrigeAbaixo]="corrige().abaixo" [corrigeAcima]="corrige().acima" />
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
            @if (limites().umidade.maxima !== null) { <span><i aria-hidden="true"></i>{{ numero(limites().umidade.maxima!) }}% máxima</span> }
            <span><i aria-hidden="true"></i>{{ numero(limites().umidade.minima) }}% mínima</span>
            <span><i aria-hidden="true"></i>{{ numero(limites().umidade.critica) }}% crítica</span>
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
  readonly limites = input(LIMITES_PADRAO);
  readonly bombaLigada = input(false);
  /** Quanto da rega já passou, de 0 a 100; nulo quando não se sabe a duração. */
  readonly cheio = input<number | null>(null);
  readonly online = input(true);
  /** Falso num solo que só mede. */
  readonly comIrrigador = input(true);
  /** O que está plantado, para o cubo desenhar. */
  readonly cultura = input<string | null>(null);
  readonly legenda = input('umidade média do solo');
  readonly sensores = input<readonly LeituraDoSensor[]>([]);

  /** A média dos sensores de pH; nula sem leitura recente. Só aparece se houver algum. */
  readonly ph = input<number | null>(null);
  readonly legendaDoPh = input('');
  /** De onde em diante a rega corrige o pH. */
  readonly corrige = input<{ abaixo: number | null; acima: number | null }>({ abaixo: null, acima: null });

  /** O palco daqui, em unidades do cubo: a altura do desenho, sem os 10cqi da ponta de baixo, mais o respiro do alto. */
  protected readonly caixa = { altura: 270, abaixo: 37 };

  protected readonly numero = formatarNumero;
  protected readonly medida = formatarMedida;

  protected readonly grandezas = computed(() => this.sensores().map((s) => s.mede));
  protected readonly semSinal = computed(() => this.sensores().map((s) => s.fora));
  protected readonly temPh = computed(() => this.grandezas().includes('Ph'));
  /** O solo só tem sensores de pH: nada de umidade a mostrar. */
  protected readonly soPh = computed(() => this.temPh() && !this.grandezas().includes('Umidade'));
  protected readonly situacaoPh = computed(() => situacaoDoPh(this.ph(), this.limites().ph));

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
    if (u !== null && this.bombaLigada()) return { tom: 'andamento', texto: 'Regando agora' };
    return situacaoDaUmidade(u, this.limites().umidade);
  });

  protected readonly descricao = computed(() => {
    const u = this.umidade();
    const regando = this.bombaLigada() ? ' O irrigador está regando.' : '';
    if (this.soPh()) return `Solo sem sensor de umidade.${regando}`;
    if (u === null) return 'Solo sem leitura recente de umidade';
    return `Solo com ${formatarNumero(u)}% de umidade. Limites: ${descreverUmidade(this.limites().umidade)}.${regando}`;
  });
}
