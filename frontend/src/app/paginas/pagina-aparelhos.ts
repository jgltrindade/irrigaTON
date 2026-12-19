import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { IconeDeEstado } from '../componentes/icone-de-estado';
import { ApiService, mensagemDeErro } from '../dados/api.service';
import { FazendaStore } from '../dados/fazenda.store';
import { formatarNumero, haQuantoTempo, plural } from '../dados/formatos';
import { Irrigador, Sensor, Setor } from '../dados/modelos';
import { Relogio } from '../dados/relogio';

/** "todos", "sem" (sem setor) ou o id de um setor */
type Filtro = 'todos' | 'sem' | number;

/** O cadastro da fazenda: setores, irrigadores e sensores, e quem mede para quem. */
@Component({
  selector: 'app-pagina-aparelhos',
  imports: [FormsModule, IconeDeEstado, RouterLink],
  templateUrl: './pagina-aparelhos.html',
  styleUrl: './pagina-aparelhos.css',
})
export class PaginaAparelhos {
  private readonly api = inject(ApiService);
  protected readonly store = inject(FazendaStore);
  protected readonly agora = inject(Relogio).agora;

  protected readonly numero = formatarNumero;
  protected readonly haQuanto = haQuantoTempo;
  protected readonly plural = plural;

  protected readonly filtro = signal<Filtro>('todos');
  protected readonly aviso = signal<{ texto: string; erro: boolean } | null>(null);
  protected readonly renomeando = signal<number | null>(null);

  protected novoSetor = '';
  protected nomeDoSetor = '';
  protected novoIrrigador = { id: '', nome: '', setorId: null as number | null };
  protected novoSensor = { id: '', nome: '', setorId: null as number | null, irrigadorId: null as string | null };

  private passa(setorId: number | null) {
    const f = this.filtro();
    return f === 'todos' || (f === 'sem' ? setorId === null : setorId === f);
  }

  protected readonly irrigadores = computed(() =>
    this.store.irrigadores().filter((i) => this.passa(i.setorId)).sort((a, b) => a.id.localeCompare(b.id)));

  protected readonly sensores = computed(() =>
    this.store.sensores().filter((s) => this.passa(s.setorId)).sort((a, b) => a.id.localeCompare(b.id)));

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

  protected readonly temSemSetor = computed(() => this.contagem().has(null));

  protected sensoresDe(irrigador: string) {
    return this.store.sensoresPorIrrigador().get(irrigador)?.length ?? 0;
  }

  protected setorDoIrrigador(irrigador: string | null) {
    return irrigador ? this.store.irrigadores().find((i) => i.id === irrigador)?.setorId ?? null : null;
  }

  protected nomeDoSetorDe(id: number | null) {
    return id === null ? 'sem setor' : this.store.nomeDoSetor().get(id) ?? '';
  }

  /** O valor de um select de setor: vazio é "sem setor". */
  protected setorDoSelect(evento: Event): number | null {
    const valor = (evento.target as HTMLSelectElement).value;
    return valor === '' ? null : Number(valor);
  }

  protected valor(evento: Event) {
    return (evento.target as HTMLInputElement | HTMLSelectElement).value;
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
    if (await this.fazer(() => this.api.criarSetor(nome).then(() => this.store.recarregarCadastro()), `Setor ${nome} criado.`))
      this.novoSetor = '';
  }

  protected comecarRenomear(s: Setor) {
    this.nomeDoSetor = s.nome;
    this.renomeando.set(s.id);
  }

  protected async renomearSetor(s: Setor) {
    const nome = this.nomeDoSetor.trim();
    if (await this.fazer(() => this.api.renomearSetor(s.id, nome).then(() => this.store.recarregarCadastro()), `Setor renomeado para ${nome}.`))
      this.renomeando.set(null);
  }

  protected async excluirSetor(s: Setor) {
    const n = this.contagem().get(s.id);
    const total = (n?.irrigadores ?? 0) + (n?.sensores ?? 0);
    const aparelhos = total ? ` ${plural(total, 'aparelho fica', 'aparelhos ficam')} sem setor, e` : '';
    if (!confirm(`Excluir o setor ${s.nome}?${aparelhos} ele sai dos agendamentos que o regam.`)) return;
    if (this.filtro() === s.id) this.filtro.set('todos');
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
    await this.fazer(async () => {
      this.store.atualizarLocal(await this.api.atualizarIrrigador(i, mudancas));
      // Mudar de setor leva os sensores junto
      if ('setorId' in mudancas) this.store.recarregarCadastro();
    }, texto);
  }

  protected async removerIrrigador(i: Irrigador) {
    const n = this.sensoresDe(i.id);
    const sensores = n ? ` ${plural(n, 'sensor fica', 'sensores ficam')} sem irrigador, e` : '';
    if (!confirm(`Remover o irrigador ${i.nome || i.id}?${sensores} ele sai dos agendamentos. O histórico fica guardado.`)) return;
    await this.fazer(() => this.api.removerIrrigador(i.id).then(() => this.store.recarregarCadastro()),
      `Irrigador ${i.nome || i.id} removido.`);
  }

  // ---- Sensores

  protected async cadastrarSensor() {
    const pedido = { ...this.novoSensor, id: this.novoSensor.id.trim(), nome: this.novoSensor.nome.trim() };
    if (await this.fazer(async () => this.store.atualizarLocal(await this.api.cadastrarSensor(pedido)),
      `Sensor ${pedido.nome || pedido.id} cadastrado.`))
      this.novoSensor = { id: '', nome: '', setorId: this.novoSensor.setorId, irrigadorId: this.novoSensor.irrigadorId };
  }

  protected async associar(s: Sensor, evento: Event) {
    const irrigadorId = this.valor(evento) || null;
    const nome = irrigadorId ? this.store.nomeDoIrrigador().get(irrigadorId) ?? irrigadorId : null;
    await this.atualizarSensor(s, { irrigadorId },
      nome ? `${s.nome || s.id} agora mede para ${nome}.` : `${s.nome || s.id} não mede mais para nenhum irrigador.`);
  }

  protected async atualizarSensor(s: Sensor, mudancas: Partial<Pick<Sensor, 'nome' | 'setorId' | 'irrigadorId'>>, texto: string) {
    await this.fazer(async () => this.store.atualizarLocal(await this.api.atualizarSensor(s, mudancas)), texto);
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
