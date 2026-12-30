import { Component, ElementRef, afterNextRender, computed, effect, inject, Injector, input, numberAttribute, signal, untracked, viewChild } from '@angular/core';
import { FundoQueDesliza } from '../componentes/fundo-que-desliza';
import { LinhaDeAparelho } from '../componentes/linha-de-aparelho';
import { LinhaDeSolo } from '../componentes/linha-de-solo';
import { PainelDoCadastro } from '../componentes/painel-do-cadastro';
import { PlantaDaCultura } from '../componentes/planta-da-cultura';
import { IconeDeEstado } from '../componentes/icone-de-estado';
import { Recado } from '../componentes/recado';
import {
  Aparelho, FILTROS, FiltroDeAparelhos, Grupo, agruparPorSetor, buscarAparelhos, buscarSolos, passaNoFiltro, porNomeDeAparelho, precisaDeAlguem,
} from '../dados/cadastro';
import { FazendaStore } from '../dados/fazenda.store';
import { plural } from '../dados/formatos';
import { Relogio } from '../dados/relogio';

type Aba = 'solos' | 'aparelhos';

/**
 * O cadastro da fazenda em duas listas. Em Solos, cada setor é uma linha que abre os solos dele, e as cápsulas
 * mostram um setor só. Em Aparelhos, quem precisa de alguém vem na frente, e as cápsulas filtram pelo tipo.
 * A página só lista: ver, criar, editar e excluir acontecem no painel, por cima dela.
 */
@Component({
  selector: 'app-pagina-cadastro',
  imports: [FundoQueDesliza, IconeDeEstado, LinhaDeAparelho, LinhaDeSolo, PainelDoCadastro, PlantaDaCultura, Recado],
  templateUrl: './pagina-cadastro.html',
  styleUrl: './pagina-cadastro.css',
})
export class PaginaCadastro {
  protected readonly store = inject(FazendaStore);
  private readonly agora = inject(Relogio).agora;
  private readonly injector = inject(Injector);
  private readonly pagina = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  protected readonly painel = viewChild.required(PainelDoCadastro);
  protected readonly plural = plural;

  /** De /cadastro?solo=3: outra página mandou resolver algo neste solo. */
  readonly solo = input(NaN, { transform: numberAttribute });

  protected readonly aba = signal<Aba>('solos');
  protected readonly busca = signal('');
  protected readonly buscando = computed(() => this.busca().trim() !== '');

  // ---- Solos

  protected readonly grupos = computed(() => agruparPorSetor(this.store.setores(), this.store.solos()));
  private readonly escolhido = signal<Grupo['id'] | 'todos'>('todos');
  /** O setor das cápsulas. A busca olha a fazenda toda, e um setor excluído devolve a lista inteira. */
  protected readonly setor = computed(() =>
    !this.buscando() && this.grupos().some((g) => g.id === this.escolhido()) ? this.escolhido() : 'todos');
  /** Com um setor só, não há o que escolher: ele aparece direto, aberto. */
  protected readonly unico = computed(() =>
    this.grupos().length === 1 ? this.grupos()[0] : this.grupos().find((g) => g.id === this.setor()) ?? null);
  protected readonly aberto = signal<Grupo['id'] | null>(null);
  protected readonly solosAchados = computed(() => buscarSolos(this.store.solos(), this.busca()));

  /** O que a linha de um setor diz sem abrir: quantos aparelhos tem e quantos estão offline. */
  protected readonly resumos = computed(() => {
    const irrigadores = this.store.irrigadorPorSolo();
    const sensores = this.store.sensoresPorSolo();
    return new Map(this.grupos().map((g) => {
      const daqui = g.solos.flatMap((s) => [...(sensores.get(s.id) ?? []), ...(irrigadores.has(s.id) ? [irrigadores.get(s.id)!] : [])]);
      return [g.id, { aparelhos: daqui.length, offline: daqui.filter((a) => !a.online).length }];
    }));
  });

  // ---- Aparelhos

  protected readonly aparelhos = computed((): Aparelho[] => [...this.store.irrigadores(), ...this.store.sensores()].sort(porNomeDeAparelho));
  protected readonly soltos = computed(() => this.aparelhos().filter((a) => a.soloId === null).length);
  protected readonly filtro = signal<FiltroDeAparelhos>('todos');
  protected readonly filtros = computed(() =>
    FILTROS.map((f) => ({ ...f, quantos: this.aparelhos().filter((a) => passaNoFiltro(a, f.id)).length })));
  protected readonly aparelhosAchados = computed(() => buscarAparelhos(this.aparelhos(), this.busca(), this.store.nomeDoSolo()));
  protected readonly secoes = computed(() => {
    const lista = this.aparelhosAchados().filter((a) => passaNoFiltro(a, this.filtro()));
    const precisa = (a: Aparelho) => precisaDeAlguem(a, this.agora(), this.store.validadeMs());
    return [
      { titulo: 'Precisam de você', itens: lista.filter(precisa) },
      { titulo: 'Funcionando', itens: lista.filter((a) => !precisa(a)) },
    ].filter((s) => s.itens.length);
  });

  constructor() {
    let aberturaFeita: number | null = null;
    effect(() => {
      const solo = this.store.solos().find((s) => s.id === this.solo());
      if (!solo || aberturaFeita === solo.id) return;
      aberturaFeita = solo.id;
      untracked(() => {
        this.mostrar(solo.setorId ?? 'sem');
        this.painel().abrirSolo(solo.id);
      });
    });
  }

  protected escolherAba(aba: Aba) {
    this.aba.set(aba);
    this.aoComeco();
  }

  protected escolherSetor(id: Grupo['id'] | 'todos') {
    this.busca.set('');
    this.escolhido.set(id);
    this.aoComeco();
  }

  protected escolherFiltro(id: FiltroDeAparelhos) {
    this.filtro.set(id);
    this.aoComeco();
  }

  /** Um setor por vez: abrir outro fecha o que estava aberto, e a linha tocada continua à vista. */
  protected alternar(id: Grupo['id']) {
    this.aberto.update((a) => (a === id ? null : id));
    this.depois(() => {
      const secao = this.pagina.querySelector<HTMLElement>(`#setor-${id}`);
      if (secao && secao.getBoundingClientRect().top < parseFloat(getComputedStyle(secao).scrollMarginTop || '0')) secao.scrollIntoView({ block: 'start' });
    });
  }

  /** Quem buscou em Solos e achou aparelhos: o filtro antigo esconderia alguns. */
  protected verAparelhos() {
    this.filtro.set('todos');
    this.escolherAba('aparelhos');
  }

  /** Deixa à vista o setor de um solo que acabou de ser criado, ou que veio de outra página. */
  protected mostrar(id: Grupo['id']) {
    this.busca.set('');
    this.aba.set('solos');
    if (this.escolhido() !== id) this.escolhido.set('todos');
    this.aberto.set(id);
  }

  /** Outra lista começa do alto; e a cápsula escolhida, que pode estar cortada na borda, vem para o meio. */
  private aoComeco() {
    this.depois(() => {
      const lista = this.pagina.querySelector<HTMLElement>('.lista');
      if (lista && lista.getBoundingClientRect().top < parseFloat(getComputedStyle(lista).scrollMarginTop || '0')) lista.scrollIntoView({ block: 'start' });
      const fileira = this.pagina.querySelector<HTMLElement>('.capsulas');
      const ativa = fileira?.querySelector<HTMLElement>('.ativo');
      if (fileira && ativa) fileira.scrollTo?.({ left: ativa.offsetLeft - (fileira.clientWidth - ativa.offsetWidth) / 2, behavior: 'smooth' });
    });
  }

  private depois(fazer: () => void) {
    afterNextRender({ read: fazer }, { injector: this.injector });
  }
}
