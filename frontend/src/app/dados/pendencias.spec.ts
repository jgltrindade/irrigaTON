import { describe, expect, it } from 'vitest';
import { Contexto, calcularPendencias } from './pendencias';
import { Comando, Irrigador, Sensor } from './modelos';

const agora = Date.parse('2026-12-18T12:00:00Z');
const iso = (segundosAtras: number) => new Date(agora - segundosAtras * 1000).toISOString();

function irrigador(id: string, extra: Partial<Irrigador> = {}): Irrigador {
  return {
    id, tipo: 'Irrigador', nome: id, setorId: 1, online: true, criadoEm: iso(9999), removidoEm: null,
    ligado: false, desligaEm: null, estadoInformadoEm: iso(60), regaAutomatica: true, ...extra,
  };
}

function sensor(id: string, irrigadorId: string | null, umidade: number, segundosAtras = 5): Sensor {
  return {
    id, tipo: 'Sensor', mede: 'Umidade', nome: id, setorId: 1, online: true, criadoEm: iso(9999), removidoEm: null,
    irrigadorId, ultimaLeituraEm: iso(segundosAtras), ultimaUmidade: umidade, ultimoPh: null, ultimaTemperatura: 25,
  };
}

function sensorDePh(id: string, irrigadorId: string | null, ph: number, segundosAtras = 5): Sensor {
  return { ...sensor(id, irrigadorId, 0, segundosAtras), mede: 'Ph', ultimaUmidade: null, ultimoPh: ph };
}

function comando(irrigadorId: string, segundosAtras: number, estado: Comando['estado']): Comando {
  return {
    id: `${irrigadorId}-${segundosAtras}`, irrigadorId, acao: 'Ligar', duracaoSegundos: 30, origem: 'Manual',
    criadoEm: iso(segundosAtras), estado, tentativas: 3, ultimoEnvioEm: null, respondidoEm: null, erro: null,
  };
}

function contexto(extra: Partial<Contexto>): Contexto {
  return { irrigadores: [], sensores: [], comandos: [], agora, validadeMs: 120_000, minima: 30, critica: 15, faixaDePh: { minimo: 5.5, maximo: 6.5 }, ...extra };
}

const chaves = (c: Contexto) => calcularPendencias(c).map((p) => p.chave);

describe('calcularPendencias', () => {
  it('uma fazenda funcionando não pede nada, mesmo com solo seco: a regra cuida', () => {
    expect(chaves(contexto({
      irrigadores: [irrigador('a')],
      sensores: [sensor('s1', 'a', 12), sensor('s2', 'a', 14)],
    }))).toEqual([]);
  });

  it('solo seco com a regra desligada pede rega, e crítico vem primeiro', () => {
    const pendencias = calcularPendencias(contexto({
      irrigadores: [irrigador('a', { regaAutomatica: false }), irrigador('b', { regaAutomatica: false })],
      sensores: [sensor('s1', 'a', 25), sensor('s2', 'b', 10)],
    }));
    expect(pendencias.map((p) => [p.chave, p.tom, p.acao.tipo])).toEqual([
      ['seco-b', 'critico', 'regar'],
      ['seco-a', 'atencao', 'regar'],
    ]);
  });

  it('irrigador offline só aparece como offline', () => {
    expect(chaves(contexto({ irrigadores: [irrigador('a', { online: false })] }))).toEqual(['offline-a']);
  });

  it('sem sensores, sem leitura e sensor parado há muito tempo', () => {
    expect(chaves(contexto({
      irrigadores: [irrigador('a'), irrigador('b'), irrigador('c')],
      sensores: [sensor('s1', 'b', 40, 400), sensor('s2', 'c', 40), sensor('s3', 'c', 40, 400), sensor('s4', 'c', 40, 60)],
    }))).toEqual(['sem-sensores-a', 'sem-leitura-b', 'sensor-parado-s3']);
  });

  it('só o último comando de cada irrigador conta, e só se falhou há pouco', () => {
    expect(chaves(contexto({
      irrigadores: [irrigador('a'), irrigador('b'), irrigador('c')],
      sensores: [sensor('s1', 'a', 40), sensor('s2', 'b', 40), sensor('s3', 'c', 40)],
      comandos: [
        comando('a', 30, 'SemResposta'),
        comando('b', 60, 'Recusado'), comando('b', 20, 'Confirmado'), // já resolvido
        comando('c', 3600, 'Recusado'), // antigo demais
      ],
    }))).toEqual(['comando-a-30']);
  });

  it('só umidade, só pH ou os dois: nenhuma combinação é um problema', () => {
    expect(chaves(contexto({
      irrigadores: [irrigador('a'), irrigador('b'), irrigador('c')],
      sensores: [sensor('s1', 'a', 40), sensorDePh('p1', 'b', 6), sensor('s2', 'c', 40), sensorDePh('p2', 'c', 6)],
    }))).toEqual([]);
  });

  it('pH baixo ou alto pede cuidado, e as pontas da faixa ainda são boas', () => {
    const pendencias = calcularPendencias(contexto({
      irrigadores: [irrigador('a'), irrigador('b'), irrigador('c'), irrigador('d')],
      sensores: [sensorDePh('p1', 'a', 5.1), sensorDePh('p2', 'b', 7.2), sensorDePh('p3', 'c', 5.5), sensorDePh('p4', 'd', 6.5)],
    }));
    expect(pendencias.map((p) => [p.chave, p.texto])).toEqual([['ph-a', 'a com pH baixo'], ['ph-b', 'b com pH alto']]);
    expect(pendencias[0].detalhe).toContain('pH 5,1, abaixo da faixa de 5,5 a 6,5');
  });

  it('o sensor de pH parado não esconde a umidade parada, nem o contrário', () => {
    expect(chaves(contexto({
      irrigadores: [irrigador('a'), irrigador('b')],
      sensores: [
        sensor('s1', 'a', 40), sensorDePh('p1', 'a', 6, 400), // só o pH parou
        sensor('s2', 'b', 40, 400), sensorDePh('p2', 'b', 6), // só a umidade parou
      ],
    }))).toEqual(['sensor-parado-p1', 'sem-leitura-b']);
  });

  it('sensores sem irrigador viram um aviso só', () => {
    const [p] = calcularPendencias(contexto({ sensores: [sensor('s1', null, 40), sensor('s2', null, 40)] }));
    expect(p.texto).toBe('2 sensores não medem para nenhum irrigador');
  });
});
