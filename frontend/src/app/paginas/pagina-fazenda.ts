import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AguaDosSetores } from '../componentes/agua-dos-setores';
import { BotoesDeRega, formatarDuracao } from '../componentes/botoes-de-rega';
import { CartaoDeSolo } from '../componentes/cartao-de-solo';
import { IconeDeEstado, Tom } from '../componentes/icone-de-estado';
import { MarcaDaRegua, ReguaDoDia } from '../componentes/regua-do-dia';
import { deHoje, descreverAgua, somar } from '../dados/consumo';
import { FazendaStore } from '../dados/fazenda.store';
import { daquiAQuanto, formatarHora, formatarHoraCurta, formatarNumero, formatarQuando, plural } from '../dados/formatos';
import { descreverAlvos } from '../dados/mesclagem';
import { Comando, EstadoDoComando, Irrigador, Solo } from '../dados/modelos';
import { Relogio } from '../dados/relogio';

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
@Component({
  selector: 'app-pagina-fazenda',
  imports: [AguaDosSetores, BotoesDeRega, CartaoDeSolo, IconeDeEstado, ReguaDoDia, RouterLink],
  templateUrl: './pagina-fazenda.html',
  styleUrl: './pagina-fazenda.css',
})
export class PaginaFazenda {
  protected readonly store = inject(FazendaStore);
  protected readonly agora = inject(Relogio).agora;

  protected readonly numero = formatarNumero;
  protected readonly hora = formatarHora;
  protected readonly horaCurta = formatarHoraCurta;
  protected readonly plural = plural;
  protected readonly estado = (c: Comando) => ESTADOS[c.estado];

  protected readonly filtro = signal<Filtro>('todos');
  /** A aba de setor aberta: todos, um setor, ou os solos sem setor. */
  protected readonly aba = signal<number | 'soltos' | 'todos'>('todos');

  /** Uma pílula de resumo liga o filtro dela; tocar de novo volta para todos. */
  protected alternar(f: Filtro) {
    this.filtro.update((atual) => (atual === f ? 'todos' : f));
  }

  protected readonly abas = computed(() => {
    const abas: { id: number | 'soltos'; nome: string }[] = this.store.setores().map((s) => ({ id: s.id, nome: s.nome }));
    if (this.store.solos().some((s) => s.setorId === null)) abas.push({ id: 'soltos', nome: 'Sem setor' });
    return abas;
  });

  protected readonly chuva = computed(() => {
    const p = this.store.previsao();
    if (!p) return { titulo: 'Previsão indisponível', detalhe: 'O serviço do tempo ainda não respondeu', chove: false };
    if (p.chuvaMm <= 0) return { titulo: `Sem chuva nas próximas ${p.horas} h`, detalhe: 'A regra rega normalmente', chove: false };
    const chance = p.probabilidadeMaxima === null ? '' : `, até ${p.probabilidadeMaxima}% de chance`;
    return { titulo: `Chuva nas próximas ${p.horas} h`, detalhe: `${formatarNumero(p.chuvaMm)} mm${chance}`, chove: true };
  });

  /** A pendência mais grave de cada solo, para marcar o cartão. */
  protected readonly pendenciaPorSolo = computed(() => {
    const mapa = new Map<number, 'critico' | 'atencao'>();
    for (const p of this.store.pendencias()) {
      if (p.soloId !== null && mapa.get(p.soloId) !== 'critico') mapa.set(p.soloId, p.tom);
    }
    return mapa;
  });

  /** Os irrigadores fora do ar que estão num solo. Um sem solo não faz falta a ninguém: aparece só no Cadastro. */
  private readonly offline = computed(() => this.store.irrigadores().filter((i) => !i.online && i.soloId !== null));

  protected readonly contagem = computed(() => ({
    irrigadores: this.store.irrigadorPorSolo().size,
    pendentes: this.pendenciaPorSolo().size,
    regando: this.store.regando().length,
    offline: this.offline().length,
  }));

  /** A segunda linha de cada parte da barra. O retorno de "Parar todos" aparece na parte de quem rega. */
  protected readonly resumo = computed(() => {
    const nomes = (lista: readonly Irrigador[]) => {
      const n = lista.map((i) => this.nome(i.id));
      return n.length <= 2 ? n.join(' e ') : `${n.slice(0, 2).join(', ')} e mais ${n.length - 2}`;
    };
    const falha = this.store.falhas()['todos'];
    const retorno = this.store.retorno()?.alvo === 'todos' ? this.store.retorno()!.texto : null;
    const regando = this.store.regando();
    const offline = this.offline();
    return {
      regando: falha ? { texto: falha, tom: 'critico' }
        : retorno ? { texto: retorno, tom: 'neutro' }
        : { texto: regando.length ? nomes(regando) : `de ${plural(this.contagem().irrigadores, 'irrigador', 'irrigadores')}`, tom: 'neutro' },
      pendentes: this.store.pendencias()[0]?.texto ?? 'Tudo em ordem',
      offline: offline.length ? `${nomes(offline)} sem contato` : 'Todos conectados',
    };
  });

  private passa(s: Solo): boolean {
    switch (this.filtro()) {
      case 'pendentes': return this.pendenciaPorSolo().has(s.id);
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

  private readonly ativas = computed(() =>
    this.store.agendamentos()
      .filter((a) => a.ativo && a.proximaExecucaoEm)
      .sort((a, b) => Date.parse(a.proximaExecucaoEm!) - Date.parse(b.proximaExecucaoEm!)));

  protected readonly proximas = computed(() =>
    this.ativas()
      .slice(0, 5)
      .map((a) => ({
        ...a,
        quando: formatarQuando(a.proximaExecucaoEm!, this.agora()),
        falta: daquiAQuanto(a.proximaExecucaoEm!, this.agora()),
        alvos: descreverAlvos(a, this.store.nomeDoSetor(), this.store.nomeDoSolo()),
      })));

  /** Todas as regas ativas: a régua mostra as que cabem nas próximas horas e cita a primeira além. */
  protected readonly naRegua = computed((): MarcaDaRegua[] =>
    this.ativas().map((a) => ({
      id: a.id,
      em: a.proximaExecucaoEm!,
      nome: a.nome,
      detalhe: `${descreverAlvos(a, this.store.nomeDoSetor(), this.store.nomeDoSolo())}, ${a.duracaoSegundos} s`,
      quando: formatarQuando(a.proximaExecucaoEm!, this.agora()),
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
