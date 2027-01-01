import { provideHttpClient } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FazendaStore } from '../dados/fazenda.store';
import { Irrigador, Sensor, Solo } from '../dados/modelos';
import { Relogio } from '../dados/relogio';
import { Fazenda3d, GrupoDaFazenda } from './fazenda-3d';

const AGORA = Date.parse('2026-12-19T12:00:00Z');
const solo = (id: number, nome: string, setorId: number | null, mais: Partial<Solo> = {}) =>
  ({ id, nome, setorId, cultura: null, limitesDeUmidade: null, faixaDePh: null, limiteDiarioMinutos: null, consideraChuva: true, ...mais }) as Solo;
const sensor = (id: string, soloId: number, mais: Partial<Sensor>) =>
  ({ tipo: 'Sensor', mede: 'Umidade', id, nome: id, soloId, online: true, criadoEm: '2026-12-01T12:00:00Z', ultimaLeituraEm: new Date(AGORA - 5000).toISOString(), ultimaUmidade: null, ultimoPh: null, ...mais }) as Sensor;
const irrigador = (id: string, soloId: number) =>
  ({ tipo: 'Irrigador', id, nome: id, soloId, online: true, ligado: false, desligaEm: null, regaAutomatica: true, criadoEm: '2026-12-01T12:00:00Z', vazaoLitrosPorMinuto: 20 }) as Irrigador;

const SOLOS = [solo(1, 'Tomate', 1, { cultura: 'Tomate' }), solo(2, 'Alface', 1), solo(3, 'Limão', null)];

describe('Fazenda3d', () => {
  let store: FazendaStore;

  beforeEach(() => {
    localStorage.clear();
    // O jsdom não desenha: sem contexto, a cena fica parada e o resto funciona
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), { provide: Relogio, useValue: { agora: signal(AGORA) } }],
    });
    store = TestBed.inject(FazendaStore);
    store.solos.set(SOLOS);
    store.irrigadores.set([irrigador('g1', 1)]);
    store.sensores.set([
      sensor('u1', 1, { ultimaUmidade: 41.6 }), sensor('p1', 1, { mede: 'Ph', ultimoPh: 6.24 }),
      sensor('u2', 2, { ultimaUmidade: 12 }),
    ]);
  });
  afterEach(() => vi.restoreAllMocks());

  async function montar(entradas: Record<string, unknown> = {}) {
    const f = TestBed.createComponent(Fazenda3d);
    const grupos: GrupoDaFazenda[] = [{ id: 1, nome: 'Estufas', solos: SOLOS.slice(0, 2) }, { id: null, nome: 'Sem setor', solos: SOLOS.slice(2) }];
    for (const [nome, valor] of Object.entries({ grupos, acesos: new Set([1, 2, 3]), foco: 'todos', ...entradas })) f.componentRef.setInput(nome, valor);
    await f.whenStable();
    const el = f.nativeElement as HTMLElement;
    const etiqueta = (nome: string) => el.querySelector<HTMLButtonElement>(`.rotulo[aria-label^="${nome}"]`)!;
    const numero = (nome: string) => etiqueta(nome).querySelector('.numero')!.textContent!.trim();
    const botao = (texto: string) => [...el.querySelectorAll<HTMLButtonElement>('.embaixo button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent!).trim() === texto);
    const tocar = async (b: HTMLElement) => { b.click(); await f.whenStable(); };
    return { f, el, etiqueta, numero, botao, tocar };
  }

  it('dá a cada solo uma etiqueta com a umidade, e um travessão a quem não tem leitura', async () => {
    const { numero, etiqueta } = await montar();
    expect(['Tomate', 'Alface', 'Limão'].map(numero)).toEqual(['42%', '12%', '—']);
    expect(etiqueta('Tomate').getAttribute('aria-label')).toBe('Tomate. Umidade 41,6%, Adequada. pH do solo 6,2, Adequado');
  });

  it('marca quem precisa de alguém com um ícone e diz por quê', async () => {
    const { etiqueta } = await montar();
    expect(etiqueta('Tomate').querySelector('app-icone-de-estado')).toBeNull();
    expect(etiqueta('Alface').querySelector('app-icone-de-estado')).not.toBeNull();
    expect(etiqueta('Alface').getAttribute('aria-label')).toContain(store.pendencias().find((p) => p.soloId === 2)!.curto);
  });

  it('troca a umidade pelo pH', async () => {
    const { numero, botao, tocar } = await montar();
    await tocar(botao('pH')!);
    expect(['Tomate', 'Alface'].map(numero)).toEqual(['6,2', '—']);
  });

  it('abre um solo com as medidas, o caminho para a página dele e a rega, e devolve o foco ao fechar', async () => {
    const { el, f, etiqueta, botao, tocar } = await montar();
    document.body.append(el);
    await tocar(etiqueta('Tomate'));
    const ficha = el.querySelector('app-ficha-do-solo')!;
    expect(ficha.querySelector('h2 a')!.getAttribute('href')).toBe('/solos/1');
    expect([...ficha.querySelectorAll('.valor')].map((v) => v.textContent)).toEqual(['41,6%', '6,2']);
    expect(ficha.querySelector('app-botoes-de-rega')).not.toBeNull();
    expect(botao('Girar')).toBeUndefined();

    await tocar(botao('Fechar')!);
    await f.whenStable();
    expect(el.querySelector('app-ficha-do-solo')).toBeNull();
    expect(document.activeElement).toBe(etiqueta('Tomate'));
    el.remove();
  });

  it('leva ao Cadastro quem não tem irrigador', async () => {
    const { el, etiqueta, tocar } = await montar();
    await tocar(etiqueta('Alface'));
    expect(el.querySelector('app-botoes-de-rega')).toBeNull();
    expect(el.querySelector('.sem-irrigador a')!.getAttribute('href')).toBe('/cadastro?solo=2');
  });

  it('tira da mão quem está fora do setor ou do filtro', async () => {
    const { etiqueta, el, f } = await montar({ acesos: new Set([3]) });
    expect([etiqueta('Tomate'), etiqueta('Limão')].map((e) => e.hasAttribute('inert'))).toEqual([true, false]);
    f.componentRef.setInput('acesos', new Set());
    await f.whenStable();
    expect(el.querySelector('.dica')!.textContent).toContain('Nenhum solo');
  });

  it('fecha o solo aberto quando a pessoa vai para outro setor', async () => {
    const { el, f, etiqueta, tocar } = await montar();
    await tocar(etiqueta('Tomate'));
    f.componentRef.setInput('foco', 'soltos');
    await f.whenStable();
    expect(el.querySelector('app-ficha-do-solo')).toBeNull();
  });

  it('simplifica a cena num botão ao lado dos outros, e lembra da escolha', async () => {
    const um = await montar();
    const fileira = um.botao('Girar')!.parentElement!;
    expect(fileira.contains(um.botao('Simplificar')!)).toBe(true);
    await um.tocar(um.botao('Simplificar')!);
    expect(um.botao('Simplificar')).toBeUndefined();
    expect(um.botao('Ver detalhes')).toBeDefined();

    const outra = await montar();
    expect(outra.botao('Ver detalhes')).toBeDefined();
  });
});
