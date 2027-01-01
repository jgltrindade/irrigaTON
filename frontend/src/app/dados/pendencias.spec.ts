import { describe, expect, it } from 'vitest';
import { Contexto, calcularPendencias } from './pendencias';
import { LIMITES_PADRAO } from './limites';
import { Comando, EstadoDaCorrecao, Irrigador, Sensor, Solo } from './modelos';

const agora = Date.parse('2026-12-18T12:00:00Z');
const iso = (segundosAtras: number) => new Date(agora - segundosAtras * 1000).toISOString();

/** O solo "a" é o 1, o "b" é o 2... */
const numero = (letra: string) => letra.charCodeAt(0) - 96;

function solos(...letras: string[]): Solo[] {
  return letras.map((l) => ({ id: numero(l), nome: `Solo ${l}`, setorId: 1, limitesDeUmidade: null, faixaDePh: null, cultura: null, limiteDiarioMinutos: null, consideraChuva: true, criadoEm: iso(9999) }));
}

/** O irrigador "a" fica no solo "a". */
function irrigador(id: string, extra: Partial<Irrigador> = {}): Irrigador {
  return {
    id, tipo: 'Irrigador', nome: id, soloId: numero(id), online: true, criadoEm: iso(9999), removidoEm: null,
    ligado: false, desligaEm: null, estadoInformadoEm: iso(60), regaAutomatica: true, vazaoLitrosPorMinuto: null, ...extra,
  };
}

function sensor(id: string, solo: string | null, umidade: number, segundosAtras = 5): Sensor {
  return {
    id, tipo: 'Sensor', mede: 'Umidade', nome: id, soloId: solo === null ? null : numero(solo), online: true, criadoEm: iso(9999), removidoEm: null,
    ultimaLeituraEm: iso(segundosAtras), ultimaUmidade: umidade, ultimoPh: null, ultimaTemperatura: 25,
  };
}

function sensorDePh(id: string, solo: string | null, ph: number, segundosAtras = 5): Sensor {
  return { ...sensor(id, solo, 0, segundosAtras), mede: 'Ph', ultimaUmidade: null, ultimoPh: ph };
}

function comando(irrigadorId: string, segundosAtras: number, estado: Comando['estado']): Comando {
  return {
    id: `${irrigadorId}-${segundosAtras}`, irrigadorId, acao: 'Ligar', duracaoSegundos: 30, origem: 'Manual',
    criadoEm: iso(segundosAtras), estado, tentativas: 3, ultimoEnvioEm: null, respondidoEm: null, erro: null,
  };
}

function contexto(extra: Partial<Contexto>): Contexto {
  // Sem dizer quais solos existem, são os dos irrigadores
  return { solos: solos(...(extra.irrigadores ?? []).map((i) => i.id)), irrigadores: [], sensores: [], comandos: [], agora, validadeMs: 120_000, limitesPadrao: LIMITES_PADRAO, limiteDiarioPadrao: 120, regadoHoje: () => 0, ...extra };
}

const chaves = (c: Contexto) => calcularPendencias(c).map((p) => p.chave);

describe('calcularPendencias', () => {
  it('solo seco que chegou ao limite do dia pede alguém: a regra parou', () => {
    const seco = { irrigadores: [irrigador('a')], sensores: [sensor('s1', 'a', 4)] };
    expect(chaves(contexto({ ...seco, regadoHoje: () => 7199 }))).toEqual(['limite-1']);
    expect(calcularPendencias(contexto({ ...seco, regadoHoje: () => 7200 }))[0].detalhe).toMatch(/^Já regou 2 h hoje e o sensor ainda marca 4%\./);

    // Ainda dentro do limite, sem limite, ou com o solo úmido, não há o que fazer
    expect(chaves(contexto({ ...seco, regadoHoje: () => 7000 }))).toEqual([]);
    expect(chaves(contexto({ ...seco, regadoHoje: () => 90_000, limiteDiarioPadrao: null }))).toEqual([]);
    expect(chaves(contexto({ ...seco, sensores: [sensor('s1', 'a', 45)], regadoHoje: () => 9000 }))).toEqual([]);
  });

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
      ['seco-2', 'critico', 'regar'],
      ['seco-1', 'atencao', 'regar'],
    ]);
  });

  it('cada aviso tem um motivo curto, sem o nome do solo, na ordem de gravidade', () => {
    const pendencias = calcularPendencias(contexto({
      irrigadores: [irrigador('a', { regaAutomatica: false }), irrigador('b', { online: false }), irrigador('c')],
      sensores: [sensor('s1', 'a', 25), sensorDePh('p1', 'a', 7.2)],
      comandos: [comando('a', 30, 'SemResposta')],
    }));
    expect(pendencias.map((p) => [p.soloId, p.curto])).toEqual([
      [2, 'Irrigador offline'], [1, 'pH alto'], [1, 'Solo seco'], [3, 'Sem sensores'], [1, 'Sem resposta'],
    ]);
  });

  it('irrigador offline só aparece como offline', () => {
    expect(chaves(contexto({ irrigadores: [irrigador('a', { online: false })] }))).toEqual(['offline-a']);
  });

  it('sem sensores, sem leitura e sensor parado há muito tempo', () => {
    expect(chaves(contexto({
      irrigadores: [irrigador('a'), irrigador('b'), irrigador('c')],
      sensores: [sensor('s1', 'b', 40, 400), sensor('s2', 'c', 40), sensor('s3', 'c', 40, 400), sensor('s4', 'c', 40, 60)],
    }))).toEqual(['sem-sensores-1', 'sem-leitura-2', 'sensor-parado-s3']);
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

  it('o aviso de pH conta o que a correção está fazendo, e só sem ela diz que regar não corrige', () => {
    const detalhe = (situacao?: EstadoDaCorrecao['situacao']) => {
      const correcao = situacao ? { situacao, sentido: null, ate: null, hoje: 1 } : null;
      const [p] = calcularPendencias(contexto({ irrigadores: [irrigador('a', { correcao })], sensores: [sensorDePh('p1', 'a', 7.6)] }));
      return p.detalhe.replace(/^.*6,5\. /, '');
    };
    expect(detalhe()).toBe('Regar não corrige: é preciso tratar o solo.');
    expect(detalhe('Pronta')).toBe('A próxima rega já vai com a correção.');
    expect(detalhe('Corrigindo')).toBe('A rega de agora leva a correção.');
    expect(detalhe('Esperando')).toBe('A última correção ainda está fazendo efeito.');
    expect(detalhe('SemConfirmacao')).toBe('O irrigador não confirmou a última correção: veja o corretor no cano.');
    expect(detalhe('LimiteDoDia')).toBe('As correções de hoje acabaram: veja o corretor e o sensor.');
    expect(detalhe('SemCorretor')).toBe('O corretor deste solo não vai nesse sentido: é preciso tratar o solo.');
  });

  it('pH baixo ou alto pede cuidado, e as pontas da faixa ainda são boas', () => {
    const pendencias = calcularPendencias(contexto({
      irrigadores: [irrigador('a'), irrigador('b'), irrigador('c'), irrigador('d')],
      sensores: [sensorDePh('p1', 'a', 5.1), sensorDePh('p2', 'b', 7.2), sensorDePh('p3', 'c', 5.5), sensorDePh('p4', 'd', 6.5)],
    }));
    expect(pendencias.map((p) => [p.chave, p.texto])).toEqual([['ph-1', 'Solo a com pH baixo'], ['ph-2', 'Solo b com pH alto']]);
    expect(pendencias[0].detalhe).toContain('pH 5,1, abaixo da faixa de 5,5 a 6,5');
  });

  it('cada solo é julgado pelos limites dele', () => {
    const [a, b, c] = solos('a', 'b', 'c');
    const pendencias = calcularPendencias(contexto({
      solos: [
        { ...a, limitesDeUmidade: { minima: 50, critica: 40, maxima: null }, faixaDePh: { minimo: 4.5, maximo: 5.2 } },
        { ...b, limitesDeUmidade: { minima: 35, critica: 20, maxima: 60 } },
        c,
      ],
      // 45% e pH 5 estão bons só para o solo a em pH; 65% passa da máxima do b, e o c não tem máxima
      sensores: [
        sensor('s1', 'a', 45), sensorDePh('p1', 'a', 5), sensor('s2', 'b', 65), sensorDePh('p2', 'b', 5), sensor('s3', 'c', 65),
      ],
    }));
    expect(pendencias.map((p) => p.chave)).toEqual(['seco-1', 'ph-2', 'umido-2']);
    expect(pendencias[2].texto).toBe('Solo b com umidade alta');
    expect(pendencias[2].detalhe).toContain('65%, acima da máxima de 60%');
  });

  it('o sensor de pH parado não esconde a umidade parada, nem o contrário', () => {
    expect(chaves(contexto({
      irrigadores: [irrigador('a'), irrigador('b')],
      sensores: [
        sensor('s1', 'a', 40), sensorDePh('p1', 'a', 6, 400), // só o pH parou
        sensor('s2', 'b', 40, 400), sensorDePh('p2', 'b', 6), // só a umidade parou
      ],
    }))).toEqual(['sensor-parado-p1', 'sem-leitura-2']);
  });

  it('um solo sem irrigador só mede, e isso não é um problema', () => {
    expect(chaves(contexto({ solos: solos('a'), sensores: [sensor('s1', 'a', 40), sensorDePh('p1', 'a', 6)] }))).toEqual([]);
  });

  it('seco e sem irrigador pede alguém, mas não oferece o botão de regar', () => {
    const [p] = calcularPendencias(contexto({ solos: solos('a'), sensores: [sensor('s1', 'a', 20)] }));
    expect([p.chave, p.acao.tipo]).toEqual(['seco-1', 'abrir']);
    expect(p.detalhe).toContain('não tem irrigador');
  });

  it('sem irrigador, os avisos dos sensores não falam da regra', () => {
    const [p] = calcularPendencias(contexto({ solos: solos('a'), sensores: [sensor('s1', 'a', 40, 400)] }));
    expect(p.chave).toBe('sem-leitura-1');
    expect(p.detalhe).not.toContain('regra');
  });

  it('um solo recém-criado, sem nada, pede os aparelhos', () => {
    const [p] = calcularPendencias(contexto({ solos: solos('a') }));
    expect([p.texto, p.acao.tipo]).toEqual(['Solo a não tem nenhum aparelho', 'cadastro']);
  });

  it('aparelhos sem solo viram um aviso só', () => {
    const livre = { ...irrigador('z'), soloId: null };
    const [p, ...resto] = calcularPendencias(contexto({ solos: [], irrigadores: [livre], sensores: [sensor('s1', null, 40), sensor('s2', null, 40)] }));
    expect(p.texto).toBe('3 aparelhos não estão em nenhum solo');
    expect(resto).toEqual([]);
  });
});
