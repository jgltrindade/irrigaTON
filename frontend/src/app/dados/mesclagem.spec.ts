import { describe, expect, it } from 'vitest';
import {
  avancarSerie, descreverQuando, mesclarComando, trechosDeRega, umidadeMedia,
} from './mesclagem';
import { Agendamento, Comando, Leitura, Sensor } from './modelos';

const agora = Date.parse('2026-12-18T12:00:00Z');
const iso = (segundosAtras: number) => new Date(agora - segundosAtras * 1000).toISOString();

function comando(id: string, segundosAtras: number, extra: Partial<Comando> = {}): Comando {
  return {
    id, irrigadorId: 'irrigador-01', acao: 'Ligar', duracaoSegundos: 10, origem: 'Regra',
    criadoEm: iso(segundosAtras), estado: 'Confirmado', tentativas: 1,
    ultimoEnvioEm: iso(segundosAtras), respondidoEm: iso(segundosAtras), erro: null, ...extra,
  };
}

function sensor(id: string, umidade: number | null, segundosAtras: number, online = true): Sensor {
  return {
    id, tipo: 'Sensor', nome: id, setorId: 1, online, criadoEm: iso(9999), removidoEm: null,
    irrigadorId: 'irrigador-01', ultimaLeituraEm: iso(segundosAtras), ultimaUmidade: umidade, ultimaTemperatura: 25,
  };
}

function leitura(sensorId: string, segundosAtras: number, umidadeSolo: number, motivoInvalida: string | null = null): Leitura {
  return { id: Math.random(), sensorId, medidaEm: iso(segundosAtras), recebidaEm: iso(segundosAtras), umidadeSolo, temperatura: 25, motivoInvalida };
}

describe('umidadeMedia', () => {
  it('faz a média só dos sensores online com leitura recente, como a regra', () => {
    const sensores = [sensor('a', 40, 10), sensor('b', 20, 30), sensor('c', 90, 500), sensor('d', 90, 5, false)];
    expect(umidadeMedia(sensores, agora, 120_000)).toEqual({ valor: 30, usados: 2, total: 4 });
  });

  it('sem sensor válido não inventa número', () => {
    expect(umidadeMedia([sensor('a', 40, 500)], agora, 120_000).valor).toBeNull();
  });
});

describe('avancarSerie', () => {
  it('cada leitura vira a média da última leitura de cada sensor', () => {
    let estado = { serie: [], ultimas: {} } as ReturnType<typeof avancarSerie>;
    estado = avancarSerie(estado.serie, estado.ultimas, leitura('a', 20, 40), 120_000, agora);
    estado = avancarSerie(estado.serie, estado.ultimas, leitura('b', 10, 20), 120_000, agora);
    expect(estado.serie.map((p) => [p.umidade, p.sensores])).toEqual([[40, 1], [30, 2]]);
  });

  it('deixa de fora leituras inválidas e atrasadas', () => {
    const inicio = avancarSerie([], {}, leitura('a', 10, 40), 120_000, agora);
    expect(avancarSerie(inicio.serie, inicio.ultimas, leitura('b', 5, 999, 'fora da faixa'), 120_000, agora)).toEqual(inicio);
    expect(avancarSerie(inicio.serie, inicio.ultimas, leitura('b', 60, 20), 120_000, agora)).toEqual(inicio);
  });
});

describe('trechosDeRega', () => {
  it('rega da confirmação até o fim da duração', () => {
    expect(trechosDeRega([comando('1', 60)], agora)).toEqual([{ inicio: agora - 60_000, fim: agora - 50_000 }]);
  });

  it('um desligar confirmado encurta a rega, e comandos sem confirmação não contam', () => {
    const lista = [
      comando('1', 60, { duracaoSegundos: 30 }),
      comando('2', 55, { acao: 'Desligar', duracaoSegundos: null }),
      comando('3', 20, { estado: 'Recusado' }),
    ];
    expect(trechosDeRega(lista, agora)).toEqual([{ inicio: agora - 60_000, fim: agora - 55_000 }]);
  });

  it('uma rega em andamento vai até agora', () => {
    expect(trechosDeRega([comando('1', 4)], agora)).toEqual([{ inicio: agora - 4000, fim: agora }]);
  });
});

describe('mesclarComando', () => {
  it('um comando que muda de estado é substituído, sem duplicar', () => {
    const lista = [comando('b', 10, { estado: 'Enviado' }), comando('a', 20)];
    const resultado = mesclarComando(lista, comando('b', 10), 10);
    expect(resultado.map((c) => [c.id, c.estado])).toEqual([['b', 'Confirmado'], ['a', 'Confirmado']]);
  });
});

describe('descreverQuando', () => {
  const base: Pick<Agendamento, 'tipo' | 'horarios' | 'intervaloMinutos' | 'janelaInicio' | 'janelaFim' | 'dias'> = {
    tipo: 'Horarios', horarios: ['06:00', '18:00'], intervaloMinutos: null, janelaInicio: null, janelaFim: null,
    dias: [0, 1, 2, 3, 4, 5, 6],
  };

  it('horários fixos', () => {
    expect(descreverQuando(base)).toBe('Todo dia às 06:00 e 18:00');
    expect(descreverQuando({ ...base, dias: [6] , horarios: ['07:30'] })).toBe('Aos sábados às 07:30');
  });

  it('intervalo, com e sem janela', () => {
    const intervalo = { ...base, tipo: 'Intervalo' as const, intervaloMinutos: 15, dias: [1, 2, 3, 4, 5] };
    expect(descreverQuando({ ...intervalo, janelaInicio: '06:00', janelaFim: '18:00' }))
      .toBe('De segunda a sexta, a cada 15 min, das 06:00 às 18:00');
    expect(descreverQuando({ ...intervalo, intervaloMinutos: 120, dias: [1, 3, 5] })).toBe('Seg, qua e sex, a cada 2 h');
  });
});
