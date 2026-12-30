import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FazendaStore } from '../dados/fazenda.store';
import { Pendencia } from '../dados/pendencias';
import { AvisosDaFazenda } from './avisos-da-fazenda';

const comando = { id: 'c1', irrigadorId: 'irrigador-02' };
const AVISOS = [
  { chave: 'a', tom: 'critico', curto: 'Irrigador offline', texto: 'Feijão está com o irrigador offline', detalhe: 'Sem contato.', soloId: 10, acao: { tipo: 'abrir' } },
  { chave: 'b', tom: 'atencao', texto: 'Alface não confirmou o pedido', detalhe: 'Sem resposta.', soloId: 5, acao: { tipo: 'repetir', comando } },
  { chave: 'c', tom: 'atencao', texto: 'Abóbora não tem nenhum aparelho', detalhe: 'Associe um.', soloId: 8, acao: { tipo: 'cadastro' } },
] as unknown as Pendencia[];

describe('AvisosDaFazenda', () => {
  const pendencias = signal<Pendencia[]>([]);
  const repetir = vi.fn();
  const pararTodos = vi.fn();
  const falhas = signal<Record<string, string>>({});
  const regando = signal<unknown[]>([]);

  async function montar(avisos: Pendencia[]) {
    pendencias.set(avisos);
    const f = TestBed.createComponent(AvisosDaFazenda);
    await f.whenStable();
    const el = f.nativeElement as HTMLElement;
    const painel = el.querySelector('dialog')!;
    // O jsdom não abre um dialog como modal
    painel.showModal = () => painel.setAttribute('open', '');
    painel.close = () => painel.removeAttribute('open');
    return { f, el, painel };
  }

  beforeEach(() => {
    repetir.mockReset();
    pararTodos.mockReset();
    falhas.set({});
    regando.set([]);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: FazendaStore, useValue: { pendencias, repetir, pararTodos, falhas, regando, enviando: signal(new Set()), nomeDoIrrigador: signal(new Map()), nomeDoSolo: signal(new Map([[10, 'Feijão']])) } },
      ],
    });
  });

  it('resume os avisos numa linha, com o total e o mais grave', async () => {
    const { el } = await montar(AVISOS);
    const linha = el.querySelector('button.linha')!;
    expect(linha.textContent).toContain('3');
    expect(linha.textContent).toContain('Feijão: irrigador offline');
    expect(el.querySelectorAll('li').length).toBe(0);
  });

  it('abre a lista, com o caminho ou o botão que resolve cada aviso, e fecha', async () => {
    const { f, el, painel } = await montar(AVISOS);
    el.querySelector<HTMLButtonElement>('button.linha')!.click();
    await f.whenStable();
    expect(painel.open).toBe(true);
    expect(el.querySelectorAll('li').length).toBe(3);
    expect([...el.querySelectorAll('a.aviso')].map((a) => a.getAttribute('href'))).toEqual(['/solos/10', '/cadastro?solo=8']);

    el.querySelector<HTMLButtonElement>('.repetir')!.click();
    expect(repetir).toHaveBeenCalledWith(comando);

    el.querySelector<HTMLButtonElement>('.fechar')!.click();
    expect(painel.open).toBe(false);
  });

  it('leva à página só os solos com aviso ou só os offline', async () => {
    const { f, el, painel } = await montar(AVISOS);
    f.componentRef.setInput('solos', 3);
    f.componentRef.setInput('offline', 1);
    const pedidos: string[] = [];
    f.componentInstance.filtrar.subscribe((p) => pedidos.push(p));
    for (const i of [0, 1]) {
      el.querySelector<HTMLButtonElement>('button.linha')!.click();
      await f.whenStable();
      el.querySelectorAll<HTMLButtonElement>('.filtros button')[i].click();
      expect(painel.open).toBe(false);
    }
    expect(pedidos).toEqual(['pendentes', 'offline']);
  });

  it('põe na frente o "Parar todos" que falhou, enquanto alguém ainda rega', async () => {
    falhas.set({ todos: 'A API não respondeu.' });
    const { f, el } = await montar(AVISOS);
    expect(el.querySelector('button.linha')!.textContent).toContain('Feijão');

    regando.set([{}]);
    await f.whenStable();
    expect(el.querySelector('button.linha')!.textContent).toContain('4');
    expect(el.querySelector('button.linha')!.textContent).toContain('Não deu para parar os irrigadores');
    el.querySelector<HTMLButtonElement>('button.linha')!.click();
    await f.whenStable();
    el.querySelector<HTMLButtonElement>('li .repetir')!.click();
    expect(pararTodos).toHaveBeenCalled();
  });

  it('sem avisos, diz que está tudo certo e não tem o que abrir', async () => {
    const { el } = await montar([]);
    expect(el.textContent).toContain('Nada precisa de você agora');
    expect(el.querySelector('button.linha')).toBeNull();
  });
});
