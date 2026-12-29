import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Agendamento, Comando, Configuracao, Consumo, Decisao, Fazenda, Irrigador, Solo } from '../dados/modelos';
import { FazendaSimulada, proximaExecucao } from './fazenda-simulada';
import appsettings from '../../../../backend/IrrigaTon.Api/appsettings.json';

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
    const { solos, irrigadores, sensores } = get<Fazenda>('fazenda');
    expect(solos).toHaveLength(6);
    expect(irrigadores).toHaveLength(5);
    expect(sensores.filter((s) => s.online).every((s) => s.ultimaLeituraEm)).toBe(true);
    expect(get<Decisao[]>('decisoes').some((d) => d.regar && d.origem === 'Regra')).toBe(true);
    expect(get<Comando[]>('comandos').every((c) => c.estado === 'Confirmado')).toBe(true);
    expect(get<unknown[]>('solos/1/umidade', { minutos: '30' }).length).toBeGreaterThan(100);
  });

  it('tem um solo só com umidade, um com os dois e um só com pH, e a regra não usa o pH', () => {
    const { sensores } = get<Fazenda>('fazenda');
    const mede = (solo: number) => sensores.filter((s) => s.soloId === solo).map((s) => s.mede);
    expect(mede(1)).toEqual(['Umidade', 'Umidade']);
    expect(mede(4)).toEqual(['Umidade', 'Umidade', 'Ph']);
    expect(mede(5)).toEqual(['Ph']);
    expect(sensores.filter((s) => s.mede === 'Ph').every((s) => s.ultimoPh !== null && s.ultimaUmidade === null)).toBe(true);

    expect(get<unknown[]>('solos/5/umidade')).toEqual([]);
    expect(get<unknown[]>('solos/1/ph')).toEqual([]);
    const historico = get<{ ph: number; sensores: number }[]>('solos/5/ph', { minutos: '30' });
    expect(historico.length).toBeGreaterThan(100);
    expect(historico.every((p) => p.ph > 5.5 && p.ph < 7 && p.sensores === 1)).toBe(true);
    expect(get<Decisao[]>('irrigadores/irrigador-05/decisoes').map((d) => d.motivo)).toEqual(['SemSensores']);
    expect(get<Decisao[]>('irrigadores/irrigador-04/decisoes').every((d) => d.sensoresUsados <= 2)).toBe(true);
  });

  it('cadastra um sensor de pH, que passa a medir', () => {
    const r = fazenda.responder('POST', 'sensores', {}, { id: 'ph-novo', nome: '', mede: 'Ph', soloId: 1 });
    expect(r.status).toBe(201);
    vi.advanceTimersByTime(6_000);
    const novo = get<Fazenda>('fazenda').sensores.find((s) => s.id === 'ph-novo')!;
    expect(novo.ultimoPh).toBeGreaterThan(4);
    expect(novo.ultimaUmidade).toBeNull();
  });

  it('o viveiro só mede: não rega, e segue com o histórico dele', () => {
    const { solos, irrigadores } = get<Fazenda>('fazenda');
    const viveiro = solos.find((s) => s.nome === 'Viveiro')!;
    expect(irrigadores.some((i) => i.soloId === viveiro.id)).toBe(false);
    expect(get<unknown[]>(`solos/${viveiro.id}/umidade`, { minutos: '30' }).length).toBeGreaterThan(100);
  });

  it('cria um solo com aparelhos que estavam em outros, e eles mudam para ele', () => {
    const r = fazenda.responder('POST', 'solos', {}, { nome: 'Estufa', setorId: 2, irrigadorId: 'irrigador-01', sensorIds: ['sensor-03', 'sensor-10'] });
    expect(r.status).toBe(201);
    const { id } = r.corpo as Solo;
    const { irrigadores, sensores } = get<Fazenda>('fazenda');
    expect(irrigadores.filter((i) => i.soloId === id).map((i) => i.id)).toEqual(['irrigador-01']);
    expect(irrigadores.some((i) => i.soloId === 1)).toBe(false);
    expect(sensores.filter((s) => s.soloId === id).map((s) => s.id)).toEqual(['sensor-03', 'sensor-10']);
  });

  it('salvar um solo solta quem ficou de fora, e excluir solta todos e tira dos agendamentos', () => {
    fazenda.responder('PUT', 'solos/2', {}, { nome: 'Linha 2', setorId: 1, irrigadorId: 'irrigador-02', sensorIds: ['sensor-03'] });
    const onde = (id: string) => get<Fazenda>('fazenda').sensores.find((s) => s.id === id)!.soloId;
    expect([onde('sensor-03'), onde('sensor-04')]).toEqual([2, null]);

    expect(fazenda.responder('DELETE', 'solos/2', {}, null).status).toBe(204);
    expect(onde('sensor-03')).toBeNull();
    expect(get<Fazenda>('fazenda').irrigadores.find((i) => i.id === 'irrigador-02')!.soloId).toBeNull();
    expect(get<Agendamento[]>('agendamentos').some((a) => a.soloIds.includes(2))).toBe(false);
  });

  it('a regra usa os limites do solo, e sem eles volta aos padrões', () => {
    const salvar = (limitesDeUmidade: unknown, faixaDePh: unknown = null) => fazenda.responder('PUT', 'solos/3', {}, {
      nome: 'Linha 3', setorId: 2, irrigadorId: 'irrigador-03', sensorIds: ['sensor-05', 'sensor-06'], limitesDeUmidade, faixaDePh,
    });
    const ultima = () => get<Decisao[]>('irrigadores/irrigador-03/decisoes')[0];
    // A fazenda pode abrir logo depois de uma rega: espera a água chegar aos sensores
    for (let n = 0; n < 10 && ultima().motivo !== 'UmidadeAdequada'; n++) vi.advanceTimersByTime(30_000);
    expect(ultima().motivo).toBe('UmidadeAdequada');

    // Uma mínima bem acima do que o solo tem: a próxima avaliação rega
    expect(salvar({ minima: 95, critica: 90, maxima: 99 }).status).toBe(200);
    vi.advanceTimersByTime(31_000);
    expect(ultima()).toMatchObject({ regar: true, motivo: 'UmidadeCritica' });

    const recusado = salvar({ minima: 20, critica: 30 });
    expect(recusado.corpo).toEqual({ status: 400, errors: { limitesDeUmidade: ['A umidade crítica precisa ficar abaixo da mínima.'] } });
    expect(salvar(null, { minimo: 7, maximo: 6 }).status).toBe(400);

    expect((salvar(null).corpo as Solo).limitesDeUmidade).toBeNull();
  });

  it('rega o tempo de chegar à mínima mais a folga, e explica', () => {
    const daRegra = get<Decisao[]>('decisoes', { limite: '400' }).filter((d) => d.regar && d.origem === 'Regra');
    expect(daRegra.length).toBeGreaterThan(3);
    for (const d of daRegra) {
      const alvo = d.irrigadorId === 'irrigador-01' ? 44 : 40; // a Linha 1 tem tomate, com mínima de 34%
      expect(d.duracaoSegundos).toBe(Math.ceil((alvo - d.umidadeSolo!) / 1.5));
      expect(d.descricao).toContain(`${d.duracaoSegundos} s para chegar a ${alvo}%`);
    }
  });

  it('para no limite diário do solo e volta a regar no dia seguinte', () => {
    const r = fazenda.responder('PUT', 'solos/2', {}, {
      nome: 'Linha 2', setorId: 1, irrigadorId: 'irrigador-02', sensorIds: ['sensor-03', 'sensor-04'], limiteDiarioMinutos: 1,
    });
    expect(r.status).toBe(200);
    const daRegra = () => get<Decisao[]>('irrigadores/irrigador-02/decisoes', { limite: '400' }).filter((d) => d.origem === 'Regra');

    vi.advanceTimersByTime(30 * 60_000);
    expect(daRegra()[0]).toMatchObject({ regar: false, motivo: 'LimiteDiario' });
    expect(daRegra()[0].descricao).toMatch(/limite de 1 min de rega por dia$/);

    vi.setSystemTime(Date.parse('2026-12-20T03:10:00Z')); // 00:10 em São Paulo
    fazenda.responder('GET', 'fazenda', {}, null);
    expect(daRegra()[0].decididaEm > '2026-12-20T03:00:00Z').toBe(true);
    expect(daRegra().some((d) => d.regar && d.decididaEm > '2026-12-20T03:00:00Z')).toBe(true);
  });

  it('mede a água em litros pela vazão, e uma rega nova entra na conta de hoje', () => {
    const hoje = (solo: number) => {
      const c = get<Consumo>('consumo', { dias: '7' });
      expect(c.dias).toHaveLength(7);
      expect(c.dias.at(-1)).toBe('2026-12-19');
      return c.solos.find((s) => s.soloId === solo)!.dias.at(-1)!;
    };
    const antes = hoje(4);
    fazenda.responder('POST', 'irrigadores/irrigador-04/comandos', {}, { acao: 'ligar', duracaoSegundos: 60 });
    vi.advanceTimersByTime(70_000);
    const depois = hoje(4);
    expect(depois.segundos - antes.segundos).toBe(60);
    expect(depois.litros - antes.litros).toBeCloseTo(18, 5); // 18 L/min
    expect(hoje(6)).toMatchObject({ segundos: 0, litros: 0 }); // o viveiro não tem irrigador
  });

  it('sem vazão, sobra o tempo de rega até alguém informar', () => {
    const irrigador = (vazaoLitrosPorMinuto: number | null) =>
      fazenda.responder('PUT', 'irrigadores/irrigador-04', {}, { nome: 'Irrigador 4', soloId: null, regaAutomatica: false, vazaoLitrosPorMinuto });
    expect(irrigador(-2).status).toBe(400);

    const estufa = (fazenda.responder('POST', 'solos', {}, { nome: 'Estufa' }).corpo as Solo).id;
    fazenda.responder('PUT', 'irrigadores/irrigador-04', {}, { nome: '', soloId: estufa, regaAutomatica: false });
    fazenda.responder('POST', 'irrigadores/irrigador-04/comandos', {}, { acao: 'ligar', duracaoSegundos: 30 });
    vi.advanceTimersByTime(40_000);
    const hoje = () => get<Consumo>('consumo').solos.find((s) => s.soloId === estufa)!.dias.at(-1)!;
    expect(hoje()).toMatchObject({ segundos: 30, litros: 0, segundosSemVazao: 30 });

    irrigador(20);
    expect(hoje()).toMatchObject({ segundos: 30, litros: 10, segundosSemVazao: 0 });
  });

  it('as culturas prontas são as mesmas da API', () => {
    const { culturas } = get<Configuracao>('configuracao');
    const daApi = (appsettings as { Culturas: { Nome: string; Umidade: Record<string, number>; Ph: Record<string, number> }[] }).Culturas;
    expect(culturas).toEqual(daApi.map((c) => ({
      nome: c.Nome,
      umidade: { minima: c.Umidade['Minima'], critica: c.Umidade['Critica'], maxima: c.Umidade['Maxima'] },
      ph: { minimo: c.Ph['Minimo'], maximo: c.Ph['Maximo'] },
    })));
  });

  it('um solo que já tem irrigador não recebe outro pelo cadastro do aparelho', () => {
    const r = fazenda.responder('PUT', 'irrigadores/irrigador-01', {}, { nome: '', soloId: 2, regaAutomatica: true });
    expect(r.status).toBe(409);
    expect(fazenda.responder('PUT', 'irrigadores/irrigador-01', {}, { nome: 'Bomba', soloId: 1, regaAutomatica: true }).status).toBe(200);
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
