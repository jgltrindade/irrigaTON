import { describe, expect, it } from 'vitest';
import { deHoje, descreverAgua, porDia, somar } from './consumo';
import { diaDe, formatarLitros, formatarTempo } from './formatos';
import { alvoDaRega, erroNoLimiteDiario, limiteDiarioDe } from './limites';
import { Consumo, Solo } from './modelos';

const dia = (dia: string, segundos: number, litros: number, segundosSemVazao = 0) => ({ dia, segundos, litros, segundosSemVazao });
const consumo: Consumo = {
  dias: ['2026-12-17', '2026-12-18'],
  solos: [
    { soloId: 1, dias: [dia('2026-12-17', 60, 30), dia('2026-12-18', 120, 60)] },
    { soloId: 2, dias: [dia('2026-12-17', 0, 0), dia('2026-12-18', 90, 0, 90)] },
  ],
};

describe('consumo de água', () => {
  it('soma os solos escolhidos dia a dia, e o último dia é hoje', () => {
    expect(porDia(consumo, () => true).map((d) => [d.dia, d.segundos, d.litros])).toEqual([['2026-12-17', 60, 30], ['2026-12-18', 210, 60]]);
    expect(porDia(consumo, (id) => id === 2)[1].segundosSemVazao).toBe(90);
    expect(deHoje(consumo, 1).litros).toBe(60);
    expect(deHoje(consumo, 99).segundos).toBe(0);
    expect(deHoje(null, 1).segundos).toBe(0);
  });

  it('fala em litros, e em tempo quando não há vazão nenhuma', () => {
    expect(descreverAgua(somar(consumo.solos[0].dias))).toBe('90 L');
    expect(descreverAgua(deHoje(consumo, 2))).toBe('2 min');
    expect(descreverAgua(somar([]))).toBe('0 L');
    expect(formatarLitros(4.25)).toBe('4,3 L');
    expect(formatarLitros(1240.4)).toBe('1.240 L');
  });

  it('escreve o tempo de rega por extenso', () => {
    expect([45, 720, 3600, 3900, 7200].map(formatarTempo)).toEqual(['45 s', '12 min', '1 h', '1 h 05', '2 h']);
  });

  it('o dia é o da fazenda, não o de UTC', () => {
    expect(diaDe(Date.parse('2026-12-18T02:59:00Z'))).toBe('2026-12-17');
    expect(diaDe(Date.parse('2026-12-18T03:00:00Z'))).toBe('2026-12-18');
  });
});

describe('duração e limite diário', () => {
  it('a rega busca a mínima mais a folga, sem passar da máxima', () => {
    expect(alvoDaRega({ minima: 30, critica: 15, maxima: null }, 10)).toBe(40);
    expect(alvoDaRega({ minima: 30, critica: 15, maxima: 33 }, 10)).toBe(33);
  });

  it('o limite do solo vale no lugar do padrão, e zero desliga', () => {
    const solo = (limiteDiarioMinutos: number | null) => ({ limiteDiarioMinutos }) as Solo;
    expect(limiteDiarioDe(solo(5), 120)).toBe(300);
    expect(limiteDiarioDe(solo(null), 120)).toBe(7200);
    expect(limiteDiarioDe(solo(null), 0)).toBeNull();
    expect(limiteDiarioDe(null, null)).toBeNull();
  });

  it('recusa limites que não cabem num dia', () => {
    expect([null, 0, 1.5, 1441].every((m) => erroNoLimiteDiario(m) !== null)).toBe(true);
    expect(erroNoLimiteDiario(1440)).toBeNull();
  });
});
