/** O pedaço do terreno de um setor: o canto dele e quantos solos tem por lado. Cada solo ocupa 1 × 1. */
export interface Lugar { x: number; z: number; colunas: number; fileiras: number }
export interface Terreno { lugares: Lugar[]; largura: number; fundo: number }

/** O caminho entre um setor e outro. */
export const VAO = 0.55;

/** Onde fica o solo de número `i` do setor, da esquerda para a direita e de trás para a frente. */
export const casaDoSolo = (l: Lugar, i: number) => ({ x: l.x + (i % l.colunas), z: l.z + Math.floor(i / l.colunas) });

/** Até três solos, uma fila; daí em diante, o mais quadrado que der. */
function formas(quantos: number): [number, number][] {
  const colunas = quantos <= 3 ? quantos : Math.ceil(Math.sqrt(quantos));
  const fileiras = Math.ceil(quantos / colunas);
  return colunas === fileiras ? [[colunas, fileiras]] : [[colunas, fileiras], [fileiras, colunas]];
}

const arredondar = (v: number) => Math.round(v * 1000) / 1000;
const separados = (a: Lugar, b: Lugar) =>
  a.x + a.colunas + VAO <= b.x + 1e-6 || b.x + b.colunas + VAO <= a.x + 1e-6
  || a.z + a.fileiras + VAO <= b.z + 1e-6 || b.z + b.fileiras + VAO <= a.z + 1e-6;

const tamanho = (lugares: readonly Lugar[]) => ({
  largura: Math.max(0, ...lugares.map((l) => l.x + l.colunas)),
  fundo: Math.max(0, ...lugares.map((l) => l.z + l.fileiras)),
});
/** Vista de quina, a fazenda ocupa na tela a soma dos dois lados; entre duas iguais, vence a mais quadrada. */
const custo = (lugares: readonly Lugar[]) => {
  const { largura, fundo } = tamanho(lugares);
  return largura + fundo + Math.abs(largura - fundo) * 0.01;
};

/** O primeiro vão em que o setor cabe, de trás para a frente, sem passar da largura. */
function encaixar(postos: readonly Lugar[], colunas: number, fileiras: number, limite: number): Lugar {
  const emOrdem = (v: number[]) => [...new Set([0, ...v].map(arredondar))].sort((a, b) => a - b);
  const xs = emOrdem(postos.map((l) => l.x + l.colunas + VAO));
  for (const z of emOrdem(postos.map((l) => l.z + l.fileiras + VAO))) {
    for (const x of xs) {
      const aqui = { x, z, colunas, fileiras };
      if (x + colunas <= limite + 1e-6 && postos.every((l) => separados(l, aqui))) return aqui;
    }
  }
  return { x: 0, z: arredondar(tamanho(postos).fundo + VAO), colunas, fileiras };
}

/**
 * Põe os setores lado a lado no terreno, na ordem em que vêm, com os pequenos nos vãos que os grandes deixam.
 * O cadastro não sabe onde cada um fica de verdade: esta arrumação é só para caberem juntos na tela.
 * Recebe quantos solos cada setor tem (pelo menos um).
 */
export function arrumarTerreno(quantos: readonly number[]): Terreno {
  const opcoes = quantos.map(formas);
  const minima = Math.max(0, ...opcoes.map((f) => f[0][0]));
  const area = opcoes.reduce((soma, [[c, f]]) => soma + (c + VAO) * (f + VAO), 0);
  let melhor: Lugar[] | null = null;
  for (let limite = Math.max(minima, Math.sqrt(area) * 0.7); limite <= Math.max(minima, Math.sqrt(area) * 1.7) + 0.01; limite += 0.5) {
    const postos: Lugar[] = [];
    for (const formasDoSetor of opcoes) {
      const tentativas = formasDoSetor.filter(([c]) => c <= limite + 1e-6).map(([c, f]) => encaixar(postos, c, f, limite));
      postos.push(tentativas.reduce((a, b) => (custo([...postos, b]) < custo([...postos, a]) - 1e-6 ? b : a)));
    }
    if (!melhor || custo(postos) < custo(melhor) - 1e-6) melhor = postos;
  }
  const lugares = melhor ?? [];
  return { lugares, ...tamanho(lugares) };
}
