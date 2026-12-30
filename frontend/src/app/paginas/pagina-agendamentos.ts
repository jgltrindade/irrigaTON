import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IconeDeEstado } from '../componentes/icone-de-estado';
import { ApiService, errosPorCampo, mensagemDeErro } from '../dados/api.service';
import { FazendaStore } from '../dados/fazenda.store';
import { formatarQuando, haQuantoTempo } from '../dados/formatos';
import { descreverAlvos, descreverQuando } from '../dados/mesclagem';
import { Agendamento, PedidoDeAgendamento, Solo } from '../dados/modelos';
import { Relogio } from '../dados/relogio';

const DIAS = [
  { valor: 0, curto: 'dom', nome: 'domingo' },
  { valor: 1, curto: 'seg', nome: 'segunda' },
  { valor: 2, curto: 'ter', nome: 'terça' },
  { valor: 3, curto: 'qua', nome: 'quarta' },
  { valor: 4, curto: 'qui', nome: 'quinta' },
  { valor: 5, curto: 'sex', nome: 'sexta' },
  { valor: 6, curto: 'sáb', nome: 'sábado' },
];

function vazio(duracao: number): PedidoDeAgendamento {
  return {
    nome: '', ativo: true, tipo: 'Horarios', horarios: ['06:00'], intervaloMinutos: 60,
    janelaInicio: null, janelaFim: null, dias: [0, 1, 2, 3, 4, 5, 6], duracaoSegundos: duracao,
    pularSeNaoPrecisar: true, soloIds: [], setorIds: [],
  };
}

function pedidoDe(a: Agendamento): PedidoDeAgendamento {
  const { nome, ativo, tipo, horarios, intervaloMinutos, janelaInicio, janelaFim, dias, duracaoSegundos,
    pularSeNaoPrecisar, soloIds, setorIds } = a;
  return { nome, ativo, tipo, horarios: [...horarios], intervaloMinutos, janelaInicio, janelaFim, dias: [...dias],
    duracaoSegundos, pularSeNaoPrecisar, soloIds: [...soloIds], setorIds: [...setorIds] };
}

/** Regas de rotina: em horários fixos ou a cada tanto tempo, para solos ou setores inteiros. */
@Component({
  selector: 'app-pagina-agendamentos',
  imports: [FormsModule, IconeDeEstado],
  templateUrl: './pagina-agendamentos.html',
  styleUrl: './pagina-agendamentos.css',
})
export class PaginaAgendamentos {
  private readonly api = inject(ApiService);
  protected readonly store = inject(FazendaStore);
  protected readonly agora = inject(Relogio).agora;

  protected readonly DIAS = DIAS;
  protected readonly quando = descreverQuando;
  protected readonly haQuanto = haQuantoTempo;

  /** null: formulário fechado; 0: novo; outro número: editando esse agendamento */
  protected readonly editando = signal<number | null>(null);
  protected r: PedidoDeAgendamento = vazio(10);
  protected readonly erros = signal<Record<string, string>>({});
  protected readonly erroGeral = signal<string | null>(null);
  protected readonly salvando = signal(false);

  protected readonly lista = computed(() =>
    [...this.store.agendamentos()].sort((a, b) =>
      Number(b.ativo) - Number(a.ativo) ||
      Date.parse(a.proximaExecucaoEm ?? '9999-12-31') - Date.parse(b.proximaExecucaoEm ?? '9999-12-31')));

  /** Os solos agrupados por setor, para escolher o que regar. */
  protected readonly grupos = computed(() => {
    const solos = this.store.solos();
    const grupos: { setor: { id: number; nome: string } | null; solos: Solo[] }[] = this.store.setores()
      .map((s) => ({ setor: s, solos: solos.filter((x) => x.setorId === s.id) }));
    const soltos = solos.filter((x) => x.setorId === null);
    if (soltos.length) grupos.push({ setor: null, solos: soltos });
    return grupos;
  });

  protected alvos(a: Agendamento) {
    return descreverAlvos(a, this.store.nomeDoSetor(), this.store.nomeDoSolo());
  }

  protected proxima(a: Agendamento) {
    if (!a.ativo) return 'Pausado';
    return a.proximaExecucaoEm ? `Próxima ${formatarQuando(a.proximaExecucaoEm, this.agora())}` : 'Sem próxima rega';
  }

  protected ultima(a: Agendamento) {
    return a.ultimaExecucaoEm ? `última ${formatarQuando(a.ultimaExecucaoEm, this.agora())}` : 'nunca rodou';
  }

  protected novo() {
    this.r = vazio(10);
    this.abrir(0);
  }

  protected editar(a: Agendamento) {
    this.r = pedidoDe(a);
    if (!this.r.horarios.length) this.r.horarios = ['06:00'];
    this.abrir(a.id);
  }

  private abrir(id: number) {
    this.erros.set({});
    this.erroGeral.set(null);
    this.store.recado.set(null);
    this.editando.set(id);
    window.scrollTo({ top: 0 });
  }

  protected fechar() {
    this.editando.set(null);
  }

  // ---- Campos de lista

  protected alternarDia(dia: number) {
    this.r.dias = this.r.dias.includes(dia) ? this.r.dias.filter((d) => d !== dia) : [...this.r.dias, dia].sort();
  }

  protected definirDias(dias: number[]) {
    this.r.dias = dias;
  }

  protected adicionarHorario() {
    this.r.horarios = [...this.r.horarios, ''];
  }

  protected removerHorario(i: number) {
    this.r.horarios = this.r.horarios.filter((_, j) => j !== i);
  }

  protected alternarSetor(id: number) {
    const marcado = this.r.setorIds.includes(id);
    this.r.setorIds = marcado ? this.r.setorIds.filter((s) => s !== id) : [...this.r.setorIds, id];
    // Quem já vem pelo setor não precisa estar marcado à parte
    if (!marcado) {
      const doSetor = new Set(this.store.solos().filter((s) => s.setorId === id).map((s) => s.id));
      this.r.soloIds = this.r.soloIds.filter((s) => !doSetor.has(s));
    }
  }

  protected alternarSolo(id: number) {
    this.r.soloIds = this.r.soloIds.includes(id)
      ? this.r.soloIds.filter((s) => s !== id)
      : [...this.r.soloIds, id];
  }

  // ---- Ações

  protected async salvar() {
    const id = this.editando();
    if (id === null) return;
    this.salvando.set(true);
    this.erros.set({});
    this.erroGeral.set(null);

    const pedido: PedidoDeAgendamento = {
      ...this.r,
      nome: this.r.nome.trim(),
      horarios: this.r.tipo === 'Horarios' ? this.r.horarios.filter((h) => h) : [],
      janelaInicio: this.r.tipo === 'Intervalo' ? this.r.janelaInicio || null : null,
      janelaFim: this.r.tipo === 'Intervalo' ? this.r.janelaFim || null : null,
      intervaloMinutos: this.r.tipo === 'Intervalo' ? this.r.intervaloMinutos : null,
    };
    try {
      const salvo = await this.api.salvarAgendamento(pedido, id || undefined);
      this.store.atualizarLocal(salvo);
      this.store.recado.set({ texto: `${id ? 'Agendamento salvo' : 'Agendamento criado'}: ${salvo.nome}.`, erro: false });
      this.editando.set(null);
    } catch (e) {
      const porCampo = errosPorCampo(e);
      this.erros.set(porCampo);
      this.erroGeral.set(Object.keys(porCampo).length ? 'Confira os campos marcados.' : mensagemDeErro(e));
    } finally {
      this.salvando.set(false);
    }
  }

  protected async alternarAtivo(a: Agendamento, evento: Event) {
    const caixa = evento.target as HTMLInputElement;
    try {
      this.store.atualizarLocal(await this.api.salvarAgendamento({ ...pedidoDe(a), ativo: caixa.checked }, a.id));
    } catch (e) {
      caixa.checked = a.ativo;
      this.store.recado.set({ texto: mensagemDeErro(e), erro: true });
    }
  }

  protected async executar(a: Agendamento) {
    try {
      await this.api.executarAgendamento(a.id);
      this.store.recado.set({ texto: `${a.nome} vai rodar nos próximos segundos. As decisões aparecem na página de cada solo.`, erro: false });
    } catch (e) {
      this.store.recado.set({ texto: mensagemDeErro(e), erro: true });
    }
  }

  protected async excluir(a: Agendamento) {
    if (!confirm(`Excluir o agendamento ${a.nome}? As decisões que ele já tomou continuam no histórico.`)) return;
    try {
      await this.api.excluirAgendamento(a.id);
      this.store.agendamentos.update((lista) => lista.filter((x) => x.id !== a.id));
      if (this.editando() === a.id) this.editando.set(null);
      this.store.recado.set({ texto: `Agendamento ${a.nome} excluído.`, erro: false });
    } catch (e) {
      this.store.recado.set({ texto: mensagemDeErro(e), erro: true });
    }
  }
}
