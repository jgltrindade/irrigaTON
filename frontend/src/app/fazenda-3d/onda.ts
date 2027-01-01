/**
 * A onda dá a volta no bloco: `volta` anda pelas quatro faces, de 0 a 4. Só entram ondas que cabem um número inteiro
 * de vezes na volta; assim tudo fecha em 4, e cada quina tem a mesma altura nas duas faces que se encontram nela.
 */
export const ondular = (volta: number, vezes: number, fase: number) => Math.sin((volta * Math.PI * vezes) / 2 + fase);

/** Onde o ponto `u` da face (0 na esquerda de quem olha, 1 na direita) fica na volta. */
export const naVolta = (lado: number, u: number) => lado + 1 - u;

/** Quanto a água passa do nível num ponto da face, enquanto rega. A semente faz cada bloco ondular do seu jeito. */
export function ondaNaFace(lado: number, u: number, tempo: number, semente: number): number {
  const volta = naVolta(lado, u);
  const onda = (vezes: number, fase: number) => ondular(volta, vezes, fase + semente * vezes);
  const forca = 0.78 + 0.22 * onda(1, -tempo * 0.8);
  return 0.005 * Math.sin(tempo * 1.3 + semente) + 0.017 * forca * (onda(5, tempo * 3) + 0.55 * onda(9, -tempo * 2.3));
}
