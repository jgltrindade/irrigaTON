import { Component, OnDestroy, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { BotoesDeRega } from '../componentes/botoes-de-rega';
import { GraficoDoSolo } from '../componentes/grafico-do-solo';
import { IconeDeEstado } from '../componentes/icone-de-estado';
import { ListaDeDecisoes } from '../componentes/lista-de-decisoes';
import { LeituraDoSensor, MedidorDeSolo } from '../componentes/medidor-de-solo';
import { TabelaDeComandos } from '../componentes/tabela-de-comandos';
import { descreverSensores, progressoDaRega, retornoDoComando } from '../componentes/situacao';
import { ApiService, mensagemDeErro } from '../dados/api.service';
import { FazendaStore } from '../dados/fazenda.store';
import { formatarHoraCurta, formatarNumero, formatarQuando, haQuantoTempo } from '../dados/formatos';
import {
  descreverQuando, irrigadorLigado, leituraValida, phMedio, trechosDeRega, ultimoValor, umidadeMedia,
} from '../dados/mesclagem';
import { Relogio } from '../dados/relogio';

/** Um irrigador de perto: a umidade média e o pH dos seus sensores, o histórico e o controle. */
@Component({
  selector: 'app-pagina-irrigador',
  imports: [BotoesDeRega, FormsModule, GraficoDoSolo, IconeDeEstado, ListaDeDecisoes, MedidorDeSolo, RouterLink, TabelaDeComandos],
  templateUrl: './pagina-irrigador.html',
  styleUrl: './pagina-irrigador.css',
})
export class PaginaIrrigador implements OnDestroy {
  private readonly api = inject(ApiService);
  protected readonly store = inject(FazendaStore);
  protected readonly agora = inject(Relogio).agora;

  /** Vem da rota /irrigadores/:id */
  readonly id = input.required<string>();

  protected readonly numero = formatarNumero;
  protected readonly horaCurta = formatarHoraCurta;
  protected readonly haQuanto = haQuantoTempo;
  protected readonly erro = signal<string | null>(null);

  protected readonly irrigador = computed(() => this.store.irrigadores().find((i) => i.id === this.id()) ?? null);
  protected readonly sensores = computed(() => this.store.sensoresPorIrrigador().get(this.id()) ?? []);
  protected readonly umidade = computed(() => umidadeMedia(this.sensores(), this.agora(), this.store.validadeMs()));
  protected readonly ph = computed(() => phMedio(this.sensores(), this.agora(), this.store.validadeMs()));
  protected readonly soPh = computed(() => this.umidade().total === 0 && this.ph().total > 0);
  protected readonly descreverSensores = descreverSensores;

  /** Cada sensor para a lista embaixo do cubo, com o mesmo número que ele tem no desenho. */
  protected readonly leituras = computed(() => this.sensores().map((s): LeituraDoSensor => {
    const valida = leituraValida(s, this.agora(), this.store.validadeMs());
    const detalhe = !s.online ? 'offline' : !valida ? 'fora da média' : this.haQuanto(s.ultimaLeituraEm, this.agora());
    return {
      id: s.id,
      nome: s.nome || s.id,
      mede: s.mede,
      valor: ultimoValor(s),
      detalhe,
      fora: !valida,
      explicacao: !s.online ? 'Offline: fica fora da média.'
        : !valida ? 'Sem leitura recente: fica fora da média.'
        : `Última leitura ${detalhe}.`,
    };
  }));
  protected readonly ligado = computed(() => {
    const i = this.irrigador();
    return i !== null && irrigadorLigado(i, this.agora());
  });
  protected readonly rega = computed(() => trechosDeRega(this.store.comandos(), this.agora()));
  protected readonly setor = computed(() => {
    const id = this.irrigador()?.setorId;
    return id == null ? null : this.store.nomeDoSetor().get(id) ?? null;
  });

  /** Os outros irrigadores do mesmo setor, para trocar de um para outro sem voltar à fazenda. */
  protected readonly vizinhos = computed(() => {
    const atual = this.irrigador();
    if (!atual) return [];
    return this.store.irrigadores()
      .filter((i) => i.setorId === atual.setorId)
      .sort((a, b) => (a.nome || a.id).localeCompare(b.nome || b.id, 'pt-BR', { numeric: true }));
  });

  /** Quanto da rega já passou, de 0 a 100, para a água subir atrás do cubo. */
  protected readonly cheio = computed(() => {
    const i = this.irrigador();
    const progresso = i && progressoDaRega(i, this.store.ultimoComando().get(i.id), this.agora());
    return progresso === null || progresso === undefined ? null : progresso * 100;
  });

  protected readonly retorno = computed(() =>
    retornoDoComando(this.store.ultimoComando().get(this.id()), this.agora()));

  protected outra: number | null = null;

  protected regarPor() {
    if (!this.outra) return;
    void this.store.regar(this.id(), this.outra);
    this.outra = null;
  }

  /** Os agendamentos que regam este irrigador, direto ou pelo setor. */
  protected readonly agendamentos = computed(() => {
    const i = this.irrigador();
    if (!i) return [];
    return this.store.agendamentos()
      .filter((a) => a.irrigadorIds.includes(i.id) || (i.setorId !== null && a.setorIds.includes(i.setorId)))
      .map((a) => ({
        ...a,
        quando: descreverQuando(a),
        proxima: a.ativo && a.proximaExecucaoEm ? formatarQuando(a.proximaExecucaoEm, this.agora()) : null,
      }));
  });

  constructor() {
    effect(() => {
      const id = this.id();
      untracked(() => this.store.abrirIrrigador(id));
    });
  }

  ngOnDestroy() {
    this.store.fecharIrrigador();
  }

  protected async alternarRegra(evento: Event) {
    const irrigador = this.irrigador();
    if (!irrigador) return;
    const regaAutomatica = (evento.target as HTMLInputElement).checked;
    this.erro.set(null);
    try {
      this.store.atualizarLocal(await this.api.atualizarIrrigador(irrigador, { regaAutomatica }));
    } catch (e) {
      (evento.target as HTMLInputElement).checked = !regaAutomatica;
      this.erro.set(mensagemDeErro(e));
    }
  }
}
