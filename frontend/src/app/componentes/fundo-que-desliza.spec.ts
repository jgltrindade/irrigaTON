import { Component, provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Arrasto, FundoQueDesliza, Mola, desviar, onde } from './fundo-que-desliza';

describe('a mola do fundo que desliza', () => {
  const mola: Mola = { destino: 100, falta: -100, velocidade: 0, forca: 20 };

  it('sai devagar, não passa do destino e assenta', () => {
    const caminho = Array.from({ length: 61 }, (_, i) => onde(mola, i / 100));
    expect(caminho[0]).toBe(0);
    expect(caminho[1]).toBeLessThan(3);
    expect(caminho.every((x, i) => i === 0 || x > caminho[i - 1])).toBe(true);
    expect(caminho[60]).toBeLessThanOrEqual(100);
    expect(caminho[60]).toBeGreaterThan(99.9);
  });

  it('muda de destino no meio sem pular nem perder o embalo', () => {
    const volta = desviar(mola, 0.08, 0, 15);
    expect(onde(volta, 0)).toBeCloseTo(onde(mola, 0.08), 6);
    const passo = 1e-5;
    const antes = (onde(mola, 0.08 + passo) - onde(mola, 0.08)) / passo;
    expect((onde(volta, passo) - onde(volta, 0)) / passo).toBeCloseTo(antes, 0);
    expect(onde(volta, 1)).toBeCloseTo(0, 1);
  });
});

@Component({
  imports: [FundoQueDesliza],
  template: `
    <div appFundoQueDesliza [arrastavel]="true" (arrasto)="levou($event)">
      @for (o of ['a', 'b', 'c']; track o) { <button type="button" [attr.aria-pressed]="escolhida() === o" (click)="escolhida.set(o)">{{ o }}</button> }
    </div>
  `,
})
class Pagina {
  readonly escolhida = signal<string | null>('a');
  readonly passos: (Arrasto | null)[] = [];

  levou(a: Arrasto | null) {
    this.passos.push(a);
    if (a) this.escolhida.set(['a', 'b', 'c'][a.indice]);
  }
}

describe('FundoQueDesliza', () => {
  /** jsdom não mede nada: cada opção tem 100 de largura e fica depois da anterior. */
  function medir() {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const n = [...(this.parentElement?.querySelectorAll('button') ?? [])].indexOf(this as HTMLButtonElement);
      return this.tagName === 'BUTTON' ? new DOMRect(10 + n * 100, 5, 100, 40) : new DOMRect(10, 5, 300, 40);
    });
  }

  async function criar() {
    globalThis.DOMRect ??= class { constructor(readonly left: number, readonly top: number, readonly width: number, readonly height: number) {} } as never;
    medir();
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    const pagina = TestBed.createComponent(Pagina);
    await pagina.whenStable();
    const el: HTMLElement = pagina.nativeElement;
    const [fora, dentro] = el.querySelectorAll<HTMLElement>('.fundo-que-desliza span');
    // A cápsula vai do começo da de dentro ao fim da de fora
    const capsula = () => {
      const x = (e: HTMLElement) => Number(/\((-?[\d.]+)px/.exec(e.style.transform)![1]);
      return [x(fora) + x(dentro), x(fora) + parseFloat(fora.style.width)];
    };
    const escolher = async (o: string | null) => {
      pagina.componentInstance.escolhida.set(o);
      await pagina.whenStable();
      await Promise.resolve(); // o MutationObserver
    };
    const dedo = async (tipo: string, x: number, alvo = 0) => {
      const e = new MouseEvent(tipo, { bubbles: true, clientX: x });
      Object.assign(e, { pointerId: 1, isPrimary: true });
      el.querySelectorAll('button')[alvo].dispatchEvent(e);
      await pagina.whenStable();
      await Promise.resolve();
    };
    return { el, capsula, escolher, dedo, pagina: pagina.componentInstance };
  }

  afterEach(() => vi.restoreAllMocks());

  it('fica embaixo da opção escolhida e a acompanha', async () => {
    const { el, capsula, escolher } = await criar();
    expect(el.querySelector('.fundo-que-desliza')!.getAttribute('aria-hidden')).toBe('true');
    expect(capsula()).toEqual([0, 100]);
    await escolher('c');
    expect(capsula()).toEqual([200, 300]);
  });

  it('segue o dedo e encaixa na opção mais perto ao soltar', async () => {
    const { capsula, dedo, pagina } = await criar();
    await dedo('pointerdown', 60);
    await dedo('pointermove', 63);
    expect(capsula()).toEqual([0, 100]); // ainda é um toque
    await dedo('pointermove', 70);
    await dedo('pointermove', 140);
    expect(capsula()).toEqual([70, 170]);
    expect(pagina.passos.at(-1)).toEqual({ indice: 1, esquerda: 70, direita: 170 });
    await dedo('pointermove', 900);
    expect(capsula()).toEqual([200, 300]); // não sai do grupo
    await dedo('pointermove', 180);
    await dedo('pointerup', 180);
    expect(capsula()).toEqual([100, 200]);
    expect(pagina.passos.at(-1)).toBeNull();
    // O clique que vem junto não troca a escolha
    await dedo('click', 180, 0);
    expect(pagina.escolhida()).toBe('b');
  });

  it('só quem segura a cápsula arrasta; nas outras opções é um toque', async () => {
    const { capsula, dedo, pagina } = await criar();
    await dedo('pointerdown', 260, 2);
    await dedo('pointermove', 160, 2);
    expect(capsula()).toEqual([0, 100]);
    await dedo('pointerup', 160, 2);
    await dedo('click', 260, 2);
    expect(pagina.escolhida()).toBe('c');
  });

  it('some quando nenhuma opção vale', async () => {
    const { el, escolher } = await criar();
    const some = () => el.querySelector('.fundo-que-desliza')!.classList.contains('sem-escolha');
    expect(some()).toBe(false);
    await escolher(null);
    expect(some()).toBe(true);
    await escolher('b');
    expect(some()).toBe(false);
  });
});
