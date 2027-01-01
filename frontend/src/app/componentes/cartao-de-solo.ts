import { Component, ElementRef, afterNextRender, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { FazendaStore } from '../dados/fazenda.store';
import { formatarNumero } from '../dados/formatos';
import { LIMITES_PADRAO } from '../dados/limites';
import { MediaDosSensores, irrigadorLigado, phMedio, umidadeMedia } from '../dados/mesclagem';
import { Irrigador, Sensor, Solo } from '../dados/modelos';
import { Pendencia } from '../dados/pendencias';
import { AbaDeAvisos } from './aba-de-avisos';
import { BolhasDaAgua } from './bolhas-da-agua';
import { BotoesDeRega } from './botoes-de-rega';
import { CuboDeTerra } from './cubo-de-terra';
import { IconeDeEstado } from './icone-de-estado';
import { SuperficieDaAgua } from './superficie-da-agua';
import { descreverSensores, linhaDaRega, progressoDaRega, situacaoDaUmidade, situacaoDoPh } from './situacao';

/**
 * Um solo na visão da fazenda, como um aparelho num app de casa: no topo, o cubo de terra com a
 * umidade e o que está nele (a planta da cultura, a linha de gotejamento e os sensores, apagados quando estão sem sinal); embaixo, o nome, as medidas e os botões de rega do irrigador dele, se tiver um. Enquanto rega, a mangueira espalha jatos
 * na grama e o palco do cubo vira uma caixa enchendo de água com bolhas: vazia quando a rega liga, cheia quando ela
 * desliga. A água fica só no palco; os dados e os botões não mudam de cor.
 *
 * Um solo pode ter sensores de umidade, de pH ou dos dois, e as medidas têm o mesmo peso: lado a lado, cada
 * uma com a sua situação. Com uma só, uma nota ocupa a outra metade. Sem umidade, o cubo fica sem o nível de água.
 *
 * O bloco é uma carta entre duas outras. Quem precisa de alguém ganha uma aba por trás do palco, com os motivos;
 * ela ocupa o vazio acima do cubo, e o bloco fica do mesmo tamanho, com ou sem aviso. Embaixo, sempre à vista,
 * sai a bandeja da rega, que a água enche de lado a lado.
 */
@Component({
  selector: 'app-cartao-de-solo',
  imports: [AbaDeAvisos, BolhasDaAgua, BotoesDeRega, CuboDeTerra, IconeDeEstado, RouterLink, SuperficieDaAgua],
  template: `
    <article [class]="classes()" [style.--cheio]="cheio()">
      <a class="topo" [routerLink]="['/solos', solo().id]">
        <app-aba-de-avisos class="aba" [avisos]="pendencias()" />
        <!-- O cubo é enfeite: o número ao lado do nome diz a mesma coisa -->
        <span class="palco">
          <span class="agua" aria-hidden="true">
            <app-bolhas-da-agua [ativa]="regando()" />
            <app-superficie-da-agua class="onda" [ativa]="regando()" />
          </span>
          <app-cubo-de-terra [umidade]="umidade().valor" [regando]="regando()" [progresso]="progresso()"
                             [detalhado]="true" [comLimites]="false" [comNumeros]="false" [comIrrigador]="irrigador() !== null"
                             [sensores]="grandezas()" [semSinal]="semSinal()" [cultura]="solo().cultura" />
        </span>
        <span class="cabeca">
          <span class="nome">{{ solo().nome }}@if (solo().cultura; as c) { <span class="sr-only">, plantado com {{ c.toLowerCase() }}</span> }</span>
        </span>
        <span class="medidas">
          @for (m of medidas(); track m.rotulo) {
            <span class="medida">
              <span class="rotulo">{{ m.rotulo }}</span>
              <span class="valor">{{ m.valor }}</span>
              <span [class]="'situacao tom-' + m.situacao.tom">
                <app-icone-de-estado [tom]="m.situacao.tom" />
                {{ m.situacao.curto }}
              </span>
              @if (m.falta) { <span class="sr-only">{{ m.falta }}</span> }
            </span>
          }
          @if (nota(); as n) { <span class="nota">{{ n }}</span> }
        </span>
      </a>

      <div class="acao">
        @if (irrigador(); as i) {
          <app-botoes-de-rega [irrigadorId]="i.id" [nome]="solo().nome" [online]="i.online" [comFalha]="false" [bandeja]="true" />
          <!-- Uma linha só, reservada, para o bloco não crescer quando o retorno aparece. O leitor de tela ouve o texto inteiro -->
          <p class="retorno" role="status" [title]="linha()?.texto ?? ''">
            @if (linha(); as l) { <span [class]="'curto tom-' + l.tom" aria-hidden="true" [animate.enter]="pronto ? 'surgindo' : ''" animate.leave="sumindo">{{ l.curto }}</span><span class="sr-only">{{ l.texto }}</span> }
          </p>
        } @else {
          <p class="sem-irrigador">
            Sem irrigador.
            <a routerLink="/cadastro" [queryParams]="{ solo: solo().id }" [attr.aria-label]="'Associar um irrigador a ' + solo().nome">Associar</a>
          </p>
        }
      </div>
    </article>
  `,
  styles: `
    :host { display: block; height: 100%; }

    article {
      position: relative;
      isolation: isolate;
      /* Recorta o palco nos cantos redondos. clip, e não hidden: um bloco "hidden" ainda rola
         quando um botão dentro dele recebe o foco */
      overflow: clip;
      display: grid;
      /* minmax: um texto comprido leva reticências em vez de alargar o bloco */
      grid-template: 1fr auto / minmax(0, 1fr);
      height: 100%;
      min-height: 15rem;
      border-radius: var(--raio-bloco);
      background: var(--painel);
      box-shadow: var(--sombra);
    }

    /* A aba de quem precisa de alguém. O palco é recortado para ela aparecer, sem mudar de tamanho. */
    article {
      /* 0 ou 1, vezes a duração do que a aba faz: ao entrar na tela, ela já aparece no lugar */
      --vivo: 0;
      --aba: 0px;
      /* O recorte do palco e a sombra dele andam juntos: ao abrir, passam um pouco do ponto e voltam */
      --andar: calc(440ms * var(--vivo)) cubic-bezier(0.45, 0, 0.15, 1);
    }
    .pede-atencao, .pede-critico { --aba: 2.1rem; --andar: calc(560ms * var(--vivo)) cubic-bezier(0.3, 1.4, 0.5, 1); }
    :host(.pronto) article { --vivo: 1; }
    /* A parte à vista da bandeja da rega */
    article { --altura-da-bandeja: 3.9rem; }
    .aba {
      position: absolute;
      inset: 0 0 auto;
      height: 2.1rem;
      padding: 0 1.2rem;
      color: var(--tinta-na-aba);
      /* Continua por trás dos cantos redondos do palco, sem emenda */
      box-sizing: content-box;
      padding-bottom: var(--raio-bloco);
    }
    /* A sombra do palco na aba, que fica parecendo uma carta debaixo do bloco. Ela mora aqui porque o recorte
       do palco cortaria a dele. Começa 1px para dentro, para não sobrar um fio claro entre os dois. */
    .aba::after {
      content: '';
      position: absolute;
      inset: 1px 0 auto;
      transform: translateY(var(--aba));
      transition: transform var(--andar);
      height: calc(var(--raio-bloco) * 2);
      border-radius: var(--raio-bloco) var(--raio-bloco) 0 0;
      box-shadow: var(--sombra-na-aba);
    }

    .agua {
      position: absolute;
      inset: auto 0 0;
      z-index: -1;
      height: 0;
      background: linear-gradient(var(--enchendo-agua), var(--enchendo-agua-funda));
      /* Quando a rega acaba, os jatos secam e só então ela escoa, com as ondas ainda correndo */
      transition: height 1.4s cubic-bezier(0.5, 0, 0.25, 1) 0.4s;
    }
    /* Um pouco de água desde o primeiro segundo, para a caixa já parecer enchendo.
       O relógio anda de segundo em segundo; a transição linear de 1 s liga um passo ao outro. */
    .regando .agua {
      height: calc((100% - var(--aba)) * (0.05 + var(--cheio, 0) * 0.0095));
      transition: height 1s linear;
    }
    /* A superfície (app-superficie-da-agua) aparece com a rega e some depois que a água escoa */
    .onda {
      opacity: 0;
      transition: opacity 400ms var(--curva) 1.6s;
    }
    .regando .onda {
      opacity: 1;
      transition: opacity 220ms var(--curva);
    }

    /* A carta do meio. No pé dela fica o lugar do retorno da rega, que é desenhado por cima */
    .topo {
      container-type: inline-size;
      position: relative;
      z-index: 1;
      display: grid;
      align-content: start;
      padding: 0 1.2rem 2.1rem;
      color: inherit;
      text-decoration: none;
      border-radius: var(--raio-bloco);
      background: var(--painel);
      box-shadow: var(--sombra-na-bandeja);
    }
    .topo:focus-visible { outline-offset: -3px; }

    /* O palco do cubo, na largura do bloco: a ponta de baixo do cubo some na linha que separa os dados.
       Ele isola o empilhamento, para a água (-1) ficar atrás do cubo e na frente do fundo. */
    .palco {
      position: relative;
      isolation: isolate;
      grid-column: 1 / -1;
      display: block;
      height: 13.5rem;
      margin: 0 -1.2rem 0.85rem;
      padding-top: 3rem;
      overflow: clip;
      border-bottom: 1px solid var(--linha);
      background: var(--painel);
      /* Quando a rega acaba, o fundo azul espera a água escoar antes de voltar ao do bloco */
      transition: background-color 600ms var(--curva) 1.4s, clip-path var(--andar);
      clip-path: inset(var(--aba) 0 0 round var(--raio-bloco) var(--raio-bloco) 0 0);
    }
    .palco app-cubo-de-terra { width: 12rem; margin: 0 auto; }
    .regando .palco {
      background: var(--enchendo-fundo);
      transition-delay: 0s;
    }

    /* O nome fica sozinho na linha: uma etiqueta ao lado dele o quebraria em duas quando aparecesse */
    .cabeca { min-height: 1.6rem; }
    .nome {
      min-width: 0;
      font-size: 1.125rem;
      font-weight: 800;
      overflow-wrap: anywhere;
    }
    .topo:hover .nome { text-decoration: underline; text-underline-offset: 0.2em; }

    /* Umidade e pH com o mesmo peso, cada um na sua metade. Com um só, a outra metade explica o que falta. */
    .medidas {
      display: grid;
      grid-template-columns: 1fr 1fr;
      margin: 0.4rem 0 0.35rem;
    }
    .medidas > * { min-width: 0; padding-right: 0.5rem; }
    .medidas > * + * {
      padding: 0 0 0 1rem;
      border-left: 1px solid var(--linha);
    }
    .medida {
      display: grid;
      justify-items: start;
      align-content: start;
      gap: 0.1rem;
    }
    .rotulo {
      font-size: 0.875rem;
      font-weight: 600;
      color: var(--tinta-suave);
    }
    .valor {
      font-size: 2rem;
      font-weight: 800;
      letter-spacing: -0.03em;
      line-height: 1.15;
      font-variant-numeric: tabular-nums;
    }
    .situacao {
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
      font-weight: 650;
      white-space: nowrap;
      color: var(--tinta-suave);
    }
    .nota {
      display: grid;
      align-content: center;
      font-size: 0.875rem;
      line-height: 1.4;
      color: var(--tinta-suave);
    }
    /* Sem sensor nenhum, a nota é tudo o que há */
    .nota:only-child { grid-column: 1 / -1; padding: 0.35rem 0; }

    /* O que está no palco, e não ele: transparente, a aba apareceria por trás */
    .offline .medidas, .offline .palco > *, .offline .nome { opacity: 0.55; }
    .medidas, .nome, .palco app-cubo-de-terra { transition: opacity calc(420ms * var(--vivo)); }

    /* No bloco mais estreito, com três por linha, "Adequado" e "Sem leitura" ainda cabem numa linha */
    @container (max-width: 270px) {
      .medidas > * { padding-right: 0; }
      .medidas > * + * { padding-left: 0.75rem; }
      .situacao { gap: 0.25rem; font-size: 0.875rem; line-height: 1.7; }
    }

    /* Começa atrás dos cantos redondos do bloco, para não aparecer um vão neles */
    .acao { position: relative; margin-top: calc(-1 * var(--raio-bloco)); }
    .sem-irrigador {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      height: calc(var(--raio-bloco) + var(--altura-da-bandeja));
      padding: var(--raio-bloco) 1.2rem 0;
      background: var(--painel-2);
      font-size: 0.875rem;
      color: var(--tinta-suave);
    }
    .sem-irrigador a { font-weight: 700; }
    /* Por cima do pé do bloco, logo acima da bandeja. Vazio, deixa o toque passar para o link do solo */
    .retorno {
      position: absolute;
      z-index: 2;
      inset: auto 1.2rem calc(var(--altura-da-bandeja) + 0.65rem);
      font-size: 0.8125rem;
      font-weight: 600;
      min-height: 1lh;
      pointer-events: none;
    }
    .retorno > .curto { pointer-events: auto; display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .tom-bom { color: var(--bom); }
    .tom-critico { color: var(--critico); }
    .tom-atencao { color: var(--atencao); }
    .tom-andamento { color: var(--agua); }

    @media (prefers-reduced-motion: reduce) {
      .agua, .regando .agua, .palco, .aba::after { transition: none; }
    }

    /* Em uma coluna só, o bloco não precisa reservar altura */
    @media (max-width: 600px) {
      article { min-height: 0; }
    }
  `,
})
export class CartaoDeSolo {
  private readonly store = inject(FazendaStore);

  readonly solo = input.required<Solo>();
  /** Nulo num solo que só mede. */
  readonly irrigador = input<Irrigador | null>(null);
  readonly sensoresDoSolo = input.required<readonly Sensor[]>();
  readonly agora = input.required<number>();
  readonly validadeMs = input(120_000);
  readonly limites = input(LIMITES_PADRAO);
  /** O que este solo pede, do mais grave para o menos. */
  readonly pendencias = input<readonly Pendencia[]>([]);

  /** Depois da primeira vez na tela: o que já estava lá não chega animado. */
  protected pronto = false;

  constructor() {
    const el: HTMLElement = inject(ElementRef).nativeElement;
    afterNextRender(() => {
      this.pronto = true;
      // Dois quadros: no primeiro, o navegador ainda pode partir do bloco sem a aba
      requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('pronto')));
    });
  }

  protected readonly umidade = computed(() => umidadeMedia(this.sensoresDoSolo(), this.agora(), this.validadeMs()));
  protected readonly ph = computed(() => phMedio(this.sensoresDoSolo(), this.agora(), this.validadeMs()));

  protected readonly grandezas = computed(() => this.sensoresDoSolo().map((s) => s.mede));
  protected readonly semSinal = computed(() => this.sensoresDoSolo().map((s) =>
    !s.online || s.ultimaLeituraEm === null || this.agora() - Date.parse(s.ultimaLeituraEm) > this.validadeMs()));

  /** O que o solo tem de sensor, na ordem: umidade e pH. */
  protected readonly medidas = computed(() => {
    const [umidade, ph] = [this.umidade(), this.ph()];
    const juntas = umidade.total > 0 && ph.total > 0;
    // Com uma medida só, quantos sensores leram vai na nota ao lado
    const falta = (m: MediaDosSensores) => (juntas && m.usados > 0 && m.usados < m.total ? descreverSensores(m) : null);
    return [
      ...(umidade.total ? [{
        rotulo: 'Umidade',
        valor: umidade.valor === null ? '—' : `${formatarNumero(umidade.valor)}%`,
        situacao: situacaoDaUmidade(umidade.valor, this.limites().umidade),
        falta: falta(umidade),
      }] : []),
      ...(ph.total ? [{
        rotulo: 'pH do solo',
        valor: ph.valor === null ? '—' : formatarNumero(ph.valor),
        situacao: situacaoDoPh(ph.valor, this.limites().ph),
        falta: falta(ph),
      }] : []),
    ];
  });

  /** O que ocupa a outra metade quando o solo não tem as duas medidas. */
  protected readonly nota = computed(() => {
    const [umidade, ph] = [this.umidade(), this.ph()];
    if (umidade.total && ph.total) return null;
    if (umidade.total) return descreverSensores(umidade);
    if (!this.irrigador()) return ph.total ? 'Sem sensor de umidade.' : 'Nenhum sensor associado.';
    return ph.total
      ? 'Sem sensor de umidade: a regra não rega.'
      : 'Nenhum sensor associado: só rega por agendamento ou por você.';
  });

  protected readonly regando = computed(() => {
    const i = this.irrigador();
    return i !== null && irrigadorLigado(i, this.agora());
  });
  private readonly ultimoComando = computed(() => {
    const i = this.irrigador();
    return i ? this.store.ultimoComando().get(i.id) : undefined;
  });
  /** O que a linha reservada logo acima da bandeja diz. */
  protected readonly linha = computed(() => {
    const i = this.irrigador();
    return i && linhaDaRega(i, `irrigador:${i.id}` in this.store.falhas(), this.ultimoComando(), this.umidade().total > 0, this.agora());
  });

  protected readonly classes = computed(() => [
    this.regando() ? 'regando' : '',
    this.irrigador()?.online === false ? 'offline' : '',
    this.pendencias().length ? `pede-${this.pendencias()[0].tom}` : '',
  ].join(' '));

  /** Quanto da rega já passou, de 0 a 1; nulo quando não se sabe a duração. */
  protected readonly progresso = computed(() => {
    const i = this.irrigador();
    return i && progressoDaRega(i, this.ultimoComando(), this.agora());
  });

  /**
   * Quanto a caixa está cheia, de 0 a 100: a parte da rega que já passou.
   * Sem saber a duração (uma rega sem pedido conhecido), a água fica na umidade do solo.
   */
  protected readonly cheio = computed(() => {
    const progresso = this.progresso();
    const valor = progresso === null ? this.umidade().valor ?? 0 : progresso * 100;
    return Math.max(0, Math.min(100, valor));
  });
}
