import { Injectable, computed, inject, signal } from '@angular/core';
import { ApiService, mensagemDeErro } from './api.service';
import { definirFuso } from './formatos';
import { Relogio } from './relogio';
import { calcularPendencias } from './pendencias';
import {
  UltimasLeituras, avancarSerie, irrigadorLigado, juntar, mesclarComando, mesclarDecisao, substituir, ultimoValor,
} from './mesclagem';
import {
  Acao, Agendamento, Comando, Configuracao, Decisao, FaixaDePh, Grandeza, Irrigador, Leitura, PontoDaSerie, Previsao,
  Sensor, Setor,
} from './modelos';

export type EstadoDaConexao = 'conectando' | 'ao-vivo' | 'reconectando';

const LIMITE_DA_LISTA = 30;
const COMANDOS_DA_FAZENDA = 50;
/** A mesma da API, até a configuração chegar. */
const FAIXA_DE_PH: FaixaDePh = { minimo: 5.5, maximo: 6.5 };

/**
 * O estado do painel. Carrega tudo pelos GETs e depois só aplica os eventos ao vivo.
 * A cada reconexão carrega de novo, para não ficar um buraco com o que se perdeu.
 * Mudanças de cadastro chegam como um aviso, e aí a fazenda é recarregada inteira.
 * Enquanto uma carga está em andamento, os eventos de cadastro e de comando esperam
 * e são aplicados na ordem quando ela termina (veja aoVivo).
 */
@Injectable({ providedIn: 'root' })
export class FazendaStore {
  private readonly api = inject(ApiService);
  private readonly agora = inject(Relogio).agora;
  private fonte: EventSource | null = null;
  private recarga: ReturnType<typeof setTimeout> | null = null;
  private ultimas: Record<Grandeza, UltimasLeituras> = { Umidade: {}, Ph: {} };
  private cargas = 0;
  private retidos: (() => void)[] = [];
  private cadastroCarregado = false;

  readonly conexao = signal<EstadoDaConexao>('conectando');
  readonly carregado = signal(false);
  readonly erroAoCarregar = signal<string | null>(null);

  readonly configuracao = signal<Configuracao | null>(null);
  readonly previsao = signal<Previsao | null>(null);
  readonly setores = signal<Setor[]>([]);
  readonly irrigadores = signal<Irrigador[]>([]);
  readonly sensores = signal<Sensor[]>([]);
  readonly agendamentos = signal<Agendamento[]>([]);
  readonly comandosDaFazenda = signal<Comando[]>([]);

  // O irrigador aberto na página de detalhe
  readonly aberto = signal<string | null>(null);
  readonly series = { Umidade: signal<PontoDaSerie[]>([]), Ph: signal<PontoDaSerie[]>([]) };
  readonly decisoes = signal<Decisao[]>([]);
  readonly comandos = signal<Comando[]>([]);

  readonly regras = computed(() => this.configuracao()?.irrigacao ?? null);
  readonly validadeMs = computed(() => (this.regras()?.leituraValidaPorMinutos ?? 2) * 60_000);

  readonly faixaDePh = computed(() => this.configuracao()?.ph ?? FAIXA_DE_PH);

  /** Os sensores de cada irrigador: primeiro os de umidade, depois os de pH. */
  readonly sensoresPorIrrigador = computed(() => {
    const mapa = new Map<string, Sensor[]>();
    const emOrdem = [...this.sensores()].sort((a, b) => Number(a.mede === 'Ph') - Number(b.mede === 'Ph'));
    for (const s of emOrdem) {
      if (!s.irrigadorId) continue;
      mapa.set(s.irrigadorId, [...(mapa.get(s.irrigadorId) ?? []), s]);
    }
    return mapa;
  });

  readonly nomeDoSetor = computed(() => new Map(this.setores().map((s) => [s.id, s.nome])));
  readonly nomeDoIrrigador = computed(() => new Map(this.irrigadores().map((i) => [i.id, i.nome || i.id])));

  // ---- Operação rápida

  /** As durações oferecidas nos botões de rega: a da regra, meio minuto e um minuto. */
  readonly duracoes = computed(() => {
    const maximo = this.configuracao()?.duracaoMaximaSegundos ?? 300;
    const padrao = this.regras()?.duracaoDaRegaSegundos ?? 10;
    return [...new Set([padrao, 30, 60])].filter((s) => s <= maximo).sort((a, b) => a - b);
  });

  /** O comando mais novo de cada irrigador, para mostrar o retorno no próprio cartão. */
  readonly ultimoComando = computed(() => {
    const mapa = new Map<string, Comando>();
    for (const c of this.comandosDaFazenda()) {
      const atual = mapa.get(c.irrigadorId);
      if (!atual || Date.parse(c.criadoEm) > Date.parse(atual.criadoEm)) mapa.set(c.irrigadorId, c);
    }
    return mapa;
  });

  readonly pendencias = computed(() => calcularPendencias({
    irrigadores: this.irrigadores(),
    sensores: this.sensores(),
    comandos: this.comandosDaFazenda(),
    agora: this.agora(),
    validadeMs: this.validadeMs(),
    minima: this.regras()?.umidadeMinima ?? 30,
    critica: this.regras()?.umidadeCritica ?? 15,
    faixaDePh: this.faixaDePh(),
  }));

  readonly regando = computed(() => this.irrigadores().filter((i) => irrigadorLigado(i, this.agora())));

  /** Quem está esperando a resposta da API ("irrigador:id" ou "setor:id"). */
  readonly enviando = signal<ReadonlySet<string>>(new Set());
  /** O último erro de cada alvo, até a próxima tentativa. */
  readonly falhas = signal<Readonly<Record<string, string>>>({});
  /** Uma frase sobre a última ação em lote (setor ou "parar todos"). */
  readonly retorno = signal<{ alvo: string; texto: string } | null>(null);

  regar(irrigadorId: string, segundos: number) {
    return this.comandar(`irrigador:${irrigadorId}`, () => this.api.comandarIrrigador(irrigadorId, 'Ligar', segundos));
  }

  parar(irrigadorId: string) {
    return this.comandar(`irrigador:${irrigadorId}`, () => this.api.comandarIrrigador(irrigadorId, 'Desligar'));
  }

  repetir(c: Comando) {
    return this.comandar(`irrigador:${c.irrigadorId}`,
      () => this.api.comandarIrrigador(c.irrigadorId, c.acao, c.duracaoSegundos ?? undefined));
  }

  async comandarSetor(setorId: number, acao: Acao, segundos?: number) {
    const alvo = `setor:${setorId}`;
    await this.comandar(alvo, async () => {
      const resposta = await this.api.comandarSetor(setorId, acao, segundos);
      const n = resposta.comandos.length;
      const fora = resposta.offline.map((id) => this.nomeDoIrrigador().get(id) ?? id);
      this.retorno.set({
        alvo,
        texto: `${acao === 'Ligar' ? `Regando ${n === 1 ? '1 irrigador' : `${n} irrigadores`} por ${segundos} s` : `Parando ${n === 1 ? '1 irrigador' : `${n} irrigadores`}`}.` +
          (fora.length ? ` ${juntar(fora)} ${fora.length === 1 ? 'está offline e ficou' : 'estão offline e ficaram'} de fora.` : ''),
      });
      return resposta.comandos;
    });
  }

  /** Desliga todos os irrigadores que estão regando agora. */
  async pararTodos() {
    const alvos = this.regando().filter((i) => i.online);
    await this.comandar('todos', async () => {
      const comandos = await Promise.all(alvos.map((i) => this.api.comandarIrrigador(i.id, 'Desligar')));
      this.retorno.set({ alvo: 'todos', texto: `Parando ${alvos.length === 1 ? '1 irrigador' : `${alvos.length} irrigadores`}.` });
      return comandos;
    });
  }

  private async comandar(alvo: string, enviar: () => Promise<Comando | Comando[]>) {
    this.enviando.update((s) => new Set(s).add(alvo));
    this.falhas.update(({ [alvo]: _, ...resto }) => resto);
    try {
      const resultado = await enviar();
      (Array.isArray(resultado) ? resultado : [resultado]).forEach((c) => this.registrarComando(c));
    } catch (e) {
      this.falhas.update((f) => ({ ...f, [alvo]: mensagemDeErro(e) }));
    } finally {
      this.enviando.update((s) => {
        const novo = new Set(s);
        novo.delete(alvo);
        return novo;
      });
    }
  }

  iniciar() {
    if (this.fonte) return;
    const fonte = new EventSource('/api/eventos');
    this.fonte = fonte;

    fonte.onopen = () => {
      this.conexao.set('ao-vivo');
      void this.carregando(() => this.carregarTudo());
    };
    // O EventSource tenta de novo sozinho; aqui só avisa quem está olhando
    fonte.onerror = () => this.conexao.set('reconectando');

    const ouvir = <T>(tipo: string, aplicar: (dados: T) => void) =>
      fonte.addEventListener(tipo, (e) => aplicar(JSON.parse((e as MessageEvent<string>).data) as T));

    ouvir<Leitura>('leitura', (l) => this.aplicarLeitura(l));
    ouvir<Sensor>('sensor', (s) => this.aoVivo(() => {
      if (!s.removidoEm) this.sensores.update((lista) => substituir(lista, s));
    }));
    ouvir<Irrigador>('irrigador', (i) => this.aoVivo(() => {
      if (!i.removidoEm) this.irrigadores.update((lista) => substituir(lista, i));
    }));
    ouvir<Decisao>('decisao', (d) => {
      if (d.irrigadorId === this.aberto()) this.decisoes.update((lista) => mesclarDecisao(lista, d, LIMITE_DA_LISTA));
    });
    ouvir<Comando>('comando', (c) => this.aoVivo(() => this.registrarComando(c)));
    ouvir<Previsao>('previsao', (p) => this.previsao.set(p));
    ouvir<Agendamento>('agendamento', (a) => this.aoVivo(() => this.agendamentos.update((lista) => substituir(lista, a))));
    ouvir<unknown>('cadastro', () => this.recarregarCadastro());
  }

  registrarComando(c: Comando) {
    this.comandosDaFazenda.update((lista) => mesclarComando(lista, c, COMANDOS_DA_FAZENDA));
    if (c.irrigadorId === this.aberto()) this.comandos.update((lista) => mesclarComando(lista, c, LIMITE_DA_LISTA));
  }

  /** Quem acabou de salvar algo não precisa esperar o evento para ver a mudança. */
  atualizarLocal(item: Irrigador | Sensor | Agendamento) {
    if ('tipo' in item && item.tipo === 'Irrigador') this.irrigadores.update((l) => substituir(l, item));
    else if ('tipo' in item && item.tipo === 'Sensor') this.sensores.update((l) => substituir(l, item));
    else this.agendamentos.update((l) => substituir(l, item as Agendamento));
  }

  abrirIrrigador(id: string) {
    if (id === this.aberto()) return;
    this.aberto.set(id);
    this.series.Umidade.set([]);
    this.series.Ph.set([]);
    this.decisoes.set([]);
    this.comandos.set([]);
    void this.carregarIrrigador(id);
  }

  fecharIrrigador() {
    this.aberto.set(null);
  }

  /** Vários avisos de cadastro seguidos viram uma recarga só. */
  recarregarCadastro() {
    if (this.recarga) clearTimeout(this.recarga);
    this.recarga = setTimeout(() => {
      this.recarga = null;
      void this.carregando(() => this.carregarCadastro());
    }, 250);
  }

  /**
   * Um evento de cadastro ou de comando que chega durante uma carga espera por ela.
   * Aplicado na hora, ele cairia numa lista ainda vazia (a tela mostraria só aquele item)
   * ou seria apagado pelo resultado da carga. Depois, os retidos são aplicados na ordem
   * em que chegaram, então o último de cada item é o estado mais novo.
   */
  private aoVivo(aplicar: () => void) {
    if (this.cargas > 0) this.retidos.push(aplicar);
    else aplicar();
  }

  /** Marca uma carga em andamento; quando a última termina, solta os eventos retidos. */
  private async carregando(carga: () => Promise<void>) {
    this.cargas++;
    try {
      await carga();
    } finally {
      this.cargas--;
      if (this.cargas === 0) {
        const retidos = this.retidos;
        this.retidos = [];
        // Sem o cadastro, os eventos só dariam uma fazenda pela metade: a próxima carga traz tudo
        if (this.cadastroCarregado) retidos.forEach((aplicar) => aplicar());
      }
    }
  }

  private aplicarLeitura(l: Leitura) {
    const aberto = this.aberto();
    if (!aberto) return;
    const sensor = this.sensores().find((s) => s.id === l.sensorId);
    if (sensor?.irrigadorId !== aberto) return;

    const { mede } = sensor;
    const { serie, ultimas } = avancarSerie(
      mede, this.series[mede](), this.ultimas[mede], l, this.validadeMs(), Date.now());
    this.ultimas[mede] = ultimas;
    this.series[mede].set(serie);
  }

  private async carregarTudo() {
    try {
      const [configuracao, previsao, comandos] = await Promise.all([
        this.api.configuracao(),
        this.api.previsao(),
        this.api.comandos(null, COMANDOS_DA_FAZENDA),
      ]);
      definirFuso(configuracao.fusoHorario);
      this.configuracao.set(configuracao);
      this.previsao.set(previsao);
      this.comandosDaFazenda.set(comandos);
      await this.carregarCadastro();
      this.erroAoCarregar.set(null);

      const aberto = this.aberto();
      if (aberto) await this.carregarIrrigador(aberto);
    } catch {
      this.erroAoCarregar.set('Não foi possível carregar os dados da API.');
    } finally {
      this.carregado.set(true);
    }
  }

  private async carregarCadastro() {
    const [fazenda, agendamentos] = await Promise.all([this.api.fazenda(), this.api.agendamentos()]);
    this.setores.set(fazenda.setores);
    this.irrigadores.set(fazenda.irrigadores);
    this.sensores.set(fazenda.sensores);
    this.agendamentos.set(agendamentos);
    this.cadastroCarregado = true;
  }

  private async carregarIrrigador(id: string) {
    const [umidade, ph, decisoes, comandos] = await Promise.all([
      this.api.serie(id, 'Umidade', 30),
      this.api.serie(id, 'Ph', 30),
      this.api.decisoes(id, LIMITE_DA_LISTA),
      this.api.comandos(id, LIMITE_DA_LISTA),
    ]);
    if (id !== this.aberto()) return; // trocou de irrigador no meio

    // As séries ao vivo continuam da última leitura conhecida de cada sensor
    const conhecidas = (mede: Grandeza): UltimasLeituras => Object.fromEntries(
      (this.sensoresPorIrrigador().get(id) ?? [])
        .filter((s) => s.mede === mede && s.ultimaLeituraEm && ultimoValor(s) !== null)
        .map((s) => [s.id, { em: Date.parse(s.ultimaLeituraEm!), valor: ultimoValor(s)! }]),
    );
    this.ultimas = { Umidade: conhecidas('Umidade'), Ph: conhecidas('Ph') };
    this.series.Umidade.set(umidade);
    this.series.Ph.set(ph);
    this.decisoes.set(decisoes);
    this.comandos.set(comandos);
  }
}
