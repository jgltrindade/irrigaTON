import { Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, effect, inject, input, linkedSignal, output, signal, untracked, viewChild } from '@angular/core';
import { FundoQueDesliza } from '../componentes/fundo-que-desliza';
import { IconeDeEstado } from '../componentes/icone-de-estado';
import { plantaDaCultura } from '../componentes/plantas';
import { linhaDaRega, medidasDoSolo, notaDoSolo, progressoDaRega } from '../componentes/situacao';
import { VistaDaFazenda } from '../componentes/vista-da-fazenda';
import { FazendaStore } from '../dados/fazenda.store';
import { formatarNumero } from '../dados/formatos';
import { irrigadorLigado, phMedio, semSinal, umidadeMedia } from '../dados/mesclagem';
import { Solo } from '../dados/modelos';
import { Pendencia } from '../dados/pendencias';
import { Relogio } from '../dados/relogio';
import { TemaService } from '../dados/tema';
import { SoloNaCena } from './bloco';
import { Cena, Medida } from './cena';
import { Etiqueta, separar } from './etiquetas';
import { FichaDoSolo, SoloAberto } from './ficha-do-solo';
import { escutarGestos } from './gestos';

/** Um setor com os solos dele; id nulo para os sem setor. */
export interface GrupoDaFazenda { id: number | null; nome: string; solos: readonly Solo[] }

interface Item extends SoloAberto {
  cena: SoloNaCena;
  /** O que a etiqueta diz a quem não vê o desenho. */
  fala: string;
}

/**
 * A fazenda inteira em 3D: cada solo é um bloco de terra em cima da água que tem, então quanto mais alto, mais água
 * (ou maior o pH). Gira com um dedo, aproxima e anda com dois. Tocar num solo tira o bloco do chão e abre a ficha
 * dele, com as medidas e a rega.
 *
 * É outro jeito de ver os mesmos solos dos cards, com os mesmos setores e filtros da página. O desenho é enfeite
 * para quem usa leitor de tela ou teclado: as etiquetas são botões de verdade, na ordem dos setores.
 */
@Component({
  selector: 'app-fazenda-3d',
  imports: [FichaDoSolo, FundoQueDesliza, IconeDeEstado],
  template: `
    <canvas #tela aria-hidden="true"></canvas>

    <div class="etiquetas" role="group" aria-label="Solos da fazenda" [class.longe]="longe()" [class.miudas]="miudas()" [attr.inert]="aberto() ? '' : null">
      @for (i of itens(); track i.solo.id) {
        <button type="button" class="rotulo" [attr.data-solo]="i.solo.id" [attr.aria-label]="i.fala"
                [attr.inert]="acesos().has(i.solo.id) ? null : ''" (click)="abrir(i.solo.id)">
          <span [class]="'pilula ' + (i.avisos[0]?.tom ?? '')">
            @if (i.avisos.length) { <app-icone-de-estado tom="atencao" /> }
            <span class="nome">{{ i.solo.nome }}</span>
            <span class="numero">{{ numero(i.cena) }}</span>
          </span>
        </button>
      }
    </div>

    <div class="embaixo" [class.com-ficha]="aberto()" #embaixo>
      @if (aberto(); as a) {
        <app-ficha-do-solo [aberto]="a" (fechar)="fechar()" />
      } @else {
        <div class="controles">
          <p class="dica" role="status">{{ dica() }}</p>
          <div class="fileira">
            <button type="button" class="redondo" aria-label="Girar" title="Girar" (click)="cena()?.girarUmQuarto()">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.6-5.9M20 3v4.5h-4.5" /></svg>
            </button>
            <div class="medida" appFundoQueDesliza role="group" aria-label="O que a altura mostra">
              <button type="button" [attr.aria-pressed]="medida() === 'umidade'" (click)="medida.set('umidade')">Umidade</button>
              <button type="button" [attr.aria-pressed]="medida() === 'ph'" (click)="medida.set('ph')">pH</button>
            </div>
            @let simplificar = vista.simples() ? 'Ver detalhes' : 'Simplificar';
            <button type="button" class="redondo simplificar" [attr.aria-label]="simplificar" [title]="simplificar" (click)="vista.simplificar(!vista.simples())">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                @if (vista.simples()) { <path d="M4 7h16M4 12h16M4 17h16" /> } @else { <path d="M4 7h16M7 12h10M10 17h4" /> }
              </svg>
              <span aria-hidden="true">{{ simplificar }}</span>
            </button>
            @if (mexida()) {
              <button type="button" class="redondo" aria-label="Ver a fazenda inteira" title="Ver a fazenda inteira" (click)="voltar()">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" /></svg>
              </button>
            } @else {
              <button type="button" class="redondo" aria-label="Aproximar" title="Aproximar" (click)="cena()?.aproximar(1.6, true)">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
              </button>
            }
          </div>
        </div>
      }
    </div>
  `,
  styleUrl: './fazenda-3d.css',
  host: { '(document:keydown.escape)': 'aberto() && fechar()' },
})
export class Fazenda3d {
  private readonly store = inject(FazendaStore);
  private readonly agora = inject(Relogio).agora;
  private readonly tema = inject(TemaService).tema;
  private readonly injector = inject(Injector);
  private readonly el: HTMLElement = inject(ElementRef).nativeElement;
  protected readonly vista = inject(VistaDaFazenda);

  /** Todos os setores com algum solo, na ordem da página. */
  readonly grupos = input.required<readonly GrupoDaFazenda[]>();
  /** Os solos que passam no setor e no filtro da página. */
  readonly acesos = input.required<ReadonlySet<number>>();
  /** A aba de setor da página. */
  readonly foco = input.required<number | 'soltos' | 'todos'>();
  /** A pessoa pediu a fazenda inteira de volta. */
  readonly verTudo = output<void>();

  protected readonly medida = signal<Medida>('umidade');
  /** Ao trocar de setor, o solo aberto fecha. */
  private readonly escolhido = linkedSignal<unknown, number | null>({ source: this.foco, computation: () => null });

  private readonly tela = viewChild.required<ElementRef<HTMLCanvasElement>>('tela');
  private readonly embaixo = viewChild.required<ElementRef<HTMLElement>>('embaixo');
  protected readonly cena = signal<Cena | null>(null);
  private readonly cobertura = signal({ coberto: 0, aoLado: 0 }, { equal: (a, b) => a.coberto === b.coberto && a.aoLado === b.aoLado });
  /** O que a câmera mostra agora: de longe, as etiquetas só têm o número; de muito longe, só as com aviso aparecem. */
  protected readonly longe = signal(true);
  protected readonly miudas = signal(false);
  protected readonly mexida = signal(false);

  private readonly avisos = computed(() => {
    const mapa = new Map<number, Pendencia[]>();
    for (const p of this.store.pendencias()) if (p.soloId !== null) mapa.set(p.soloId, [...(mapa.get(p.soloId) ?? []), p]);
    return mapa;
  });

  private readonly setores = computed(() => this.grupos().filter((g) => g.solos.length).map((g) => ({ ...g, itens: g.solos.map((s) => this.ler(s, g.nome)) })));
  protected readonly itens = computed(() => this.setores().flatMap((g) => g.itens));
  protected readonly aberto = computed(() => this.itens().find((i) => i.solo.id === this.escolhido()) ?? null);

  protected readonly dica = computed(() => {
    if (!this.acesos().size) return this.foco() === 'todos' ? 'Nenhum solo aparece com esse filtro' : 'Nenhum solo para mostrar neste setor';
    return this.medida() === 'umidade' ? 'Quanto mais alto, mais água' : 'Quanto mais alto, maior o pH';
  });

  constructor() {
    const destruir = inject(DestroyRef);
    afterNextRender(() => {
      const contexto = this.tela().nativeElement.getContext('2d');
      // Sem canvas não há desenho, mas as etiquetas, a ficha e a rega continuam funcionando
      if (!contexto) return;
      const cena = new Cena(this.tela().nativeElement, contexto, () => this.acompanhar(cena));
      const ouvir = new AbortController();
      escutarGestos(this.el, {
        girar: (dx, dy) => cena.girar(dx, dy),
        levar: (dx, dy) => cena.levar(dx, dy),
        aproximar: (vezes) => cena.aproximar(vezes),
        soltar: () => cena.soltar(),
        tocar: (x, y) => this.tocar(cena.solo(x, y)),
      }, ouvir.signal);

      const tamanhos = new ResizeObserver(() => {
        this.medirCobertura();
        cena.medir();
      });
      tamanhos.observe(this.el);
      const pe = new ResizeObserver(() => this.medirCobertura());
      pe.observe(this.embaixo().nativeElement);
      // Os números dos sensores usam a fonte da página
      void document.fonts?.ready.then(() => cena.repintar());
      this.cena.set(cena);
      destruir.onDestroy(() => {
        ouvir.abort();
        tamanhos.disconnect();
        pe.disconnect();
        cena.parar();
      });
    });

    effect(() => this.cena()?.receber(this.setores().map((g) => g.itens.map((i) => i.cena))));
    effect(() => {
      const foco = this.foco();
      const setor = foco === 'todos' ? -1 : this.setores().findIndex((g) => g.id === (foco === 'soltos' ? null : foco));
      this.cena()?.escolher({
        aberto: this.aberto()?.solo.id ?? null, setor: setor < 0 ? null : setor, acesos: this.acesos(),
        medida: this.medida(), simples: this.vista.simples(), ...this.cobertura(),
      });
    });
    effect(() => {
      this.tema();
      // O tema vai para o <html> num efeito do serviço, que pode rodar depois deste
      untracked(() => requestAnimationFrame(() => this.cena()?.repintar()));
    });
  }

  protected numero(s: SoloNaCena): string {
    if (this.medida() === 'umidade') return s.umidade === null ? '—' : `${Math.round(s.umidade)}%`;
    return s.ph === null ? '—' : formatarNumero(s.ph);
  }

  protected abrir(id: number) {
    this.escolhido.set(id);
    afterNextRender(() => this.el.querySelector<HTMLElement>('app-ficha-do-solo section')?.focus({ preventScroll: true }), { injector: this.injector });
  }

  /** Fecha a ficha, e o foco volta para a etiqueta de onde ela saiu. */
  protected fechar() {
    const id = this.escolhido();
    this.escolhido.set(null);
    afterNextRender(() => this.el.querySelector<HTMLElement>(`.rotulo[data-solo="${id}"]`)?.focus({ preventScroll: true }), { injector: this.injector });
  }

  /** Um toque no desenho: abre o solo, passa de um para outro ou, no mesmo ou fora de todos, fecha. */
  private tocar(id: number | null) {
    const aberto = this.escolhido();
    if (id !== null && id !== aberto && (aberto !== null || this.acesos().has(id))) this.abrir(id);
    else if (aberto !== null) this.fechar();
  }

  /** Os botões e a ficha ficam no pé da cena. Se ela é larga, os botões vão para um canto, onde não cobrem nada, e a
      ficha, para a direita, ao lado do bloco. */
  private medirCobertura() {
    const e = this.embaixo().nativeElement;
    const estreito = e.offsetWidth < this.el.offsetWidth;
    if (estreito && !e.classList.contains('com-ficha')) return this.cobertura.set({ coberto: 0, aoLado: 0 });
    // O alto dos botões é só o fundo que some, e o da ficha, o vão da aba de avisos: a cena pode chegar até ali
    const vao = 24;
    this.cobertura.set(estreito ? { coberto: 0, aoLado: this.el.offsetWidth - e.offsetLeft } : { coberto: e.offsetHeight - vao, aoLado: 0 });
  }

  protected voltar() {
    this.cena()?.verTudo();
    this.verTudo.emit();
  }

  /** Depois de cada quadro, leva as etiquetas para cima dos blocos delas, sem uma tapar a outra. */
  private acompanhar(cena: Cena) {
    const { zoom, inteira } = cena.camera;
    this.longe.set(!cena.camera.nomesCabem(this.itens().length));
    this.miudas.set(zoom < 24);
    this.mexida.set(!inteira);
    const pilulas: HTMLElement[] = [];
    const lugares: Etiqueta[] = [];
    for (const e of this.el.querySelectorAll<HTMLElement>('.rotulo')) {
      const onde = cena.etiqueta(Number(e.dataset['solo']));
      if (!onde) continue;
      e.style.transform = `translate(${onde.x.toFixed(1)}px, ${onde.y.toFixed(1)}px) translate(-50%, -50%)`;
      e.style.zIndex = String(onde.ordem);
      if (e.inert) continue;
      const pilula = e.firstElementChild as HTMLElement;
      pilulas.push(pilula);
      lugares.push({ ...onde, largura: pilula.offsetWidth, altura: pilula.offsetHeight });
    }
    separar(lugares).forEach((sobe, i) => (pilulas[i].style.translate = `0 ${-Math.round(sobe)}px`));
  }

  private ler(solo: Solo, setor: string): Item {
    const agora = this.agora();
    const validade = this.store.validadeMs();
    const irrigador = this.store.irrigadorPorSolo().get(solo.id) ?? null;
    const sensores = this.store.sensoresPorSolo().get(solo.id) ?? [];
    const limites = this.store.limitesPorSolo().get(solo.id)!;
    const comando = irrigador ? this.store.ultimoComando().get(irrigador.id) : undefined;
    const avisos = this.avisos().get(solo.id) ?? [];
    const umidade = umidadeMedia(sensores, agora, validade);
    const ph = phMedio(sensores, agora, validade);
    const medidas = medidasDoSolo(umidade, ph, limites);
    const regando = irrigador !== null && irrigadorLigado(irrigador, agora);
    return {
      solo, setor, irrigador, medidas, avisos,
      nota: notaDoSolo(umidade, ph, irrigador !== null),
      linha: irrigador && linhaDaRega(irrigador, `irrigador:${irrigador.id}` in this.store.falhas(), comando, umidade.total > 0, agora),
      fala: [
        solo.nome, ...medidas.map((m) => `${m.rotulo} ${m.valor === '—' ? '' : `${m.valor}, `}${m.situacao.curto}`),
        ...avisos.map((a) => a.curto), ...(regando ? ['Regando'] : []),
      ].join('. '),
      cena: {
        id: solo.id, umidade: umidade.valor, ph: ph.valor, minima: limites.umidade.minima,
        temIrrigador: irrigador !== null, offline: irrigador?.online === false, regando,
        corrigindo: regando && !!irrigador?.correcao?.sentido,
        progresso: irrigador && progressoDaRega(irrigador, comando, agora),
        planta: plantaDaCultura(solo.cultura),
        sensores: sensores.map((s) => ({ mede: s.mede, semSinal: semSinal(s, agora, validade) })),
      },
    };
  }
}
