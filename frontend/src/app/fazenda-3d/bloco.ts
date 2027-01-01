import { NomeDaPlanta } from '../componentes/plantas';
import { Grandeza } from '../dados/modelos';
import { Camera, Ponto } from './camera';
import { Cor, acaso, emCss, misturar } from './cores';
import { naVolta, ondaNaFace, ondular } from './onda';
import { Pincel } from './pincel';

/** O que a cena precisa saber de um solo para desenhar. */
export interface SoloNaCena {
  id: number;
  umidade: number | null;
  ph: number | null;
  minima: number;
  temIrrigador: boolean;
  offline: boolean;
  regando: boolean;
  /** A rega leva corretor de pH: a água muda de cor. */
  corrigindo: boolean;
  /** Quanto da rega já passou, de 0 a 1; nulo quando não se sabe. */
  progresso: number | null;
  planta: NomeDaPlanta | null;
  sensores: readonly { mede: Grandeza; semSinal: boolean }[];
}

/** Um solo no terreno, com tudo o que muda aos poucos na tela. */
export interface Bloco {
  solo: SoloNaCena;
  x: number;
  z: number;
  /** A medida, de 0 a 1, e a cor dela: é a coluna embaixo da terra. */
  nivel: number;
  cor: Cor;
  rega: number;
  /** De 0, só água, a 1, água com corretor de pH. */
  corretor: number;
  /** Até onde a água da rega já desceu na terra. */
  molho: number;
  /** 1 quando está aberto, fora do chão. */
  solto: number;
  /** 1 em foco; menos, apagado no fundo. */
  aceso: number;
}

export interface Modo {
  /** De 0, só o essencial, a 1, com tudo. */
  detalhe: number;
  /** De 0 a 1 na abertura da cena: os blocos sobem do chão. */
  nasce: number;
  /** A altura é a umidade: dá para marcar a mínima. */
  marcaMinima: boolean;
}

const ALTO = 1.8;
const TERRA = 0.36;
const TERRA_SIMPLES = 0.14;
/** Quanto o bloco aberto sai do chão. */
export const SOLTO = 0.35;
/** As medidas do cubo dos cards, em frações do lado. */
const CANTEIROS = [0.1, 0.53];
const MANGUEIRA = 0.315;
const BICOS = [0.19, 0.51, 0.83];
/** O lado do cubo dos cards nas unidades das plantas e dos sensores. */
const LADO_DO_CUBO = 181;
const FRESTA = 0.012;

const BRANCO: Cor = [255, 255, 255];
const PRETO: Cor = [0, 0, 0];
const PASSOS = 28;

/** As alturas do bloco: de onde ele sai, a da coluna de água e a da grama. */
export function alturas(b: Bloco, modo: Modo) {
  const base = b.solto * SOLTO;
  const agua = b.nivel * ALTO * modo.nasce;
  const terra = TERRA_SIMPLES + (TERRA - TERRA_SIMPLES) * modo.detalhe;
  return { base, agua, terra, topo: base + agua + terra };
}

/** Quanto a etiqueta fica acima da grama, para não cobrir a planta. */
export const folgaDaEtiqueta = (b: Bloco, modo: Modo) => (b.solo.planta ? 0.66 - 0.3 * modo.detalhe : 0.22 - 0.06 * modo.detalhe);

/** Um bloco de terra em cima da água que tem, com a grama e o que está plantado nela. */
export class DesenhoDoBloco {
  private readonly c: CanvasRenderingContext2D;
  private readonly tinta: (cor: Cor, opacidade?: number) => string;
  private readonly medidas: ReturnType<typeof alturas>;
  private readonly semente: number;

  constructor(private readonly p: Pincel, private readonly camera: Camera, private readonly b: Bloco, private readonly modo: Modo) {
    this.c = p.c;
    this.medidas = alturas(b, modo);
    this.semente = b.solo.id * 2.4;
    const [fundo, cinza] = [p.cor('pedra'), p.cor('sem-dado')];
    // Apagado, o bloco se mistura com o fundo em vez de ficar transparente: o que está atrás não aparece por ele
    this.tinta = (cor, opacidade) => emCss(misturar(fundo, misturar(cor, cinza, b.solo.offline ? 0.45 : 0), b.aceso), opacidade);
  }

  desenhar() {
    const { b, p, camera } = this;
    const { topo } = this.medidas;
    const [x, z, lado] = [b.x + FRESTA, b.z + FRESTA, 1 - 2 * FRESTA];
    if (b.solto > 0.01) this.sombraNoChao();
    const paredes = camera.paredes(x, z, lado);
    for (const parede of paredes) this.parede(parede);
    p.reto();
    if (this.marcaMinima > 0.3) this.nomeDaMinima(paredes);

    p.naFace(camera.ponto(x, topo, z), camera.ponto(x + lado, topo, z), camera.ponto(x, topo, z + lado));
    this.c.fillStyle = this.tinta(this.grama);
    this.c.fillRect(0, 0, 1, 1);
    this.c.strokeStyle = `rgb(255 255 255 / ${0.16 * b.aceso})`;
    this.c.lineWidth = 0.016;
    this.c.strokeRect(0.008, 0.008, 0.984, 0.984);
    this.deitadoNaGrama();
    p.reto();
    this.emPe();
  }

  private get grama() { return misturar(this.p.cor('grama'), this.p.cor('grama-regada'), this.b.rega); }
  private get marcaMinima() { return this.modo.marcaMinima && this.b.solo.umidade !== null ? this.b.solto * this.modo.detalhe : 0; }

  private sombraNoChao() {
    const { x, z, solto } = this.b;
    this.c.save();
    this.c.globalAlpha = 0.22 * solto;
    this.p.poligono(([[0.04, 0.04], [0.96, 0.04], [0.96, 0.96], [0.04, 0.96]] as Ponto[]).map(([a, b]) => this.camera.ponto(x + a, 0.001, z + b)), '#14161c');
    this.c.restore();
  }

  /** Uma parede, de baixo para cima: a água, a terra úmida encostada nela, a terra seca e a beirada da grama. */
  private parede({ de, ate, luz, qual }: ReturnType<Camera['paredes']>[number]) {
    const { c, p, b, camera, semente } = this;
    const { base, agua, terra } = this.medidas;
    const { detalhe } = this.modo;
    const t = p.tempo;
    const topo = agua + terra;
    const tom = (nome: string) => misturar(p.cor(nome), p.cor(`${nome}-clara`), luz);
    // As bordas da terra também dão a volta no bloco, para as quinas baterem
    const volta = (u: number, vezes: number, fase: number) => ondular(naVolta(qual, u), vezes, fase + semente * vezes);
    const linhaDagua = (u: number) => agua + b.rega * ondaNaFace(qual, u, t, semente);

    p.naFace(camera.ponto(de[0], base, de[1]), camera.ponto(ate[0], base, ate[1]), camera.ponto(de[0], base + 1, de[1]));
    c.fillStyle = this.tinta(tom('terra-seca'));
    c.fillRect(0, Math.max(0, agua - 0.04), 1.004, terra + 0.04);
    if (agua > 0.01) {
      c.fillStyle = this.tinta(tom('terra-molhada'));
      this.faixa((u) => agua + 0.14 - 0.04 * detalhe + detalhe * (0.018 * volta(u, 5, 1) + 0.01 * volta(u, 12, 2)), Math.max(0, agua - 0.04));
    }
    // A água da rega desce da grama, com a beirada mais clara na frente
    if (b.molho > 0.01) {
      for (const [parte, opacidade] of [[1, 0.45], [0.84, 0.9]]) {
        const desce = terra * Math.min(1, b.molho * 1.7) * parte;
        c.fillStyle = this.tinta(tom('terra-molhada'), opacidade);
        this.faixa((u) => topo - desce * (0.82 + 0.17 * volta(u, 4, t * 0.5) + 0.1 * volta(u, 11, -t * 0.35)), topo);
      }
    }
    this.pedras(qual);

    if (agua > 0.01) {
      const cor = misturar(misturar(b.cor, PRETO, 0.17), b.cor, luz);
      const fundo = c.createLinearGradient(0, agua, 0, 0);
      fundo.addColorStop(0, this.tinta(misturar(cor, BRANCO, 0.14)));
      fundo.addColorStop(1, this.tinta(misturar(cor, PRETO, 0.14)));
      c.fillStyle = fundo;
      this.faixa(linhaDagua, 0);
      c.beginPath();
      for (let n = 0; n <= PASSOS; n++) c.lineTo(n / PASSOS, linhaDagua(n / PASSOS) - 0.008);
      c.lineTo(1.004, linhaDagua(1) - 0.008);
      c.strokeStyle = this.tinta(misturar(cor, BRANCO, 0.55));
      c.lineWidth = 0.018;
      c.lineCap = 'butt';
      c.stroke();
      c.lineCap = 'round';
    }

    c.fillStyle = this.tinta(misturar(this.grama, PRETO, 0.16 - 0.08 * luz));
    this.faixa((u) => topo - 0.012 - detalhe * (0.023 + 0.012 * volta(u, 15, 3) + 0.008 * volta(u, 26, 1)), topo);

    if (this.marcaMinima > 0.05) {
      const y = (b.solo.minima / 100) * ALTO;
      c.beginPath();
      c.moveTo(0, y);
      c.lineTo(1, y);
      c.setLineDash([0.045, 0.035]);
      c.strokeStyle = `rgb(255 255 255 / ${0.9 * this.marcaMinima})`;
      c.lineWidth = 0.014;
      c.stroke();
      c.setLineDash([]);
    }
    if (b.rega > 0.01 && agua > 0.08) this.bolhas(de, ate, qual, linhaDagua);
  }

  /** O pedaço da parede entre uma linha ondulada e uma altura reta. Passa um fio da quina, para não abrir uma fresta. */
  private faixa(linha: (u: number) => number, ate: number) {
    const c = this.c;
    c.beginPath();
    c.moveTo(0, ate);
    for (let n = 0; n <= PASSOS; n++) c.lineTo(n / PASSOS, linha(n / PASSOS));
    c.lineTo(1.004, linha(1));
    c.lineTo(1.004, ate);
    c.closePath();
    c.fill();
  }

  private pedras(qual: number) {
    const { agua, terra } = this.medidas;
    const semente = (this.b.solo.id * 5.3 + qual * 17) * 7;
    this.c.fillStyle = `rgb(0 0 0 / ${0.13 * this.b.aceso * this.modo.detalhe ** 2})`;
    for (let n = 0; n < 6; n++) {
      const r = (j: number) => acaso(semente + n * 11 + j);
      this.c.beginPath();
      this.c.ellipse(0.05 + r(1) * 0.9, agua + 0.13 + r(2) * Math.max(0, terra - 0.2), 0.011 + r(3) * 0.008, 0.008 + r(4) * 0.005, 0, 0, 7);
      this.c.fill();
    }
  }

  /** Enquanto rega, bolhinhas sobem pela água até a linha dela, cada uma no seu ritmo, e somem ao chegar. */
  private bolhas(de: Ponto, ate: Ponto, qual: number, linhaDagua: (u: number) => number) {
    const { c, p, camera } = this;
    const { base } = this.medidas;
    const semente = this.b.solo.id * 5.3 + qual * 17;
    const forca = this.b.rega * this.b.aceso;
    const quantas = Math.round(5 + 6 * Math.min(1, Math.max(0, (camera.zoom - 45) / 90)));
    p.reto();
    c.save();
    c.fillStyle = c.strokeStyle = emCss(BRANCO);
    for (let n = 0; n < quantas; n++) {
      const r = (j: number) => acaso(semente + n * 13.7 + j);
      const anda = p.tempo / (1.9 + r(1) * 1.9) + r(2);
      const vez = Math.floor(anda);
      const q = anda - vez;
      const tamanho = (0.009 + 0.013 * r(3) ** 2) * (0.65 + 0.35 * q);
      const u = 0.07 + 0.86 * acaso(semente + n * 5.1 + vez * 3.3) + 0.012 * Math.sin(q * 11 + n);
      const chegada = linhaDagua(u) - 0.03 - tamanho;
      if (chegada < 0.06) continue;
      const y = 0.03 + (chegada - 0.03) * q ** 1.25;
      const [px, py] = camera.ponto(de[0] + (ate[0] - de[0]) * u, base + y, de[1] + (ate[1] - de[1]) * u);
      // No fim da subida, ela cresce um pouco e estoura
      const raio = Math.max(0.8, tamanho * camera.zoom) * (q > 0.89 ? 1 + (q - 0.89) * 3 : 1);
      const visivel = forca * Math.min(1, q * 6) * Math.min(1, (1 - q) * 9);
      c.globalAlpha = visivel * (raio > 1.5 ? 0.3 : 0.8);
      c.beginPath();
      c.arc(px, py, raio, 0, 7);
      c.fill();
      if (raio <= 1.5) continue;
      c.globalAlpha = visivel * 0.7;
      c.lineWidth = Math.min(1.1, raio * 0.3);
      c.stroke();
      c.beginPath();
      c.arc(px - raio * 0.32, py - raio * 0.34, raio * 0.22, 0, 7);
      c.fill();
    }
    c.restore();
  }

  private nomeDaMinima(paredes: ReturnType<Camera['paredes']>) {
    const { c, p, b } = this;
    const y = this.medidas.base + (b.solo.minima / 100) * ALTO;
    const [[x, onde]] = paredes.map(({ ate }) => this.camera.ponto(ate[0], y, ate[1])).sort((m, n) => n[0] - m[0]);
    c.save();
    c.globalAlpha = this.marcaMinima;
    c.font = '700 13px "Manrope Variable", sans-serif';
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    c.fillStyle = emCss(p.cor('tinta-suave'));
    c.strokeStyle = emCss(p.cor('pedra'));
    c.lineWidth = 4;
    for (const [n, texto] of ['mínima', `${b.solo.minima}%`].entries()) {
      c.strokeText(texto, x + 8, onde - 8 + 16 * n);
      c.fillText(texto, x + 8, onde - 8 + 16 * n);
    }
    c.restore();
  }

  /** Os canteiros, a terra molhada pelos bicos e a mangueira, no plano da grama. */
  private deitadoNaGrama() {
    const { c, p, b } = this;
    const cor = (nome: string) => this.tinta(p.cor(nome));
    c.globalAlpha = this.modo.detalhe;
    if (b.solo.planta) {
      c.fillStyle = cor('canteiro');
      for (const a of CANTEIROS) {
        c.beginPath();
        c.roundRect(a - 0.075, 0.045, 0.15, 0.91, 0.04);
        c.fill();
      }
    }
    if (b.solo.temIrrigador) {
      if (b.rega > 0.01) {
        c.fillStyle = emCss(misturar(p.cor('gota'), p.cor('gota-de-ph'), b.corretor), 0.2 * b.rega * b.aceso);
        for (const q of BICOS) {
          c.beginPath();
          c.arc(MANGUEIRA, q, 0.19, 0, 7);
          c.fill();
        }
      }
      c.beginPath();
      c.moveTo(MANGUEIRA, 0.98);
      c.lineTo(MANGUEIRA, 0.02);
      c.strokeStyle = cor('mangueira');
      c.lineWidth = 0.027;
      c.stroke();
      c.fillStyle = cor('gotejador');
      for (const q of BICOS) c.fillRect(MANGUEIRA - 0.027, q - 0.03, 0.054, 0.06);
    }
    c.globalAlpha = 1;
  }

  /** O que fica em pé na grama, de trás para a frente. Simplificar encolhe as seis plantas enquanto uma só cresce no meio. */
  private emPe() {
    const { c, p, b, camera } = this;
    const { topo } = this.medidas;
    const { solo, rega } = b;
    const { detalhe } = this.modo;
    const simples = 1 - detalhe;
    const zoom = camera.zoom;
    const unidade = zoom / LADO_DO_CUBO;
    const achatamento = camera.achatamento;
    const visivel = b.aceso * (solo.offline ? 0.6 : 1);

    if (solo.planta && simples > 0.01) {
      const [x, y] = camera.ponto(b.x + 0.5, topo, b.z + 0.5);
      c.globalAlpha = simples;
      c.fillStyle = this.tinta(p.cor('canteiro'));
      c.beginPath();
      c.ellipse(x, y, zoom * 0.27, zoom * 0.27 * achatamento, 0, 0, 7);
      c.fill();
    }

    const pecas: { frente: number; desenhar: () => void }[] = [];
    const por = (a: number, q: number, desenhar: (onde: Ponto) => void) =>
      pecas.push({ frente: camera.frente(a, q), desenhar: () => desenhar(camera.ponto(b.x + a, topo, b.z + q)) });

    const planta = solo.planta;
    if (planta) {
      if (simples > 0.02) por(0.5, 0.5, ([x, y]) => p.planta(planta, [x, y + zoom * 0.04], (zoom / 74) * simples));
      if (detalhe > 0.02) {
        for (const a of CANTEIROS) for (const [n, q] of [0.18, 0.5, 0.82].entries()) por(a, q, (onde) => p.planta(planta, onde, unidade * 1.14 * detalhe, n === 1));
      }
    } else {
      for (const [a, q] of [[0.62, 0.3], [0.52, 0.72], [0.14, 0.25], [0.13, 0.74]]) por(a, q, (onde) => this.capim(onde, unidade));
    }
    if (rega * simples > 0.01) {
      por(0.5, 0.52, (onde) => p.jato(onde, rega * simples, { quantas: 26, semente: 0, corretor: b.corretor, raio: zoom * 0.46, altura: zoom * 0.34, tamanho: Math.max(1.2, zoom * 0.013), achatamento }));
    }
    if (rega * detalhe > 0.01) {
      for (const q of BICOS) {
        por(MANGUEIRA, q, ([x, y]) => p.jato([x, y - 2], rega * detalhe, { quantas: 16, semente: q, corretor: b.corretor, raio: zoom * 0.25, altura: zoom * 0.2, tamanho: Math.max(1.1, zoom * 0.011), achatamento }));
      }
    }
    // Os sensores só aparecem de perto: de longe, seriam quinze pontinhos disputando com os números
    const dePerto = Math.max(b.solto, Math.min(1, Math.max(0, (camera.proximidade - 1.12) / 0.3))) * detalhe;
    if (dePerto > 0.02) {
      solo.sensores.forEach((s, n, { length }) => por(0.86, length === 1 ? 0.5 : 0.88 - (0.76 * n) / (length - 1), (onde) => {
        c.globalAlpha = visivel * dePerto;
        p.sensor(s.mede, s.semSinal, onde, unidade);
        c.globalAlpha = visivel;
      }));
    }

    c.globalAlpha = visivel;
    for (const peca of pecas.sort((m, n) => m.frente - n.frente)) peca.desenhar();
    c.globalAlpha = 1;
  }

  private capim([x, y]: Ponto, k: number) {
    const c = this.c;
    c.strokeStyle = this.tinta(this.p.cor('capim'));
    c.lineWidth = 2.6 * k;
    c.beginPath();
    for (const [dx, dy] of [[-6, -11], [2, -13], [7, -9]]) {
      c.moveTo(x, y);
      c.quadraticCurveTo(x + (dx * k) / 3, y + dy * k * 0.7, x + dx * k, y + dy * k);
    }
    c.stroke();
  }
}
