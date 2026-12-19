import { describe, expect, it } from 'vitest';
import { Comando, Irrigador } from '../dados/modelos';
import { progressoDaRega } from './situacao';

const agora = Date.parse('2026-12-19T12:00:00Z');
const daqui = (segundos: number) => new Date(agora + segundos * 1000).toISOString();

function irrigador(extra: Partial<Irrigador> = {}): Irrigador {
  return {
    id: 'irrigador-01', tipo: 'Irrigador', nome: 'Linha 1', setorId: 1, online: true, criadoEm: daqui(-9999),
    removidoEm: null, ligado: true, desligaEm: daqui(15), estadoInformadoEm: daqui(-15), regaAutomatica: true, ...extra,
  };
}

function ligar(duracaoSegundos: number | null, acao: Comando['acao'] = 'Ligar'): Comando {
  return {
    id: 'c1', irrigadorId: 'irrigador-01', acao, duracaoSegundos, origem: 'Manual', criadoEm: daqui(-15),
    estado: 'Confirmado', tentativas: 1, ultimoEnvioEm: null, respondidoEm: null, erro: null,
  };
}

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
