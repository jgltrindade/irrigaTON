import { describe, expect, it } from 'vitest';
import { agruparPorSetor, buscarAparelhos, buscarSolos, passaNoFiltro, precisaDeAlguem } from './cadastro';
import { Irrigador, Sensor, Setor, Solo } from './modelos';

const AGORA = Date.parse('2026-12-20T12:00:00Z');
const setor = (id: number, nome: string) => ({ id, nome }) as Setor;
const solo = (id: number, nome: string, setorId: number | null, cultura: string | null = null) => ({ id, nome, setorId, cultura }) as Solo;
const sensor = (id: string, mais: Partial<Sensor> = {}) =>
  ({ tipo: 'Sensor', mede: 'Umidade', id, nome: '', soloId: 1, online: true, ultimaLeituraEm: '2026-12-20T11:59:30Z', ultimaUmidade: 30, ...mais }) as Sensor;
const irrigador = (id: string, mais: Partial<Irrigador> = {}) => ({ tipo: 'Irrigador', id, nome: '', soloId: 1, online: true, ...mais }) as Irrigador;

describe('lista do Cadastro', () => {
  it('põe os solos em ordem dentro do setor e deixa os sem setor no fim', () => {
    const grupos = agruparPorSetor([setor(1, 'Horta'), setor(2, 'Vazio')], [solo(1, 'Linha 10', 1), solo(2, 'Linha 2', 1), solo(3, 'Pomar', null)]);
    expect(grupos.map((g) => [g.nome, g.solos.map((s) => s.nome)])).toEqual([['Horta', ['Linha 2', 'Linha 10']], ['Vazio', []], ['Sem setor', ['Pomar']]]);
    expect(agruparPorSetor([setor(1, 'Horta')], []).length).toBe(1);
  });

  it('acha um solo pelo nome ou pela cultura, sem ligar para acento e maiúscula', () => {
    const solos = [solo(1, 'Feijão carioca', 1), solo(2, 'Encosta', 1, 'Café'), solo(3, 'Alface', 1)];
    expect(buscarSolos(solos, ' FEIJAO').map((s) => s.id)).toEqual([1]);
    expect(buscarSolos(solos, 'cafe').map((s) => s.id)).toEqual([2]);
    expect(buscarSolos(solos, 'xyz')).toEqual([]);
  });

  it('acha um aparelho pelo nome, pelo id, pelo tipo ou pelo solo', () => {
    const lista = [sensor('umidade-1', { nome: 'Sensor da porta' }), sensor('x', { mede: 'Ph', soloId: null }), irrigador('gotejo-1', { soloId: 2 })];
    const acha = (busca: string) => buscarAparelhos(lista, busca, new Map([[1, 'Morango'], [2, 'Tomate']])).map((a) => a.id);
    expect([acha('porta'), acha('GOTEJO'), acha('sensor de ph'), acha('tomate')]).toEqual([['umidade-1'], ['gotejo-1'], ['x'], ['gotejo-1']]);
  });

  it('filtra por situação e por tipo', () => {
    const fora = irrigador('g', { online: false });
    const solto = sensor('p', { mede: 'Ph', soloId: null });
    expect([passaNoFiltro(fora, 'offline'), passaNoFiltro(solto, 'offline')]).toEqual([true, false]);
    expect([passaNoFiltro(fora, 'sem-solo'), passaNoFiltro(solto, 'sem-solo')]).toEqual([false, true]);
    expect([passaNoFiltro(fora, 'Irrigador'), passaNoFiltro(solto, 'Ph'), passaNoFiltro(solto, 'Umidade')]).toEqual([true, true, false]);
    expect(passaNoFiltro(solto, 'todos')).toBe(true);
  });

  it('separa quem precisa de alguém: offline, sem solo ou sem leitura recente', () => {
    const precisa = (a: Sensor | Irrigador) => precisaDeAlguem(a, AGORA, 120_000);
    expect([sensor('ok'), irrigador('ok')].map(precisa)).toEqual([false, false]);
    expect([
      sensor('a', { online: false }), irrigador('b', { soloId: null }), sensor('c', { ultimaLeituraEm: null }),
      sensor('d', { ultimaLeituraEm: '2026-12-20T11:50:00Z' }),
    ].map(precisa)).toEqual([true, true, true, true]);
  });
});
