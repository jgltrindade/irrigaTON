import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiService } from './api.service';
import { FazendaStore } from './fazenda.store';
import { Comando, Configuracao, Fazenda, Irrigador } from './modelos';

/** Um EventSource de mentira: o teste abre a conexão e manda os eventos. */
class FonteFalsa {
  static atual: FonteFalsa;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  private ouvintes = new Map<string, (e: MessageEvent<string>) => void>();

  constructor() {
    FonteFalsa.atual = this;
  }

  addEventListener(tipo: string, ouvir: (e: MessageEvent<string>) => void) {
    this.ouvintes.set(tipo, ouvir);
  }

  enviar(tipo: string, dados: unknown) {
    this.ouvintes.get(tipo)?.({ data: JSON.stringify(dados) } as MessageEvent<string>);
  }
}

function irrigador(id: string, ligado: boolean): Irrigador {
  return {
    id, tipo: 'Irrigador', nome: id, setorId: 1, online: true, criadoEm: '2026-12-18T10:00:00Z', removidoEm: null,
    ligado, desligaEm: null, estadoInformadoEm: '2026-12-18T12:00:00Z', regaAutomatica: true,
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
    fazenda.resolver({ setores: [], sensores: [], irrigadores: [irrigador('irrigador-01', false), irrigador('irrigador-02', false)] });
    await esperar();

    expect(store.irrigadores().map((i) => [i.id, i.ligado])).toEqual([['irrigador-01', false], ['irrigador-02', true]]);
    expect(store.comandosDaFazenda().map((c) => c.id)).toEqual(['c1']);
  });

  it('depois da carga, aplica os eventos na hora', async () => {
    fazenda.resolver({ setores: [], sensores: [], irrigadores: [irrigador('irrigador-01', false)] });
    await esperar();

    FonteFalsa.atual.enviar('irrigador', irrigador('irrigador-01', true));

    expect(store.irrigadores()[0].ligado).toBe(true);
  });

  it('se a carga falha, descarta o que chegou: sozinho, daria uma fazenda pela metade', async () => {
    FonteFalsa.atual.enviar('irrigador', irrigador('irrigador-02', true));
    fazenda.rejeitar(new Error('API fora'));
    await esperar();

    expect(store.erroAoCarregar()).not.toBeNull();
    expect(store.irrigadores()).toEqual([]);
  });
});
