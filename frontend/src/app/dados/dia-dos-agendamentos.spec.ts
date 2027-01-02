import { describe, expect, it } from 'vitest';
import {
  agendamentosDoDia, aguaPorRega, diaCurto, diaDaSemana, diasDoMes, duracaoFalada, faltaNoPedido, falarMomento, horariosDoDia, noDia, nomeSugerido,
  parteDoErro, proximosMomentos, quantoFalta, quantosRegam, solosRegados, somarDias, tituloDoDia,
} from './dia-dos-agendamentos';
import { Agendamento, Irrigador, Setor, Solo } from './modelos';

const SEXTA = '2027-01-01';
const agendamento = (id: number, mais: Partial<Agendamento> = {}) => ({
  id, nome: `A${id}`, ativo: true, tipo: 'Horarios', horarios: ['06:00', '17:30'], intervaloMinutos: null, janelaInicio: null, janelaFim: null,
  dias: [0, 1, 2, 3, 4, 5, 6], duracaoSegundos: 20, pularSeNaoPrecisar: true, soloIds: [], setorIds: [], criadoEm: '', ultimaExecucaoEm: null, proximaExecucaoEm: null, ...mais,
}) as Agendamento;
const cada = (id: number, intervaloMinutos: number, mais: Partial<Agendamento> = {}) => agendamento(id, { tipo: 'Intervalo', horarios: [], intervaloMinutos, ...mais });
const solo = (id: number, setorId: number | null, nome = `S${id}`) => ({ id, nome, setorId }) as Solo;
const irrigador = (soloId: number, vazaoLitrosPorMinuto: number | null) => [soloId, { soloId, vazaoLitrosPorMinuto } as Irrigador] as const;

describe('os horários de um dia, como o Calendario da API', () => {
  it('fixos: em ordem, sem repetir nem contar um campo ainda vazio', () => {
    expect(horariosDoDia(agendamento(1, { horarios: ['17:30', '', '06:00', '06:00'] }))).toEqual([360, 1050]);
  });
  it('de tempo em tempo: do começo da janela, com o fim incluído', () => {
    expect(horariosDoDia(cada(1, 120, { janelaInicio: '10:00', janelaFim: '16:00' }))).toEqual([600, 720, 840, 960]);
    expect(horariosDoDia(cada(1, 20))).toHaveLength(72);
    expect(horariosDoDia(cada(1, 1440))).toEqual([0]);
  });
  it('um intervalo apagado ou zerado no formulário não trava a tela', () => {
    expect(horariosDoDia(cada(1, 0))).toEqual([]);
    expect(horariosDoDia(cada(1, null as unknown as number))).toEqual([]);
  });
});

describe('agendamentosDoDia', () => {
  const horta = agendamento(1, { nome: 'Horta' });
  const cafe = cada(2, 20, { nome: 'Café', dias: [1, 3, 5] });
  const pomar = agendamento(3, { nome: 'Pomar', horarios: ['07:00'], dias: [0] });

  it('hoje: quem rega antes vem na frente, e quem não rega neste dia fica à parte', () => {
    const { regam, outros } = agendamentosDoDia([horta, cafe, pomar], SEXTA, 9 * 60 + 42);
    expect(regam.map((x) => [x.agendamento.nome, x.faltam[0], x.faltam.length])).toEqual([['Café', 600, 42], ['Horta', 1050, 1]]);
    expect(outros.map((a) => a.nome)).toEqual(['Pomar']);
  });
  it('quem já terminou vai para o fim', () => {
    const { regam } = agendamentosDoDia([pomar, horta], '2027-01-03', 7 * 60);
    expect(regam.map((x) => [x.agendamento.nome, x.faltam])).toEqual([['Horta', [1050]], ['Pomar', []]]);
  });
  it('outro dia ainda tem todas as regas pela frente', () => {
    const { regam } = agendamentosDoDia([horta, cafe, pomar], '2027-01-03', null);
    expect(regam.map((x) => [x.agendamento.nome, x.faltam.length])).toEqual([['Horta', 2], ['Pomar', 1]]);
  });
  it('pausar não tira o cartão do lugar', () => {
    const ordem = (l: Agendamento[]) => agendamentosDoDia(l, SEXTA, 582).regam.map((x) => x.agendamento.id);
    expect(ordem([horta, { ...cafe, ativo: false }])).toEqual(ordem([horta, cafe]));
  });
  it('o calendário conta só os ligados que regam na data', () => {
    expect(quantosRegam([horta, cafe, pomar, { ...horta, ativo: false }], SEXTA)).toBe(2);
    expect(quantosRegam([horta, cafe, pomar], '2027-01-03')).toBe(2);
  });
});

describe('os dias', () => {
  it('anda no calendário sem depender do fuso do navegador', () => {
    expect(diaDaSemana(SEXTA)).toBe(5);
    expect(somarDias(SEXTA, 31)).toBe('2027-02-01');
    expect(somarDias('2028-02-28', 1)).toBe('2028-02-29');
  });
  it('fala o dia do jeito de quem olha de hoje', () => {
    expect([SEXTA, '2027-01-02', '2027-01-03', '2027-01-06', '2027-02-10'].map((d) => noDia(d, SEXTA)))
      .toEqual(['hoje', 'amanhã', 'no domingo', 'na quarta', 'em 10 de fevereiro']);
    expect(['2027-01-02', '2027-01-03', '2027-02-10'].map((d) => tituloDoDia(d, SEXTA))).toEqual(['Amanhã', 'Domingo', 'Quarta, 10 fev']);
    expect(['2027-01-03', '2027-02-10'].map((d) => diaCurto(d, SEXTA))).toEqual(['dom, 3', 'qua, 10 fev']);
  });
  it('a folhinha do mês: onde a primeira semana começa e quais dias já passaram', () => {
    const jan = diasDoMes('2027-01-06', 0);
    expect(jan).toMatchObject({ titulo: 'Janeiro de 2027', vazios: 5 });
    expect(jan.dias).toHaveLength(31);
    expect(jan.dias.filter((d) => d.passou)).toHaveLength(5);
    expect(diasDoMes('2027-01-06', 13)).toMatchObject({ titulo: 'Fevereiro de 2028', vazios: 2 });
    expect(diasDoMes('2027-01-06', 13).dias).toHaveLength(29);
  });
});

describe('as próximas regas', () => {
  it('passam para os outros dias até juntar quantas pediram', () => {
    const p = proximosMomentos(agendamento(1, { dias: [5, 0] }), SEXTA, 1000, 4);
    expect(p.map((m) => falarMomento(m, SEXTA))).toEqual(['hoje às 17:30', 'domingo às 06:00', 'domingo às 17:30', 'sexta, dia 8, às 06:00']);
  });
  it('pausado ou sem dia marcado, não há próxima', () => {
    expect(proximosMomentos(agendamento(1, { ativo: false }), SEXTA, 0, 3)).toEqual([]);
    expect(proximosMomentos(agendamento(1, { dias: [] }), SEXTA, 0, 3)).toEqual([]);
  });
  it('quanto falta, em minutos, horas ou dias', () => {
    const min = 60_000;
    expect([0, 18 * min, 200 * min, 120 * min, 49 * 60 * min].map(quantoFalta)).toEqual(['', '18 min', '3 h 20', '2 h', '2 dias']);
  });
});

describe('a água e o nome', () => {
  const solos = [solo(1, 1), solo(2, 1), solo(3, null), solo(4, 1)];
  const irrigadores = new Map([irrigador(1, 30), irrigador(2, null), irrigador(3, 60)]);

  it('rega o setor inteiro e os solos avulsos, menos quem não tem irrigador', () => {
    expect(solosRegados({ setorIds: [1], soloIds: [3] }, solos, irrigadores).map((s) => s.id)).toEqual([1, 2, 3]);
  });
  it('soma os litros de quem tem vazão e diz quem ficou de fora da conta', () => {
    expect(aguaPorRega({ setorIds: [1], soloIds: [3], duracaoSegundos: 20 }, solos, irrigadores)).toEqual({ litros: 30, semVazao: ['S2'] });
  });
  it('diz a duração exata', () => {
    expect([20, 60, 90, 300].map((s) => duracaoFalada(s).replaceAll('\u00a0', ' '))).toEqual(['20 s', '1 min', '1 min 30 s', '5 min']);
  });
  it('sugere um nome pelo lugar e pela hora', () => {
    const nomes = ['Horta do açude'];
    expect(nomeSugerido(agendamento(1, { horarios: ['06:00'] }), nomes)).toBe('Horta do açude, de manhã');
    expect(nomeSugerido(agendamento(1), nomes)).toBe('Horta do açude, às 06:00 e 17:30');
    expect(nomeSugerido(cada(1, 90), [...nomes, 'Pomar'])).toBe('Horta do açude e mais 1, a cada 90 min');
    expect(nomeSugerido(agendamento(1), ['x'.repeat(90)]).length).toBeLessThanOrEqual(80);
  });
});

describe('o que falta no pedido', () => {
  const limites = { intervaloMinimo: 5, duracaoMaxima: 300 };
  const falta = (mais: Partial<Agendamento>) => faltaNoPedido(agendamento(0, { setorIds: [1], ...mais }), limites)?.parte ?? null;

  it('aponta a parte da frase a corrigir', () => {
    expect(falta({})).toBeNull();
    expect(falta({ setorIds: [] })).toBe('oque');
    expect(falta({ dias: [] })).toBe('quando');
    expect(falta({ horarios: [''] })).toBe('quando');
    expect(falta({ horarios: Array.from({ length: 25 }, (_, i) => `00:${String(i).padStart(2, '0')}`) })).toBe('quando');
    expect(falta({ tipo: 'Intervalo', intervaloMinutos: 4 })).toBe('quando');
    expect(falta({ tipo: 'Intervalo', intervaloMinutos: 1441 })).toBe('quando');
    expect(falta({ tipo: 'Intervalo', intervaloMinutos: 30, janelaInicio: '10:00', janelaFim: '10:00' })).toBe('quando');
    expect(falta({ duracaoSegundos: 301 })).toBe('quanto');
    expect(falta({ duracaoSegundos: 1.5 })).toBe('quanto');
  });
  it('leva cada erro da API à parte certa', () => {
    expect(['alvos', 'horarios', 'janelaFim', 'nome', 'duracaoSegundos'].map(parteDoErro)).toEqual(['oque', 'quando', 'quando', 'quanto', 'quanto']);
  });
});
