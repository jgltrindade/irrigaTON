import { Tempo } from '../dados/tempo';

/** O mostrador do relógio, nas unidades do svg dele. */
export const MOSTRADOR = { largura: 370, altura: 318, esquerda: -10, cx: 175, cy: 158, dentro: 92, sombra: 104, fora: 132 };
/** O vão entre dois trechos do anel, em horas. */
export const VAO = 0.045;

/** O quanto as divisórias do anel avançam no meio dele, em horas: a ponta de seta que mostra o sentido do tempo. */
const PONTA = 0.13;
/** O avanço da divisória a r do centro: nada nas beiradas do anel, tudo no meio. */
export const ponta = (r: number) =>
  PONTA * (1 - Math.abs(2 * r - MOSTRADOR.dentro - MOSTRADOR.fora) / (MOSTRADOR.fora - MOSTRADOR.dentro));

/** As cores de cada tempo: no anel, a clara e a de dentro; na cápsula, os três degraus do céu e a lateral dela. */
export const CORES: Record<Tempo, { anel: [string, string]; ceu: [string, string, string]; lateral: string }> = {
  sol: { anel: ['#ffd964', '#ffc928'], ceu: ['#b9daff', '#cfe6ff', '#e4f1ff'], lateral: '#8fbdf0' },
  parcial: { anel: ['#ffe9a3', '#ffdb70'], ceu: ['#b9daff', '#cfe6ff', '#e4f1ff'], lateral: '#8fbdf0' },
  nublado: { anel: ['#d3ddea', '#b4c2d5'], ceu: ['#b4c2d5', '#c6d2e1', '#dbe3ee'], lateral: '#8c9db8' },
  chuva: { anel: ['#69a9ff', '#2f7fe8'], ceu: ['#9db4d6', '#b2c5e0', '#c8d6ea'], lateral: '#7389ad' },
  noite: { anel: ['#33447a', '#22305a'], ceu: ['#2b3a6b', '#33447a', '#3d4f89'], lateral: '#1a2549' },
};
/** Onde começam o segundo e o terceiro degraus do céu na cápsula, de cima (0) a baixo (1). */
export const DEGRAUS = [0.36, 0.68] as const;

/** Uma hora do anel. */
export interface Peca {
  tempo: Tempo;
  /** Quantas casas de 30 graus o meio dela está depois do topo do mostrador, na ordem da fita. */
  casa: number;
  /** Se a hora vizinha tem outro tempo, há um vão entre as duas. */
  vaoAntes: boolean;
  vaoDepois: boolean;
}

/** As medidas do palco, em px: a largura à vista, o mostrador e a fila de cápsulas. */
export interface Palco {
  largura: number;
  dial: { x: number; y: number; escala: number };
  /** O passo de uma cápsula para a outra, o tamanho delas e onde ficaria o centro da primeira se fosse igual às outras. */
  fila: Caixa & { passo: number };
  /** A cápsula de agora, que é maior. */
  agora: Caixa;
}

/** Um retângulo pelo centro dele. */
export interface Caixa {
  x: number;
  y: number;
  largura: number;
  altura: number;
}

/** Quantas casas a fita anda, depois de sair do anel, até a hora terminar de virar cápsula. */
const CASAS_PARA_ABRIR = 2.2;

const entre = (a: number, b: number, t: number) => a + (b - a) * t;
const suave = (t: number) => t * t * (3 - 2 * t);
const limitar = (t: number) => Math.min(1, Math.max(0, t));

function misturar(de: string, para: string, t: number) {
  const canal = (cor: string, i: number) => parseInt(cor.slice(1 + 2 * i, 3 + 2 * i), 16);
  return `rgb(${[0, 1, 2].map((i) => Math.round(entre(canal(de, i), canal(para, i), t))).join(' ')})`;
}

/** Quantas casas a fita anda na troca toda: até a última hora abrir, ou até o anel sair pela direita. */
export function casasDaTroca(pecas: readonly Peca[], { largura, dial, fila }: Palco) {
  const ateSair = (largura + dial.escala * MOSTRADOR.fora + 8 - fila.x) / fila.passo;
  return pecas[0].casa + Math.min(pecas.length - 1 + CASAS_PARA_ABRIR, Math.max(ateSair, CASAS_PARA_ABRIR));
}

/** O quanto a hora já virou cápsula, com a fita andada em `andou` casas: 0 no anel, 1 pronta. */
export const abertura = (p: Peca, andou: number) => suave(limitar((andou - p.casa) / CASAS_PARA_ABRIR));

/**
 * A troca é uma fita que se desenrola: o anel gira e solta as horas pelo topo, para a esquerda. Quando a primeira
 * chega ao lugar dela, é o anel que passa a rolar para a direita, deixando uma cápsula por vez.
 */
function centroDoAnel(andou: number, primeira: Peca, { dial, fila }: Palco) {
  const parado = dial.x + dial.escala * MOSTRADOR.cx;
  const rolando = fila.x + (andou - primeira.casa) * fila.passo;
  // O maior dos dois, com a passagem de um para o outro arredondada só perto dela
  const perto = Math.max(0, 2 * fila.passo - Math.abs(parado - rolando));
  return Math.max(parado, rolando) + perto ** 2 / (8 * fila.passo);
}

/** O quanto as cápsulas ainda estão à direita do lugar delas, em px, enquanto a fita não chega lá. */
export const faltaDeslizar = (andou: number, primeira: Peca, palco: Palco) =>
  centroDoAnel(andou, primeira, palco) - palco.fila.x - (andou - primeira.casa) * palco.fila.passo;

const LARGURAS = [-1, -0.6, -0.2, 0.2, 0.6, 1];
const CURVA_DA_PONTA = Array.from({ length: 10 }, (_, k) => 1 - Math.cos((Math.PI / 18) * k));

/** As camadas de cor de uma hora, com a fita andada em `andou` casas. */
export function camadas(p: Peca, andou: number, primeira: Peca, palco: Palco): { d: string; cor: string }[] {
  const { cy, dentro, fora, sombra } = MOSTRADOR;
  const { dial, fila } = palco;
  const destino = p === primeira ? palco.agora : fila;
  const meio = (dentro + fora) / 2;
  const t = abertura(p, andou);

  // No anel, a hora gira em volta do centro; fora dele, segue reto e só cresce
  const falta = p.casa - andou;
  const giro = falta > 0 ? (falta * Math.PI) / 6 : 0;
  const [cos, sen] = [Math.cos(giro), Math.sin(giro)];
  const centro = centroDoAnel(andou, primeira, palco);
  const x = (falta > 0 ? centro + dial.escala * meio * sen : centro + falta * fila.passo) + (destino.x - fila.x) * t;
  const y = entre(dial.y + dial.escala * (cy - meio * cos), destino.y, t);

  // Sem vão, a fatia passa um triz para baixo da vizinha, para não abrir um risco entre as duas
  const de = -15 + (p.vaoAntes ? VAO * 30 : -0.3);
  const ate = 15 - (p.vaoDepois ? VAO * 30 : -0.3);
  const raio = destino.largura / 2;
  // Só as divisórias entre dois tempos têm ponta: no agora, onde a volta começa e acaba, o corte é reto
  const pontaAntes = p.vaoAntes && p.casa > 1 ? 30 : 0;
  const pontaDepois = p.vaoDepois && p.casa < 11 ? 30 : 0;

  /** u vai de um lado (-1) ao outro (1) e v, de cima (0) a baixo (1). */
  const ponto = (u: number, v: number) => {
    const lado = (u + 1) / 2;
    const r = entre(fora, dentro, v);
    const a = ((entre(de, ate, lado) + entre(pontaAntes, pontaDepois, lado) * ponta(r)) * Math.PI) / 180;
    const daPonta = Math.min(v, 1 - v) * destino.altura;
    const meiaLargura = daPonta >= raio ? raio : Math.sqrt(raio ** 2 - (raio - daPonta) ** 2);
    const lx = entre(r * Math.sin(a) * dial.escala, u * meiaLargura, t);
    const ly = entre((meio - r * Math.cos(a)) * dial.escala, (v - 0.5) * destino.altura, t);
    return `${(x + lx * cos - ly * sen).toFixed(1)} ${(y + lx * sen + ly * cos).toFixed(1)}`;
  };
  const redondo = CURVA_DA_PONTA.map((c) => (c * raio) / destino.altura);
  const alturas = [...redondo, 0.5, ...redondo.map((v) => 1 - v).reverse()];
  const daliParaBaixo = (v0: number) => {
    const vs = alturas.filter((v) => v > v0);
    return 'M' + [
      ...LARGURAS.map((u) => ponto(u, v0)),
      ...vs.map((v) => ponto(1, v)),
      ...LARGURAS.map((u) => ponto(-u, 1)),
      ...vs.reverse().map((v) => ponto(-1, v)),
    ].join('L') + 'Z';
  };

  const { anel, ceu } = CORES[p.tempo];
  const faixa = (fora - sombra) / (fora - dentro);
  return [
    { d: daliParaBaixo(0), cor: misturar(anel[0], ceu[0], t) },
    { d: daliParaBaixo(entre(faixa, DEGRAUS[0], t)), cor: misturar(anel[1], ceu[1], t) },
    { d: daliParaBaixo(entre(0.995, DEGRAUS[1], t)), cor: misturar(anel[1], ceu[2], t) },
  ];
}
