import { Injectable, computed, inject, signal } from '@angular/core';
import { ApiService } from './api.service';
import { JANELA_MS, mesclarComando, mesclarDecisao, mesclarLeitura } from './mesclagem';
import { Comando, Configuracao, Decisao, Dispositivo, Leitura, Previsao } from './modelos';

export type EstadoDaConexao = 'conectando' | 'ao-vivo' | 'reconectando';

const LIMITE_DA_LISTA = 30;
const LEITURAS_NA_JANELA = 400; // 30 min com uma leitura a cada 5 s, com folga

/**
 * O estado do painel. Carrega tudo pelos GETs e depois só aplica os eventos ao vivo.
 * A cada reconexão carrega de novo, para não ficar um buraco com o que se perdeu.
 */
@Injectable({ providedIn: 'root' })
export class PainelStore {
  private readonly api = inject(ApiService);
  private fonte: EventSource | null = null;

  readonly conexao = signal<EstadoDaConexao>('conectando');
  readonly configuracao = signal<Configuracao | null>(null);
  readonly dispositivos = signal<Dispositivo[]>([]);
  readonly selecionado = signal<string | null>(null);
  readonly leituras = signal<Leitura[]>([]);
  readonly decisoes = signal<Decisao[]>([]);
  readonly comandos = signal<Comando[]>([]);
  readonly previsao = signal<Previsao | null>(null);
  readonly erroAoCarregar = signal<string | null>(null);

  readonly dispositivo = computed(
    () => this.dispositivos().find((d) => d.id === this.selecionado()) ?? null,
  );
  readonly ultimaLeitura = computed(() => this.leituras().at(-1) ?? null);

  iniciar() {
    if (this.fonte) return;
    const fonte = new EventSource('/api/eventos');
    this.fonte = fonte;

    fonte.onopen = () => {
      this.conexao.set('ao-vivo');
      void this.carregarTudo();
    };
    // O EventSource tenta de novo sozinho; aqui só avisa quem está olhando
    fonte.onerror = () => this.conexao.set('reconectando');

    const ouvir = <T>(tipo: string, aplicar: (dados: T) => void) =>
      fonte.addEventListener(tipo, (e) => aplicar(JSON.parse((e as MessageEvent<string>).data) as T));

    ouvir<Leitura>('leitura', (l) => {
      if (l.dispositivoId === this.selecionado())
        this.leituras.update((atual) => mesclarLeitura(atual, l, Date.now()));
    });
    ouvir<Dispositivo>('dispositivo', (d) => {
      this.dispositivos.update((atual) =>
        atual.some((x) => x.id === d.id) ? atual.map((x) => (x.id === d.id ? d : x)) : [...atual, d],
      );
      if (!this.selecionado()) this.selecionar(d.id);
    });
    ouvir<Decisao>('decisao', (d) => {
      if (d.dispositivoId === this.selecionado())
        this.decisoes.update((atual) => mesclarDecisao(atual, d, LIMITE_DA_LISTA));
    });
    ouvir<Comando>('comando', (c) => this.registrarComando(c));
    ouvir<Previsao>('previsao', (p) => this.previsao.set(p));
  }

  selecionar(id: string) {
    if (id === this.selecionado()) return;
    this.selecionado.set(id);
    this.leituras.set([]);
    this.decisoes.set([]);
    this.comandos.set([]);
    void this.carregarDispositivo(id);
  }

  registrarComando(c: Comando) {
    if (c.dispositivoId === this.selecionado())
      this.comandos.update((atual) => mesclarComando(atual, c, LIMITE_DA_LISTA));
  }

  private async carregarTudo() {
    try {
      const [configuracao, dispositivos, previsao] = await Promise.all([
        this.api.configuracao(),
        this.api.dispositivos(),
        this.api.previsao(),
      ]);
      this.configuracao.set(configuracao);
      this.dispositivos.set(dispositivos);
      this.previsao.set(previsao);
      this.erroAoCarregar.set(null);

      const id = this.selecionado() ?? dispositivos[0]?.id;
      if (!id) return;
      this.selecionado.set(id);
      await this.carregarDispositivo(id);
    } catch {
      this.erroAoCarregar.set('Não foi possível carregar os dados da API.');
    }
  }

  private async carregarDispositivo(id: string) {
    const [leituras, decisoes, comandos] = await Promise.all([
      this.api.leituras(id, LEITURAS_NA_JANELA),
      this.api.decisoes(id, LIMITE_DA_LISTA),
      this.api.comandos(id, LIMITE_DA_LISTA),
    ]);
    if (id !== this.selecionado()) return; // trocou de aparelho no meio

    const inicio = Date.now() - JANELA_MS;
    this.leituras.set(leituras.filter((l) => Date.parse(l.medidaEm) >= inicio).reverse());
    this.decisoes.set(decisoes);
    this.comandos.set(comandos);
  }
}
