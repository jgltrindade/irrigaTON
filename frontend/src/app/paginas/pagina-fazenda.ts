import { afterNextRender, Component, computed, ElementRef, inject, Injector, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AguaDosSetores } from '../componentes/agua-dos-setores';
import { AvisosDaFazenda } from '../componentes/avisos-da-fazenda';
import { BotoesDeRega, formatarDuracao } from '../componentes/botoes-de-rega';
import { CartaoDeSolo } from '../componentes/cartao-de-solo';
import { FundoQueDesliza } from '../componentes/fundo-que-desliza';
import { IconeDeEstado, Tom } from '../componentes/icone-de-estado';
import { PrevisaoDoTempo } from '../componentes/previsao-do-tempo';
import { TrocaDeVista } from '../componentes/vista-do-tempo';
import { deHoje, descreverAgua, somar } from '../dados/consumo';
import { FazendaStore } from '../dados/fazenda.store';
import { daquiAQuanto, formatarHora, formatarHoraCurta, formatarNumero, formatarQuando, plural } from '../dados/formatos';
import { descreverAlvos } from '../dados/mesclagem';
import { Comando, EstadoDoComando, Irrigador, Solo } from '../dados/modelos';
import { Pendencia } from '../dados/pendencias';
import { agendamentosAtivos } from '../dados/proximas-regas';
import { Relogio } from '../dados/relogio';
import { TempoDaFazenda } from '../dados/tempo-da-fazenda';

const ESTADOS: Record<EstadoDoComando, { texto: string; tom: Tom }> = {
  Pendente: { texto: 'Na fila', tom: 'andamento' },
  Enviado: { texto: 'Esperando', tom: 'andamento' },
  Confirmado: { texto: 'Confirmado', tom: 'bom' },
  Recusado: { texto: 'Recusado', tom: 'critico' },
  SemResposta: { texto: 'Sem resposta', tom: 'atencao' },
};

type Filtro = 'todos' | 'pendentes' | 'regando' | 'offline';

interface Grupo {
  id: number | null;
  nome: string;
  solos: Solo[];
  total: number;
  /** Algum solo do setor tem irrigador: dá para regar o setor inteiro. */
  rega: boolean;
  /** Quanto o setor recebeu hoje. Nulo enquanto ninguém regou nele. */
  agua: string | null;
}

/** A fazenda para operar: o que precisa de alguém primeiro, e a rega a um toque em cada solo. */
const emLista = (nomes: string[]) => `${nomes.slice(0, -1).join(', ')} e ${nomes.at(-1)}`;

@Component({
  selector: 'app-pagina-fazenda',
  imports: [AguaDosSetores, AvisosDaFazenda, BotoesDeRega, CartaoDeSolo, FundoQueDesliza, IconeDeEstado, PrevisaoDoTempo, RouterLink, TrocaDeVista],
  templateUrl: './pagina-fazenda.html',
  styleUrl: './pagina-fazenda.css',
})
export class PaginaFazenda {
  protected readonly store = inject(FazendaStore);
  protected readonly agora = inject(Relogio).agora;
  protected readonly tempo = inject(TempoDaFazenda);

  protected readonly numero = formatarNumero;
  protected readonly hora = formatarHora;
  protected readonly horaCurta = formatarHoraCurta;
  protected readonly plural = plural;
  protected readonly estado = (c: Comando) => ESTADOS[c.estado];

  protected readonly filtro = signal<Filtro>('todos');
  /** A aba de setor aberta: todos, um setor, ou os solos sem setor. */
  protected readonly aba = signal<number | 'soltos' | 'todos'>('todos');

  private readonly injector = inject(Injector);
  private readonly cabeca = viewChild<ElementRef<HTMLElement>>('cabeca');
  private readonly setores = viewChild<ElementRef<HTMLElement>>('setores');

  /** Abre a aba. Traz a escolhida para o meio da fileira e, se a página já desceu, volta ao começo da lista. */
  protected abrirAba(aba: number | 'soltos' | 'todos', alvo: EventTarget | null) {
    const inicio = this.inicioDaLista();
    this.aba.set(aba);

    const botao = alvo as HTMLElement | null;
    const fileira = botao?.parentElement;
    if (botao && fileira) {
      const meio = botao.offsetLeft - (fileira.clientWidth - botao.offsetWidth) / 2;
      fileira.scrollTo?.({ left: meio, behavior: 'smooth' });
    }
    // Só depois de a lista trocar: antes, a página ainda tem a altura da aba anterior
    if (inicio !== null) afterNextRender(() => scrollTo({ top: inicio }), { injector: this.injector });
  }

  /** Até onde rolar para a lista começar logo abaixo das abas presas. Nulo se o começo dela já está à vista. */
  private inicioDaLista(): number | null {
    const abas = this.cabeca()?.nativeElement.getBoundingClientRect();
    const lista = this.setores()?.nativeElement.getBoundingClientRect();
    if (!abas || !lista || lista.top >= abas.bottom || abas.bottom <= 0) return null;
    return lista.top + scrollY - abas.bottom - 16;
  }

  /** Tocar em quem rega liga o filtro; tocar de novo volta para todos. */
  protected alternar(f: Filtro) {
    this.filtro.update((atual) => (atual === f ? 'todos' : f));
  }

  protected readonly abas = computed(() => {
    const abas: { id: number | 'soltos'; nome: string }[] = this.store.setores().map((s) => ({ id: s.id, nome: s.nome }));
    if (this.store.solos().some((s) => s.setorId === null)) abas.push({ id: 'soltos', nome: 'Sem setor' });
    return abas;
  });

  /** As pendências de cada solo, da mais grave para a menos, para a aba do cartão. */
  protected readonly pendenciasPorSolo = computed(() => {
    const mapa = new Map<number, Pendencia[]>();
    for (const p of this.store.pendencias()) {
      if (p.soloId !== null) mapa.set(p.soloId, [...(mapa.get(p.soloId) ?? []), p]);
    }
    return mapa;
  });

  /** Os irrigadores fora do ar que estão num solo. Um sem solo não faz falta a ninguém: aparece só no Cadastro. */
  private readonly offline = computed(() => this.store.irrigadores().filter((i) => !i.online && i.soloId !== null));

  protected readonly contagem = computed(() => ({
    irrigadores: this.store.irrigadorPorSolo().size,
    pendentes: this.pendenciasPorSolo().size,
    regando: this.store.regando().length,
    offline: this.offline().length,
  }));

  /** A segunda linha de quem rega: sem ninguém regando, diz quando vem a próxima rega. Uma falha ao parar vai para os avisos. */
  protected readonly rega = computed((): { texto: string; nomes?: string } => {
    const [primeiro, ...outros] = this.store.regando();
    const parando = this.store.regando().filter((i) => {
      const c = this.store.ultimoComando().get(i.id);
      return c?.acao === 'Desligar' && (c.estado === 'Pendente' || c.estado === 'Enviado');
    }).length;
    if (parando) return { texto: `Parando ${plural(parando, 'irrigador', 'irrigadores')}` };
    if (primeiro && !outros.length) return { texto: this.nome(primeiro.id) };
    // Com vários, o computador diz os nomes. No celular, o número ao lado do título completa a frase: "7 de 12 irrigadores"
    if (primeiro) {
      return { texto: `de ${this.contagem().irrigadores} irrigadores`, nomes: emLista([primeiro, ...outros].map((i) => this.nome(i.id))) };
    }
    const a = this.proximas()[0];
    return { texto: a ? `Próxima rega ${a.quando}, ${a.falta}` : 'Nenhuma rega agendada' };
  });

  private passa(s: Solo): boolean {
    switch (this.filtro()) {
      case 'pendentes': return this.pendenciasPorSolo().has(s.id);
      case 'regando': return this.store.regando().some((i) => i.soloId === s.id);
      case 'offline': return this.offline().some((i) => i.soloId === s.id);
      default: return true;
    }
  }

  protected readonly grupos = computed((): Grupo[] => {
    const grupo = (id: number | null, nome: string): Grupo => {
      const solos = this.store.solos().filter((s) => s.setorId === id);
      const agua = somar(solos.map((s) => deHoje(this.store.consumo(), s.id)));
      return {
        agua: agua.segundos ? descreverAgua(agua) : null,
        id, nome, total: solos.length, solos: solos.filter((s) => this.passa(s)),
        rega: solos.some((s) => this.store.irrigadorPorSolo().has(s.id)),
      };
    };
    const grupos = this.store.setores().map((s) => grupo(s.id, s.nome));
    const soltos = grupo(null, 'Sem setor');
    if (soltos.total) grupos.push(soltos);
    const aba = this.aba();
    const daAba = aba === 'todos' ? grupos : grupos.filter((g) => (aba === 'soltos' ? g.id === null : g.id === aba));
    // Com filtro, setores sem nenhum solo que passe somem
    return this.filtro() === 'todos' ? daAba : daAba.filter((g) => g.solos.length);
  });

  private readonly ativas = computed(() => agendamentosAtivos(this.store.agendamentos()));

  protected readonly proximas = computed(() =>
    this.ativas()
      .slice(0, 5)
      .map((a) => ({
        ...a,
        quando: formatarQuando(a.proximaExecucaoEm!, this.agora()),
        falta: daquiAQuanto(a.proximaExecucaoEm!, this.agora()),
        alvos: descreverAlvos(a, this.store.nomeDoSetor(), this.store.nomeDoSolo()),
      })));

  protected readonly recentes = computed(() => this.store.comandosDaFazenda().slice(0, 8));

  protected readonly ocupadoParandoTodos = computed(() => this.store.enviando().has('todos'));

  protected nome(irrigadorId: string) {
    return this.store.nomeDoIrrigador().get(irrigadorId) ?? irrigadorId;
  }

  /** O solo em que o irrigador está hoje, para o comando levar até ele. */
  protected soloDo(irrigadorId: string) {
    return this.store.irrigadores().find((i) => i.id === irrigadorId)?.soloId ?? null;
  }

  protected pedido(c: Comando) {
    return c.acao === 'Ligar' ? `regar ${formatarDuracao(c.duracaoSegundos ?? 0)}` : 'parar';
  }
}
