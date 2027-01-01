import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiService } from './api.service';
import { FazendaStore } from './fazenda.store';
import { Comando, Configuracao, Decisao, Fazenda, Irrigador, Sensor, Solo } from './modelos';

/** Um EventSource de mentira: o teste abre a conexão e manda os eventos. */
class FonteFalsa {
  static atual: FonteFalsa;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  readyState = 1;
  private ouvintes = new Map<string, (e: MessageEvent<string>) => void>();

  constructor() {
    FonteFalsa.atual = this;
  }

  addEventListener(tipo: string, ouvir: (e: MessageEvent<string>) => void) {
    this.ouvintes.set(tipo, ouvir);
  }

  close() {
    this.readyState = 2;
  }

  enviar(tipo: string, dados: unknown) {
    this.ouvintes.get(tipo)?.({ data: JSON.stringify(dados) } as MessageEvent<string>);
  }
}

function irrigador(id: string, ligado: boolean): Irrigador {
  return {
    id, tipo: 'Irrigador', nome: id, soloId: Number(id.slice(-1)), online: true, criadoEm: '2026-12-18T10:00:00Z', removidoEm: null,
    ligado, desligaEm: null, estadoInformadoEm: '2026-12-18T12:00:00Z', regaAutomatica: true,
    vazaoLitrosPorMinuto: 30,
  };
}

function comando(id: string, estado: Comando['estado']): Comando {
  return {
    id, irrigadorId: 'irrigador-02', acao: 'Ligar', duracaoSegundos: 10, origem: 'Manual',
    criadoEm: '2026-12-18T12:00:00Z', estado, tentativas: 1, ultimoEnvioEm: null, respondidoEm: null, erro: null,
  };
}

/** Uma promessa que o teste resolve ou rejeita quando quiser. */
function adiada<T>() {
  let resolver!: (v: T) => void;
  let rejeitar!: (e: unknown) => void;
  const promessa = new Promise<T>((r, j) => { resolver = r; rejeitar = j; });
  return { promessa, resolver, rejeitar };
}

const esperar = () => new Promise((r) => setTimeout(r, 0));

describe('FazendaStore, eventos durante a carga', () => {
  let fazenda: ReturnType<typeof adiada<Fazenda>>;
  let store: FazendaStore;

  beforeEach(() => {
    vi.stubGlobal('EventSource', FonteFalsa);
    fazenda = adiada<Fazenda>();
    const api: Partial<ApiService> = {
      configuracao: () => Promise.resolve({ fusoHorario: 'America/Sao_Paulo' } as Configuracao),
      previsao: () => Promise.resolve(null as never),
      comandos: () => Promise.resolve([]),
      agendamentos: () => Promise.resolve([]),
      consumo: () => Promise.resolve({ dias: [], solos: [] }),
      fazenda: () => fazenda.promessa,
    };
    TestBed.configureTestingModule({ providers: [{ provide: ApiService, useValue: api }] });
    store = TestBed.inject(FazendaStore);
    store.iniciar();
    FonteFalsa.atual.onopen?.();
  });

  afterEach(() => vi.unstubAllGlobals());

  it('não mostra uma fazenda pela metade enquanto o cadastro carrega', async () => {
    FonteFalsa.atual.enviar('irrigador', irrigador('irrigador-02', true));
    await esperar();

    expect(store.irrigadores()).toEqual([]);
  });

  it('aplica depois da carga o que chegou durante ela, sem perder para a carga', async () => {
    FonteFalsa.atual.enviar('irrigador', irrigador('irrigador-02', true));
    FonteFalsa.atual.enviar('comando', comando('c1', 'Confirmado'));

    // A carga leu o banco antes do evento: ainda vê a Linha 2 parada
    fazenda.resolver({ setores: [], solos: [], sensores: [], irrigadores: [irrigador('irrigador-01', false), irrigador('irrigador-02', false)], correcoes: [] });
    await esperar();

    expect(store.irrigadores().map((i) => [i.id, i.ligado])).toEqual([['irrigador-01', false], ['irrigador-02', true]]);
    expect(store.comandosDaFazenda().map((c) => c.id)).toEqual(['c1']);
  });

  it('depois da carga, aplica os eventos na hora', async () => {
    fazenda.resolver({ setores: [], solos: [], sensores: [], irrigadores: [irrigador('irrigador-01', false)], correcoes: [] });
    await esperar();

    FonteFalsa.atual.enviar('irrigador', irrigador('irrigador-01', true));

    expect(store.irrigadores()[0].ligado).toBe(true);
  });

  it('a correção do pH vem separada do irrigador, e um evento dele não a apaga', async () => {
    const pronta = { situacao: 'Pronta', sentido: 'Baixar', ate: null, hoje: 0 } as const;
    fazenda.resolver({ setores: [], solos: [], sensores: [], irrigadores: [irrigador('irrigador-01', false), irrigador('irrigador-02', false)], correcoes: [{ irrigadorId: 'irrigador-01', correcao: pronta }] });
    await esperar();
    const correcao = (solo: number) => store.irrigadorPorSolo().get(solo)!.correcao ?? null;
    expect([correcao(1), correcao(2)]).toEqual([pronta, null]);

    FonteFalsa.atual.enviar('irrigador', irrigador('irrigador-01', true));
    expect(store.irrigadorPorSolo().get(1)).toMatchObject({ ligado: true, correcao: pronta });

    // O aviso do solo também sabe dela
    store.configuracao.set(null); // com os limites de fábrica
    store.solos.set([{ id: 1, nome: 'Linha 1', setorId: null, limitesDeUmidade: null, faixaDePh: { minimo: 5, maximo: 6 }, cultura: null, limiteDiarioMinutos: null, consideraChuva: true, criadoEm: '' }]);
    store.sensores.set([{ id: 'p1', tipo: 'Sensor', mede: 'Ph', nome: '', soloId: 1, online: true, ultimoPh: 7, ultimaUmidade: null, ultimaLeituraEm: new Date().toISOString() } as Sensor]);
    expect(store.pendencias().map((p) => p.detalhe).join()).toContain('A próxima rega já vai com a correção.');

    const corrigindo = { ...pronta, situacao: 'Corrigindo', hoje: 1 };
    FonteFalsa.atual.enviar('correcao', { irrigadorId: 'irrigador-01', correcao: corrigindo });
    expect(correcao(1)).toEqual(corrigindo);

    // Alguém desligou a correção do solo
    FonteFalsa.atual.enviar('correcao', { irrigadorId: 'irrigador-01', correcao: null });
    expect(correcao(1)).toBeNull();
  });

  it('o solo aberto usa os sensores dele e o histórico do irrigador dele', async () => {
    const solo = (id: number): Solo => ({ id, nome: `Linha ${id}`, setorId: null, limitesDeUmidade: null, faixaDePh: null, cultura: null, limiteDiarioMinutos: null, consideraChuva: true, criadoEm: '2026-12-18T10:00:00Z' });
    const pedidos: string[] = [];
    Object.assign(TestBed.inject(ApiService), {
      serie: (id: number, mede: string) => { pedidos.push(`${mede} ${id}`); return Promise.resolve([]); },
      decisoes: (id: string) => { pedidos.push(`decisoes ${id}`); return Promise.resolve([] as Decisao[]); },
      comandos: (id: string) => { pedidos.push(`comandos ${id}`); return Promise.resolve([] as Comando[]); },
    });
    const viveiro = { id: 's9', tipo: 'Sensor', mede: 'Umidade', nome: '', soloId: 3 } as Sensor;
    fazenda.resolver({ setores: [], solos: [solo(1), solo(2), solo(3)], sensores: [viveiro], irrigadores: [irrigador('irrigador-02', false)], correcoes: [] });
    await esperar();

    store.abrirSolo(2);
    await esperar();
    expect(pedidos).toEqual(['Umidade 2', 'Ph 2', 'decisoes irrigador-02', 'comandos irrigador-02']);
    FonteFalsa.atual.enviar('comando', comando('c1', 'Enviado'));
    expect(store.comandos().map((c) => c.id)).toEqual(['c1']);
    expect(store.nomeDoIrrigador().get('irrigador-02')).toBe('Linha 2');

    // Sem irrigador, só as medidas
    pedidos.length = 0;
    store.abrirSolo(3);
    await esperar();
    expect(pedidos).toEqual(['Umidade 3', 'Ph 3']);
    FonteFalsa.atual.enviar('comando', comando('c2', 'Enviado'));
    expect(store.comandos()).toEqual([]);
    expect(store.sensoresPorSolo().get(3)).toEqual([viveiro]);
  });

  it('quando o navegador desiste da conexão, tenta de novo até a API voltar', async () => {
    vi.useFakeTimers();
    try {
      const primeira = FonteFalsa.atual;
      let api = () => Promise.reject<{ usuario: string }>(new Error('fora do ar'));
      Object.assign(TestBed.inject(ApiService), { acesso: () => api() });
      primeira.readyState = 2;
      primeira.onerror?.();

      await vi.advanceTimersByTimeAsync(3000);
      expect(FonteFalsa.atual).toBe(primeira);
      expect(store.conexao()).toBe('reconectando');

      api = () => Promise.resolve({ usuario: 'fazenda' });
      await vi.advanceTimersByTimeAsync(3000);
      expect(FonteFalsa.atual).not.toBe(primeira);

      // Sem sessão, para de vez
      const segunda = FonteFalsa.atual;
      segunda.onerror?.();
      store.desligar();
      expect(segunda.readyState).toBe(2);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(FonteFalsa.atual).toBe(segunda);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a falha de um pedido some depois de um tempo; a de "Parar todos" fica até a próxima tentativa', async () => {
    vi.useFakeTimers();
    try {
      Object.assign(TestBed.inject(ApiService), { comandarIrrigador: () => Promise.reject(new Error('fora do ar')) });
      store.irrigadores.set([irrigador('irrigador-01', true)]);
      await store.regar('irrigador-01', 10);
      await store.pararTodos();
      expect(Object.keys(store.falhas())).toEqual(['irrigador:irrigador-01', 'todos']);

      // Outra falha recomeça a contagem
      await vi.advanceTimersByTimeAsync(15_000);
      await store.regar('irrigador-01', 10);
      await vi.advanceTimersByTimeAsync(15_000);
      expect(Object.keys(store.falhas())).toContain('irrigador:irrigador-01');
      await vi.advanceTimersByTimeAsync(6_000);
      expect(Object.keys(store.falhas())).toEqual(['todos']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('se a carga falha, descarta o que chegou: sozinho, daria uma fazenda pela metade', async () => {
    FonteFalsa.atual.enviar('irrigador', irrigador('irrigador-02', true));
    fazenda.rejeitar(new Error('API fora'));
    await esperar();

    expect(store.erroAoCarregar()).not.toBeNull();
    expect(store.irrigadores()).toEqual([]);
  });
});
