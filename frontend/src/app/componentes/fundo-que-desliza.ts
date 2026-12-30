import { DestroyRef, Directive, ElementRef, afterNextRender, inject, input, output } from '@angular/core';

/** Uma mola sem balanço: sai devagar, corre e assenta. Guarda a distância e a velocidade em relação ao destino, em px e px/s. */
export interface Mola { destino: number; falta: number; velocidade: number; forca: number }

export function onde(m: Mola, s: number) {
  return m.destino + (m.falta + (m.velocidade + m.forca * m.falta) * s) * Math.exp(-m.forca * s);
}

/** A mesma mola com outro destino, a partir de onde ela está: mudar de ideia no meio não dá tranco. */
export function desviar(m: Mola, s: number, destino: number, forca: number): Mola {
  const embalo = m.velocidade + m.forca * m.falta;
  return {
    destino, forca,
    falta: onde(m, s) - destino,
    velocidade: (embalo - m.forca * (m.falta + embalo * s)) * Math.exp(-m.forca * s),
  };
}

/** A ponta que vai na frente corre mais do que a de trás: a cápsula se estica no caminho e se recolhe na chegada. */
const FRENTE = 23;
const ATRAS = 15;
const DURACAO_S = 0.6;
const QUADROS = 36;

interface Lugar { esquerda: number; direita: number; topo: number; altura: number }
/** Onde a cápsula está enquanto o dedo a leva: a opção mais perto e as pontas dela, em px a partir do começo do grupo. */
export interface Arrasto { indice: number; esquerda: number; direita: number }

/** Quanto o dedo anda, em px, até um toque virar arraste. */
const FOLGA_DO_TOQUE = 5;

interface Molas { esquerda: Mola; direita: Mola; topo: Mola }

const parada = (destino: number): Mola => ({ destino, falta: 0, velocidade: 0, forca: ATRAS });

/**
 * O fundo da opção escolhida desliza de uma para a outra, num grupo em que só uma vale por vez.
 * A escolhida é o filho com aria-pressed="true" ou aria-current="page"; o desenho fica em styles.css (.fundo-que-desliza).
 *
 * Só há transforms, que o navegador anima fora da thread da página: o deslize não engasga enquanto a página nova é montada.
 * Para esticar sem deformar os cantos, a cápsula é o que duas cápsulas compridas têm em comum: a de fora termina na ponta
 * direita e a de dentro começa na esquerda.
 *
 * Com arrastavel, dá para segurar a cápsula e levá-la: ela segue o dedo e, ao soltar, encaixa na opção mais perto.
 * Quem usa a diretiva marca essa opção como escolhida a cada (arrasto).
 */
@Directive({ selector: '[appFundoQueDesliza]', host: { class: 'com-fundo' } })
export class FundoQueDesliza {
  /** Quanto o fundo é menor do que a opção, de cada lado, em px. */
  readonly folga = input(0);
  readonly arrastavel = input(false);
  /** A cada passo do dedo; nulo quando solta. */
  readonly arrasto = output<Arrasto | null>();

  private readonly grupo = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly fundo = document.createElement('span');
  private readonly fora = document.createElement('span');
  private readonly dentro = document.createElement('span');

  private escolhida: Element | null = null;
  private lugar: Lugar | null = null;
  private molas: Molas | null = null;
  private largura = 0;
  private animacoes: Animation[] = [];
  /** O dedo na cápsula: de onde ele saiu e, depois da folga, quanto a cápsula fica à esquerda dele. */
  private dedo: { id: number; inicio: number; distancia: number | null } | null = null;
  private arrastou = false;
  /** Onde cada opção estava: na barra do celular, elas mudam de lugar quando a escolhida abre com o nome. */
  private lugares = new Map<HTMLElement, number>();

  constructor() {
    this.fundo.className = 'fundo-que-desliza';
    this.fundo.setAttribute('aria-hidden', 'true');
    this.fora.append(this.dentro);
    this.fundo.append(this.fora);

    let mudancas: MutationObserver | undefined;
    let tamanhos: ResizeObserver | undefined;
    const ouvir = new AbortController();
    afterNextRender(() => {
      if (this.arrastavel()) this.ouvirODedo(ouvir.signal);
      this.grupo.prepend(this.fundo);
      this.acompanhar();
      if (typeof ResizeObserver === 'function') tamanhos = new ResizeObserver(() => this.acompanhar());
      const observar = () => {
        tamanhos?.observe(this.grupo);
        this.opcoes().forEach((o) => tamanhos?.observe(o));
      };
      observar();
      // Roda depois de o Angular mudar a página e antes de ela ser pintada
      mudancas = new MutationObserver((lista) => {
        if (lista.some((m) => m.type === 'childList')) observar();
        this.acompanhar();
      });
      mudancas.observe(this.grupo, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-pressed', 'aria-current'] });
    });
    inject(DestroyRef).onDestroy(() => {
      ouvir.abort();
      mudancas?.disconnect();
      tamanhos?.disconnect();
    });
  }

  private opcoes() {
    return [...this.grupo.children].filter((e): e is HTMLElement => e !== this.fundo);
  }

  private ouvirODedo(signal: AbortSignal) {
    const g = this.grupo;
    g.addEventListener('pointerdown', (e) => {
      this.arrastou = false;
      const opcao = (e.target as Element).closest('button');
      if (this.dedo || !e.isPrimary || e.button !== 0 || !opcao || opcao !== this.escolhida || opcao.disabled) return;
      this.dedo = { id: e.pointerId, inicio: e.clientX, distancia: null };
    }, { signal });
    g.addEventListener('pointermove', (e) => {
      if (e.pointerId === this.dedo?.id) this.levar(e.clientX);
    }, { signal });
    for (const fim of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      g.addEventListener(fim, (e) => {
        // Ao passar a captura para o grupo, a opção também avisa que a perdeu: essa não conta
        if (e.pointerId === this.dedo?.id && (fim !== 'lostpointercapture' || e.target === g)) this.soltar();
      }, { signal });
    }
    // Sem a captura, o dedo que sai antes da folga soltaria fora do grupo, sem aviso
    g.addEventListener('pointerleave', () => {
      if (this.dedo?.distancia === null) this.dedo = null;
    }, { signal });
    // O fim de um arraste não é um toque na opção que ficou embaixo do dedo
    g.addEventListener('click', (e) => {
      if (!this.arrastou) return;
      this.arrastou = false;
      e.stopPropagation();
      e.preventDefault();
    }, { signal, capture: true });
  }

  private levar(x: number) {
    const dedo = this.dedo!;
    if (!this.lugar || !this.molas) return;
    if (dedo.distancia === null) {
      if (Math.abs(x - dedo.inicio) < FOLGA_DO_TOQUE) return;
      // Pega a cápsula onde ela está agora, mesmo no meio de um deslize
      const decorrido = this.animacoes[0]?.playState === 'running' ? Number(this.animacoes[0].currentTime ?? 0) / 1000 : DURACAO_S * 9;
      dedo.distancia = x - onde(this.molas.esquerda, decorrido);
      this.arrastou = true;
      this.grupo.setPointerCapture?.(dedo.id);
      this.grupo.classList.add('arrastando');
    }
    const moldura = this.grupo.getBoundingClientRect();
    const folga = this.folga();
    const opcoes = this.opcoes().map((o) => {
      const r = o.getBoundingClientRect();
      return { esquerda: r.left - moldura.left + folga, direita: r.right - moldura.left - folga };
    });
    const largura = this.lugar.direita - this.lugar.esquerda;
    const esquerda = Math.max(opcoes[0].esquerda, Math.min(x - dedo.distancia, opcoes[opcoes.length - 1].direita - largura));
    const meio = esquerda + largura / 2;
    const longe = opcoes.map((o) => Math.abs((o.esquerda + o.direita) / 2 - meio));

    this.animacoes.forEach((a) => a.cancel());
    this.animacoes = [];
    this.lugar = { ...this.lugar, esquerda, direita: esquerda + largura };
    this.molas = { esquerda: parada(esquerda), direita: parada(esquerda + largura), topo: parada(this.lugar.topo) };
    this.desenhar(this.molas, this.lugar.altura, moldura.width);
    this.arrasto.emit({ indice: longe.indexOf(Math.min(...longe)), esquerda, direita: esquerda + largura });
  }

  private soltar() {
    const arrastava = this.dedo!.distancia !== null;
    this.dedo = null;
    if (!arrastava) return;
    this.grupo.classList.remove('arrastando');
    this.arrasto.emit(null);
    // De onde o dedo a deixou, a cápsula desliza até a opção, mesmo que seja a de antes
    this.escolhida = null;
    this.acompanhar();
    // O clique vem logo depois de soltar, quando vem
    setTimeout(() => (this.arrastou = false));
  }

  private acompanhar() {
    // Na mão da pessoa, quem manda é o dedo
    if (this.dedo && this.dedo.distancia !== null) return;
    const opcoes = this.opcoes();
    const nova = opcoes.find((o) => o.getAttribute('aria-pressed') === 'true' || o.getAttribute('aria-current') === 'page') ?? null;
    // Tudo é lido antes de mexer: onde as coisas estão na tela agora, no meio do caminho ou não
    const decorrido = Number(this.animacoes[0]?.currentTime ?? 0) / 1000;
    const emMovimento = this.animacoes[0]?.playState === 'running' || this.animacoes[0]?.playState === 'paused';
    const deslocadas = new Map(opcoes.map((o) => [o, emMovimento ? deslocamento(o) : 0]));

    const moldura = this.grupo.getBoundingClientRect();
    const x = (e: Element, o: HTMLElement) => e.getBoundingClientRect().left - deslocadas.get(o)! - moldura.left - this.grupo.clientLeft + this.grupo.scrollLeft;
    // O que se vê numa opção começa no ícone dela: é ele que não pode pular
    const lugares = new Map(opcoes.map((o) => [o, x(o.firstElementChild ?? o, o)]));
    this.fundo.classList.toggle('sem-escolha', !nova);
    if (!nova || !moldura.width) {
      this.escolhida = null;
      this.lugar = null;
      this.lugares = lugares;
      return;
    }

    const caixa = nova.getBoundingClientRect();
    const folga = this.folga();
    const inicio = x(nova, nova);
    const lugar: Lugar = {
      esquerda: inicio + folga,
      direita: inicio + caixa.width - folga,
      topo: caixa.top - moldura.top - this.grupo.clientTop + this.grupo.scrollTop + folga,
      altura: caixa.height - 2 * folga,
    };
    const antes = this.lugar;
    const mudou = nova !== this.escolhida;
    if (antes && !mudou && (['esquerda', 'direita', 'topo', 'altura'] as const).every((l) => Math.abs(antes[l] - lugar[l]) < 0.5)) return;

    // Desliza ao trocar de opção; se foi só a tela que mudou de tamanho, vai direto para o lugar
    const desliza = !!antes && (mudou || emMovimento) && typeof this.fora.animate === 'function'
      && !matchMedia('(prefers-reduced-motion: reduce)').matches;
    const partida = this.molas;
    const paraDireita = !!antes && lugar.esquerda > antes.esquerda;
    const mola = (qual: keyof Molas, forca: number) =>
      desliza && partida ? desviar(partida[qual], emMovimento ? decorrido : DURACAO_S * 9, lugar[qual], forca) : parada(lugar[qual]);

    const molas: Molas = {
      esquerda: mola('esquerda', paraDireita ? ATRAS : FRENTE),
      direita: mola('direita', paraDireita ? FRENTE : ATRAS),
      topo: mola('topo', FRENTE),
    };
    this.animacoes.forEach((a) => a.cancel());
    this.animacoes = [];
    this.desenhar(molas, lugar.altura, moldura.width);
    if (desliza) {
      this.animar(molas, lugar.altura);
      for (const o of opcoes) {
        const falta = (this.lugares.get(o) ?? lugares.get(o)!) + deslocadas.get(o)! - lugares.get(o)!;
        if (Math.abs(falta) >= 0.5) this.puxar(o, { destino: 0, falta, velocidade: 0, forca: (FRENTE + ATRAS) / 2 });
      }
    }
    this.escolhida = nova;
    this.lugar = lugar;
    this.molas = molas;
    this.lugares = lugares;
  }

  /** Os transforms das duas cápsulas num instante. */
  private transforms(m: Molas, altura: number, s: number) {
    const esquerda = onde(m.esquerda, s);
    // Quem volta no meio do caminho pode cruzar as pontas: a cápsula nunca fica mais curta do que uma bola
    const direita = Math.max(onde(m.direita, s), esquerda + Math.min(altura, m.direita.destino - m.esquerda.destino));
    const inicio = direita - this.largura;
    return [
      `translate(${inicio.toFixed(2)}px, ${onde(m.topo, s).toFixed(2)}px)`,
      `translateX(${(esquerda - inicio).toFixed(2)}px)`,
    ];
  }

  private desenhar(m: Molas, altura: number, larguraDoGrupo: number) {
    this.largura = Math.max(this.grupo.scrollWidth, larguraDoGrupo) + altura;
    this.fora.style.width = this.dentro.style.width = `${this.largura}px`;
    this.fora.style.height = this.dentro.style.height = `${altura}px`;
    [this.fora.style.transform, this.dentro.style.transform] = this.transforms(m, altura, DURACAO_S * 9);
  }

  private animar(m: Molas, altura: number) {
    const quadros = Array.from({ length: QUADROS + 1 }, (_, i) => this.transforms(m, altura, (i / QUADROS) * DURACAO_S));
    this.animacoes = [this.fora, this.dentro].map((e, n) =>
      e.animate(quadros.map((q) => ({ transform: q[n] })), { duration: DURACAO_S * 1000 }));
  }

  private puxar(o: HTMLElement, m: Mola) {
    const quadros = Array.from({ length: QUADROS + 1 }, (_, i) => ({ transform: `translateX(${onde(m, (i / QUADROS) * DURACAO_S).toFixed(2)}px)` }));
    this.animacoes.push(o.animate(quadros, { duration: DURACAO_S * 1000 }));
  }
}

/** Quanto uma opção está fora do lugar dela, no meio de uma animação. */
function deslocamento(o: HTMLElement) {
  const t = getComputedStyle(o).transform;
  return t && t !== 'none' ? new DOMMatrixReadOnly(t).m41 : 0;
}
