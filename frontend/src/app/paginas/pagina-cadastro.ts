import { Component, computed, effect, inject, input, numberAttribute, signal, untracked } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { IconeDeAparelho } from '../componentes/icone-de-aparelho';
import { IconeDeEstado } from '../componentes/icone-de-estado';
import { ApiService, mensagemDeErro } from '../dados/api.service';
import { FazendaStore } from '../dados/fazenda.store';
import { formatarMedida, formatarNumero, formatarTempo, haQuantoTempo, plural } from '../dados/formatos';
import { Rascunho, descreverUmidade, erroNaUmidade, erroNoLimiteDiario, erroNoPh } from '../dados/limites';
import { ultimoValor } from '../dados/mesclagem';
import { FaixaDePh, Grandeza, Irrigador, LimitesDeUmidade, PedidoDeSolo, Sensor, Setor, Solo } from '../dados/modelos';
import { Relogio } from '../dados/relogio';

/** O que está aberto para edição: "setor:3", "solo:2", "irrigador:irrigador-01" ou "sensor:sensor-04". */
type Edicao = `setor:${number}` | `solo:${number}` | `irrigador:${string}` | `sensor:${string}`;

/** O painel de cadastro aberto no topo. Um sensor é cadastrado já dizendo o que ele mede. */
type Cadastro = 'setor' | 'solo' | 'irrigador' | Grandeza;

type Aparelho = Irrigador | Sensor;

interface Grupo {
  /** O id do setor, ou "sem" para os solos sem setor */
  id: number | 'sem';
  nome: string;
  setor: Setor | null;
  solos: Solo[];
}

/** No formulário, um campo de limite pode estar vazio; nulo é o solo que segue o padrão. */
type RascunhoDeSolo = Omit<PedidoDeSolo, 'limitesDeUmidade' | 'faixaDePh' | 'limiteDiarioMinutos'> & {
  limitesDeUmidade: Rascunho<LimitesDeUmidade> | null;
  faixaDePh: Rascunho<FaixaDePh> | null;
  limiteDiario: { minutos: number | null } | null;
};

const soloVazio = (): RascunhoDeSolo => ({
  nome: '', setorId: null, irrigadorId: null, sensorIds: [], cultura: null,
  limitesDeUmidade: null, faixaDePh: null, limiteDiario: null,
});

/**
 * O cadastro da fazenda, lido como a fazenda: cada setor com seus solos, e cada solo com o irrigador
 * e os sensores associados a ele. Aparelhos sem solo ficam num aviso no topo.
 */
@Component({
  selector: 'app-pagina-cadastro',
  imports: [FormsModule, IconeDeAparelho, IconeDeEstado, NgTemplateOutlet, RouterLink],
  templateUrl: './pagina-cadastro.html',
  styleUrl: './pagina-cadastro.css',
})
export class PaginaCadastro {
  private readonly api = inject(ApiService);
  protected readonly store = inject(FazendaStore);
  protected readonly agora = inject(Relogio).agora;

  protected readonly cadastrandoAparelho = computed(() => {
    const qual = this.cadastro();
    return qual !== null && qual !== 'setor' && qual !== 'solo';
  });

  /** Vem de /cadastro?solo=3: quem chega de um solo já encontra a edição dele aberta. */
  readonly solo = input(NaN, { transform: numberAttribute });

  protected readonly medida = formatarMedida;
  protected readonly numero = formatarNumero;
  protected readonly descreverUmidade = descreverUmidade;
  protected readonly valor = ultimoValor;
  protected readonly haQuanto = haQuantoTempo;
  protected readonly plural = plural;

  protected readonly aviso = signal<{ texto: string; erro: boolean } | null>(null);
  protected readonly editando = signal<Edicao | null>(null);
  protected readonly cadastro = signal<Cadastro | null>(null);

  /** O que a pessoa está digitando na edição aberta. */
  protected rascunho = { nome: '', soloId: null as number | null, vazaoLitrosPorMinuto: null as number | null };
  /** O solo do formulário aberto, novo ou em edição, com quem está marcado para ficar nele. */
  protected rascunhoDeSolo = soloVazio();

  protected novoSetor = '';
  protected novoIrrigador = { id: '', nome: '', soloId: null as number | null, vazaoLitrosPorMinuto: null as number | null };
  protected novoSensor = { id: '', nome: '', soloId: null as number | null };

  private readonly porId = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id, 'pt-BR', { numeric: true });

  /** Os solos pelo nome, para as listas de escolha. */
  protected readonly solos = computed(() =>
    [...this.store.solos()].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true })));

  /** Os setores na ordem da fazenda e, no fim, quem ainda não tem setor. */
  protected readonly grupos = computed<Grupo[]>(() => {
    const grupos: Grupo[] = this.store.setores().map((s) => ({
      id: s.id, nome: s.nome, setor: s, solos: this.solos().filter((x) => x.setorId === s.id),
    }));
    const sem = this.solos().filter((s) => s.setorId === null);
    if (sem.length) grupos.push({ id: 'sem', nome: 'Sem setor', setor: null, solos: sem });
    return grupos;
  });

  /** Aparelhos que não estão em nenhum solo: não regam sozinhos nem entram em média. Os irrigadores primeiro. */
  protected readonly soltos = computed((): Aparelho[] => [
    ...this.store.irrigadores().filter((i) => i.soloId === null).sort(this.porId),
    ...this.store.sensores().filter((s) => s.soloId === null).sort(this.porId),
  ]);

  /** O aparelho com a edição aberta, se houver. */
  protected readonly aparelhoEditado = computed((): Aparelho | null => {
    const aberto = this.editando();
    return [...this.store.irrigadores(), ...this.store.sensores()].find((a) => this.chave(a) === aberto) ?? null;
  });

  constructor() {
    // Espera o cadastro chegar: a página pode ser a primeira a abrir
    effect(() => {
      const solo = this.store.solos().find((s) => s.id === this.solo());
      if (!solo || this.aberturaFeita === solo.id) return;
      this.aberturaFeita = solo.id;
      untracked(() => {
        this.editarSolo(solo);
        setTimeout(() => document.getElementById(`solo-${solo.id}`)?.scrollIntoView({ block: 'start' }));
      });
    });
  }
  private aberturaFeita: number | null = null;

  protected nome(a: Aparelho) {
    return a.nome || a.id;
  }

  protected chave(a: Aparelho): Edicao {
    return a.tipo === 'Irrigador' ? `irrigador:${a.id}` : `sensor:${a.id}`;
  }

  protected tipoDe(a: Aparelho): 'Irrigador' | Grandeza {
    return a.tipo === 'Irrigador' ? 'Irrigador' : a.mede;
  }

  protected oQueE(a: Aparelho) {
    return a.tipo === 'Irrigador' ? 'irrigador' : a.mede === 'Ph' ? 'sensor de pH' : 'sensor de umidade';
  }

  protected sensoresDo(solo: number): Sensor[] {
    const sensores = [...(this.store.sensoresPorSolo().get(solo) ?? [])].sort(this.porId);
    return [...sensores.filter((s) => s.mede === 'Umidade'), ...sensores.filter((s) => s.mede === 'Ph')];
  }

  protected irrigadorDo(solo: number) {
    return this.store.irrigadorPorSolo().get(solo) ?? null;
  }

  protected contar(g: Grupo) {
    const aparelhos = g.solos.reduce((n, s) => n + this.aparelhosDo(s.id), 0);
    return `${plural(g.solos.length, 'solo', 'solos')}, ${plural(aparelhos, 'aparelho', 'aparelhos')}`;
  }

  private aparelhosDo(solo: number) {
    return this.sensoresDo(solo).length + (this.irrigadorDo(solo) ? 1 : 0);
  }

  protected nomeDoSolo(id: number | null) {
    return id === null ? '' : this.store.nomeDoSolo().get(id) ?? '';
  }

  /** Um solo só aceita outro irrigador pelo formulário dele; aqui, os ocupados aparecem apagados. */
  protected ocupado(solo: number, irrigador?: Aparelho) {
    const dono = this.irrigadorDo(solo);
    return dono !== null && dono.id !== irrigador?.id;
  }

  /** Para associar a um solo: os livres primeiro, depois os que mudariam de solo. */
  private livresPrimeiro<T extends Aparelho>(aparelhos: T[]): T[] {
    return [...aparelhos.filter((a) => a.soloId === null).sort(this.porId), ...aparelhos.filter((a) => a.soloId !== null).sort(this.porId)];
  }

  /** O que o "+ Associar" de um solo oferece. O irrigador só entra na lista enquanto ele não tem um. */
  protected paraAssociar(solo: number) {
    const sensores = this.livresPrimeiro(this.store.sensores().filter((s) => s.soloId !== solo));
    return [
      { nome: 'Irrigadores', itens: this.irrigadorDo(solo) ? [] : this.livresPrimeiro(this.store.irrigadores()) },
      { nome: 'Sensores de umidade', itens: sensores.filter((s) => s.mede === 'Umidade') },
      { nome: 'Sensores de pH', itens: sensores.filter((s) => s.mede === 'Ph') },
    ].filter((g) => g.itens.length);
  }

  // ---- O formulário de um solo

  protected readonly tiposDeSensor: { mede: Grandeza; titulo: string }[] = [
    { mede: 'Umidade', titulo: 'Sensores de umidade' },
    { mede: 'Ph', titulo: 'Sensores de pH' },
  ];

  protected irrigadoresParaEscolher() {
    return this.livresPrimeiro(this.store.irrigadores());
  }

  /** Os sensores à mão (deste solo e os livres) e, à parte, os que hoje estão em outro solo. */
  protected sensoresParaEscolher(mede: Grandeza, solo: Solo | null) {
    const todos = this.store.sensores().filter((s) => s.mede === mede).sort(this.porId);
    const aMao = (s: Sensor) => s.soloId === null || s.soloId === solo?.id;
    return { aMao: todos.filter(aMao), emOutros: todos.filter((s) => !aMao(s)) };
  }

  protected alternarSensor(id: string) {
    const ids = this.rascunhoDeSolo.sensorIds;
    this.rascunhoDeSolo.sensorIds = ids.includes(id) ? ids.filter((s) => s !== id) : [...ids, id];
  }

  // ---- Abrir e fechar

  /** Começa pelos valores padrão, que são o ponto de partida mais útil. */
  protected definirUmidade(proprios: boolean) {
    this.rascunhoDeSolo.limitesDeUmidade = proprios ? { ...this.store.limitesPadrao().umidade } : null;
  }

  protected definirPh(proprios: boolean) {
    this.rascunhoDeSolo.faixaDePh = proprios ? { ...this.store.limitesPadrao().ph } : null;
  }

  protected erroDeUmidade() {
    const l = this.rascunhoDeSolo.limitesDeUmidade;
    return l && erroNaUmidade(l);
  }

  protected erroDePh() {
    const f = this.rascunhoDeSolo.faixaDePh;
    return f && erroNoPh(f);
  }

  protected podeSalvarSolo() {
    return this.rascunhoDeSolo.nome.trim() !== '' && !this.erroDeUmidade() && !this.erroDePh() && !this.erroDoLimiteDiario();
  }

  /** Os 120 minutos de sempre, ou um ponto de partida razoável quando a fazenda não tem limite. */
  protected definirLimiteDiario(proprio: boolean) {
    this.rascunhoDeSolo.limiteDiario = proprio ? { minutos: this.store.regras()?.limiteDiarioMinutos || 120 } : null;
  }

  protected erroDoLimiteDiario() {
    const l = this.rascunhoDeSolo.limiteDiario;
    return l && erroNoLimiteDiario(l.minutos);
  }

  protected readonly limiteDiarioPadrao = computed(() => {
    const minutos = this.store.regras()?.limiteDiarioMinutos;
    return minutos
      ? `Usa o padrão da fazenda: ${formatarTempo(minutos * 60)}. É o que segura a rega se um sensor com defeito marcar seco o dia todo.`
      : 'Sem limite: a regra rega sempre que o solo estiver seco.';
  });

  // ---- Culturas prontas

  /** As prontas e a deste solo, que pode ter saído da lista depois. */
  protected culturas() {
    const prontas = (this.store.configuracao()?.culturas ?? []).map((c) => c.nome);
    const atual = this.rascunhoDeSolo.cultura;
    return atual && !prontas.includes(atual) ? [atual, ...prontas] : prontas;
  }

  private pronta(nome: string | null) {
    return this.store.configuracao()?.culturas.find((c) => c.nome === nome) ?? null;
  }

  /** Os limites do formulário ainda são os da cultura? */
  private segueACultura(nome: string | null) {
    const c = this.pronta(nome);
    const { limitesDeUmidade: u, faixaDePh: f } = this.rascunhoDeSolo;
    return c !== null && u !== null && f !== null
      && u.minima === c.umidade.minima && u.critica === c.umidade.critica && u.maxima === c.umidade.maxima
      && f.minimo === c.ph.minimo && f.maximo === c.ph.maximo;
  }

  /** Escolher preenche os limites. Tirar a cultura volta aos padrões, a não ser que alguém tenha ajustado os números. */
  protected escolherCultura(nome: string | null) {
    const seguia = this.segueACultura(this.rascunhoDeSolo.cultura);
    this.rascunhoDeSolo.cultura = nome;
    const c = this.pronta(nome);
    if (c) {
      this.rascunhoDeSolo.limitesDeUmidade = { ...c.umidade };
      this.rascunhoDeSolo.faixaDePh = { ...c.ph };
    } else if (seguia) {
      this.rascunhoDeSolo.limitesDeUmidade = null;
      this.rascunhoDeSolo.faixaDePh = null;
    }
  }

  protected ajudaDaCultura() {
    const { cultura } = this.rascunhoDeSolo;
    if (cultura === null) return 'Escolher uma preenche os limites de umidade e de pH.';
    return this.segueACultura(cultura)
      ? 'Os limites abaixo são um ponto de partida: ajuste ao seu solo, se precisar.'
      : 'Os limites abaixo foram ajustados para este solo.';
  }

  protected abrirCadastro(qual: Cadastro) {
    const fechar = this.cadastro() === qual;
    this.cadastro.set(fechar ? null : qual);
    if (fechar || qual !== 'solo') return;
    this.editando.set(null); // um formulário de solo por vez: os dois usam o mesmo rascunho
    this.rascunhoDeSolo = soloVazio();
  }

  protected editarSetor(s: Setor) {
    this.rascunho = { nome: s.nome, soloId: null, vazaoLitrosPorMinuto: null };
    this.editando.set(`setor:${s.id}`);
  }

  protected editarSolo(s: Solo) {
    if (this.cadastro() === 'solo') this.cadastro.set(null);
    this.rascunhoDeSolo = {
      nome: s.nome, setorId: s.setorId, irrigadorId: this.irrigadorDo(s.id)?.id ?? null,
      sensorIds: this.sensoresDo(s.id).map((x) => x.id),
      cultura: s.cultura,
      limiteDiario: s.limiteDiarioMinutos === null ? null : { minutos: s.limiteDiarioMinutos },
      limitesDeUmidade: s.limitesDeUmidade && { ...s.limitesDeUmidade },
      faixaDePh: s.faixaDePh && { ...s.faixaDePh },
    };
    this.editando.set(`solo:${s.id}`);
  }

  protected editarAparelho(a: Aparelho) {
    this.rascunho = {
      nome: a.nome, soloId: a.soloId, vazaoLitrosPorMinuto: a.tipo === 'Irrigador' ? a.vazaoLitrosPorMinuto : null,
    };
    this.editando.set(this.chave(a));
  }

  protected fecharEdicao() {
    this.editando.set(null);
  }

  private async fazer(acao: () => Promise<unknown>, sucesso: string) {
    this.aviso.set(null);
    try {
      await acao();
      this.aviso.set({ texto: sucesso, erro: false });
      return true;
    } catch (e) {
      this.aviso.set({ texto: mensagemDeErro(e), erro: true });
      this.store.recarregarCadastro(); // desfaz o que a tela mostrou e não valeu
      return false;
    }
  }

  // ---- Setores

  protected async criarSetor() {
    const nome = this.novoSetor.trim();
    if (await this.fazer(() => this.api.criarSetor(nome).then(() => this.store.recarregarCadastro()), `Setor ${nome} criado.`)) {
      this.novoSetor = '';
      this.cadastro.set(null);
    }
  }

  protected async salvarSetor(s: Setor) {
    const nome = this.rascunho.nome.trim();
    if (!nome || nome === s.nome) return this.fecharEdicao();
    if (await this.fazer(() => this.api.renomearSetor(s.id, nome).then(() => this.store.recarregarCadastro()), `Setor renomeado para ${nome}.`))
      this.fecharEdicao();
  }

  protected async excluirSetor(s: Setor) {
    const n = this.store.solos().filter((x) => x.setorId === s.id).length;
    const solos = n ? ` ${plural(n, 'solo fica', 'solos ficam')} sem setor, e` : '';
    if (!confirm(`Excluir o setor ${s.nome}?${solos} ele sai dos agendamentos que o regam.`)) return;
    this.fecharEdicao();
    await this.fazer(() => this.api.excluirSetor(s.id).then(() => this.store.recarregarCadastro()), `Setor ${s.nome} excluído.`);
  }

  // ---- Solos

  /** Salva o solo e quem está nele. Quem veio de outro solo muda para este. */
  protected async salvarSolo(s: Solo | null) {
    if (!this.podeSalvarSolo()) return;
    // Sem erros, os campos obrigatórios dos limites estão preenchidos
    const { limiteDiario, ...resto } = this.rascunhoDeSolo;
    const pedido = { ...resto, nome: resto.nome.trim(), limiteDiarioMinutos: limiteDiario?.minutos ?? null } as PedidoDeSolo;
    const salvo = await this.fazer(
      () => this.api.salvarSolo(pedido, s?.id).then(() => this.store.recarregarCadastro()),
      s ? `${pedido.nome} salvo.` : `Solo ${pedido.nome} criado.`);
    if (!salvo) return;
    if (s) this.fecharEdicao();
    else this.cadastro.set(null);
  }

  protected async excluirSolo(s: Solo) {
    const n = this.aparelhosDo(s.id);
    const aparelhos = n ? ` ${plural(n, 'aparelho fica', 'aparelhos ficam')} sem solo, com o histórico guardado, e` : '';
    if (!confirm(`Excluir o solo ${s.nome}?${aparelhos} ele sai dos agendamentos que o regam.`)) return;
    this.fecharEdicao();
    await this.fazer(() => this.api.excluirSolo(s.id).then(() => this.store.recarregarCadastro()), `Solo ${s.nome} excluído.`);
  }

  // ---- Irrigadores e sensores

  protected async cadastrarIrrigador() {
    const pedido = { ...this.novoIrrigador, id: this.novoIrrigador.id.trim(), nome: this.novoIrrigador.nome.trim() };
    if (await this.fazer(async () => this.store.atualizarLocal(await this.api.cadastrarIrrigador(pedido)),
      `Irrigador ${pedido.nome || pedido.id} cadastrado. Ele aparece online quando se conectar ao broker.`))
      // A vazão fica: quem cadastra vários costuma ter o mesmo modelo. O solo escolhido já está ocupado por este
      this.novoIrrigador = { ...this.novoIrrigador, id: '', nome: '', soloId: null };
  }

  protected async cadastrarSensor(mede: Grandeza) {
    const pedido = { ...this.novoSensor, mede, id: this.novoSensor.id.trim(), nome: this.novoSensor.nome.trim() };
    if (await this.fazer(async () => this.store.atualizarLocal(await this.api.cadastrarSensor(pedido)),
      `Sensor ${pedido.nome || pedido.id} cadastrado.`))
      this.novoSensor = { id: '', nome: '', soloId: this.novoSensor.soloId };
  }

  protected async mudarRegra(i: Irrigador, regaAutomatica: boolean) {
    await this.fazer(async () => this.store.atualizarLocal(await this.api.atualizarIrrigador(i, { regaAutomatica })),
      `Regra automática ${regaAutomatica ? 'ligada' : 'desligada'} para ${this.nomeDoSolo(i.soloId) || this.nome(i)}.`);
  }

  private async salvarAparelho(a: Aparelho, mudancas: { nome?: string; soloId?: number | null; vazaoLitrosPorMinuto?: number | null }, texto: string) {
    return this.fazer(async () => this.store.atualizarLocal(
      a.tipo === 'Irrigador' ? await this.api.atualizarIrrigador(a, mudancas) : await this.api.atualizarSensor(a, mudancas)), texto);
  }

  protected associar(a: Aparelho, soloId: number) {
    return this.salvarAparelho(a, { soloId }, `${this.nome(a)} agora está em ${this.nomeDoSolo(soloId)}.`);
  }

  /** O "+ Associar" de um solo: escolher na lista já associa, e a lista volta ao começo. */
  protected async associarAqui(s: Solo, evento: Event) {
    const select = evento.target as HTMLSelectElement;
    const aparelho = [...this.store.irrigadores(), ...this.store.sensores()].find((a) => a.id === select.value);
    select.value = '';
    if (aparelho) await this.associar(aparelho, s.id);
  }

  /** Salva o nome e o solo da edição aberta. */
  protected async salvarEdicao(a: Aparelho) {
    const nome = this.rascunho.nome.trim();
    const { soloId, vazaoLitrosPorMinuto } = this.rascunho;
    const mesmaVazao = a.tipo !== 'Irrigador' || vazaoLitrosPorMinuto === a.vazaoLitrosPorMinuto;
    if (nome === a.nome && soloId === a.soloId && mesmaVazao) return this.fecharEdicao();
    const quem = nome || a.id;
    const texto = soloId === a.soloId ? `${quem} salvo.`
      : soloId === null ? `${quem} ficou sem solo.`
      : `${quem} agora está em ${this.nomeDoSolo(soloId)}.`;
    if (await this.salvarAparelho(a, { nome, soloId, vazaoLitrosPorMinuto }, texto)) this.fecharEdicao();
  }

  protected async remover(a: Aparelho) {
    const consequencia = a.tipo === 'Sensor' ? 'As leituras dele ficam guardadas.'
      : (a.soloId === null ? '' : `${this.nomeDoSolo(a.soloId)} fica sem irrigador. `) + 'O histórico dele fica guardado.';
    const tipo = a.tipo === 'Sensor' ? 'sensor' : 'irrigador';
    if (!confirm(`Remover o ${tipo} ${this.nome(a)}? ${consequencia}`)) return;
    await this.fazer(
      () => (a.tipo === 'Sensor' ? this.api.removerSensor(a.id) : this.api.removerIrrigador(a.id)).then(() => this.store.recarregarCadastro()),
      `${tipo === 'sensor' ? 'Sensor' : 'Irrigador'} ${this.nome(a)} removido.`);
  }

  protected leituraRecente(s: Sensor) {
    return s.ultimaLeituraEm !== null && this.agora() - Date.parse(s.ultimaLeituraEm) <= this.store.validadeMs();
  }
}
