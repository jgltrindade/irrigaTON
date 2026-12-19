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
    id, tipo: 'Sensor', nome: id, setorId: 1, online: true, criadoEm: iso(9999), removidoEm: null,
    irrigadorId, ultimaLeituraEm: iso(segundosAtras), ultimaUmidade: umidade, ultimaTemperatura: 25,
  };
}

function comando(irrigadorId: string, segundosAtras: number, estado: Comando['estado']): Comando {
  return {
    id: `${irrigadorId}-${segundosAtras}`, irrigadorId, acao: 'Ligar', duracaoSegundos: 30, origem: 'Manual',
    criadoEm: iso(segundosAtras), estado, tentativas: 3, ultimoEnvioEm: null, respondidoEm: null, erro: null,
  };
}

function contexto(extra: Partial<Contexto>): Contexto {
  return { irrigadores: [], sensores: [], comandos: [], agora, validadeMs: 120_000, minima: 30, critica: 15, ...extra };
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

  it('sensores sem irrigador viram um aviso só', () => {
    const [p] = calcularPendencias(contexto({ sensores: [sensor('s1', null, 40), sensor('s2', null, 40)] }));
    expect(p.texto).toBe('2 sensores não medem para nenhum irrigador');
  });
});
