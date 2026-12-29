/**
 * A água que sai da mangueira do cubo de terra (CuboDeTerra) enquanto rega, quadro a quadro, sem nada de Angular.
 *
 * Cada bico abre um leque de jatos em volta dele. Quando a rega liga, a pressão sobe e os jatos crescem de
 * dentro do bico; quando desliga, eles encolhem de volta, e as gotas que já estão no ar terminam de cair.
 * O jato sai inteiro do bico, com brilhos correndo por ele, e se quebra em gotas perto do chão. Onde elas caem
 * abre um anel, e a grama em volta do bico vai ficando molhada.
 */

/** O losango da grama, em unidades do desenho. */
export interface MedidasDaGrama {
  cx: number;
  topo: number;
  meiaLargura: number;
  meiaAltura: number;
}

type Ponto = readonly [number, number];

interface Jato {
  bico: Ponto;
  /** Onde ele cai com a pressão cheia, a partir do bico. */
  dx: number;
  dy: number;
  altura: number;
  fase: number;
  /** Segundos até a próxima gota. */
  falta: number;
}

interface Gota {
  bico: Ponto;
  dx: number;
  dy: number;
  altura: number;
  idade: number;
}

interface Anel {
  x: number;
  y: number;
  idade: number;
}

/** Os caminhos de um quadro. */
export interface QuadroDaMangueira {
  /** A grama molhada em volta dos bicos: a mancha de fora e a de dentro. */
  mancha: readonly [string, string];
  /** Os anéis onde as gotas caem, um caminho por item de FORCA_DOS_ANEIS. */
  aneis: readonly string[];
  /** A parte inteira de cada jato. */
  fios: string;
  /** O que corre por dentro dos fios. */
  brilhos: string;
  /** O jato já quebrado, perto do chão. */
  gotas: string;
}

/** Os anéis enfraquecem em passos, do mais novo ao mais velho: assim um caminho só desenha todos os da mesma idade. */
export const FORCA_DOS_ANEIS = [0.6, 0.4, 0.2];

const JATOS_POR_BICO = 6;
const VOO_S = 0.75;
const ENTRE_GOTAS_S = 0.17;
/** Em que parte do voo o jato se quebra em gotas. */
const QUEBRA = 0.66;
const ANEL_S = 0.6;
/** O rastro de cada gota, em parte do voo. */
const RASTRO = 0.05;
/** Os jatos não chegam à beirada da grama. */
const ATE_A_BORDA = 0.86;
/** Um quadro muito atrasado (a aba ficou escondida) não solta uma rajada. */
const MAIOR_PASSO_S = 0.1;
const TAU = Math.PI * 2;

const passo = (dt: number, constante: number) => 1 - Math.exp(-dt / constante);
const n = (x: number) => Math.round(x * 100) / 100;
const elipse = (x: number, y: number, r: number) =>
  `M${n(x - r)} ${n(y)}a${n(r)} ${n(r / 2)} 0 1 0 ${n(2 * r)} 0a${n(r)} ${n(r / 2)} 0 1 0 ${n(-2 * r)} 0Z`;

export class AguaDaMangueira {
  private readonly jatos: Jato[];
  private gotas: Gota[] = [];
  private aneis: Anel[] = [];
  private regando = false;
  /** 0 com a mangueira fechada, 1 com os jatos inteiros. */
  private pressao = 0;
  private molhado = 0;
  private t = 0;

  constructor(
    private readonly medidas: MedidasDaGrama,
    private readonly bicos: readonly Ponto[],
    private readonly sorteio: () => number = Math.random,
  ) {
    this.jatos = bicos.flatMap((bico, b) => Array.from({ length: JATOS_POR_BICO }, (_, j) => {
      const angulo = TAU * (j / JATOS_POR_BICO);
      // Os da frente vão mais longe: é onde a grama tem mais espaço
      const alcance = this.ateABorda(bico, angulo, 27 + 3 * ((j + b) % 3) + 7 * Math.max(0, Math.sin(angulo)));
      return {
        bico,
        dx: Math.cos(angulo) * alcance,
        dy: (Math.sin(angulo) * alcance) / 2,
        altura: 12 + alcance * 0.35,
        fase: j * 1.9 + b * 2.7,
        falta: sorteio() * ENTRE_GOTAS_S,
      };
    }));
  }

  atualizar(regando: boolean) {
    this.regando = regando;
  }

  /** Anda dt segundos. Devolve se ainda há o que mover. */
  avancar(dt: number): boolean {
    const d = Math.min(dt, MAIOR_PASSO_S);
    const { regando } = this;
    this.t += d;
    this.pressao += ((regando ? 1 : 0) - this.pressao) * passo(d, regando ? 0.45 : 0.16);
    this.molhado += ((regando ? 1 : 0) - this.molhado) * passo(d, regando ? 2.5 : 0.9);

    for (const a of this.aneis) a.idade += d;
    this.aneis = this.aneis.filter((a) => a.idade < ANEL_S);
    this.gotas = this.gotas.filter((g) => {
      g.idade += d;
      if (g.idade < VOO_S) return true;
      if (this.sorteio() < 0.6) this.aneis.push({ x: g.bico[0] + g.dx, y: g.bico[1] + g.dy, idade: 0 });
      return false;
    });
    if (regando) this.soltar(d);

    if (regando || this.gotas.length || this.aneis.length || this.molhado > 0.01) return true;
    this.assentar();
    return false;
  }

  /** Vai direto para o fim: a grama molhada e os fios parados, ou nada. Para quem pede menos movimento. */
  assentar() {
    this.pressao = this.regando ? 1 : 0;
    this.molhado = this.pressao;
    this.gotas = [];
    this.aneis = [];
  }

  desenhar(): QuadroDaMangueira {
    const mancha = (raio: number) => this.molhado > 0.01
      ? this.bicos.map(([x, y]) => elipse(x, y, raio * (0.35 + 0.65 * this.molhado))).join('') : '';
    const aneis = FORCA_DOS_ANEIS.map(() => '');
    for (const { x, y, idade } of this.aneis) {
      const quanto = idade / ANEL_S;
      aneis[Math.min(aneis.length - 1, Math.floor(quanto * aneis.length))] += elipse(x, y, 1.5 + 5 * Math.sqrt(quanto));
    }
    return {
      mancha: [mancha(34), mancha(22)],
      aneis,
      fios: this.pressao > 0.03 ? this.jatos.map((j) => this.fio(j)).join('') : '',
      brilhos: this.gotas.filter((g) => g.idade < QUEBRA * VOO_S).map((g) => this.rastro(g)).join(''),
      gotas: this.gotas.filter((g) => g.idade >= QUEBRA * VOO_S).map((g) => this.rastro(g)).join(''),
    };
  }

  /** A pressão nunca é igual nos jatos: cada um avança e recua um pouco, no seu ritmo. */
  private forca({ fase }: Jato) {
    return this.pressao * (0.9 + 0.07 * Math.sin(this.t * 2.1 + fase) + 0.03 * Math.sin(this.t * 5.3 + fase * 1.7));
  }

  private soltar(dt: number) {
    for (const j of this.jatos) {
      j.falta -= dt;
      if (j.falta > 0 || this.pressao < 0.15) continue;
      j.falta = ENTRE_GOTAS_S * (0.7 + 0.6 * this.sorteio());
      const forca = this.forca(j) * (0.96 + 0.08 * this.sorteio());
      this.gotas.push({
        bico: j.bico, dx: j.dx * forca, dy: j.dy * forca, altura: j.altura * forca, idade: 0,
      });
    }
  }

  /** O jato até onde ele se quebra: um pedaço de parábola, que é uma curva de Bézier de um controle só. */
  private fio(j: Jato) {
    const f = this.forca(j);
    const [x, y] = j.bico;
    const [dx, dy, h, q] = [j.dx * f, j.dy * f, j.altura * f, QUEBRA];
    return `M${n(x)} ${n(y)}Q${n(x + (dx * q) / 2)} ${n(y + (dy * q) / 2 - 2 * h * q)} ${n(x + dx * q)} ${n(y + dy * q - 4 * h * q * (1 - q))}`;
  }

  private rastro(g: Gota) {
    const s = g.idade / VOO_S;
    const em = (q: number) => `${n(g.bico[0] + g.dx * q)} ${n(g.bico[1] + g.dy * q - 4 * g.altura * q * (1 - q))}`;
    return `M${em(Math.max(0, s - RASTRO))}L${em(s)}`;
  }

  /** O alcance pedido, ou menos, se o jato passaria da beirada da grama. */
  private ateABorda([x, y]: Ponto, angulo: number, alcance: number) {
    const { cx, topo, meiaLargura, meiaAltura } = this.medidas;
    const fora = (r: number) =>
      Math.abs(x + Math.cos(angulo) * r - cx) / meiaLargura + Math.abs(y + (Math.sin(angulo) * r) / 2 - topo - meiaAltura) / meiaAltura > ATE_A_BORDA;
    let r = alcance;
    while (r > 6 && fora(r)) r -= 1;
    return r;
  }
}
