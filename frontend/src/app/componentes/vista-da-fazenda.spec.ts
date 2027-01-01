import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { CHAVE_DA_VISTA_DA_FAZENDA, TrocaDeVistaDaFazenda, VistaDaFazenda } from './vista-da-fazenda';

describe('a vista da fazenda', () => {
  beforeEach(() => localStorage.removeItem(CHAVE_DA_VISTA_DA_FAZENDA));

  it('começa nos cards', () => {
    expect(TestBed.inject(VistaDaFazenda).vista()).toBe('cards');
  });

  it('troca com um toque e lembra da escolha neste navegador', async () => {
    const f = TestBed.createComponent(TrocaDeVistaDaFazenda);
    await f.whenStable();
    const botoes = [...(f.nativeElement as HTMLElement).querySelectorAll('button')];
    const marcado = () => botoes.map((b) => b.getAttribute('aria-pressed'));
    expect(botoes.map((b) => b.textContent!.trim())).toEqual(['Cards', '3D']);
    expect(marcado()).toEqual(['true', 'false']);

    botoes[1].click();
    await f.whenStable();
    expect(marcado()).toEqual(['false', 'true']);
    expect(TestBed.inject(VistaDaFazenda).vista()).toBe('3d');

    TestBed.resetTestingModule();
    expect(TestBed.inject(VistaDaFazenda).vista()).toBe('3d');
  });
});
