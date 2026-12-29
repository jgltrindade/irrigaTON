import { Component, computed, input } from '@angular/core';
import { formatarHoraCurta, formatarNumero } from '../dados/formatos';
import { Previsao } from '../dados/modelos';

const HORA = 3_600_000;

export interface MarcaDaRegua {
  id: number | string;
  em: string;
  nome: string;
  detalhe: string;
  /** "hoje às 18:00", para a que fica além da régua. */
  quando: string;
}

/**
 * As próximas horas da fazenda numa régua: a janela de chuva prevista, hachurada,
 * e cada rega agendada como uma marca de água no horário dela.
 */
@Component({
  selector: 'app-regua-do-dia',
  template: `
    <figure>
      <figcaption class="sr-only">
        Próximas {{ horas() }} horas.
        @if (chuva(); as c) { Chuva prevista: {{ c.texto }}. }
        @for (m of marcas(); track m.id) { {{ m.hora }}, {{ m.nome }}: {{ m.detalhe }}. }
        @empty { Nenhuma rega agendada. }
      </figcaption>

      <div class="faixa" aria-hidden="true">
        @if (chuva(); as c) {
          <div class="chuva" [style.width.%]="c.fim">
            <span>{{ c.texto }}</span>
          </div>
        }
        @else { <span class="sem-previsao">sem previsão de chuva</span> }
        @for (h of horasMarcadas(); track h.em) {
          <span class="hora" [class.par]="h.par" [class.perto]="h.x < 7" [class.perto-estreito]="h.x < 13" [style.left.%]="h.x">{{ h.rotulo }}</span>
        }
        @for (m of marcas(); track m.id) { <span class="rega" [style.left.%]="m.x"></span> }
        <span class="agora">agora</span>
      </div>

      <ol class="regas" [style.--linhas]="linhas().larga" [style.--linhas-estreita]="linhas().estreita">
        @for (m of marcas(); track m.id) {
          <li [style.left.%]="m.x" [style.--x]="m.x" [style.--linha]="m.linha" [style.--linha-estreita]="m.linhaEstreita" [class.fim]="m.x > 50" tabindex="0"
              [attr.aria-label]="m.hora + ', ' + m.nome + ': ' + m.detalhe">
            <time [attr.datetime]="m.em">{{ m.hora }}</time>
            <span class="dica" role="tooltip">{{ m.nome }}<br />{{ m.detalhe }}</span>
          </li>
        }
      </ol>
      @if (depois(); as d) {
        <p class="depois" [class.linha-propria]="depoisNaLinhaPropria()">Depois: {{ d }}</p>
      }
    </figure>
  `,
  styles: `
    :host { display: block; min-width: 0; }
    figure { margin: 0; position: relative; padding-bottom: 0.25rem; }

    /* A régua em si: uma faixa de terra fina, com as horas cravadas */
    .faixa {
      position: relative;
      height: 2.75rem;
      border-bottom: 2px solid var(--tinta);
    }
    .chuva {
      position: absolute; left: 0; bottom: 0; height: 100%;
      background:
        repeating-linear-gradient(135deg, transparent 0 5px, color-mix(in srgb, var(--agua) 28%, transparent) 5px 7px),
        color-mix(in srgb, var(--agua-clara) 55%, transparent);
      border-top: 2px solid var(--agua);
      border-radius: 3px 3px 0 0;
    }
    .chuva span {
      position: absolute; right: 0.4rem; top: 0.3rem;
      font-size: 0.8125rem; font-weight: 600; white-space: nowrap;
      padding: 0 0.3rem; border-radius: 3px;
      background: var(--pedra);
    }
    .sem-previsao { position: absolute; left: 0.5rem; top: 0.3rem; font-size: 0.8125rem; color: var(--tinta-suave); }
    .agora {
      position: absolute; left: 0; bottom: -1.45rem;
      font-size: 0.75rem; font-weight: 650;
    }
    .agora::before {
      content: ''; position: absolute; left: 0; bottom: 1.45rem;
      width: 2px; height: 3.1rem; background: var(--tinta);
    }
    .hora {
      position: absolute; bottom: -1.45rem; transform: translateX(-50%);
      font-size: 0.75rem; color: var(--tinta-suave);
    }
    .hora::before {
      content: ''; position: absolute; left: 50%; bottom: 1.45rem;
      width: 1px; height: 0.45rem; background: var(--tinta-suave);
    }
    /* As horas cheias ímpares só como risco, para os rótulos respirarem */
    .hora:not(.par), .hora.perto { color: transparent; }

    /* As regas agendadas, abaixo da régua, cada uma no seu horário */
    .regas { list-style: none; margin: 1.6rem 0 0; padding: 0; position: relative; height: calc(var(--linhas) * 1.6rem - 0.1rem); container-type: inline-size; }
    /* A marca da rega atravessa a régua no horário dela, por cima da chuva */
    .rega { position: absolute; bottom: -2px; width: 2px; height: calc(100% + 2px); margin-left: -1px; background: var(--agua); }
    .rega::after { content: ''; position: absolute; top: -3px; left: -3px; width: 8px; height: 8px; border-radius: 50%; background: var(--agua); }
    .regas li {
      position: absolute; top: calc(var(--linha) * 1.6rem); transform: translateX(-1px);
      padding-left: 0.35rem; border-left: 2px solid var(--agua);
      line-height: 1.3;
      font-weight: 650; font-size: 0.875rem; cursor: default;
      border-radius: 3px;
    }
    .dica {
      position: absolute; top: calc(100% + 0.35rem); left: 0; z-index: 2;
      /* Nunca passa da borda da régua: escondida, ela ainda conta na largura da página */
      width: max-content; max-width: min(16rem, calc((100 - var(--x)) * 1cqi));
      padding: 0.45rem 0.6rem; border-radius: 4px;
      background: var(--tinta); color: var(--pedra);
      font-size: 0.8125rem; font-weight: 500; line-height: 1.35;
      visibility: hidden;
    }
    .regas li.fim .dica { left: auto; right: 0; max-width: min(16rem, calc(var(--x) * 1cqi)); }
    .regas li:hover .dica, .regas li:focus-visible .dica { visibility: visible; }

    /* O "Depois" divide a última linha das regas, alinhado à direita; desce quando uma rega está no caminho */
    .depois { font-size: 0.8125rem; color: var(--tinta-suave); text-align: right; margin-top: -1.2rem; }
    .depois.linha-propria { margin-top: 0.5rem; }

    /* Na tela estreita, o texto da chuva sai de dentro da faixa e fica por cima dela */
    @media (max-width: 560px) {
      figure { padding-top: 1.4rem; }
      .chuva span { top: -1.5rem; left: 0; right: auto; padding: 0; background: none; }
      .sem-previsao { top: -1.5rem; left: 0; }
      .hora.perto-estreito { color: transparent; }
      .regas { height: calc(var(--linhas-estreita) * 1.6rem - 0.1rem); }
      .regas li { top: calc(var(--linha-estreita) * 1.6rem); }
      .depois { margin-top: 0.5rem; text-align: left; }
    }
  `,
})
export class ReguaDoDia {
  readonly agora = input.required<number>();
  readonly previsao = input<Previsao | null>(null);
  readonly agendadas = input<readonly MarcaDaRegua[]>([]);
  readonly horas = input(12);

  private readonly largura = computed(() => this.horas() * HORA);
  private x(ms: number) {
    return Math.min(100, Math.max(0, ((ms - this.agora()) / this.largura()) * 100));
  }

  /** As horas cheias no fuso da fazenda, a partir da próxima. */
  protected readonly horasMarcadas = computed(() => {
    const agora = this.agora();
    const minuto = Math.floor(agora / 60_000) * 60_000;
    const minutosPassados = Number(formatarHoraCurta(agora).slice(3, 5));
    const primeira = minuto - minutosPassados * 60_000 + HORA;
    const lista = [];
    for (let t = primeira; t < agora + this.largura() - HORA / 3; t += HORA) {
      const rotulo = formatarHoraCurta(t).slice(0, 2) + 'h';
      lista.push({ em: t, x: this.x(t), rotulo, par: Number(rotulo.slice(0, 2)) % 2 === 0 });
    }
    return lista;
  });

  protected readonly chuva = computed(() => {
    const p = this.previsao();
    if (!p) return null;
    const mm = formatarNumero(p.chuvaMm);
    const texto = p.chuvaMm > 0
      ? `${mm} mm de chuva${p.probabilidadeMaxima !== null ? `, até ${p.probabilidadeMaxima}%` : ''}`
      : `sem chuva${p.probabilidadeMaxima !== null ? `, ${p.probabilidadeMaxima}% de chance` : ''}`;
    return { fim: Math.min(100, (p.horas / this.horas()) * 100), texto };
  });

  /**
   * As regas dentro da janela, cada uma na primeira linha em que o horário cabe sem encostar no anterior.
   * O mesmo horário ocupa uma parte maior da régua no celular, então a tela estreita tem as linhas dela.
   */
  protected readonly marcas = computed(() => {
    const fim = this.agora() + this.largura();
    const encaixar = (folga: number) => {
      const ultimas: number[] = [];
      return (x: number) => {
        const livre = ultimas.findIndex((ultima) => x - ultima >= folga);
        const linha = livre < 0 ? ultimas.length : livre;
        ultimas[linha] = x;
        return linha;
      };
    };
    const larga = encaixar(10);
    const estreita = encaixar(19);
    return this.agendadas()
      .filter((a) => Date.parse(a.em) <= fim)
      .map((a) => {
        const x = this.x(Date.parse(a.em));
        return { ...a, x, linha: larga(x), linhaEstreita: estreita(x), hora: formatarHoraCurta(a.em) };
      });
  });

  protected readonly linhas = computed(() => ({
    larga: Math.max(1, ...this.marcas().map((m) => m.linha + 1)),
    estreita: Math.max(1, ...this.marcas().map((m) => m.linhaEstreita + 1)),
  }));

  /**
   * O texto do "Depois" ocupa a direita da última linha das regas. Uma rega dessa linha
   * depois de 40% da régua bateria nele, então ele desce para uma linha só dele.
   * No celular, o texto toma quase a linha toda e fica sempre na linha dele (veja o CSS).
   */
  protected readonly depoisNaLinhaPropria = computed(() => {
    const ultimaLinha = this.linhas().larga - 1;
    return this.marcas().some((m) => m.linha === ultimaLinha && m.x > 40);
  });

  protected readonly depois = computed(() => {
    const fim = this.agora() + this.largura();
    const proxima = this.agendadas().find((a) => Date.parse(a.em) > fim);
    return proxima ? `${proxima.nome}, ${proxima.quando}` : null;
  });
}
