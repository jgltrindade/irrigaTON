import { provideHttpClient } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FazendaStore } from '../dados/fazenda.store';
import { Setor, Solo } from '../dados/modelos';
import { Relogio } from '../dados/relogio';
import { PaginaFazenda } from './pagina-fazenda';

const solo = (id: number, nome: string, setorId: number | null) =>
  ({ id, nome, setorId, cultura: null, limitesDeUmidade: null, faixaDePh: null, limiteDiarioMinutos: null, consideraChuva: true }) as Solo;

describe('PaginaFazenda', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    vi.stubGlobal('scrollTo', vi.fn());
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), { provide: Relogio, useValue: { agora: signal(Date.parse('2026-12-19T12:00:00Z')) } }],
    });
    const store = TestBed.inject(FazendaStore);
    store.setores.set([{ id: 1, nome: 'Horta' }, { id: 2, nome: 'Estufa' }] as Setor[]);
    store.solos.set([solo(1, 'Alface', 1), solo(2, 'Tomate', 2), solo(3, 'Limão', null)]);
    store.carregado.set(true);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function montar() {
    const f = TestBed.createComponent(PaginaFazenda);
    await f.whenStable();
    const el = f.nativeElement as HTMLElement;
    const toca = async (sel: string, texto: string) => {
      [...el.querySelectorAll<HTMLElement>(sel)].find((b) => b.textContent!.trim() === texto)!.click();
      await vi.waitFor(async () => { await f.whenStable(); });
    };
    const emCena = async () => {
      await vi.waitFor(() => expect(el.querySelector('app-fazenda-3d .rotulo')).not.toBeNull());
      return [...el.querySelectorAll('app-fazenda-3d .rotulo:not([inert])')].map((r) => r.querySelector('.nome')!.textContent);
    };
    return { el, toca, emCena, cards: () => [...el.querySelectorAll('app-cartao-de-solo .cabeca .nome')].map((n) => n.textContent) };
  }

  it('abre nos cards, sem carregar a cena 3D', async () => {
    const { el, cards } = await montar();
    expect(cards()).toEqual(['Alface', 'Tomate', 'Limão']);
    expect(el.querySelector('app-fazenda-3d')).toBeNull();
  });

  it('troca os cards pela fazenda em 3D e volta, com o resumo sempre à vista', async () => {
    const { el, toca, cards, emCena } = await montar();
    await toca('app-troca-de-vista-da-fazenda button', '3D');
    expect(await emCena()).toEqual(['Alface', 'Tomate', 'Limão']);
    expect(cards()).toEqual([]);
    expect(el.querySelector('.resumo app-avisos-da-fazenda')).not.toBeNull();

    await toca('app-troca-de-vista-da-fazenda button', 'Cards');
    expect(cards()).toEqual(['Alface', 'Tomate', 'Limão']);
    expect(el.querySelector('app-fazenda-3d')).toBeNull();
  });

  it('usa as mesmas abas de setor nas duas vistas', async () => {
    const { el, toca, cards, emCena } = await montar();
    await toca('.abas button', 'Estufa');
    expect(cards()).toEqual(['Tomate']);
    await toca('app-troca-de-vista-da-fazenda button', '3D');
    expect(await emCena()).toEqual(['Tomate']);
    await toca('.abas button', 'Sem setor');
    expect(await emCena()).toEqual(['Limão']);
    // Os outros continuam na cena, apagados
    expect(el.querySelectorAll('app-fazenda-3d .rotulo').length).toBe(3);
  });
});
