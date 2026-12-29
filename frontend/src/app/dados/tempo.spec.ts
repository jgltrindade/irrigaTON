import { describe, expect, it } from 'vitest';
import { Previsao } from './modelos';
import { comHora, resumirChuvaDoDia, resumirSol, tempoDaHora, tempoDeAgora, trechosDoTempo } from './tempo';

const HORA = 3_600_000;
/** 19/12/2026, 13:20 em São Paulo */
const AGORA = Date.parse('2026-12-19T16:20:00Z');

const HORAS = {
  s: { chuvaMm: 0, probabilidade: 5, nuvens: 10, dia: true },
  p: { chuvaMm: 0, probabilidade: 5, nuvens: 50, dia: true },
  n: { chuvaMm: 0, probabilidade: 20, nuvens: 95, dia: true },
  c: { chuvaMm: 0.7, probabilidade: 45, nuvens: 95, dia: true },
  C: { chuvaMm: 0.7, probabilidade: null, nuvens: 95, dia: false },
  o: { chuvaMm: 0, probabilidade: 0, nuvens: 10, dia: false },
  '?': { chuvaMm: 0, probabilidade: 0, nuvens: null, dia: null },
};

/** Uma letra por hora, a partir das 13:00. */
function previsao(horas: string, desde = '2026-12-19T16:00:00Z'): Previsao {
  return {
    consultadaEm: desde, horas: 6, chuvaMm: 0, probabilidadeMaxima: null,
    porHora: [...horas].map((l, i) => ({ em: new Date(Date.parse(desde) + i * HORA).toISOString(), ...HORAS[l as keyof typeof HORAS] })),
  };
}

// 13h–16h sol, 16h com nuvens, 17h nublado, 18h e 19h chuva, 20h–6h noite, depois sol
const DIA = previsao('ssspnccooooooooooss' + 's'.repeat(10));

describe('tempo', () => {
  it('lê o tempo de cada hora: a chuva vem antes da noite, e a noite, antes das nuvens', () => {
    const h = (l: keyof typeof HORAS) => tempoDaHora({ em: '', ...HORAS[l] });
    expect([h('s'), h('p'), h('n'), h('c'), h('C'), h('o'), h('?')]).toEqual(['sol', 'parcial', 'nublado', 'chuva', 'chuva', 'noite', null]);
  });

  it('junta as horas iguais em trechos, numa volta de 12 horas', () => {
    const trechos = trechosDoTempo(DIA, AGORA);
    expect(trechos.map((t) => [t.tempo, (t.fim - t.inicio) / HORA])).toEqual([['sol', 3], ['parcial', 1], ['nublado', 1], ['chuva', 2], ['noite', 5]]);
  });

  it('pula as horas que já passaram, com a previsão guardada há um tempo', () => {
    expect(trechosDoTempo(previsao('ccss'), AGORA + 2 * HORA).map((t) => t.tempo)).toEqual(['sol']);
  });

  it('diz até quando tem sol e quando ele volta', () => {
    expect(resumirSol(DIA, AGORA)).toEqual({ valor: 'até as 17h', detalhe: 'volta amanhã às 6h' });
    expect(resumirSol(previsao('snns'), AGORA)).toEqual({ valor: 'até as 14h', detalhe: 'volta às 16h' });
    expect(resumirSol(previsao('snn'), AGORA)).toEqual({ valor: 'até as 14h', detalhe: '' });
  });

  it('sem sol agora, diz quando ele aparece', () => {
    expect(resumirSol(DIA, AGORA + 8 * HORA)).toEqual({ valor: 'amanhã às 6h', detalhe: '' });
    expect(resumirSol(previsao('nnssn'), AGORA)).toEqual({ valor: 'hoje às 15h', detalhe: 'até as 17h' });
    expect(resumirSol(previsao('nnnn'), AGORA)).toEqual({ valor: 'sem sol', detalhe: 'nas próximas 4 h' });
  });

  it('diz quanto chove e quando', () => {
    expect(resumirChuvaDoDia(DIA, AGORA)).toEqual({ valor: '1,4 mm', detalhe: 'das 18h às 20h, até 45%' });
    expect(resumirChuvaDoDia(previsao('ccs'), AGORA)!.detalhe).toBe('termina às 15h, até 45%');
    expect(resumirChuvaDoDia(previsao('scsc'), AGORA)!.detalhe).toBe('a partir das 14h, até 45%');
    expect(resumirChuvaDoDia(previsao('sCo'), AGORA)!.detalhe).toBe('das 14h às 15h');
    expect(resumirChuvaDoDia(previsao('ssss'), AGORA)).toEqual({ valor: 'sem chuva', detalhe: 'nas próximas 4 h' });
  });

  it('diz o tempo de agora e até quando ele vai, com o sol entre nuvens contando como sol', () => {
    expect(tempoDeAgora(DIA, AGORA)).toEqual({ tempo: 'sol', nome: 'Sol', ate: 'até as 17h' });
    expect(tempoDeAgora(DIA, AGORA + 5 * HORA)).toEqual({ tempo: 'chuva', nome: 'Chuva', ate: 'até as 20h' });
  });

  it('não inventa nada sem a previsão ou sem as nuvens e o dia', () => {
    for (const p of [null, previsao(''), previsao('???')]) {
      expect(trechosDoTempo(p, AGORA)).toEqual([]);
      expect([resumirSol(p, AGORA), resumirChuvaDoDia(p, AGORA), tempoDeAgora(p, AGORA)]).toEqual([null, null, null]);
    }
  });

  it('usa a preposição certa com 1h', () => {
    const as1 = Date.parse('2026-12-20T04:00:00Z');
    expect([comHora('às', as1), comHora('das', as1), comHora('até as', as1)]).toEqual(['à 1h', 'da 1h', 'até a 1h']);
    expect(comHora('às', as1 + 10 * HORA)).toBe('às 11h');
  });
});
