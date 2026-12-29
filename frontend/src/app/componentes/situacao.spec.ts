import { describe, expect, it } from 'vitest';
import { Comando, Irrigador } from '../dados/modelos';
import { estadoDoIrrigador, progressoDaRega, situacaoDaUmidade, situacaoDoPh } from './situacao';

const agora = Date.parse('2026-12-19T12:00:00Z');
const daqui = (segundos: number) => new Date(agora + segundos * 1000).toISOString();

function irrigador(extra: Partial<Irrigador> = {}): Irrigador {
  return {
    id: 'irrigador-01', tipo: 'Irrigador', nome: 'Linha 1', soloId: 1, online: true, criadoEm: daqui(-9999),
    removidoEm: null, ligado: true, desligaEm: daqui(15), estadoInformadoEm: daqui(-15), regaAutomatica: true, vazaoLitrosPorMinuto: null, ...extra,
  };
}

function ligar(duracaoSegundos: number | null, acao: Comando['acao'] = 'Ligar'): Comando {
  return {
    id: 'c1', irrigadorId: 'irrigador-01', acao, duracaoSegundos, origem: 'Manual', criadoEm: daqui(-15),
    estado: 'Confirmado', tentativas: 1, ultimoEnvioEm: null, respondidoEm: null, erro: null,
  };
}

describe('situação das medidas', () => {
  it('umidade: os limites da regra ainda contam para o lado bom', () => {
    const curto = (v: number | null) => situacaoDaUmidade(v, { minima: 30, critica: 15, maxima: null }).curto;
    expect([40, 30, 29.9, 15, 14.9, null].map(curto)).toEqual(['Adequada', 'Adequada', 'Baixa', 'Baixa', 'Crítica', 'Sem leitura']);
  });

  it('umidade: só há "alta" em solo com máxima, e a própria máxima ainda é boa', () => {
    const curto = (v: number, maxima: number | null) => situacaoDaUmidade(v, { minima: 30, critica: 15, maxima }).curto;
    expect([curto(100, null), curto(60, 60), curto(60.1, 60)]).toEqual(['Adequada', 'Adequada', 'Alta']);
  });

  it('pH: as pontas da faixa ainda são boas', () => {
    const curto = (v: number | null) => situacaoDoPh(v, { minimo: 5.5, maximo: 6.5 }).curto;
    expect([5.4, 5.5, 6.5, 6.6, null].map(curto)).toEqual(['Baixo', 'Adequado', 'Adequado', 'Alto', 'Sem leitura']);
  });
});

describe('estadoDoIrrigador', () => {
  const parado = irrigador({ ligado: false, desligaEm: null });

  it('normal não diz nada', () => {
    expect(estadoDoIrrigador(parado, true, agora)).toBeNull();
  });

  it('offline vem antes de regando, e regando antes da regra desligada', () => {
    expect(estadoDoIrrigador(irrigador({ online: false, regaAutomatica: false }), true, agora)?.texto).toBe('Offline');
    expect(estadoDoIrrigador(irrigador({ regaAutomatica: false }), true, agora)?.texto).toBe('Desliga em 15 s');
    expect(estadoDoIrrigador({ ...parado, regaAutomatica: false }, true, agora)?.texto).toBe('Regra desligada');
  });

  it('sem sensor de umidade, a regra desligada não importa', () => {
    expect(estadoDoIrrigador({ ...parado, regaAutomatica: false }, false, agora)).toBeNull();
  });
});

describe('progressoDaRega', () => {
  it('diz quanto da rega já passou', () => {
    expect(progressoDaRega(irrigador(), ligar(30), agora)).toBeCloseTo(0.5);
  });

  it('começa vazia e não passa de cheia', () => {
    expect(progressoDaRega(irrigador({ desligaEm: daqui(32) }), ligar(30), agora)).toBe(0);
    expect(progressoDaRega(irrigador({ desligaEm: daqui(0.5) }), ligar(30), agora)).toBeCloseTo(0.983, 2);
  });

  it('não sabe sem um pedido de ligar com duração', () => {
    expect(progressoDaRega(irrigador(), undefined, agora)).toBeNull();
    expect(progressoDaRega(irrigador(), ligar(null), agora)).toBeNull();
    expect(progressoDaRega(irrigador(), ligar(30, 'Desligar'), agora)).toBeNull();
  });

  it('ignora um pedido que não é desta rega', () => {
    expect(progressoDaRega(irrigador({ desligaEm: daqui(600) }), ligar(30), agora)).toBeNull();
  });

  it('é nulo quando o irrigador não está regando', () => {
    expect(progressoDaRega(irrigador({ ligado: false }), ligar(30), agora)).toBeNull();
    expect(progressoDaRega(irrigador({ desligaEm: daqui(-1) }), ligar(30), agora)).toBeNull();
  });
});
