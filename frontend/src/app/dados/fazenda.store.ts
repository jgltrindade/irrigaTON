import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { ApiService, mensagemDeErro } from './api.service';
import { deHoje } from './consumo';
import { definirFuso, diaDe } from './formatos';
import { limitesDe, limitesPadrao } from './limites';
import { Relogio } from './relogio';
import { calcularPendencias } from './pendencias';
import {
  UltimasLeituras, avancarSerie, irrigadorLigado, juntar, mesclarComando, mesclarDecisao, substituir, ultimoValor,
} from './mesclagem';
import {
  Acao, Agendamento, Comando, Configuracao, Consumo, CorrecaoDoIrrigador, Decisao, EstadoDaCorrecao, Grandeza, Irrigador, Leitura, PontoDaSerie, Previsao,
  Sensor, Setor, Solo,
} from './modelos';

export type EstadoDaConexao = 'conectando' | 'ao-vivo' | 'reconectando';

const LIMITE_DA_LISTA = 30;
const COMANDOS_DA_FAZENDA = 50;
/** De quanto em quanto tempo tentar de novo quando o navegador desiste da conexão. */
const NOVA_TENTATIVA_MS = 3000;
/** Quanto a falha de um pedido fica embaixo dos botões de rega. */
const FALHA_NA_TELA_MS = 20_000;
const DIAS_DE_CONSUMO = 7;
/** As durações oferecidas nos botões de rega. */
const DURACOES = [10, 30, 60];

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
  private tentativa: ReturnType<typeof setTimeout> | null = null;
  private recarga: ReturnType<typeof setTimeout> | null = null;
  private ultimas: Record<Grandeza, UltimasLeituras> = { Umidade: {}, Ph: {} };
  private cargas = 0;
  private retidos: (() => void)[] = [];
  private cadastroCarregado = false;
  private recargaDoConsumo: ReturnType<typeof setTimeout> | null = null;
  private diaDoConsumo = '';

  readonly conexao = signal<EstadoDaConexao>('conectando');
  readonly carregado = signal(false);
  readonly erroAoCarregar = signal<string | null>(null);

  readonly configuracao = signal<Configuracao | null>(null);
  readonly previsao = signal<Previsao | null>(null);
  readonly setores = signal<Setor[]>([]);
  readonly solos = signal<Solo[]>([]);
  readonly irrigadores = signal<Irrigador[]>([]);
  readonly sensores = signal<Sensor[]>([]);
  /** Onde está a correção de pH de cada irrigador cujo solo corrige. Separada, para um evento do irrigador não a apagar. */
  private readonly correcoes = signal<ReadonlyMap<string, EstadoDaCorrecao>>(new Map());
  readonly agendamentos = signal<Agendamento[]>([]);
  readonly comandosDaFazenda = signal<Comando[]>([]);
  /** A água dos últimos dias, em cada solo. Nulo até a primeira resposta. */
  readonly consumo = signal<Consumo | null>(null);

  // O solo aberto na página de detalhe, com o histórico do irrigador dele, se tiver um
  readonly aberto = signal<number | null>(null);
  readonly series = { Umidade: signal<PontoDaSerie[]>([]), Ph: signal<PontoDaSerie[]>([]) };
  readonly decisoes = signal<Decisao[]>([]);
  readonly comandos = signal<Comando[]>([]);

  readonly regras = computed(() => this.configuracao()?.irrigacao ?? null);
  readonly validadeMs = computed(() => (this.regras()?.leituraValidaPorMinutos ?? 2) * 60_000);

  /** Os limites de quem não definiu os próprios. */
  readonly limitesPadrao = computed(() => limitesPadrao(this.configuracao()));
  /** Os limites que valem em cada solo. */
  readonly limitesPorSolo = computed(() =>
    new Map(this.solos().map((s) => [s.id, limitesDe(s, this.limitesPadrao())])));

  /** Os sensores de cada solo: primeiro os de umidade, depois os de pH. */
  readonly sensoresPorSolo = computed(() => {
    const mapa = new Map<number, Sensor[]>();
    const emOrdem = [...this.sensores()].sort((a, b) => Number(a.mede === 'Ph') - Number(b.mede === 'Ph'));
    for (const s of emOrdem) {
      if (s.soloId === null) continue;
      mapa.set(s.soloId, [...(mapa.get(s.soloId) ?? []), s]);
    }
    return mapa;
  });

  /** Cada irrigador com a correção de pH dele, se o solo corrige. */
  private readonly comCorrecao = computed((): Irrigador[] =>
    this.irrigadores().map((i) => (this.correcoes().has(i.id) ? { ...i, correcao: this.correcoes().get(i.id) } : i)));
  /** O irrigador de cada solo. Um solo que só mede não aparece aqui. */
  readonly irrigadorPorSolo = computed(() =>
    new Map(this.comCorrecao().filter((i) => i.soloId !== null).map((i) => [i.soloId!, i])));

  readonly nomeDoSetor = computed(() => new Map(this.setores().map((s) => [s.id, s.nome])));
  readonly nomeDoSolo = computed(() => new Map(this.solos().map((s) => [s.id, s.nome])));
  /** Na operação, um irrigador atende pelo nome do solo que ele rega; sem solo, pelo nome dele. */
  readonly nomeDoIrrigador = computed(() => new Map(this.irrigadores().map((i) => [i.id, this.chamar(i)])));

  private chamar(i: Irrigador) {
    return (i.soloId !== null && this.nomeDoSolo().get(i.soloId)) || i.nome || i.id;
  }

  /** O setor de cada irrigador, pelo solo em que ele está. */
  readonly setorDoIrrigador = computed(() => {
    const setores = new Map(this.solos().map((s) => [s.id, s.setorId]));
    return new Map(this.irrigadores().map((i) => [i.id, i.soloId === null ? null : setores.get(i.soloId) ?? null]));
  });

  // ---- Operação rápida

  readonly duracoes = computed(() => {
    const maximo = this.configuracao()?.duracaoMaximaSegundos ?? 300;
    return DURACOES.filter((s) => s <= maximo);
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
    solos: this.solos(),
    irrigadores: this.comCorrecao(),
    sensores: this.sensores(),
    comandos: this.comandosDaFazenda(),
    agora: this.agora(),
    validadeMs: this.validadeMs(),
    limitesPadrao: this.limitesPadrao(),
    limiteDiarioPadrao: this.regras()?.limiteDiarioMinutos ?? null,
    regadoHoje: (solo) => deHoje(this.consumo(), solo).segundos,
  }));

  readonly regando = computed(() => this.irrigadores().filter((i) => irrigadorLigado(i, this.agora())));

  /** Quem está esperando a resposta da API ("irrigador:id" ou "setor:id"). */
  readonly enviando = signal<ReadonlySet<string>>(new Set());
  /** O último erro de cada alvo. Some sozinho depois de um tempo, menos o de "Parar todos", que é um aviso até a próxima tentativa. */
  readonly falhas = signal<Readonly<Record<string, string>>>({});
  private readonly somem = new Map<string, ReturnType<typeof setTimeout>>();
  /** O que deu certo ou errado na última ação, para o balão no alto da tela: assim nenhum cartão cresce para dizer. */
  readonly recado = signal<{ texto: string; erro: boolean } | null>(null);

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
      this.recado.set({
        erro: false,
        texto: `${acao === 'Ligar' ? `Regando ${n === 1 ? '1 irrigador' : `${n} irrigadores`} por ${segundos} s` : `Parando ${n === 1 ? '1 irrigador' : `${n} irrigadores`}`}.` +
          (fora.length ? ` ${juntar(fora)} ${fora.length === 1 ? 'está offline e ficou' : 'estão offline e ficaram'} de fora.` : ''),
      });
      return resposta.comandos;
    });
  }

  /** Desliga todos os irrigadores que estão regando agora. */
  async pararTodos() {
    const alvos = this.regando().filter((i) => i.online);
    await this.comandar('todos', () => {
      return Promise.all(alvos.map((i) => this.api.comandarIrrigador(i.id, 'Desligar')));
    });
  }

  private esquecerFalha(alvo: string) {
    clearTimeout(this.somem.get(alvo));
    this.somem.delete(alvo);
    this.falhas.update(({ [alvo]: _, ...resto }) => resto);
  }

  private async comandar(alvo: string, enviar: () => Promise<Comando | Comando[]>) {
    this.enviando.update((s) => new Set(s).add(alvo));
    this.esquecerFalha(alvo);
    this.recado.set(null);
    try {
      const resultado = await enviar();
      (Array.isArray(resultado) ? resultado : [resultado]).forEach((c) => this.registrarComando(c));
    } catch (e) {
      const texto = mensagemDeErro(e);
      this.falhas.update((f) => ({ ...f, [alvo]: texto }));
      // "Parar todos" que falha vira um aviso em "Precisa de você"
      if (alvo !== 'todos') {
        this.recado.set({ texto, erro: true });
        this.somem.set(alvo, setTimeout(() => this.esquecerFalha(alvo), FALHA_NA_TELA_MS));
      }
    } finally {
      this.enviando.update((s) => {
        const novo = new Set(s);
        novo.delete(alvo);
        return novo;
      });
    }
  }

  constructor() {
    // À meia-noite da fazenda, "hoje" recomeça do zero, mesmo sem nenhuma rega para avisar
    effect(() => {
      const hoje = diaDe(this.agora());
      untracked(() => {
        if (this.consumo() && hoje !== this.diaDoConsumo) this.recarregarConsumo();
      });
    });
  }

  iniciar() {
    if (this.fonte) return;
    const fonte = new EventSource('/api/eventos');
    this.fonte = fonte;

    fonte.onopen = () => {
      this.conexao.set('ao-vivo');
      void this.carregando(() => this.carregarTudo());
    };
    // Numa queda, o EventSource tenta de novo sozinho. Se a resposta foi um erro (a API reiniciando atrás
    // do nginx, ou a sessão que acabou), ele desiste e fecha: quem tenta de novo é o painel.
    fonte.onerror = () => {
      this.conexao.set('reconectando');
      if (fonte.readyState === 2) this.tentarDeNovo();
    };

    const ouvir = <T>(tipo: string, aplicar: (dados: T) => void) =>
      fonte.addEventListener(tipo, (e) => aplicar(JSON.parse((e as MessageEvent<string>).data) as T));

    ouvir<Leitura>('leitura', (l) => this.aplicarLeitura(l));
    ouvir<Sensor>('sensor', (s) => this.aoVivo(() => {
      if (!s.removidoEm) this.sensores.update((lista) => substituir(lista, s));
    }));
    ouvir<Irrigador>('irrigador', (i) => this.aoVivo(() => {
      const regava = this.irrigadores().some((x) => x.id === i.id && x.ligado);
      if (!i.removidoEm) this.irrigadores.update((lista) => substituir(lista, i));
      if (regava && !i.ligado) this.recarregarConsumo();
    }));
    ouvir<CorrecaoDoIrrigador>('correcao', ({ irrigadorId, correcao }) => this.aoVivo(() => this.correcoes.update((antes) => {
      const depois = new Map(antes);
      if (correcao) depois.set(irrigadorId, correcao);
      else depois.delete(irrigadorId);
      return depois;
    })));
    ouvir<Decisao>('decisao', (d) => {
      if (this.eDoAberto(d.irrigadorId)) this.decisoes.update((lista) => mesclarDecisao(lista, d, LIMITE_DA_LISTA));
    });
    ouvir<Comando>('comando', (c) => this.aoVivo(() => this.registrarComando(c)));
    ouvir<Previsao>('previsao', (p) => this.previsao.set(p));
    ouvir<Agendamento>('agendamento', (a) => this.aoVivo(() => this.agendamentos.update((lista) => substituir(lista, a))));
    ouvir<unknown>('cadastro', () => this.recarregarCadastro());
  }

  /** Sem sessão, nada de eventos nem de novas tentativas. */
  desligar() {
    this.fonte?.close();
    this.fonte = null;
    if (this.tentativa) clearTimeout(this.tentativa);
    this.tentativa = null;
  }

  private tentarDeNovo() {
    this.desligar();
    const tentativa = setTimeout(async () => {
      // O EventSource não diz qual foi o erro; este pedido diz, e sem sessão leva à tela de entrada (e chama desligar)
      const erro = await this.api.acesso().then(() => null, (e: unknown) => e);
      if (this.tentativa !== tentativa) return;
      if (erro) this.tentarDeNovo();
      else {
        this.tentativa = null;
        this.iniciar();
      }
    }, NOVA_TENTATIVA_MS);
    this.tentativa = tentativa;
  }

  /** O irrigador é o do solo aberto na página de detalhe? */
  private eDoAberto(irrigadorId: string) {
    const solo = this.aberto();
    return solo !== null && this.irrigadorPorSolo().get(solo)?.id === irrigadorId;
  }

  registrarComando(c: Comando) {
    this.comandosDaFazenda.update((lista) => mesclarComando(lista, c, COMANDOS_DA_FAZENDA));
    if (this.eDoAberto(c.irrigadorId)) this.comandos.update((lista) => mesclarComando(lista, c, LIMITE_DA_LISTA));
  }

  /** Quem acabou de salvar algo não precisa esperar o evento para ver a mudança. */
  atualizarLocal(item: Irrigador | Sensor | Agendamento) {
    if ('tipo' in item && item.tipo === 'Irrigador') this.irrigadores.update((l) => substituir(l, item));
    else if ('tipo' in item && item.tipo === 'Sensor') this.sensores.update((l) => substituir(l, item));
    else this.agendamentos.update((l) => substituir(l, item as Agendamento));
  }

  abrirSolo(id: number) {
    if (id === this.aberto()) return;
    this.aberto.set(id);
    this.series.Umidade.set([]);
    this.series.Ph.set([]);
    this.decisoes.set([]);
    this.comandos.set([]);
    // Antes do cadastro não se sabe qual é o irrigador do solo: a carga inicial busca o histórico depois dele
    if (this.cadastroCarregado) void this.carregarSolo(id);
  }

  fecharSolo() {
    this.aberto.set(null);
  }

  /** Vários avisos de cadastro seguidos viram uma recarga só. */
  recarregarCadastro() {
    if (this.recarga) clearTimeout(this.recarga);
    this.recarga = setTimeout(() => {
      this.recarga = null;
      void this.carregando(async () => {
        await Promise.all([this.carregarCadastro(), this.carregarConsumo()]);
        // Trocar os sensores ou o irrigador do solo muda o histórico dele
        const aberto = this.aberto();
        if (aberto !== null) await this.carregarSolo(aberto);
      });
    }, 250);
  }

  /** Várias regas que terminam juntas (um setor inteiro) viram um pedido só. */
  private recarregarConsumo() {
    this.diaDoConsumo = diaDe(this.agora());
    if (this.recargaDoConsumo) clearTimeout(this.recargaDoConsumo);
    this.recargaDoConsumo = setTimeout(() => {
      this.recargaDoConsumo = null;
      void this.carregarConsumo();
    }, 500);
  }

  /** O consumo é um extra: se este pedido falhar, o resto do painel segue, e a próxima rega tenta de novo. */
  private async carregarConsumo() {
    this.diaDoConsumo = diaDe(this.agora());
    try {
      this.consumo.set(await this.api.consumo(DIAS_DE_CONSUMO));
    } catch {
      // fica o último consumo conhecido
    }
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
    if (aberto === null) return;
    const sensor = this.sensores().find((s) => s.id === l.sensorId);
    if (sensor?.soloId !== aberto) return;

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
      await Promise.all([this.carregarCadastro(), this.carregarConsumo()]);
      this.erroAoCarregar.set(null);

      const aberto = this.aberto();
      if (aberto !== null) await this.carregarSolo(aberto);
    } catch {
      this.erroAoCarregar.set('Não foi possível carregar os dados da API.');
    } finally {
      this.carregado.set(true);
    }
  }

  private async carregarCadastro() {
    const [fazenda, agendamentos] = await Promise.all([this.api.fazenda(), this.api.agendamentos()]);
    this.setores.set(fazenda.setores);
    this.solos.set(fazenda.solos);
    this.irrigadores.set(fazenda.irrigadores);
    this.sensores.set(fazenda.sensores);
    this.correcoes.set(new Map(fazenda.correcoes.map((c) => [c.irrigadorId, c.correcao!])));
    this.agendamentos.set(agendamentos);
    this.cadastroCarregado = true;
  }

  private async carregarSolo(id: number) {
    if (!this.nomeDoSolo().has(id)) return; // foi excluído, ou o endereço é de um que nunca existiu
    const irrigador = this.irrigadorPorSolo().get(id)?.id;
    const [umidade, ph, decisoes, comandos] = await Promise.all([
      this.api.serie(id, 'Umidade', 30),
      this.api.serie(id, 'Ph', 30),
      irrigador ? this.api.decisoes(irrigador, LIMITE_DA_LISTA) : [],
      irrigador ? this.api.comandos(irrigador, LIMITE_DA_LISTA) : [],
    ]);
    if (id !== this.aberto()) return; // trocou de solo no meio

    // As séries ao vivo continuam da última leitura conhecida de cada sensor
    const conhecidas = (mede: Grandeza): UltimasLeituras => Object.fromEntries(
      (this.sensoresPorSolo().get(id) ?? [])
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
