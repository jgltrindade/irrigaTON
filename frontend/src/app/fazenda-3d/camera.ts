export type Ponto = [number, number];
/** Leva um valor até o destino aos poucos: o valor de agora, o destino, o ritmo e a folga em que já chegou. */
export type Aproximacao = (de: number, ate: number, ritmo: number, folga?: number) => number;

const QUINA = Math.PI / 4;
const QUARTO = Math.PI / 2;
const MAIS_PERTO = 230;
/** O respiro em cima da cena, em px. */
const TOPO = 12;
/** Quanto os blocos e as etiquetas sobem acima do chão, na conta de caber na tela. */
const ALTO = 1.7;

/** O tamanho da cena e o que os botões ou a ficha cobrem dela, no pé e do lado direito, em px. */
export interface Tela { largura: number; altura: number; coberto: number; aoLado: number }
interface Vista { giro: number; altura: number; zoom: number; x: number; y: number; z: number }

/**
 * De onde se vê a fazenda. Projeção sem perspectiva, como no cubo dos cards: um solo lá atrás tem o mesmo tamanho
 * de um na frente, e as alturas se comparam. `zoom` é quantos px tem o lado de um solo.
 */
export class Camera {
  private agora: Vista = { giro: QUINA, altura: 0.72, zoom: 50, x: 0, y: 0.5, z: 0 };
  private destino: Vista = { ...this.agora };
  private tela: Tela = { largura: 1, altura: 1, coberto: 0, aoLado: 0 };
  private terreno = { largura: 1, fundo: 1 };
  /** O meio do que está à vista, em px: abre espaço quando a ficha cobre um pedaço da cena. */
  private meio: Ponto = [0, 0];
  private embalo = 0;
  private tudo = true;

  /** Ainda no enquadramento da fazenda toda. */
  get inteira() { return this.tudo; }
  get zoom() { return this.agora.zoom; }
  get centro() { return { x: this.agora.x, z: this.agora.z }; }
  /** Quanto o chão aparece: 0 visto de lado, 1 visto de cima. */
  get achatamento() { return Math.sin(this.agora.altura); }
  /** Quantas vezes mais perto do que com a fazenda inteira na tela. */
  get proximidade() { return this.agora.zoom / this.zoomDaFazenda(); }

  /** Na fazenda inteira, os blocos vizinhos ficam perto demais para os nomes, por maiores que apareçam numa tela larga. */
  nomesCabem(solos: number) {
    return this.proximidade >= 1.32 || (this.agora.zoom >= 96 && (!this.tudo || solos <= 4));
  }

  medir(tela: Tela, terreno: { largura: number; fundo: number }) {
    this.tela = tela;
    this.terreno = terreno;
  }

  /** Vai direto para o destino, sem passear: ao abrir ou ao mudar o tamanho da tela. */
  pular(giroAMais = 0) {
    this.agora = { ...this.destino, giro: this.destino.giro + giroAMais };
    this.meio = this.meioLivre();
  }

  andar(ir: Aproximacao) {
    const [a, d] = [this.agora, this.destino];
    for (const eixo of ['giro', 'altura', 'x', 'y', 'z'] as const) a[eixo] = ir(a[eixo], d[eixo], 5.5);
    a.zoom = ir(a.zoom, d.zoom, 5.5, 0.05);
    const [x, y] = this.meioLivre();
    this.meio = [ir(this.meio[0], x, 7, 0.3), ir(this.meio[1], y, 7, 0.3)];
  }

  // ---- para onde olhar

  verTudo() {
    this.tudo = true;
    Object.assign(this.destino, { x: this.terreno.largura / 2, y: 0.5, z: this.terreno.fundo / 2, altura: 0.72 });
    this.destino.zoom = this.zoomDaFazenda();
  }

  /** Um setor inteiro, pelo retângulo que ele ocupa. */
  verArea(x: number, z: number, largura: number, fundo: number) {
    this.tudo = false;
    Object.assign(this.destino, { x: x + largura / 2, y: 0.6, z: z + fundo / 2, altura: 0.66 });
    const [s, c] = this.lados();
    this.destino.zoom = Math.min(150, (this.livreDeLado() - 40) / (largura * c + fundo * s + 0.15), this.livre() / ((largura * s + fundo * c) * Math.sin(0.66) + ALTO * Math.cos(0.66)));
  }

  /** Um solo só, solto do chão até `base`. */
  verSolo(x: number, z: number, base: number, altura: number) {
    this.tudo = false;
    Object.assign(this.destino, { x: x + 0.5, z: z + 0.5, altura: 0.58 });
    this.acompanhar(base, altura);
  }

  /** A água subindo não empurra as plantas para fora da tela: o enquadramento segue a altura do solo aberto. */
  acompanhar(base: number, altura: number) {
    this.destino.y = base + altura / 2 + 0.14;
    this.destino.zoom = Math.min(165, this.livreDeLado() * 0.42, (this.livre() - 8) / (altura * 0.84 + 1.2));
  }

  // ---- a mão da pessoa: vale na hora, e só o embalo continua depois

  girar(dx: number, dy: number) {
    for (const v of [this.agora, this.destino]) {
      v.giro -= dx * 0.0075;
      v.altura = Math.max(0.45, Math.min(1.1, v.altura + dy * 0.0045));
    }
    this.embalo = this.embalo * 0.6 + dx * 0.4;
    this.reenquadrar();
  }

  soltar() {
    this.destino.giro -= Math.max(-28, Math.min(28, this.embalo)) * 0.03;
    this.embalo = 0;
    this.reenquadrar();
  }

  girarUmQuarto() {
    this.destino.giro = QUINA + (Math.round((this.destino.giro - QUINA) / QUARTO) + 1) * QUARTO;
    this.reenquadrar();
  }

  deslocar(dx: number, dy: number) {
    this.tudo = false;
    const a = this.agora;
    const [lado, frente] = [-dx / a.zoom, -dy / (a.zoom * this.achatamento)];
    const [s, c] = [Math.sin(a.giro), Math.cos(a.giro)];
    const ficar = (v: number, ate: number) => Math.max(-0.4, Math.min(ate + 0.4, v));
    a.x = this.destino.x = ficar(a.x + lado * c + frente * s, this.terreno.largura);
    a.z = this.destino.z = ficar(a.z - lado * s + frente * c, this.terreno.fundo);
  }

  /** Com os dedos, o zoom vai na hora; com o botão, desliza até lá. */
  aproximar(vezes: number, deslizando = false) {
    this.tudo = false;
    const de = deslizando ? this.destino : this.agora;
    const zoom = Math.max(this.zoomDaFazenda() * 0.85, Math.min(MAIS_PERTO, de.zoom * vezes));
    this.destino.zoom = zoom;
    if (!deslizando) this.agora.zoom = zoom;
  }

  // ---- do terreno para a tela

  ponto(x: number, y: number, z: number): Ponto {
    const a = this.agora;
    const [s, c] = [Math.sin(a.giro), Math.cos(a.giro)];
    const [dx, dz] = [x - a.x, z - a.z];
    return [
      this.meio[0] + (dx * c - dz * s) * a.zoom,
      this.meio[1] + ((dx * s + dz * c) * Math.sin(a.altura) - (y - a.y) * Math.cos(a.altura)) * a.zoom,
    ];
  }

  /** Quanto um ponto está perto de quem olha: quem tem mais é desenhado por cima. */
  frente(x: number, z: number) {
    return (x - this.terreno.largura / 2) * Math.sin(this.agora.giro) + (z - this.terreno.fundo / 2) * Math.cos(this.agora.giro);
  }

  /** As paredes viradas para quem olha: as pontas da esquerda e da direita, a luz de 0 a 1 e qual das quatro é. */
  paredes(x: number, z: number, lado: number): { de: Ponto; ate: Ponto; luz: number; qual: number }[] {
    const quinas: Ponto[] = [[x, z], [x + lado, z], [x + lado, z + lado], [x, z + lado]];
    const [s, c] = [Math.sin(this.agora.giro), Math.cos(this.agora.giro)];
    return ([[0, -1], [1, 0], [0, 1], [-1, 0]] as Ponto[])
      .map(([dx, dz], qual) => ({ de: quinas[(qual + 1) % 4], ate: quinas[qual], luz: (dx * c - dz * s + 1) / 2, qual, virada: dx * s + dz * c }))
      .filter((p) => p.virada > 0.001);
  }

  private lados(): [number, number] { return [Math.abs(Math.sin(this.destino.giro)), Math.abs(Math.cos(this.destino.giro))]; }
  private livre() { return Math.max(60, this.tela.altura - this.tela.coberto - TOPO); }
  private livreDeLado() { return Math.max(60, this.tela.largura - this.tela.aoLado); }
  private meioLivre(): Ponto { return [this.livreDeLado() / 2, TOPO + this.livre() / 2]; }

  private zoomDaFazenda() {
    const [s, c] = this.lados();
    const { largura, fundo } = this.terreno;
    const altura = this.destino.altura;
    return Math.min(
      (this.livreDeLado() - 12) / (largura * c + fundo * s + 0.1),
      (this.livre() - 16) / ((largura * s + fundo * c) * Math.sin(altura) + ALTO * Math.cos(altura)),
      140,
    );
  }

  /** A fazenda inteira continua cabendo depois de girar ou de a tela mudar, na inclinação em que está. */
  reenquadrar() {
    if (this.tudo) this.destino.zoom = this.zoomDaFazenda();
  }
}
