import { describe, expect, it } from 'vitest';
import { Comando, Irrigador } from '../dados/modelos';
import { MediaDosSensores } from '../dados/mesclagem';
import { descreverSensoresDoSolo, progressoDaRega, situacaoDoIrrigador } from './situacao';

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

const media = (valor: number | null, total: number, usados = valor === null ? 0 : total): MediaDosSensores => ({ valor, usados, total });
const nenhum = media(null, 0);

describe('situacaoDoIrrigador', () => {
  const parado = irrigador({ ligado: false, desligaEm: null });
  const situacao = (umidade: MediaDosSensores, ph: MediaDosSensores) =>
    situacaoDoIrrigador(parado, umidade, ph, agora, 30, 15, { minimo: 5.5, maximo: 6.5 }).texto;

  it('com umidade, fala da umidade, tenha pH ou não', () => {
    expect(situacao(media(40, 2), nenhum)).toBe('Umidade adequada');
    expect(situacao(media(20, 2), media(5, 1))).toBe('Solo seco');
  });

  it('só com pH, fala do pH', () => {
    expect(situacao(nenhum, media(6, 1))).toBe('pH adequado');
    expect(situacao(nenhum, media(5, 1))).toBe('pH baixo');
    expect(situacao(nenhum, media(8, 1))).toBe('pH alto');
    expect(situacao(nenhum, media(null, 1))).toBe('Sem leitura recente');
  });

  it('sem nenhum dos dois, avisa', () => {
    expect(situacao(nenhum, nenhum)).toBe('Sem sensores');
  });
});

describe('descreverSensoresDoSolo', () => {
  it('diz o que o solo tem', () => {
    expect(descreverSensoresDoSolo(media(40, 2), nenhum)).toBe('Média de 2 sensores');
    expect(descreverSensoresDoSolo(nenhum, media(6, 1))).toBe('1 sensor de pH');
    expect(descreverSensoresDoSolo(media(40, 2, 1), media(6, 1))).toBe('1 de 2 sensores de umidade e 1 de pH');
    expect(descreverSensoresDoSolo(nenhum, nenhum)).toBe('Nenhum sensor associado');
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
