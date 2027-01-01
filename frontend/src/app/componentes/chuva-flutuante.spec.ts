import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FazendaStore } from '../dados/fazenda.store';
import { Agendamento, Previsao } from '../dados/modelos';
import { Relogio } from '../dados/relogio';
import { ChuvaFlutuante } from './chuva-flutuante';
import { PrevisaoDoTempo } from './previsao-do-tempo';
import { CHAVE_DA_VISTA } from './vista-do-tempo';

const HORA = 3_600_000;
/** 19/12/2026, 13:20 em São Paulo */
const AGORA = Date.parse('2026-12-19T16:20:00Z');
const emHoras = (h: number) => new Date(AGORA + h * HORA).toISOString();

const PREVISAO: Previsao = {
  consultadaEm: emHoras(-0.2), horas: 6, chuvaMm: 1.4, probabilidadeMaxima: 45,
  porHora: Array.from({ length: 36 }, (_, i) => ({
    em: new Date(Date.parse('2026-12-19T16:00:00Z') + i * HORA).toISOString(),
    chuvaMm: i === 5 ? 1.4 : 0, probabilidade: 45, nuvens: 10, dia: i < 6 || i >= 17,
  })),
};
const agendamento = (id: number, nome: string, em: string) =>
  ({ id, nome, ativo: true, proximaExecucaoEm: em, duracaoSegundos: 20, soloIds: [], setorIds: [] }) as unknown as Agendamento;

describe('ChuvaFlutuante', () => {
  const previsao = signal<Previsao | null>(null);
  let f: ComponentFixture<ChuvaFlutuante>;

  beforeEach(() => {
    localStorage.removeItem(CHAVE_DA_VISTA);
    TestBed.configureTestingModule({
      providers: [
        { provide: Relogio, useValue: { agora: signal(AGORA) } },
        {
          provide: FazendaStore,
          useValue: {
            previsao, regras: signal({ chuvaMinimaMm: 2, probabilidadeMinima: 60 }),
            agendamentos: signal([agendamento(1, 'Horta', emHoras(4)), agendamento(2, 'Estufas', emHoras(20))]),
            nomeDoSetor: signal(new Map()), nomeDoSolo: signal(new Map()), solos: signal([]), irrigadorPorSolo: signal(new Map()),
          },
        },
      ],
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function abrir(p: Previsao | null) {
    previsao.set(p);
    f = TestBed.createComponent(ChuvaFlutuante);
    await f.whenStable();
    const el = f.nativeElement as HTMLElement;
    el.querySelector('dialog')!.showModal = () => undefined;
    el.querySelector<HTMLButtonElement>('.abrir')!.click();
    await f.whenStable();
    return el;
  }

  it('mostra o relógio, o sol, a chuva, as regas e o efeito na regra', async () => {
    const el = await abrir(PREVISAO);
    expect(el.querySelector('app-relogio-do-tempo svg')!.getAttribute('aria-label'))
      .toBe('Próximas 12 horas: sol até as 18h, chuva até as 19h, noite até a 1h');
    const texto = el.querySelector('dialog')!.textContent!;
    for (const t of ['até as 18h', 'volta amanhã às 6h', '1,4 mm', 'das 18h às 19h, até 45%', '17:20', 'Horta', 'Depois: Estufas', 'rega normalmente']) {
      expect(texto).toContain(t);
    }
    expect(el.querySelector('.abrir')!.getAttribute('aria-label')).toContain('Sol até as 18h');
  });

  it('a roda começa no agora, em cima, com as horas das mudanças e as divisórias apontando o sentido do tempo', async () => {
    const el = await abrir(PREVISAO);
    const rotulos = [...el.querySelectorAll('app-relogio-do-tempo .hora')];
    // São 13h20: sol até as 18h, chuva até as 19h e noite. A do quarto de volta às 16h fica, sem mudança por perto
    expect(rotulos.map((r) => r.textContent)).toEqual(['agora', '18h', '19h', '16h', '22h']);
    expect(rotulos.map((r) => r.classList.contains('forte'))).toEqual([true, true, true, false, false]);
    const x = (texto: string) => Number(rotulos.find((r) => r.textContent === texto)!.getAttribute('x'));
    expect([x('agora'), x('19h')]).toEqual([175, 175]);
    expect(x('16h')).toBeGreaterThan(300);
    expect(x('22h')).toBeLessThan(50);

    // Quanto o meio de cada divisória anda à frente das beiradas dela, em graus, no começo e no fim de cada fatia
    const pontas = [...el.querySelectorAll('app-relogio-do-tempo .fatia > path:first-child')].map((p) => {
      const cantos = p.getAttribute('d')!.match(/[\d.]+ [\d.]+(?=[ALZ])/g)!.map((v) => v.split(' ').map(Number));
      const [comecoFora, fimFora, fimMeio, , , comecoMeio] = cantos.map(([x, y]) => (Math.atan2(x - 175, 158 - y) * 180) / Math.PI);
      return [comecoMeio - comecoFora, fimMeio - fimFora].map((g) => Math.round(((g + 540) % 360) - 180) || 0);
    });
    // Sol, chuva e noite: no agora, onde a roda começa e acaba, o corte é reto
    expect(pontas).toEqual([[0, 4], [4, 4], [4, 0]]);

    // Só o trecho de chuva tem gotas e água, recortadas na forma dele, e cada trecho entra depois do anterior
    const fatias = [...el.querySelectorAll<SVGGElement>('app-relogio-do-tempo .fatia')];
    expect(fatias.map((f) => f.querySelectorAll('.caindo, .onda').length)).toEqual([0, 3, 0]);
    const recorte = fatias[1].querySelector('clipPath')!;
    expect(recorte.querySelector('path')!.getAttribute('d')).toBe(fatias[1].querySelector('path')!.getAttribute('d'));
    expect(fatias[1].querySelector('[clip-path]')!.getAttribute('clip-path')).toBe(`url(#${recorte.id})`);
    expect(fatias.map((f) => f.style.getPropertyValue('--i'))).toEqual(['0', '1', '2']);
  });

  it('na página, mostra o mesmo tempo sem repetir as regas, que têm o cartão delas', async () => {
    previsao.set(PREVISAO);
    const p = TestBed.createComponent(PrevisaoDoTempo);
    await p.whenStable();
    const texto = (p.nativeElement as HTMLElement).textContent!;
    for (const t of ['até as 18h', '1,4 mm', 'rega normalmente', 'Previsão consultada']) expect(texto).toContain(t);
    expect(texto).not.toContain('Regas agendadas');
  });

  it('o mouse arrasta a fila de cápsulas, e só enquanto segura', async () => {
    localStorage.setItem(CHAVE_DA_VISTA, 'capsulas');
    const el = await abrir(PREVISAO);
    const fila = el.querySelector<HTMLElement>('app-capsulas-do-tempo ol')!;
    fila.setPointerCapture = () => undefined;
    const evento = (tipo: string, clientX: number, pointerType = 'mouse') =>
      fila.dispatchEvent(Object.assign(new MouseEvent(tipo, { clientX, bubbles: true }), { pointerType, pointerId: 1 }));

    evento('pointerdown', 200, 'touch');
    evento('pointermove', 100, 'touch');
    expect(fila.scrollLeft).toBe(0);

    evento('pointerdown', 200);
    evento('pointermove', 140);
    expect(fila.scrollLeft).toBe(60);
    evento('lostpointercapture', 140);
    evento('pointermove', 100);
    expect(fila.scrollLeft).toBe(60);
  });

  it('troca o relógio pelas cápsulas, uma por hora, e guarda a escolha', async () => {
    // Com movimento reduzido, a troca é na hora, sem a fita
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    const el = await abrir(PREVISAO);
    const botao = (nome: string) => el.querySelector<HTMLButtonElement>(`app-troca-de-vista button[aria-label="${nome}"]`)!;
    botao('Hora a hora').click();
    await f.whenStable();

    expect(el.querySelector('app-relogio-do-tempo')).toBeNull();
    expect(botao('Hora a hora').getAttribute('aria-pressed')).toBe('true');
    const rotulos = [...el.querySelectorAll('.capsula')].map((c) => c.getAttribute('aria-label'));
    expect(rotulos.length).toBe(12);
    expect(rotulos.slice(3, 7)).toEqual(['16h: sol', '17h: sol, com rega agendada', '18h: chuva, 1,4 mm', '19h: noite']);
    expect(localStorage.getItem(CHAVE_DA_VISTA)).toBe('capsulas');

    botao('Relógio').click();
    await f.whenStable();
    expect(el.querySelector('app-capsulas-do-tempo')).toBeNull();
    expect(el.querySelector('app-relogio-do-tempo')).not.toBeNull();
  });

  it('no fim da troca, a vista que sai continua invisível até sair da tela', async () => {
    // O jsdom não calcula o layout, e escondida a vista troca sem animar
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(350);
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    const el = await abrir(PREVISAO);
    const trocar = async (nome: string, sai: string) => {
      const antiga = el.querySelector<HTMLElement>(sai)!;
      el.querySelector<HTMLButtonElement>(`app-troca-de-vista button[aria-label="${nome}"]`)!.click();
      await vi.waitFor(() => expect(antiga.isConnected).toBe(false), { timeout: 4000 });
      return antiga.style.opacity;
    };
    expect(await trocar('Hora a hora', 'app-relogio-do-tempo')).toBe('0');
    expect(el.querySelector<HTMLElement>('app-capsulas-do-tempo li')!.style.opacity).toBe('');
    expect(await trocar('Relógio', 'app-capsulas-do-tempo li')).toBe('0');
    expect(el.querySelector<HTMLElement>('app-relogio-do-tempo')!.style.opacity).toBe('');
  }, 10_000);

  it('sem previsão, diz isso e continua mostrando as regas', async () => {
    const el = await abrir(null);
    expect(el.querySelector('app-relogio-do-tempo')).toBeNull();
    expect(el.querySelector('app-troca-de-vista')).toBeNull();
    expect(el.querySelector('dialog')!.textContent).toContain('ainda não respondeu');
    expect(el.querySelector('dialog')!.textContent).toContain('Horta');
  });
});
