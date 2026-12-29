import { TestBed } from '@angular/core/testing';
import { CHAVE_DO_TEMA, TemaService } from './tema';

describe('TemaService', () => {
  const raiz = document.documentElement;

  beforeEach(() => {
    localStorage.removeItem(CHAVE_DO_TEMA);
    delete raiz.dataset['tema'];
  });

  it('troca o tema, guarda a escolha e religa as transições', () => {
    const servico = TestBed.inject(TemaService);
    TestBed.tick();
    const antes = raiz.dataset['tema'];
    servico.alternar();
    TestBed.tick();
    expect(raiz.dataset['tema']).toBe(servico.tema());
    expect(raiz.dataset['tema']).not.toBe(antes);
    expect(localStorage.getItem(CHAVE_DO_TEMA)).toBe(servico.tema());
    expect('trocandoTema' in raiz.dataset).toBe(false);
  });
});
