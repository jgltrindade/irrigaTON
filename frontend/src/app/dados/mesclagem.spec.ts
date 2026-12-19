import { describe, expect, it } from 'vitest';
import { mesclarComando, mesclarLeitura, trechosComBombaLigada } from './mesclagem';
import { Comando, Leitura } from './modelos';

const agora = Date.parse('2026-12-18T12:00:00Z');

function leitura(id: number, segundosAtras: number, extra: Partial<Leitura> = {}): Leitura {
  const medida = new Date(agora - segundosAtras * 1000).toISOString();
  return {
    id, dispositivoId: 'vaso-01', medidaEm: medida, recebidaEm: medida,
    umidadeSolo: 40, temperatura: 25, bombaLigada: false, motivoInvalida: null, ...extra,
  };
}

function comando(id: string, criadoEm: string, estado: Comando['estado']): Comando {
  return {
    id, dispositivoId: 'vaso-01', acao: 'Ligar', duracaoSegundos: 10, origem: 'Regra', criadoEm,
    estado, tentativas: 1, ultimoEnvioEm: null, respondidoEm: null, erro: null,
  };
}

describe('mesclarLeitura', () => {
  it('coloca uma leitura atrasada no lugar da medição', () => {
    const lista = [leitura(1, 30), leitura(3, 10)];
    const resultado = mesclarLeitura(lista, leitura(2, 20), agora);
    expect(resultado.map((l) => l.id)).toEqual([1, 2, 3]);
  });

  it('ignora repetidas, inválidas e as que estão fora da janela', () => {
    const lista = [leitura(1, 30)];
    expect(mesclarLeitura(lista, leitura(1, 30), agora)).toBe(lista);
    expect(mesclarLeitura(lista, leitura(2, 5, { motivoInvalida: 'umidade fora de 0 a 100%' }), agora)).toBe(lista);
    expect(mesclarLeitura(lista, leitura(3, 31 * 60), agora)).toBe(lista);
  });

  it('descarta as leituras que saíram da janela de 30 minutos', () => {
    const lista = [leitura(1, 31 * 60), leitura(2, 60)];
    expect(mesclarLeitura(lista, leitura(3, 1), agora).map((l) => l.id)).toEqual([2, 3]);
  });
});

describe('mesclarComando', () => {
  it('atualiza o estado sem duplicar o comando', () => {
    const lista = [comando('a', '2026-12-18T11:59:00Z', 'Enviado')];
    const resultado = mesclarComando(lista, comando('a', '2026-12-18T11:59:00Z', 'Confirmado'), 30);
    expect(resultado).toHaveLength(1);
    expect(resultado[0].estado).toBe('Confirmado');
  });

  it('mantém os mais novos primeiro', () => {
    const lista = [comando('b', '2026-12-18T11:59:00Z', 'Confirmado')];
    const resultado = mesclarComando(lista, comando('a', '2026-12-18T11:58:00Z', 'Confirmado'), 30);
    expect(resultado.map((c) => c.id)).toEqual(['b', 'a']);
  });
});

describe('trechosComBombaLigada', () => {
  it('junta leituras seguidas com a bomba ligada num trecho só', () => {
    const lista = [
      leitura(1, 40), leitura(2, 35, { bombaLigada: true }), leitura(3, 30, { bombaLigada: true }),
      leitura(4, 25), leitura(5, 20, { bombaLigada: true }),
    ];
    const trechos = trechosComBombaLigada(lista);
    expect(trechos).toEqual([
      { inicio: agora - 40_000, fim: agora - 25_000 },
      { inicio: agora - 25_000, fim: agora - 20_000 },
    ]);
  });
});
