import { provideZonelessChangeDetection, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FazendaStore } from '../dados/fazenda.store';
import { Relogio } from '../dados/relogio';
import { BotoesDeRega, quantoFalta } from './botoes-de-rega';

const agora = Date.parse('2026-12-30T12:00:00Z');
const daqui = (segundos: number) => new Date(agora + segundos * 1000).toISOString();

describe('quantoFalta', () => {
  it('concorda com o número e nunca chega a zero', () => {
    expect([90, 60, 12, 1, 0].map((s) => quantoFalta(daqui(s), agora)))
      .toEqual(['Falta 1 min 30 s', 'Falta 1 min', 'Faltam 12 s', 'Falta 1 s', 'Falta 1 s']);
  });
});

describe('BotoesDeRega', () => {
  const duracoes = signal([10, 30, 60]);
  const regando = signal<{ id: string }[]>([]);
  const store = {
    duracoes, regando, irrigadores: signal([{ id: 'i1', desligaEm: daqui(12) }]), enviando: signal(new Set()), falhas: signal({}),
    setorDoIrrigador: signal(new Map([['i1', 7]])), regar: vi.fn(), parar: vi.fn(), comandarSetor: vi.fn(),
  };
  let f: ComponentFixture<BotoesDeRega>;
  const el = (seletor: string) => f.nativeElement.querySelector(seletor) as HTMLButtonElement;
  const escolhida = () => el('[aria-pressed="true"]').textContent;

  beforeEach(() => {
    vi.clearAllMocks();
    duracoes.set([10, 30, 60]);
    regando.set([]);
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), { provide: FazendaStore, useValue: store }, { provide: Relogio, useValue: { agora: signal(agora) } }],
    });
    f = TestBed.createComponent(BotoesDeRega);
  });

  it('tocar numa duração só escolhe; quem manda é "Regar"', async () => {
    f.componentRef.setInput('irrigadorId', 'i1');
    await f.whenStable();
    expect(escolhida()).toBe('30 s');

    f.nativeElement.querySelectorAll('.opcoes button')[2].click();
    await f.whenStable();
    expect(escolhida()).toBe('1 min');
    expect(store.regar).not.toHaveBeenCalled();

    el('.regar').click();
    expect(store.regar).toHaveBeenCalledWith('i1', 60);
  });

  it('sem a duração de costume, escolhe a maior que o irrigador aceita', async () => {
    duracoes.set([10]);
    f.componentRef.setInput('irrigadorId', 'i1');
    await f.whenStable();
    expect(escolhida()).toBe('10 s');
  });

  it('enquanto rega, diz quanto falta e para', async () => {
    regando.set([{ id: 'i1' }]);
    f.componentRef.setInput('irrigadorId', 'i1');
    await f.whenStable();
    expect(el('.barra').classList).toContain('regando');
    expect(el('.falta').textContent).toContain('Faltam 12 s');
    el('.parar').click();
    expect(store.parar).toHaveBeenCalledWith('i1');
  });

  it('num setor com alguém regando, dá para parar e para regar de novo', async () => {
    regando.set([{ id: 'i1' }]);
    f.componentRef.setInput('setorId', 7);
    await f.whenStable();
    expect(el('.barra').classList).not.toContain('regando');
    el('.regar').click();
    expect(store.comandarSetor).toHaveBeenCalledWith(7, 'Ligar', 30);
    el('.parar').click();
    expect(store.comandarSetor).toHaveBeenCalledWith(7, 'Desligar');
  });
});
