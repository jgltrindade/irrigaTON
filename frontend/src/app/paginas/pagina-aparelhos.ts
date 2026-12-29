import { Component, computed, inject, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { IconeDeEstado } from '../componentes/icone-de-estado';
import { ApiService, mensagemDeErro } from '../dados/api.service';
import { FazendaStore } from '../dados/fazenda.store';
import { formatarMedida, haQuantoTempo, plural } from '../dados/formatos';
import { ultimoValor } from '../dados/mesclagem';
import { Grandeza, Irrigador, Sensor, Setor } from '../dados/modelos';
import { Relogio } from '../dados/relogio';

/** O que está aberto para edição: "setor:3", "irrigador:irrigador-01" ou "sensor:sensor-04". */
type Edicao = `setor:${number}` | `irrigador:${string}` | `sensor:${string}`;

/** O painel de cadastro aberto no topo. Um sensor é cadastrado já dizendo o que ele mede. */
type Cadastro = 'setor' | 'irrigador' | Grandeza;

interface Grupo {
  /** O id do setor, ou "sem" para os irrigadores sem setor */
  id: number | 'sem';
  nome: string;
  setor: Setor | null;
  irrigadores: Irrigador[];
}

/**
 * O cadastro da fazenda, lido como a fazenda: cada setor com seus irrigadores, e cada irrigador
 * com os sensores que medem para ele. Sensores sem irrigador ficam num aviso no topo.
 */
@Component({
  selector: 'app-pagina-aparelhos',
  imports: [FormsModule, IconeDeEstado, NgTemplateOutlet, RouterLink],
  templateUrl: './pagina-aparelhos.html',
  styleUrl: './pagina-aparelhos.css',
})
export class PaginaAparelhos {
  private readonly api = inject(ApiService);
  protected readonly store = inject(FazendaStore);
  protected readonly agora = inject(Relogio).agora;

  protected readonly medida = formatarMedida;
  protected readonly valor = ultimoValor;
  protected readonly haQuanto = haQuantoTempo;
  protected readonly plural = plural;

  protected readonly aviso = signal<{ texto: string; erro: boolean } | null>(null);
  protected readonly editando = signal<Edicao | null>(null);
  protected readonly cadastro = signal<Cadastro | null>(null);

  /** O que a pessoa está digitando na edição aberta. */
  protected rascunho = { nome: '', setorId: null as number | null, irrigadorId: null as string | null };

  protected novoSetor = '';
  protected novoIrrigador = { id: '', nome: '', setorId: null as number | null };
  protected novoSensor = { id: '', nome: '', setorId: null as number | null, irrigadorId: null as string | null };

  private readonly porId = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id);

  /** Os setores na ordem da fazenda e, no fim, quem ainda não tem setor. */
  protected readonly grupos = computed<Grupo[]>(() => {
    const irrigadores = [...this.store.irrigadores()].sort(this.porId);
    const grupos: Grupo[] = this.store.setores().map((s) => ({
      id: s.id, nome: s.nome, setor: s, irrigadores: irrigadores.filter((i) => i.setorId === s.id),
    }));
    const sem = irrigadores.filter((i) => i.setorId === null);
    if (sem.length) grupos.push({ id: 'sem', nome: 'Sem setor', setor: null, irrigadores: sem });
    return grupos;
  });

  /** Sensores que não medem para ninguém: não entram em média nenhuma. */
  protected readonly soltos = computed(() => this.store.sensores().filter((s) => !s.irrigadorId).sort(this.porId));

  /** O sensor com a edição aberta, se houver. */
  protected readonly sensorEditado = computed(() => {
    const aberto = this.editando();
    return aberto?.startsWith('sensor:') ? this.store.sensores().find((s) => `sensor:${s.id}` === aberto) ?? null : null;
  });

  protected readonly contagem = computed(() => {
    const porSetor = new Map<number | null, { irrigadores: number; sensores: number }>();
    const somar = (id: number | null, campo: 'irrigadores' | 'sensores') => {
      const atual = porSetor.get(id) ?? { irrigadores: 0, sensores: 0 };
      atual[campo]++;
      porSetor.set(id, atual);
    };
    this.store.irrigadores().forEach((i) => somar(i.setorId, 'irrigadores'));
    this.store.sensores().forEach((s) => somar(s.setorId, 'sensores'));
    return porSetor;
  });

  protected sensoresDo(irrigador: string): Sensor[] {
    const sensores = [...(this.store.sensoresPorIrrigador().get(irrigador) ?? [])].sort(this.porId);
    return [...sensores.filter((s) => s.mede === 'Umidade'), ...sensores.filter((s) => s.mede === 'Ph')];
  }

  /** Só tem sensores de pH: a regra automática não tem com o que decidir. */
  protected soPh(irrigador: string) {
    const sensores = this.store.sensoresPorIrrigador().get(irrigador) ?? [];
    return sensores.length > 0 && sensores.every((s) => s.mede === 'Ph');
  }

  /** Para associar a um irrigador: os soltos primeiro, depois os que mudariam de irrigador. */
  protected outrosSensores(irrigador: string): Sensor[] {
    const outros = this.store.sensores().filter((s) => s.irrigadorId !== irrigador);
    return [...outros.filter((s) => !s.irrigadorId).sort(this.porId), ...outros.filter((s) => s.irrigadorId).sort(this.porId)];
  }

  protected nomeDoIrrigador(id: string | null) {
    return id ? this.store.nomeDoIrrigador().get(id) ?? id : '';
  }

  private sensoresDe(irrigador: string) {
    return this.store.sensoresPorIrrigador().get(irrigador)?.length ?? 0;
  }

  // ---- Abrir e fechar

  protected abrirCadastro(qual: Cadastro) {
    this.cadastro.set(this.cadastro() === qual ? null : qual);
  }

  protected editarSetor(s: Setor) {
    this.rascunho = { nome: s.nome, setorId: s.id, irrigadorId: null };
    this.editando.set(`setor:${s.id}`);
  }

  protected editarIrrigador(i: Irrigador) {
    this.rascunho = { nome: i.nome, setorId: i.setorId, irrigadorId: null };
    this.editando.set(`irrigador:${i.id}`);
  }

  protected editarSensor(s: Sensor) {
    this.rascunho = { nome: s.nome, setorId: s.setorId, irrigadorId: s.irrigadorId };
    this.editando.set(`sensor:${s.id}`);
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
    const n = this.contagem().get(s.id);
    const total = (n?.irrigadores ?? 0) + (n?.sensores ?? 0);
    const aparelhos = total ? ` ${plural(total, 'aparelho fica', 'aparelhos ficam')} sem setor, e` : '';
    if (!confirm(`Excluir o setor ${s.nome}?${aparelhos} ele sai dos agendamentos que o regam.`)) return;
    this.fecharEdicao();
    await this.fazer(() => this.api.excluirSetor(s.id).then(() => this.store.recarregarCadastro()), `Setor ${s.nome} excluído.`);
  }

  // ---- Irrigadores

  protected async cadastrarIrrigador() {
    const pedido = { ...this.novoIrrigador, id: this.novoIrrigador.id.trim(), nome: this.novoIrrigador.nome.trim() };
    if (await this.fazer(async () => this.store.atualizarLocal(await this.api.cadastrarIrrigador(pedido)),
      `Irrigador ${pedido.nome || pedido.id} cadastrado. Ele aparece online quando se conectar ao broker.`))
      this.novoIrrigador = { id: '', nome: '', setorId: this.novoIrrigador.setorId };
  }

  protected async atualizarIrrigador(i: Irrigador, mudancas: Partial<Pick<Irrigador, 'nome' | 'setorId' | 'regaAutomatica'>>, texto: string) {
    return this.fazer(async () => {
      this.store.atualizarLocal(await this.api.atualizarIrrigador(i, mudancas));
      // Mudar de setor leva os sensores junto
      if ('setorId' in mudancas) this.store.recarregarCadastro();
    }, texto);
  }

  /** Salva o nome e o setor da edição aberta; mudar de setor leva os sensores junto. */
  protected async salvarIrrigador(i: Irrigador) {
    const nome = this.rascunho.nome.trim();
    const mudancas: Partial<Pick<Irrigador, 'nome' | 'setorId'>> = {};
    if (nome !== i.nome) mudancas.nome = nome;
    if (this.rascunho.setorId !== i.setorId) mudancas.setorId = this.rascunho.setorId;
    if (!Object.keys(mudancas).length) return this.fecharEdicao();
    const quem = nome || i.id;
    const texto = 'setorId' in mudancas ? `${quem} mudou de setor, com os sensores dele.` : `${quem} salvo.`;
    if (await this.atualizarIrrigador(i, mudancas, texto)) this.fecharEdicao();
  }

  protected async removerIrrigador(i: Irrigador) {
    const n = this.sensoresDe(i.id);
    const sensores = n ? ` ${plural(n, 'sensor fica', 'sensores ficam')} sem irrigador, e` : '';
    if (!confirm(`Remover o irrigador ${i.nome || i.id}?${sensores} ele sai dos agendamentos. O histórico fica guardado.`)) return;
    await this.fazer(() => this.api.removerIrrigador(i.id).then(() => this.store.recarregarCadastro()),
      `Irrigador ${i.nome || i.id} removido.`);
  }

  // ---- Sensores

  protected async cadastrarSensor(mede: Grandeza) {
    const pedido = { ...this.novoSensor, mede, id: this.novoSensor.id.trim(), nome: this.novoSensor.nome.trim() };
    if (await this.fazer(async () => this.store.atualizarLocal(await this.api.cadastrarSensor(pedido)),
      `Sensor ${pedido.nome || pedido.id} cadastrado.`))
      this.novoSensor = { id: '', nome: '', setorId: this.novoSensor.setorId, irrigadorId: this.novoSensor.irrigadorId };
  }

  protected async associar(s: Sensor, irrigadorId: string | null) {
    const nome = this.nomeDoIrrigador(irrigadorId);
    return this.atualizarSensor(s, { irrigadorId },
      nome ? `${s.nome || s.id} agora mede para ${nome}.` : `${s.nome || s.id} não mede mais para nenhum irrigador.`);
  }

  /** O "+ Associar sensor" de um irrigador: escolher na lista já associa, e a lista volta ao começo. */
  protected async associarAqui(i: Irrigador, evento: Event) {
    const select = evento.target as HTMLSelectElement;
    const sensor = this.store.sensores().find((s) => s.id === select.value);
    select.value = '';
    if (sensor) await this.associar(sensor, i.id);
  }

  /** Salva o nome, o irrigador e, para quem não mede para ninguém, o setor. */
  protected async salvarSensor(s: Sensor) {
    const nome = this.rascunho.nome.trim();
    const irrigadorId = this.rascunho.irrigadorId;
    const mudancas: Partial<Pick<Sensor, 'nome' | 'setorId' | 'irrigadorId'>> = {};
    if (nome !== s.nome) mudancas.nome = nome;
    if (irrigadorId !== s.irrigadorId) mudancas.irrigadorId = irrigadorId;
    if (!irrigadorId && this.rascunho.setorId !== s.setorId) mudancas.setorId = this.rascunho.setorId;
    if (!Object.keys(mudancas).length) return this.fecharEdicao();
    const quem = nome || s.id;
    const texto = 'irrigadorId' in mudancas
      ? (irrigadorId ? `${quem} agora mede para ${this.nomeDoIrrigador(irrigadorId)}.` : `${quem} não mede mais para nenhum irrigador.`)
      : `${quem} salvo.`;
    if (await this.atualizarSensor(s, mudancas, texto)) this.fecharEdicao();
  }

  protected async atualizarSensor(s: Sensor, mudancas: Partial<Pick<Sensor, 'nome' | 'setorId' | 'irrigadorId'>>, texto: string) {
    return this.fazer(async () => this.store.atualizarLocal(await this.api.atualizarSensor(s, mudancas)), texto);
  }

  protected async removerSensor(s: Sensor) {
    if (!confirm(`Remover o sensor ${s.nome || s.id}? As leituras dele ficam guardadas.`)) return;
    await this.fazer(() => this.api.removerSensor(s.id).then(() => this.store.recarregarCadastro()),
      `Sensor ${s.nome || s.id} removido.`);
  }

  protected leituraRecente(s: Sensor) {
    return s.ultimaLeituraEm !== null && this.agora() - Date.parse(s.ultimaLeituraEm) <= this.store.validadeMs();
  }
}
