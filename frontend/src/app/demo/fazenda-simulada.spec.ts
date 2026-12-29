import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Comando, Decisao, Fazenda, Irrigador } from '../dados/modelos';
import { FazendaSimulada, proximaExecucao } from './fazenda-simulada';

// 19/12/2026 (sábado), 15:00 em São Paulo
const AGORA = Date.parse('2026-12-19T18:00:00Z');

describe('proximaExecucao, no fuso da fazenda', () => {
  const base = { ativo: true, horarios: [], intervaloMinutos: null, janelaInicio: null, janelaFim: null };

  it('pula para o próximo dia marcado', () => {
    const diasUteis = { ...base, tipo: 'Horarios' as const, horarios: ['06:00', '18:00'], dias: [1, 2, 3, 4, 5] };
    expect(proximaExecucao(diasUteis, AGORA)).toBe('2026-12-21T09:00:00.000Z');
  });

  it('usa o horário de hoje que ainda não passou', () => {
    const todoDia = { ...base, tipo: 'Horarios' as const, horarios: ['18:00', '06:00'], dias: [0, 1, 2, 3, 4, 5, 6] };
    expect(proximaExecucao(todoDia, AGORA)).toBe('2026-12-19T21:00:00.000Z');
  });

  it('anda de intervalo em intervalo dentro da janela', () => {
    const ciclo = { ...base, tipo: 'Intervalo' as const, intervaloMinutos: 45, janelaInicio: '06:00', janelaFim: '20:00', dias: [6] };
    expect(proximaExecucao(ciclo, AGORA)).toBe('2026-12-19T18:45:00.000Z'); // 06:00 + 13 × 45 min = 15:45 em São Paulo
  });

  it('não tem próxima quando está desativado', () => {
    expect(proximaExecucao({ ...base, ativo: false, tipo: 'Horarios', horarios: ['06:00'], dias: [1] }, AGORA)).toBeNull();
  });
});

describe('FazendaSimulada', () => {
  let fazenda: FazendaSimulada;
  const get = <T>(caminho: string, parametros: Record<string, string> = {}) =>
    fazenda.responder('GET', caminho, parametros, null).corpo as T;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(AGORA);
    fazenda = new FazendaSimulada(AGORA);
  });

  afterEach(() => vi.useRealTimers());

  it('abre com meia hora de histórico: leituras, decisões da regra e regas', () => {
    const { irrigadores, sensores } = get<Fazenda>('fazenda');
    expect(irrigadores).toHaveLength(5);
    expect(sensores.filter((s) => s.online).every((s) => s.ultimaLeituraEm)).toBe(true);
    expect(get<Decisao[]>('decisoes').some((d) => d.regar && d.origem === 'Regra')).toBe(true);
    expect(get<Comando[]>('comandos').every((c) => c.estado === 'Confirmado')).toBe(true);
    expect(get<unknown[]>('irrigadores/irrigador-01/umidade', { minutos: '30' }).length).toBeGreaterThan(100);
  });

  it('tem um solo só com umidade, um com os dois e um só com pH, e a regra não usa o pH', () => {
    const { sensores } = get<Fazenda>('fazenda');
    const mede = (irrigador: string) => sensores.filter((s) => s.irrigadorId === irrigador).map((s) => s.mede);
    expect(mede('irrigador-01')).toEqual(['Umidade', 'Umidade']);
    expect(mede('irrigador-04')).toEqual(['Umidade', 'Umidade', 'Ph']);
    expect(mede('irrigador-05')).toEqual(['Ph']);
    expect(sensores.filter((s) => s.mede === 'Ph').every((s) => s.ultimoPh !== null && s.ultimaUmidade === null)).toBe(true);

    expect(get<unknown[]>('irrigadores/irrigador-05/umidade')).toEqual([]);
    expect(get<unknown[]>('irrigadores/irrigador-01/ph')).toEqual([]);
    const historico = get<{ ph: number; sensores: number }[]>('irrigadores/irrigador-05/ph', { minutos: '30' });
    expect(historico.length).toBeGreaterThan(100);
    expect(historico.every((p) => p.ph > 5.5 && p.ph < 7 && p.sensores === 1)).toBe(true);
    expect(get<Decisao[]>('irrigadores/irrigador-05/decisoes').map((d) => d.motivo)).toEqual(['SemSensores']);
    expect(get<Decisao[]>('irrigadores/irrigador-04/decisoes').every((d) => d.sensoresUsados <= 2)).toBe(true);
  });

  it('cadastra um sensor de pH, que passa a medir', () => {
    const r = fazenda.responder('POST', 'sensores', {}, { id: 'ph-novo', nome: '', mede: 'Ph', irrigadorId: 'irrigador-01' });
    expect(r.status).toBe(201);
    vi.advanceTimersByTime(6_000);
    const novo = get<Fazenda>('fazenda').sensores.find((s) => s.id === 'ph-novo')!;
    expect(novo.ultimoPh).toBeGreaterThan(4);
    expect(novo.ultimaUmidade).toBeNull();
  });

  it('leva um comando manual até a confirmação e liga o irrigador', () => {
    const eventos: string[] = [];
    fazenda.ouvir((tipo) => eventos.push(tipo));

    const resposta = fazenda.responder('POST', 'irrigadores/irrigador-04/comandos', {}, { acao: 'ligar', duracaoSegundos: 20 });
    expect(resposta.status).toBe(202);
    expect((resposta.corpo as Comando).estado).toBe('Pendente');

    vi.advanceTimersByTime(2_000);
    const linha4 = get<Fazenda>('fazenda').irrigadores.find((i) => i.id === 'irrigador-04') as Irrigador;
    expect(linha4.ligado).toBe(true);
    expect(get<Comando[]>('irrigadores/irrigador-04/comandos')[0].estado).toBe('Confirmado');
    expect(eventos).toContain('irrigador');
  });

  it('responde os erros no formato da API', () => {
    const fora = fazenda.responder('POST', 'irrigadores/irrigador-01/comandos', {}, { acao: 'ligar', duracaoSegundos: 900 });
    expect(fora.status).toBe(400);
    expect(fora.corpo).toEqual({ status: 400, errors: { duracaoSegundos: ['Para ligar, informe de 1 a 300 segundos.'] } });

    const repetido = fazenda.responder('POST', 'setores', {}, { nome: 'talhão norte' });
    expect(repetido.status).toBe(409);
  });
});
