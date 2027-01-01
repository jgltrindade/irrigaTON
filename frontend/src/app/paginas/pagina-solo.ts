import { Component, OnDestroy, computed, effect, inject, input, numberAttribute, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { AguaPorDia, Periodo } from '../componentes/agua-por-dia';
import { BotoesDeRega } from '../componentes/botoes-de-rega';
import { FundoQueDesliza } from '../componentes/fundo-que-desliza';
import { GraficoDoSolo } from '../componentes/grafico-do-solo';
import { IconeDeEstado } from '../componentes/icone-de-estado';
import { ListaDeDecisoes } from '../componentes/lista-de-decisoes';
import { LeituraDoSensor, MedidorDeSolo } from '../componentes/medidor-de-solo';
import { TabelaDeComandos } from '../componentes/tabela-de-comandos';
import { descreverSensores, linhaDaRega, progressoDaRega } from '../componentes/situacao';
import { ApiService, mensagemDeErro } from '../dados/api.service';
import { deHoje, porDia } from '../dados/consumo';
import { descreverCorrecao, descreverOnde, ondeCorrige } from '../dados/correcao-de-ph';
import { FazendaStore } from '../dados/fazenda.store';
import { formatarHoraCurta, formatarNumero, formatarQuando, formatarTempo, haQuantoTempo } from '../dados/formatos';
import { alvoDaRega, limiteDiarioDe, limitesDe } from '../dados/limites';
import {
  descreverQuando, irrigadorLigado, leituraValida, phMedio, trechosDeRega, ultimoValor, umidadeMedia,
} from '../dados/mesclagem';
import { Relogio } from '../dados/relogio';

/** Um solo de perto: a umidade média e o pH dos seus sensores, o histórico e, se tiver irrigador, o controle. */
@Component({
  selector: 'app-pagina-solo',
  imports: [AguaPorDia, BotoesDeRega, FormsModule, FundoQueDesliza, GraficoDoSolo, IconeDeEstado, ListaDeDecisoes, MedidorDeSolo, RouterLink, TabelaDeComandos],
  templateUrl: './pagina-solo.html',
  styleUrl: './pagina-solo.css',
})
export class PaginaSolo implements OnDestroy {
  private readonly api = inject(ApiService);
  protected readonly store = inject(FazendaStore);
  protected readonly agora = inject(Relogio).agora;

  /** Vem da rota /solos/:id */
  readonly id = input.required({ transform: numberAttribute });

  protected readonly numero = formatarNumero;
  protected readonly horaCurta = formatarHoraCurta;
  protected readonly haQuanto = haQuantoTempo;

  protected readonly solo = computed(() => this.store.solos().find((s) => s.id === this.id()) ?? null);
  /** Nulo num solo que só mede. */
  protected readonly irrigador = computed(() => this.store.irrigadorPorSolo().get(this.id()) ?? null);
  protected readonly sensores = computed(() => this.store.sensoresPorSolo().get(this.id()) ?? []);
  protected readonly umidade = computed(() => umidadeMedia(this.sensores(), this.agora(), this.store.validadeMs()));
  protected readonly ph = computed(() => phMedio(this.sensores(), this.agora(), this.store.validadeMs()));
  protected readonly soPh = computed(() => this.umidade().total === 0 && this.ph().total > 0);
  protected readonly descreverSensores = descreverSensores;

  protected readonly limites = computed(() => limitesDe(this.solo(), this.store.limitesPadrao()));
  /** O que este solo definiu para si; nulo se segue os padrões da fazenda em tudo. */
  protected readonly limitesProprios = computed(() => {
    const solo = this.solo();
    const quais = [solo?.limitesDeUmidade ? 'umidade' : '', solo?.faixaDePh ? 'pH' : ''].filter(Boolean);
    if (!quais.length) return null;
    return `Este solo tem limites próprios de ${quais.join(' e de ')}${solo?.cultura ? `, para ${solo.cultura.toLowerCase()}` : ''}.`;
  });

  protected readonly alvo = computed(() => alvoDaRega(this.limites().umidade, this.store.regras()?.folgaDaRega ?? 10));
  protected readonly limiteDiario = computed(() => limiteDiarioDe(this.solo(), this.store.regras()?.limiteDiarioMinutos ?? null));

  /** Beta: a partir de que pH a rega deste solo leva corretor, e onde a correção está agora. */
  protected readonly corrige = computed(() =>
    ondeCorrige(this.limites().ph, this.solo()?.correcaoDePh?.tolerancia ?? null, this.irrigador()?.corretorDePh ?? null));
  protected readonly correcao = computed(() => {
    const estado = this.irrigador()?.correcao;
    const definida = this.solo()?.correcaoDePh;
    return estado && definida ? descreverCorrecao(estado, descreverOnde(this.corrige()), definida.maximoPorDia) : null;
  });

  protected readonly periodo = signal<Periodo>(null);
  /** A água deste solo, dia a dia. Nula num solo que só mede e nunca foi regado. */
  protected readonly agua = computed(() => {
    const consumo = this.store.consumo();
    if (!consumo) return null;
    const dias = porDia(consumo, (id) => id === this.id());
    return this.irrigador() || dias.some((d) => d.segundos > 0) ? dias : null;
  });
  protected readonly sobreAAgua = computed(() => {
    const { segundos } = deHoje(this.store.consumo(), this.id());
    const limite = this.limiteDiario();
    const regou = segundos ? `Regou ${formatarTempo(segundos)} hoje` : 'Ainda não regou hoje';
    return limite && this.irrigador()?.regaAutomatica ? `${regou}. O limite da regra é ${formatarTempo(limite)} por dia.` : `${regou}.`;
  });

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
    const id = this.solo()?.setorId;
    return id == null ? null : this.store.nomeDoSetor().get(id) ?? null;
  });

  /** Os outros solos do mesmo setor, para trocar de um para outro sem voltar à fazenda. */
  protected readonly vizinhos = computed(() => {
    const atual = this.solo();
    if (!atual) return [];
    return this.store.solos()
      .filter((s) => s.setorId === atual.setorId)
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true }));
  });

  /** Quanto da rega já passou, de 0 a 100, para a água subir atrás do cubo. */
  protected readonly cheio = computed(() => {
    const i = this.irrigador();
    const progresso = i && progressoDaRega(i, this.store.ultimoComando().get(i.id), this.agora());
    return progresso === null || progresso === undefined ? null : progresso * 100;
  });

  /** O que a linha reservada embaixo dos botões diz. */
  protected readonly linha = computed(() => {
    const i = this.irrigador();
    // A regra desligada já aparece logo abaixo, na caixa dela
    return i && linhaDaRega(i, `irrigador:${i.id}` in this.store.falhas(), this.store.ultimoComando().get(i.id), false, this.agora());
  });

  protected outra: number | null = null;

  protected regarPor() {
    const irrigador = this.irrigador();
    if (!this.outra || !irrigador) return;
    void this.store.regar(irrigador.id, this.outra);
    this.outra = null;
  }

  /** Os agendamentos que miram este solo, direto ou pelo setor. */
  protected readonly agendamentos = computed(() => {
    const s = this.solo();
    if (!s) return [];
    return this.store.agendamentos()
      .filter((a) => a.soloIds.includes(s.id) || (s.setorId !== null && a.setorIds.includes(s.setorId)))
      .map((a) => ({
        ...a,
        quando: descreverQuando(a),
        proxima: a.ativo && a.proximaExecucaoEm ? formatarQuando(a.proximaExecucaoEm, this.agora()) : null,
      }));
  });

  constructor() {
    effect(() => {
      const id = this.id();
      untracked(() => {
        this.store.abrirSolo(id);
        this.periodo.set(null);
      });
    });
  }

  ngOnDestroy() {
    this.store.fecharSolo();
  }

  protected async alternarRegra(evento: Event) {
    const irrigador = this.irrigador();
    if (!irrigador) return;
    const regaAutomatica = (evento.target as HTMLInputElement).checked;
    this.store.recado.set(null);
    try {
      this.store.atualizarLocal(await this.api.atualizarIrrigador(irrigador, { regaAutomatica }));
    } catch (e) {
      (evento.target as HTMLInputElement).checked = !regaAutomatica;
      this.store.recado.set({ texto: mensagemDeErro(e), erro: true });
    }
  }
}
