/**
 * O desenho da planta de cada cultura, para o cubo de terra (CuboDeTerra) mostrar o que o solo tem plantado.
 * Cada planta nasce em (0, 0) e cresce para cima, nas unidades do cubo, com o alimento maior do que o real:
 * num bloco da Fazenda ela tem uns 25 px. As cores são as variáveis --planta-* do styles.css.
 */

export type CorDaPlanta =
  | 'folha' | 'folha-clara' | 'folha-funda' | 'alface' | 'alface-clara' | 'caule' | 'estaca'
  | 'vermelho' | 'laranja' | 'laranja-funda' | 'amarelo' | 'batata' | 'batata-funda' | 'branco';

export interface Traco {
  d: string;
  cor: CorDaPlanta;
  /** Só o contorno, com esta grossura; sem ela, a forma é cheia. */
  linha?: number;
}

export type Planta = readonly Traco[];

const n = (x: number) => Math.round(x * 100) / 100;

const oval = (cor: CorDaPlanta, x: number, y: number, rx: number, ry = rx): Traco =>
  ({ cor, d: `M${n(x - rx)} ${n(y)}a${rx} ${ry} 0 1 0 ${n(2 * rx)} 0a${rx} ${ry} 0 1 0 ${n(-2 * rx)} 0Z` });

const risco = (cor: CorDaPlanta, linha: number, d: string): Traco => ({ cor, linha, d });

/** Uma folha pontuda que sai de (x, y); graus a partir de "para cima", positivos para a direita. */
function folha(cor: CorDaPlanta, x: number, y: number, graus: number, comprimento: number, largura: number): Traco {
  const a = (graus * Math.PI) / 180;
  const [ux, uy] = [Math.sin(a), -Math.cos(a)];
  const lado = (s: number) => `${n(x + ux * comprimento * 0.45 - uy * largura * s)} ${n(y + uy * comprimento * 0.45 + ux * largura * s)}`;
  const ponta = `${n(x + ux * comprimento)} ${n(y + uy * comprimento)}`;
  return { cor, d: `M${n(x)} ${n(y)}Q${lado(1)} ${ponta}Q${lado(-1)} ${n(x)} ${n(y)}Z` };
}

/** O mesmo dos dois lados do caule. */
const par = (cor: CorDaPlanta, y: number, graus: number, comprimento: number, largura: number) =>
  [folha(cor, 0, y, -graus, comprimento, largura), folha(cor, 0, y, graus, comprimento, largura)];

const tomate = (x: number, y: number, r: number) => [
  oval('vermelho', x, y, r),
  risco('folha-funda', 1.3, `M${n(x - 2.4)} ${n(y - r + 0.6)}L${x} ${n(y - r + 1.4)}L${n(x + 2.4)} ${n(y - r + 0.6)}`),
  oval('branco', n(x - r * 0.35), n(y - r * 0.2), 1.1),
];

const pimentao = (cor: CorDaPlanta, x: number, y: number) => [
  { cor, d: `M${x - 5} ${y - 4}q0 -3.5 5 -2.6q5 -.9 5 2.6q.4 6 -2.2 9.4q-1.4 1.5 -2.8 .3q-1.4 1.2 -2.8 -.3q-2.6 -3.4 -2.2 -9.4Z` },
  risco('folha-funda', 1.8, `M${x} ${y - 6.4}q.2 -2 1.8 -3`),
  risco('branco', 1.2, `M${x - 2.6} ${y - 3}q-.3 2.6 .5 4.6`),
];

const vagem = (x: number, y: number, s: number) => [
  { cor: 'alface' as const, d: `M${x} ${y}q${5 * s} 5 ${1.5 * s} 16q${-6 * s} -5 ${-1.5 * s} -16Z` },
  risco('folha-funda', 0.9, `M${n(x + 0.9 * s)} ${y + 4}v.1M${n(x + 1.4 * s)} ${y + 7.6}v.1M${n(x + 1.4 * s)} ${y + 11}v.1`),
];

const morango = (x: number, y: number) => [
  { cor: 'vermelho' as const, d: `M${x - 5} ${y - 3}q0 -3 5 -3q5 0 5 3q-.4 5.6 -5 8.6q-4.6 -3 -5 -8.6Z` },
  risco('folha-funda', 1.8, `M${x - 4} ${y - 5.4}L${x} ${y - 4.6}L${x + 4} ${y - 5.4}`),
  risco('amarelo', 1.1, `M${x - 2.4} ${y - 1.6}v.1M${x + 2.4} ${y - 1.6}v.1M${x} ${y + 0.4}v.1M${x - 1.6} ${y + 2.4}v.1M${x + 1.6} ${y + 2.4}v.1`),
];

const batata = (x: number, y: number, rx: number, ry: number) => [
  oval('batata', x, y, rx, ry),
  risco('batata-funda', 1.1, `M${n(x - rx * 0.4)} ${n(y - 1)}h.1M${n(x + rx * 0.35)} ${n(y - ry * 0.35)}h.1M${n(x + rx * 0.1)} ${n(y + ry * 0.4)}h.1`),
];

/** Uma folha de cenoura: um talo com as penas dos dois lados. */
const pena = (x: number, y: number, dx: number, dy: number) => {
  const em = (q: number, lado: number) => {
    const [px, py] = [x + dx * q * q, y + dy * q];
    return `M${n(px)} ${n(py)}l${n(4.4 * lado)} -3.4`;
  };
  return [
    risco('folha-funda', 1.9, `M${x} ${y}q0 ${n(dy * 0.5)} ${dx} ${dy}`),
    risco('folha', 1.8, [0.4, 0.6, 0.8].map((q) => em(q, 1) + em(q, -1)).join('')),
  ];
};

const PLANTAS = {
  alface: [
    ...[[-10, -5], [10, -5], [-6, -11], [6, -11], [0, -4]].map(([x, y]) => oval('folha', x, y, 6.4, 5.6)),
    ...[[-7.5, -5.5], [7.5, -5.5], [0, -12], [0, -3.6]].map(([x, y]) => oval('alface', x, y, 6, 5)),
    ...[[-3.6, -8], [3.8, -8], [0, -5.6]].map(([x, y]) => oval('alface-clara', x, y, 4.2, 3.6)),
    risco('folha', 1, 'M-1 -3q-4 -2 -7 -1.4M1 -3q4 -2 7 -1.4M0 -3.4v-5'),
  ],
  batata: [
    risco('caule', 2.2, 'M0 0V-20M0 -4L-8 -14M0 -4L8 -14'),
    ...par('folha-funda', -8, 68, 16, 8),
    ...par('folha', -13, 42, 16, 8),
    folha('folha-clara', 0, -14, 0, 14, 7),
    oval('branco', -5, -24, 2.4), oval('amarelo', -5, -24, 0.9),
    oval('branco', 5.5, -22, 2.4), oval('amarelo', 5.5, -22, 0.9),
    ...batata(-8.5, 0, 6.4, 4.6), ...batata(8, 0.5, 5.8, 4.4), ...batata(-0.4, 3, 6.4, 4.6),
  ],
  cafe: [
    risco('caule', 2.4, 'M0 0V-34'),
    ...par('folha-funda', -6, 78, 18, 6),
    ...par('folha', -14, 70, 17, 6),
    ...par('folha-funda', -22, 58, 15, 5.5),
    ...par('folha', -28, 40, 13, 5),
    folha('folha-clara', 0, -30, 0, 11, 4.5),
    ...[[-4.4, -8], [4.4, -9], [0, -11.5], [-3.6, -17], [4, -18], [0.4, -20.5], [-3, -26], [3.2, -26.5]]
      .map(([x, y]) => oval('vermelho', x, y, 3)),
  ],
  cenoura: [
    ...pena(-1.5, -9, -12, -17), ...pena(1.5, -9, 12, -17), ...pena(0, -9, 0, -23),
    { cor: 'laranja', d: 'M-7 -7q0 -4 7 -4q7 0 7 4q0 6 -2.6 9.6q-4.4 2.4 -8.8 0q-2.6 -3.6 -2.6 -9.6Z' },
    risco('laranja-funda', 1.2, 'M-6 -4.6h4M2 -2.4h4M-4.4 -.2h3.6'),
  ],
  feijao: [
    risco('estaca', 2, 'M0 1V-40'),
    risco('folha-funda', 1.8, 'M0 0q-6 -5 0 -10q6 -5 0 -10q-6 -5 0 -10q4 -4 1 -8'),
    ...par('folha', -10, 62, 14, 8),
    ...par('folha-funda', -21, 66, 13, 8),
    ...par('folha', -30, 48, 12, 7),
    ...vagem(-6.5, -15, -1), ...vagem(7, -17, 1), ...vagem(-5.4, -33, -1),
  ],
  milho: [
    risco('caule', 3, 'M0 0V-42'),
    risco('amarelo', 1.5, 'M0 -40V-51M0 -42L-4.6 -49M0 -42L4.6 -49'),
    risco('folha', 3.4, 'M0 -6Q-9 -20 -17 -9M0 -10Q9 -25 18 -13'),
    risco('folha-clara', 3.2, 'M0 -24Q-8 -39 -15 -27M0 -29Q8 -43 14 -33'),
    { cor: 'amarelo', d: 'M2 -13q-1.6 -9 3.4 -16.4q6 4.4 4.8 14.6q-3.6 4 -8.2 1.8Z' },
    risco('laranja', 0.9, 'M3.6 -23.6l5.6 1.4M2.6 -19.6l7.4 1.6M2.4 -15.8l7.4 1.4M6.4 -27.4l-1.2 14'),
    { cor: 'folha', d: 'M0 -9q-1 -9 2.6 -13q-.6 7 7.6 7.6q-3.4 7.4 -10.2 5.4Z' },
  ],
  morango: [
    ...par('folha-funda', -2, 76, 15, 8),
    ...par('folha', -3, 44, 16, 8),
    folha('folha-clara', 0, -4, 0, 15, 8),
    oval('branco', 1, -16, 2.8), oval('amarelo', 1, -16, 1.1),
    ...morango(-9, -2), ...morango(8.6, -3), ...morango(0, 0.6),
  ],
  pimentao: [
    risco('caule', 2.4, 'M0 0V-28'),
    ...par('folha-funda', -9, 74, 16, 7),
    ...par('folha', -18, 60, 16, 7),
    ...par('folha', -25, 34, 13, 6),
    folha('folha-clara', 0, -25, 0, 12, 5.5),
    ...pimentao('amarelo', -8, -9), ...pimentao('vermelho', 7.5, -11), ...pimentao('vermelho', -1, -19),
  ],
  tomate: [
    risco('estaca', 2, 'M0 1V-42'),
    ...par('folha-funda', -9, 76, 16, 6.5),
    ...par('folha', -18, 64, 16, 6.5),
    ...par('folha-funda', -26, 54, 14, 6),
    ...par('folha', -32, 34, 12, 5.5),
    ...tomate(-7.4, -8, 5.2), ...tomate(7.4, -12, 5.2), ...tomate(-6, -21.5, 4.6), ...tomate(5.6, -26, 4.2),
  ],
  /** Uma muda, para uma cultura que não tem desenho próprio. */
  muda: [
    risco('caule', 2.4, 'M0 0q-1 -8 0 -15'),
    folha('folha', 0, -13, -58, 15, 7),
    folha('folha-clara', 0, -15, 50, 15, 7),
  ],
} satisfies Record<string, Planta>;

export type NomeDaPlanta = keyof typeof PLANTAS;

/** Sem acento e em minúsculas, para "Feijão" e "feijao carioca" darem na mesma planta. */
const simples = (texto: string) => texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Qual desenho serve à cultura do solo; nulo quando não há nada plantado. */
export function plantaDaCultura(cultura: string | null): NomeDaPlanta | null {
  if (!cultura?.trim()) return null;
  const nome = simples(cultura);
  return (Object.keys(PLANTAS) as NomeDaPlanta[]).find((p) => nome.includes(p)) ?? 'muda';
}

/** As rasteiras aparecem maiores, para se verem tão bem quanto as altas; o milho, menor, para caber no palco. */
const ESCALA: Partial<Record<NomeDaPlanta, number>> = { alface: 1.25, morango: 1.25, batata: 1.12, cenoura: 1.08, milho: 0.9, muda: 1.25 };

export const desenhoDaPlanta = (nome: NomeDaPlanta): { tracos: Planta; escala: number } =>
  ({ tracos: PLANTAS[nome], escala: ESCALA[nome] ?? 1 });
