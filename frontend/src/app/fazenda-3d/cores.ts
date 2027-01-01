export type Cor = readonly [number, number, number];

/** "#9ccc7f" ou "#fff", como vem das variáveis do CSS. */
export function lerCor(texto: string): Cor {
  const t = texto.trim().replace('#', '');
  const inteira = t.length === 3 ? [...t].map((c) => c + c).join('') : t;
  const canal = (i: number) => parseInt(inteira.slice(i, i + 2), 16) || 0;
  return [canal(0), canal(2), canal(4)];
}

/** De `a` a `b`, conforme `t` vai de 0 a 1. */
export const misturar = (a: Cor, b: Cor, t: number): Cor =>
  [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

export const emCss = (c: Cor, opacidade = 1) => `rgb(${c.map(Math.round).join(' ')} / ${opacidade})`;

/** A cor de um valor numa escala de pontos em ordem, como a do pH. */
export function corNaEscala(escala: readonly (readonly [number, string])[], valor: number): Cor {
  const i = escala.findIndex(([v]) => v >= valor);
  if (i <= 0) return lerCor((i === 0 ? escala[0] : escala[escala.length - 1])[1]);
  const [antes, depois] = [escala[i - 1], escala[i]];
  return misturar(lerCor(antes[1]), lerCor(depois[1]), (valor - antes[0]) / (depois[0] - antes[0]));
}

/** Um número de 0 a 1 sempre igual para a mesma semente: pedras e bolhas não pulam de lugar a cada quadro. */
export function acaso(semente: number): number {
  const v = Math.sin(semente * 12.9898 + 78.233) * 43758.5453;
  return v - Math.floor(v);
}
