import { Component, computed, inject, input, linkedSignal, output, signal, viewChild } from '@angular/core';
import { ApiService, errosPorCampo, mensagemDeErro } from '../dados/api.service';
import {
  PARTES, Parte, aguaPorRega, duracaoFalada, falarMomento, faltaNoPedido, nomeSugerido, parteDoErro, proximosMomentos,
} from '../dados/dia-dos-agendamentos';
import { FazendaStore } from '../dados/fazenda.store';
import { emMeio, formatarLitros, formatarQuando } from '../dados/formatos';
import { descreverAlvos, descreverQuando } from '../dados/mesclagem';
import { Agendamento, PedidoDeAgendamento } from '../dados/modelos';
import { Relogio } from '../dados/relogio';
import { AgendarOQue } from './agendar-o-que';
import { AgendarQuando } from './agendar-quando';
import { AgendarQuanto } from './agendar-quanto';
import { Chave } from './chave';
import { FolhaDoPe } from './folha-do-pe';
import { Recado } from './recado';

const PERGUNTAS: Record<Parte, string> = { oque: 'o quê?', quando: 'quando?', quanto: 'quanto tempo?' };

const vazio = (): PedidoDeAgendamento => ({
  nome: '', ativo: true, tipo: 'Horarios', horarios: ['06:00'], intervaloMinutos: 60, janelaInicio: null, janelaFim: null,
  dias: [0, 1, 2, 3, 4, 5, 6], duracaoSegundos: 30, pularSeNaoPrecisar: true, soloIds: [], setorIds: [],
});

/** O que a API recebe para gravar um agendamento como ele está. */
export function pedidoDe(a: Agendamento): PedidoDeAgendamento {
  const { nome, ativo, tipo, horarios, intervaloMinutos, janelaInicio, janelaFim, dias, duracaoSegundos, pularSeNaoPrecisar, soloIds, setorIds } = a;
  return { nome, ativo, tipo, horarios, intervaloMinutos, janelaInicio, janelaFim, dias, duracaoSegundos, pularSeNaoPrecisar, soloIds, setorIds };
}

/** Um agendamento por cima da página: ver, excluir, ou montar um completando a frase "regar o quê, quando, por quanto tempo". */
@Component({
  selector: 'app-painel-do-agendamento',
  imports: [AgendarOQue, AgendarQuando, AgendarQuanto, Chave, FolhaDoPe, Recado],
  templateUrl: './painel-do-agendamento.html',
  styleUrl: './painel-do-agendamento.css',
})
export class PainelDoAgendamento {
  private readonly api = inject(ApiService);
  protected readonly store = inject(FazendaStore);
  private readonly agora = inject(Relogio).agora;
  private readonly folha = viewChild.required(FolhaDoPe);

  readonly hoje = input.required<string>();
  /** Os minutos de hoje que já passaram. */
  readonly minuto = input.required<number>();
  readonly salvou = output<{ agendamento: Agendamento; novo: boolean }>();
  readonly ligou = output<{ agendamento: Agendamento; campo: HTMLInputElement }>();

  protected readonly aberto = signal(false);
  protected readonly tela = signal<'ver' | 'excluir' | 'form' | null>(null);
  /** O agendamento aberto; 0 é um novo. */
  protected readonly id = signal(0);
  protected readonly ocupado = signal(false);

  /** O último estado fica: excluído, o painel ainda desce com o que mostrava. */
  protected readonly a = linkedSignal<Agendamento | undefined, Agendamento | null>({
    source: () => this.store.agendamentos().find((x) => x.id === this.id()),
    computation: (novo, antes) => novo ?? antes?.value ?? null,
  });

  protected readonly titulo = computed(() => {
    if (this.tela() === 'ver') return this.a()?.nome ?? '';
    return this.tela() === 'excluir' ? 'Excluir agendamento?' : this.id() ? 'Editar agendamento' : 'Agendar rega';
  });

  ver(id: number) {
    this.abrir('ver', id);
  }

  novo() {
    this.r.set(vazio());
    this.vistas.set(new Set(['oque']));
    this.parte.set('oque');
    this.abrir('form', 0);
  }

  protected editar(a: Agendamento) {
    this.r.set({ ...pedidoDe(a), horarios: a.horarios.length ? a.horarios : ['06:00'], intervaloMinutos: a.intervaloMinutos ?? 60 });
    this.vistas.set(new Set(PARTES));
    this.parte.set('quando');
    this.erro.set('');
    this.trocar('form');
  }

  private abrir(tela: 'ver' | 'form', id: number) {
    this.store.recado.set(null);
    this.erro.set('');
    this.id.set(id);
    this.tela.set(tela);
    this.aberto.set(true);
    this.folha().abrir();
    this.folha().aoTopo();
  }

  protected trocar(tela: 'ver' | 'excluir' | 'form') {
    this.tela.set(tela);
    this.folha().aoTopo();
  }

  // ---- Ver

  protected readonly duracao = duracaoFalada;
  protected readonly alvos = (x: Pick<Agendamento, 'setorIds' | 'soloIds'>) => descreverAlvos(x, this.store.nomeDoSetor(), this.store.nomeDoSolo());
  protected readonly quando = (x: PedidoDeAgendamento | Agendamento) => emMeio(descreverQuando(x));

  private readonly seLigado = computed(() => {
    const a = this.a();
    return a ? proximosMomentos({ ...a, ativo: true }, this.hoje(), this.minuto(), 3).map((m) => falarMomento(m, this.hoje())) : [];
  });
  protected readonly proximas = computed(() => (this.a()?.ativo ? this.seLigado() : []));
  protected readonly linhas = computed(() => this.seLigado().length);
  protected readonly ultima = computed(() => {
    const em = this.a()?.ultimaExecucaoEm;
    return em ? formatarQuando(em, this.agora()) : 'Nenhuma ainda';
  });
  protected readonly agua = computed(() => {
    const a = this.a();
    const litros = a ? aguaPorRega(a, this.store.solos(), this.store.irrigadorPorSolo()).litros : 0;
    return litros ? `Cerca de ${formatarLitros(litros)} por rega` : 'Sem vazão cadastrada';
  });

  protected async executar(a: Agendamento) {
    await this.fazer(async () => {
      await this.api.executarAgendamento(a.id);
      this.folha().fechar();
      this.store.recado.set({ texto: `${a.nome} vai rodar nos próximos segundos. As decisões aparecem na página de cada solo.`, erro: false });
    });
  }

  protected async excluir(a: Agendamento) {
    await this.fazer(async () => {
      await this.api.excluirAgendamento(a.id);
      this.folha().fechar();
      this.store.agendamentos.update((lista) => lista.filter((x) => x.id !== a.id));
      this.store.recado.set({ texto: `${a.nome} foi excluído.`, erro: false });
    });
  }

  private async fazer(acao: () => Promise<void>) {
    this.ocupado.set(true);
    try {
      await acao();
    } catch (e) {
      this.store.recado.set({ texto: mensagemDeErro(e), erro: true });
    } finally {
      this.ocupado.set(false);
    }
  }

  // ---- Montar a frase

  protected readonly r = signal<PedidoDeAgendamento>(vazio());
  protected readonly parte = signal<Parte>('oque');
  /** Até passar por ela, uma parte da frase é uma pergunta, mesmo já tendo um valor de partida. */
  private readonly vistas = signal<ReadonlySet<Parte>>(new Set());
  protected readonly erro = signal('');

  protected readonly limites = computed(() => ({
    intervaloMinimo: this.store.configuracao()?.intervaloMinimoMinutos ?? 5,
    duracaoMaxima: this.store.configuracao()?.duracaoMaximaSegundos ?? 300,
  }));

  protected readonly partes = computed(() => {
    const r = this.r();
    const textos: Record<Parte, string> = {
      oque: r.setorIds.length || r.soloIds.length ? this.alvos(r) : '',
      quando: this.faltaNoQuando() ? '' : this.quando({ ...r, horarios: [...new Set(r.horarios.filter(Boolean))].sort(), janelaInicio: r.janelaInicio || null, janelaFim: r.janelaFim || null }),
      quanto: r.duracaoSegundos >= 1 ? duracaoFalada(r.duracaoSegundos) : '',
    };
    return PARTES.map((parte) => ({ parte, pergunta: PERGUNTAS[parte], texto: this.vistas().has(parte) ? textos[parte] : '' }));
  });

  /** O que falta só nesta parte, tenha ou não o que regar. */
  protected readonly faltaNoQuando = computed(() => {
    const falta = faltaNoPedido({ ...this.r(), soloIds: [0] }, this.limites());
    return falta?.parte === 'quando' ? falta.texto : '';
  });

  protected readonly sugestao = computed(() => {
    const { setorIds, soloIds } = this.r();
    const nomes = [...setorIds.map((id) => this.store.nomeDoSetor().get(id)), ...soloIds.map((id) => this.store.nomeDoSolo().get(id))];
    return nomeSugerido(this.r(), nomes.filter((n) => n !== undefined));
  });

  protected mudar(mudancas: Partial<PedidoDeAgendamento>) {
    this.r.update((r) => ({ ...r, ...mudancas }));
    this.erro.set('');
  }

  protected ir(parte: Parte, erro = '') {
    const mudou = parte !== this.parte();
    this.vistas.update((v) => new Set([...v, parte]));
    this.parte.set(parte);
    this.erro.set(erro);
    if (mudou) this.folha().aoTopo();
  }

  protected seguir() {
    const falta = faltaNoPedido(this.r(), this.limites());
    if (falta?.parte === this.parte()) this.erro.set(falta.texto);
    else this.ir(PARTES[PARTES.indexOf(this.parte()) + 1]);
  }

  protected async salvar() {
    const r = this.r();
    const falta = faltaNoPedido(r, this.limites());
    if (falta) return this.ir(falta.parte, falta.texto);

    const emHorarios = r.tipo === 'Horarios';
    const pedido: PedidoDeAgendamento = {
      ...r,
      nome: r.nome.trim() || this.sugestao(),
      horarios: emHorarios ? r.horarios.filter(Boolean) : [],
      intervaloMinutos: emHorarios ? null : r.intervaloMinutos,
      janelaInicio: emHorarios ? null : r.janelaInicio || null,
      janelaFim: emHorarios ? null : r.janelaFim || null,
    };
    this.ocupado.set(true);
    try {
      const agendamento = await this.api.salvarAgendamento(pedido, this.id() || undefined);
      this.store.atualizarLocal(agendamento);
      this.folha().fechar();
      this.salvou.emit({ agendamento, novo: !this.id() });
    } catch (e) {
      const [campo, texto] = Object.entries(errosPorCampo(e))[0] ?? [];
      if (campo) this.ir(parteDoErro(campo), texto);
      else this.erro.set(mensagemDeErro(e));
    } finally {
      this.ocupado.set(false);
    }
  }
}
