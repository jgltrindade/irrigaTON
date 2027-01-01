import { describe, expect, it } from 'vitest';
import { Comando, Irrigador } from '../dados/modelos';
import { linhaDaRega, medidasDoSolo, notaDoSolo, progressoDaRega, situacaoDaUmidade, situacaoDoPh } from './situacao';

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

describe('linhaDaRega', () => {
  const parado = irrigador({ ligado: false, desligaEm: null });

  it('normal não diz nada', () => {
    expect(linhaDaRega(parado, false, undefined, true, agora)).toBeNull();
  });

  it('diz o mais urgente: a falha, offline, o último comando e só então a regra desligada', () => {
    const semRegra = { ...parado, regaAutomatica: false };
    const pedido = { ...ligar(30), respondidoEm: daqui(-2) };
    expect(linhaDaRega({ ...semRegra, online: false }, true, pedido, true, agora)?.texto).toBe('Não deu para enviar o pedido.');
    expect(linhaDaRega({ ...semRegra, online: false }, false, pedido, true, agora)?.texto).toContain('Offline');
    expect(linhaDaRega(semRegra, false, pedido, true, agora)?.curto).toBe('Confirmado: seu pedido, 30 s');
    expect(linhaDaRega(semRegra, false, undefined, true, agora)?.texto).toBe('Regra automática desligada.');
  });

  it('o retorno some depois de um tempo, e o que deu errado demora mais', () => {
    const texto = (estado: Comando['estado'], desde: number) =>
      linhaDaRega(parado, false, { ...ligar(30), estado, respondidoEm: daqui(-desde) }, true, agora)?.curto ?? null;
    expect([texto('Confirmado', 7), texto('Confirmado', 9)]).toEqual(['Confirmado: seu pedido, 30 s', null]);
    expect([texto('Recusado', 19), texto('Recusado', 21)]).toEqual(['Recusado: seu pedido, 30 s', null]);
    expect([texto('SemResposta', 19), texto('SemResposta', 21)]).toEqual(['Sem resposta: seu pedido, 30 s', null]);
  });

  it('enquanto rega, a regra desligada espera', () => {
    expect(linhaDaRega(irrigador({ regaAutomatica: false }), false, undefined, true, agora)).toBeNull();
  });

  it('sem sensor de umidade, a regra desligada não importa', () => {
    expect(linhaDaRega({ ...parado, regaAutomatica: false }, false, undefined, false, agora)).toBeNull();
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

describe('as medidas de um solo', () => {
  const limites = { umidade: { minima: 30, critica: 15, maxima: null }, ph: { minimo: 5.5, maximo: 7 } };
  const media = (valor: number | null, usados: number, total: number) => ({ valor, usados, total });
  const nenhuma = media(null, 0, 0);

  it('vêm na ordem umidade e pH, só as que o solo tem', () => {
    const textos = (u: typeof nenhuma, p: typeof nenhuma) => medidasDoSolo(u, p, limites).map((m) => `${m.rotulo} ${m.valor} ${m.situacao.curto}`);
    expect(textos(media(41.6, 2, 2), media(6.2, 1, 1))).toEqual(['Umidade 41,6% Adequada', 'pH do solo 6,2 Adequado']);
    expect(textos(nenhuma, media(7.4, 1, 1))).toEqual(['pH do solo 7,4 Alto']);
    expect(textos(media(null, 0, 1), nenhuma)).toEqual(['Umidade — Sem leitura']);
  });

  it('com as duas, cada uma diz se faltou sensor na conta', () => {
    expect(medidasDoSolo(media(30, 1, 2), media(6, 1, 1), limites).map((m) => m.falta)).toEqual(['1 de 2 sensores com leitura', null]);
  });

  it('com uma só, a nota explica o que falta', () => {
    expect(notaDoSolo(media(30, 1, 1), media(6, 1, 1), true)).toBeNull();
    expect(notaDoSolo(media(30, 2, 2), nenhuma, true)).toBe('Média de 2 sensores');
    expect(notaDoSolo(nenhuma, media(6, 1, 1), true)).toBe('Sem sensor de umidade: a regra não rega.');
    expect(notaDoSolo(nenhuma, media(6, 1, 1), false)).toBe('Sem sensor de umidade.');
    expect(notaDoSolo(nenhuma, nenhuma, true)).toBe('Nenhum sensor associado: só rega por agendamento ou por você.');
    expect(notaDoSolo(nenhuma, nenhuma, false)).toBe('Nenhum sensor associado.');
  });
});
