/** Uma etiqueta na tela: o meio dela, o tamanho, e quanto está na frente das outras. */
export interface Etiqueta { x: number; y: number; largura: number; altura: number; ordem: number }

/** Acima disto, em alturas de etiqueta, ela ficaria longe demais do bloco dela. */
const SUBIR_ATE = 1.6;

/**
 * Quanto cada etiqueta sobe para a da frente não tapar o nome dela. Onde há solos demais, quem teria de subir muito
 * fica no lugar: melhor meio tapada do que em cima de outro bloco.
 */
export function separar(etiquetas: readonly Etiqueta[]): number[] {
  const postas: Etiqueta[] = [];
  const sobe = etiquetas.map(() => 0);
  const daFrente = etiquetas.map((e, i) => ({ e, i })).sort((a, b) => b.e.ordem - a.e.ordem);
  for (const { e, i } of daFrente) {
    const folga = (p: Etiqueta) => (p.altura + e.altura) / 2;
    let y = e.y;
    const tapa = (p: Etiqueta) => Math.abs(p.x - e.x) < (p.largura + e.largura) / 2 && Math.abs(p.y - y) < folga(p) - 0.01;
    for (let p = postas.find(tapa); p; p = postas.find(tapa)) y = p.y - folga(p);
    if (e.y - y > e.altura * SUBIR_ATE) y = e.y;
    postas.push({ ...e, y });
    sobe[i] = e.y - y;
  }
  return sobe;
}
