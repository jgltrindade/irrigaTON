import { Component, computed, effect, inject, output, signal, untracked, viewChild } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ApiService, mensagemDeErro } from '../dados/api.service';
import { Aparelho, ChaveDeAparelho, chamar, chaveDe, comMaiuscula, leituraRecente, oQueE, porNome, porNomeDeAparelho, tipoDe } from '../dados/cadastro';
import { CORRECAO_PADRAO, CORRETORES, ondeCorrige } from '../dados/correcao-de-ph';
import { FazendaStore } from '../dados/fazenda.store';
import { formatarMedida, formatarNumero, formatarTempo, haQuantoTempo, plural } from '../dados/formatos';
import { Rascunho, descreverUmidade, erroNaUmidade, erroNoLimiteDiario, erroNoPh } from '../dados/limites';
import { ultimoValor } from '../dados/mesclagem';
import { CorrecaoDePh, CorretorDePh, FaixaDePh, Grandeza, LimitesDeUmidade, PedidoDeSolo, Sensor, Setor, Solo } from '../dados/modelos';
import { Relogio } from '../dados/relogio';
import { EscalaDePh } from './escala-de-ph';
import { FolhaDoPe } from './folha-do-pe';
import { IconeDeAparelho } from './icone-de-aparelho';
import { IconeDeEstado } from './icone-de-estado';
import { LinhaDeAparelho } from './linha-de-aparelho';
import { PlantaDaCultura } from './planta-da-cultura';
import { Recado, TextoDoRecado } from './recado';

type TipoDeAparelho = 'Irrigador' | Grandeza;

/** Uma tela dentro do painel. Elas se empilham: do solo vai-se a um sensor dele, e a seta volta ao solo. */
type Tela =
  | { tipo: 'solo'; id: number }
  | { tipo: 'form-solo'; id: number | null }
  | { tipo: 'aparelho'; chave: ChaveDeAparelho }
  | { tipo: 'associar'; solo: number }
  | { tipo: 'novo'; solo: number | null }
  | { tipo: 'novo-aparelho'; qual: TipoDeAparelho }
  | { tipo: 'setor'; id: number | null }
  | { tipo: 'soltos' }
  | { tipo: 'confirmar'; titulo: string; texto: string; botao: string; fazer: () => Promise<void> };

/** No formulário, um campo de limite pode estar vazio; nulo é o solo que segue o padrão. */
type RascunhoDeSolo = Omit<PedidoDeSolo, 'limitesDeUmidade' | 'faixaDePh' | 'limiteDiarioMinutos' | 'correcaoDePh'> & {
  correcaoDePh: Rascunho<CorrecaoDePh> | null;
  limitesDeUmidade: Rascunho<LimitesDeUmidade> | null;
  faixaDePh: Rascunho<FaixaDePh> | null;
  limiteDiario: { minutos: number | null } | null;
};

const soloVazio = (): RascunhoDeSolo => ({
  nome: '', setorId: null, irrigadorId: null, sensorIds: [], cultura: null,
  limitesDeUmidade: null, faixaDePh: null, limiteDiario: null, consideraChuva: true, correcaoDePh: null,
});

/**
 * Tudo o que se faz no Cadastro com um solo, um aparelho ou um setor, num painel por cima da lista:
 * ver quem está num solo, associar, editar, criar e excluir. A página só lista e manda abrir.
 */
@Component({
  selector: 'app-painel-do-cadastro',
  imports: [EscalaDePh, FolhaDoPe, FormsModule, IconeDeAparelho, IconeDeEstado, LinhaDeAparelho, NgTemplateOutlet, PlantaDaCultura, Recado, RouterLink],
  templateUrl: './painel-do-cadastro.html',
  styleUrl: './painel-do-cadastro.css',
})
export class PainelDoCadastro {
  private readonly api = inject(ApiService);
  protected readonly store = inject(FazendaStore);
  protected readonly agora = inject(Relogio).agora;
  private readonly folha = viewChild.required(FolhaDoPe);

  protected readonly chamar = chamar;
  protected readonly chaveDe = chaveDe;
  protected readonly oQueE = oQueE;
  protected readonly tipoDe = tipoDe;
  protected readonly medida = formatarMedida;
  protected readonly numero = formatarNumero;
  protected readonly descreverUmidade = descreverUmidade;
  protected readonly valor = ultimoValor;
  protected readonly haQuanto = haQuantoTempo;
  protected readonly plural = plural;

  /** Um setor ou um solo novo: o setor onde ele aparece, para a página deixá-lo à vista. */
  readonly criou = output<number | 'sem'>();

  /** As telas abertas, da primeira à atual. Ficam depois de fechar, para o conteúdo não sumir na descida. */
  private readonly pilha = signal<Tela[]>([]);
  readonly aberto = signal(false);
  protected readonly tela = computed(() => this.pilha().at(-1) ?? null);
  protected readonly podeVoltar = computed(() => this.pilha().length > 1);

  /** O resultado da última ação. A página mostra quando o painel está fechado. */
  readonly recado = signal<TextoDoRecado | null>(null);
  protected readonly salvando = signal(false);

  /** O que a pessoa está digitando na edição de um aparelho ou de um setor. */
  protected rascunho = { nome: '', soloId: null as number | null, vazaoLitrosPorMinuto: null as number | null, corretorDePh: null as CorretorDePh | null };
  protected readonly corretores = CORRETORES;
  protected rascunhoDeSolo = soloVazio();
  protected novo = { id: '', nome: '', soloId: null as number | null, vazaoLitrosPorMinuto: null as number | null };

  /** O solo recém-criado: o painel vai para ele quando a fazenda recarregada chegar com ele. */
  private readonly criado = signal<number | null>(null);

  /** Os solos pelo nome, para as listas de escolha. */
  protected readonly solos = computed(() => [...this.store.solos()].sort(porNome));

  protected readonly solo = computed((): Solo | null => {
    const t = this.tela();
    const id = t?.tipo === 'solo' || t?.tipo === 'form-solo' ? t.id : t?.tipo === 'associar' ? t.solo : null;
    return this.store.solos().find((s) => s.id === id) ?? null;
  });

  protected readonly aparelho = computed((): Aparelho | null => {
    const t = this.tela();
    return t?.tipo === 'aparelho' ? this.aparelhos().find((a) => chaveDe(a) === t.chave) ?? null : null;
  });

  protected readonly setor = computed((): Setor | null => {
    const t = this.tela();
    return t?.tipo === 'setor' ? this.store.setores().find((s) => s.id === t.id) ?? null : null;
  });

  private readonly aparelhos = computed((): Aparelho[] => [...this.store.irrigadores(), ...this.store.sensores()].sort(porNomeDeAparelho));
  protected readonly soltos = computed(() => this.aparelhos().filter((a) => a.soloId === null));

  protected readonly titulo = computed(() => {
    const t = this.tela();
    switch (t?.tipo) {
      case 'solo': return this.solo()?.nome ?? '';
      case 'form-solo': return t.id === null ? 'Novo solo' : 'Editar solo';
      case 'aparelho': return this.aparelho() ? chamar(this.aparelho()!) : '';
      case 'associar': return 'Associar aparelho';
      case 'novo': return t.solo === null ? 'O que é novo?' : 'Que aparelho é?';
      case 'novo-aparelho': return t.qual === 'Irrigador' ? 'Novo irrigador' : t.qual === 'Ph' ? 'Novo sensor de pH' : 'Novo sensor de umidade';
      case 'setor': return t.id === null ? 'Novo setor' : 'Editar setor';
      case 'soltos': return 'Aparelhos sem solo';
      case 'confirmar': return t.titulo;
      default: return '';
    }
  });

  protected readonly sub = computed(() => {
    const t = this.tela();
    const solo = this.solo();
    switch (t?.tipo) {
      case 'solo': {
        if (!solo) return '';
        const setor = solo.setorId === null ? null : this.store.nomeDoSetor().get(solo.setorId);
        return comMaiuscula([solo.cultura, setor ? `em ${setor}` : 'sem setor'].filter(Boolean).join(', '));
      }
      case 'form-solo': return solo?.nome ?? '';
      case 'aparelho': return this.aparelho() ? comMaiuscula(oQueE(this.aparelho()!)) : '';
      case 'associar': return solo ? `a ${solo.nome}` : '';
      default: return '';
    }
  });

  constructor() {
    effect(() => {
      const id = this.criado();
      if (id === null || !this.store.nomeDoSolo().has(id)) return;
      untracked(() => {
        this.criado.set(null);
        this.salvando.set(false);
        if (this.aberto()) this.trocarPilha([{ tipo: 'solo', id }]);
      });
    });

    // Alguém removeu, em outra aba, o que estava aberto aqui
    let mostrado: Tela | null = null;
    effect(() => {
      const t = this.tela();
      const pede = t !== null && ((t.tipo === 'aparelho') || t.tipo === 'solo' || t.tipo === 'associar'
        || ((t.tipo === 'form-solo' || t.tipo === 'setor') && t.id !== null));
      if (!pede) return;
      if (this.solo() ?? this.aparelho() ?? this.setor()) mostrado = t;
      else if (mostrado === t) untracked(() => this.voltar());
    });
  }

  // ---- Abrir, voltar e fechar

  abrirSolo(id: number) { this.abrir({ tipo: 'solo', id }); }
  abrirSoltos() { this.abrir({ tipo: 'soltos' }); }
  abrirNovo(solo: number | null = null) { this.abrir({ tipo: 'novo', solo }); }

  abrirAparelho(a: Aparelho) {
    this.rascunho = {
      nome: a.nome, soloId: a.soloId, vazaoLitrosPorMinuto: a.tipo === 'Irrigador' ? a.vazaoLitrosPorMinuto : null,
      corretorDePh: a.tipo === 'Irrigador' ? a.corretorDePh ?? null : null,
    };
    this.abrir({ tipo: 'aparelho', chave: chaveDe(a) });
  }

  abrirSetor(s: Setor | null) {
    this.rascunho = { nome: s?.nome ?? '', soloId: null, vazaoLitrosPorMinuto: null, corretorDePh: null };
    this.abrir({ tipo: 'setor', id: s?.id ?? null });
  }

  novoSolo(setorId: number | null = null) {
    this.rascunhoDeSolo = { ...soloVazio(), setorId };
    this.abrir({ tipo: 'form-solo', id: null });
  }

  protected editarSolo(s: Solo) {
    this.rascunhoDeSolo = {
      nome: s.nome, setorId: s.setorId, irrigadorId: this.irrigadorDo(s.id)?.id ?? null,
      sensorIds: this.sensoresDo(s.id).map((x) => x.id),
      cultura: s.cultura,
      limiteDiario: s.limiteDiarioMinutos === null ? null : { minutos: s.limiteDiarioMinutos },
      limitesDeUmidade: s.limitesDeUmidade && { ...s.limitesDeUmidade },
      faixaDePh: s.faixaDePh && { ...s.faixaDePh },
      consideraChuva: s.consideraChuva,
      correcaoDePh: s.correcaoDePh ? { ...s.correcaoDePh } : null,
    };
    this.abrir({ tipo: 'form-solo', id: s.id });
  }

  protected associarA(solo: number) { this.abrir({ tipo: 'associar', solo }); }

  protected novoAparelho(qual: TipoDeAparelho, solo: number | null) {
    this.novo = { id: '', nome: '', soloId: solo, vazaoLitrosPorMinuto: null };
    this.abrir({ tipo: 'novo-aparelho', qual });
  }

  private confirmar(titulo: string, texto: string, botao: string, fazer: () => Promise<void>) {
    this.abrir({ tipo: 'confirmar', titulo, texto, botao, fazer });
  }

  private abrir(tela: Tela) {
    if (this.aberto()) return this.trocarPilha([...this.pilha(), tela]);
    this.recado.set(null);
    this.aberto.set(true);
    this.folha().abrir();
    this.trocarPilha([tela]);
  }

  private trocarPilha(telas: Tela[]) {
    this.pilha.set(telas);
    setTimeout(() => this.aberto() && this.folha().aoTopo());
  }

  protected voltar(telas = 1) {
    if (this.pilha().length <= telas) this.fechar();
    else this.trocarPilha(this.pilha().slice(0, -telas));
  }

  protected fechar() {
    this.folha().fechar();
  }

  protected aoFechar() {
    this.aberto.set(false);
    if (this.recado()?.erro) this.recado.set(null); // o erro era do que estava aberto
    this.criado.set(null);
    this.salvando.set(false);
  }

  /** Um pedido por vez: dois toques em Salvar não criam dois solos. */
  private async fazer(acao: () => Promise<unknown>, sucesso: string) {
    if (this.salvando()) return false;
    this.salvando.set(true);
    this.recado.set(null);
    try {
      await acao();
      this.recado.set({ texto: sucesso, erro: false });
      return true;
    } catch (e) {
      this.recado.set({ texto: mensagemDeErro(e), erro: true });
      this.store.recarregarCadastro(); // desfaz o que a tela mostrou e não valeu
      return false;
    } finally {
      this.salvando.set(false);
    }
  }

  // ---- Quem está onde

  protected sensoresDo(solo: number): Sensor[] {
    const sensores = [...(this.store.sensoresPorSolo().get(solo) ?? [])].sort(porNomeDeAparelho);
    return [...sensores.filter((s) => s.mede === 'Umidade'), ...sensores.filter((s) => s.mede === 'Ph')];
  }

  protected irrigadorDo(solo: number) {
    return this.store.irrigadorPorSolo().get(solo) ?? null;
  }

  protected aparelhosDo(solo: number): Aparelho[] {
    const irrigador = this.irrigadorDo(solo);
    return [...(irrigador ? [irrigador] : []), ...this.sensoresDo(solo)];
  }

  protected nomeDoSolo(id: number | null) {
    return id === null ? '' : this.store.nomeDoSolo().get(id) ?? '';
  }

  /** Um solo só aceita outro irrigador pelo formulário dele; aqui, os ocupados aparecem apagados. */
  protected ocupado(solo: number, irrigador?: Aparelho) {
    const dono = this.irrigadorDo(solo);
    return dono !== null && dono.id !== irrigador?.id;
  }

  /** Quem pode vir para um solo. O irrigador só entra na lista enquanto ele não tem um. */
  protected paraAssociar(solo: number) {
    const outros = this.aparelhos().filter((a) => a.soloId !== solo && (a.tipo === 'Sensor' || !this.irrigadorDo(solo)));
    return { livres: outros.filter((a) => a.soloId === null), emOutros: outros.filter((a) => a.soloId !== null) };
  }

  protected semLeitura(s: Sensor) {
    return !leituraRecente(s, this.agora(), this.store.validadeMs());
  }

  // ---- O formulário de um solo

  protected readonly tiposDeSensor: { mede: Grandeza; titulo: string }[] = [
    { mede: 'Umidade', titulo: 'Sensores de umidade' },
    { mede: 'Ph', titulo: 'Sensores de pH' },
  ];

  /** Os livres primeiro, depois os que mudariam de solo. */
  protected irrigadoresParaEscolher() {
    const todos = [...this.store.irrigadores()].sort(porNomeDeAparelho);
    return [...todos.filter((i) => i.soloId === null), ...todos.filter((i) => i.soloId !== null)];
  }

  /** Os sensores à mão (deste solo e os livres) e, à parte, os que hoje estão em outro solo. */
  protected sensoresParaEscolher(mede: Grandeza, solo: Solo | null) {
    const todos = this.store.sensores().filter((s) => s.mede === mede).sort(porNomeDeAparelho);
    const aMao = (s: Sensor) => s.soloId === null || s.soloId === solo?.id;
    return { aMao: todos.filter(aMao), emOutros: todos.filter((s) => !aMao(s)) };
  }

  protected alternarSensor(id: string) {
    const ids = this.rascunhoDeSolo.sensorIds;
    this.rascunhoDeSolo.sensorIds = ids.includes(id) ? ids.filter((s) => s !== id) : [...ids, id];
  }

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
    return this.rascunhoDeSolo.nome.trim() !== '' && !this.erroDeUmidade() && !this.erroDePh() && !this.erroDoLimiteDiario() && !this.erroDaCorrecao();
  }

  // ---- A correção do pH (beta)

  /** O que falta para este solo poder corrigir; nulo se nada falta. */
  protected porQueNaoCorrige(): string | null {
    const { irrigadorId, sensorIds } = this.rascunhoDeSolo;
    const irrigador = this.store.irrigadores().find((i) => i.id === irrigadorId);
    if (!irrigador?.corretorDePh) return `${irrigador ? chamar(irrigador) : 'O irrigador'} não tem corretor de pH no cano. Se tiver, informe no cadastro dele.`;
    return this.store.sensores().some((s) => s.mede === 'Ph' && sensorIds.includes(s.id)) ? null : 'Precisa de um sensor de pH neste solo.';
  }

  protected corretorDoRascunho() {
    return this.store.irrigadores().find((i) => i.id === this.rascunhoDeSolo.irrigadorId)?.corretorDePh ?? null;
  }

  protected definirCorrecao(corrigir: boolean) {
    this.rascunhoDeSolo.correcaoDePh = corrigir ? { ...CORRECAO_PADRAO } : null;
  }

  protected erroDaCorrecao() {
    const c = this.rascunhoDeSolo.correcaoDePh;
    if (!c || this.porQueNaoCorrige()) return null;
    if (!(c.tolerancia! >= 0.1 && c.tolerancia! <= 3)) return 'A distância da faixa vai de 0,1 a 3.';
    return c.maximoPorDia! >= 1 && c.maximoPorDia! <= 24 ? null : 'As correções vão de 1 a 24 por dia.';
  }

  private faixaMostrada: FaixaDePh = { minimo: 0, maximo: 0 };
  /** A faixa boa do formulário para a escala: o mesmo objeto enquanto os números não mudam. */
  protected faixaNaEscala(): FaixaDePh {
    const f = (this.erroDePh() ? null : this.rascunhoDeSolo.faixaDePh as FaixaDePh | null) ?? this.store.limitesPadrao().ph;
    if (f.minimo !== this.faixaMostrada.minimo || f.maximo !== this.faixaMostrada.maximo) this.faixaMostrada = { ...f };
    return this.faixaMostrada;
  }

  protected corrigeNaEscala() {
    return ondeCorrige(this.faixaNaEscala(), this.rascunhoDeSolo.correcaoDePh?.tolerancia ?? null, this.corretorDoRascunho());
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

  // ---- Setores

  protected async salvarSetor(s: Setor | null) {
    const nome = this.rascunho.nome.trim();
    if (!nome) return;
    if (nome === s?.nome) return this.voltar();
    let id = 0;
    const pedido = () => (s ? this.api.renomearSetor(s.id, nome) : this.api.criarSetor(nome)).then((r) => {
      id = r.id;
      this.store.recarregarCadastro();
    });
    if (!(await this.fazer(pedido, s ? `Setor renomeado para ${nome}.` : `Setor ${nome} criado.`))) return;
    if (!s) this.criou.emit(id);
    this.fechar();
  }

  protected excluirSetor(s: Setor) {
    const n = this.store.solos().filter((x) => x.setorId === s.id).length;
    const solos = n ? `${plural(n, 'solo fica', 'solos ficam')} sem setor, e ele` : 'Ele';
    this.confirmar(`Excluir o setor ${s.nome}?`, `${solos} sai dos agendamentos que o regam.`, 'Excluir setor', async () => {
      if (await this.fazer(() => this.api.excluirSetor(s.id).then(() => this.store.recarregarCadastro()), `Setor ${s.nome} excluído.`)) this.fechar();
    });
  }

  // ---- Solos

  /** Salva o solo e quem está nele. Quem veio de outro solo muda para este. */
  protected async salvarSolo(s: Solo | null) {
    if (!this.podeSalvarSolo()) return;
    // Sem erros, os campos obrigatórios dos limites estão preenchidos
    const { limiteDiario, ...resto } = this.rascunhoDeSolo;
    const pedido = { ...resto, nome: resto.nome.trim(), limiteDiarioMinutos: limiteDiario?.minutos ?? null,
      // Sem corretor ou sem sensor de pH, a chave aparece desligada: grava o que a tela mostra
      correcaoDePh: this.porQueNaoCorrige() ? null : resto.correcaoDePh } as PedidoDeSolo;
    let id = 0;
    const salvo = await this.fazer(
      () => this.api.salvarSolo(pedido, s?.id).then((r) => { id = r.id; this.store.recarregarCadastro(); }),
      s ? `${pedido.nome} salvo.` : `Solo ${pedido.nome} criado. Agora associe os aparelhos dele.`);
    if (!salvo) return;
    if (s) return this.voltar();
    this.salvando.set(true); // até o solo novo chegar, para o mesmo formulário não criar outro
    this.criou.emit(pedido.setorId ?? 'sem');
    this.criado.set(id);
  }

  protected excluirSolo(s: Solo) {
    const n = this.aparelhosDo(s.id).length;
    const aparelhos = n ? `${plural(n, 'aparelho fica', 'aparelhos ficam')} sem solo, com o histórico guardado, e ele` : 'Ele';
    this.confirmar(`Excluir o solo ${s.nome}?`, `${aparelhos} sai dos agendamentos que o regam.`, 'Excluir solo', async () => {
      if (await this.fazer(() => this.api.excluirSolo(s.id).then(() => this.store.recarregarCadastro()), `Solo ${s.nome} excluído.`)) this.fechar();
    });
  }

  protected async mudarRegra(solo: Solo, evento: Event) {
    const chave = evento.target as HTMLInputElement;
    const irrigador = this.irrigadorDo(solo.id);
    if (!irrigador) return;
    const regaAutomatica = chave.checked;
    const valeu = await this.fazer(async () => this.store.atualizarLocal(await this.api.atualizarIrrigador(irrigador, { regaAutomatica })),
      `Regra automática ${regaAutomatica ? 'ligada' : 'desligada'} para ${solo.nome}.`);
    if (!valeu) chave.checked = !regaAutomatica;
  }

  // ---- Irrigadores e sensores

  protected async cadastrar(qual: TipoDeAparelho) {
    const { vazaoLitrosPorMinuto, soloId } = this.novo;
    const pedido = { id: this.novo.id.trim(), nome: this.novo.nome.trim(), soloId };
    if (!pedido.id) return;
    const quem = pedido.nome || pedido.id;
    const valeu = await this.fazer(async () => this.store.atualizarLocal(qual === 'Irrigador'
      ? await this.api.cadastrarIrrigador({ ...pedido, vazaoLitrosPorMinuto })
      : await this.api.cadastrarSensor({ ...pedido, mede: qual })),
      `${quem} cadastrado. Aparece online quando se conectar ao broker.`);
    if (!valeu) return;
    // Quem veio de um solo volta para ele, já com o aparelho na lista
    const deOnde = this.pilha().findIndex((t) => t.tipo === 'solo');
    if (deOnde >= 0) return this.trocarPilha(this.pilha().slice(0, deOnde + 1));
    // Quem cadastra vários costuma ter o mesmo modelo: a vazão fica. Um solo que ganhou irrigador já está ocupado
    this.novo = { id: '', nome: '', vazaoLitrosPorMinuto, soloId: qual === 'Irrigador' ? null : soloId };
  }

  private salvarAparelho(a: Aparelho, mudancas: { nome?: string; soloId?: number | null; vazaoLitrosPorMinuto?: number | null; corretorDePh?: CorretorDePh | null }, texto: string) {
    return this.fazer(async () => this.store.atualizarLocal(
      a.tipo === 'Irrigador' ? await this.api.atualizarIrrigador(a, mudancas) : await this.api.atualizarSensor(a, mudancas)), texto);
  }

  protected async associar(a: Aparelho, soloId: number) {
    const valeu = await this.salvarAparelho(a, { soloId }, `${chamar(a)} agora está em ${this.nomeDoSolo(soloId)}.`);
    if (!valeu) return;
    if (this.tela()?.tipo === 'associar') this.voltar();
    else if (this.tela()?.tipo === 'soltos' && !this.soltos().length) this.fechar();
  }

  protected async salvarEdicao(a: Aparelho) {
    const nome = this.rascunho.nome.trim();
    const { soloId, vazaoLitrosPorMinuto, corretorDePh } = this.rascunho;
    const mesmaVazao = a.tipo !== 'Irrigador' || (vazaoLitrosPorMinuto === a.vazaoLitrosPorMinuto && corretorDePh === (a.corretorDePh ?? null));
    if (nome === a.nome && soloId === a.soloId && mesmaVazao) return this.voltar();
    const quem = nome || a.id;
    const texto = soloId === a.soloId ? `${quem} salvo.`
      : soloId === null ? `${quem} ficou sem solo.`
      : `${quem} agora está em ${this.nomeDoSolo(soloId)}.`;
    if (await this.salvarAparelho(a, { nome, soloId, vazaoLitrosPorMinuto, corretorDePh }, texto)) this.voltar();
  }

  protected remover(a: Aparelho) {
    const tipo = a.tipo === 'Sensor' ? 'sensor' : 'irrigador';
    const consequencia = a.tipo === 'Sensor' ? 'As leituras dele ficam guardadas.'
      : (a.soloId === null ? '' : `${this.nomeDoSolo(a.soloId)} fica sem irrigador. `) + 'O histórico dele fica guardado.';
    this.confirmar(`Remover ${chamar(a)}?`, consequencia, `Remover ${tipo}`, async () => {
      const valeu = await this.fazer(
        () => (a.tipo === 'Sensor' ? this.api.removerSensor(a.id) : this.api.removerIrrigador(a.id)).then(() => this.store.recarregarCadastro()),
        `${chamar(a)} removido.`);
      if (valeu) this.voltar(2); // a confirmação e a tela do aparelho
    });
  }
}
