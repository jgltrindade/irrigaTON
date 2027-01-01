import { CORES_DO_PH } from '../componentes/escala-de-ph';
import { Bloco, DesenhoDoBloco, Modo, SOLTO, SoloNaCena, alturas, folgaDaEtiqueta } from './bloco';
import { Aproximacao, Camera, Ponto } from './camera';
import { Cor, corNaEscala, misturar } from './cores';
import { Terreno, arrumarTerreno, casaDoSolo } from './lugares';
import { Pincel } from './pincel';

export type Medida = 'umidade' | 'ph';

/** O que a pessoa escolheu ver. */
export interface Escolhas {
  aberto: number | null;
  /** A posição do setor em foco, ou nulo com a fazenda inteira. */
  setor: number | null;
  /** Os solos que passam no setor e no filtro; os outros ficam apagados. */
  acesos: ReadonlySet<number>;
  medida: Medida;
  simples: boolean;
  /** Quanto os botões ou a ficha cobrem do pé e do lado da cena, em px. */
  coberto: number;
  aoLado: number;
}

/** A fatia do pH que a altura mostra: de 3,5 a 9, onde quase todo solo fica. */
const nivelDoPh = (ph: number) => Math.max(0, Math.min(1, (ph - 3.5) / 5.5));

/** A fazenda inteira num canvas, que só redesenha enquanto algo se mexe. */
export class Cena {
  readonly camera = new Camera();
  private readonly pincel: Pincel;
  private setores: readonly (readonly SoloNaCena[])[] = [];
  private terreno: Terreno = { lugares: [], largura: 1, fundo: 1 };
  private readonly blocos = new Map<number, Bloco>();
  private escolhas: Escolhas = { aberto: null, setor: null, acesos: new Set(), medida: 'umidade', simples: false, coberto: 0, aoLado: 0 };
  private readonly modo: Modo = { detalhe: 1, nasce: 0, marcaMinima: true };
  private tela = { largura: 1, altura: 1 };
  /** O enquadramento segue o solo aberto até a pessoa mexer nele. */
  private segue = false;
  private comecou = false;
  private pedido = 0;
  private antes = 0;
  private mexendo = false;
  private readonly semMovimento = matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(tela: HTMLCanvasElement, contexto: CanvasRenderingContext2D, private readonly aoDesenhar: () => void) {
    this.pincel = new Pincel(tela, contexto);
  }

  // ---- o que chega de fora

  receber(setores: readonly (readonly SoloNaCena[])[]) {
    const mudouDeLugar = setores.map((s) => s.map((x) => x.id)).join('|') !== this.setores.map((s) => s.map((x) => x.id)).join('|');
    this.setores = setores;
    if (mudouDeLugar) this.terreno = arrumarTerreno(setores.map((s) => s.length));

    const todos = new Set(setores.flat().map((s) => s.id));
    for (const id of this.blocos.keys()) if (!todos.has(id)) this.blocos.delete(id);
    setores.forEach((solos, i) => solos.forEach((solo, n) => {
      const casa = casaDoSolo(this.terreno.lugares[i], n);
      const bloco = this.blocos.get(solo.id);
      if (bloco) Object.assign(bloco, { solo, ...casa });
      else this.blocos.set(solo.id, { solo, ...casa, nivel: this.nivel(solo), cor: this.cor(solo), rega: 0, corretor: 0, molho: 0, solto: 0, aceso: 1 });
    }));
    if (mudouDeLugar) this.enquadrar();
    this.pedir();
  }

  escolher(novas: Escolhas) {
    const antigas = this.escolhas;
    this.escolhas = novas;
    this.modo.marcaMinima = novas.medida === 'umidade';
    this.medirCamera();
    if (novas.aberto !== antigas.aberto || novas.setor !== antigas.setor) this.olhar();
    else this.camera.reenquadrar();
    this.pedir();
  }

  medir() {
    this.tela = this.pincel.medir();
    this.enquadrar();
    this.pedir();
  }

  /** As cores do tema mudaram. */
  repintar() {
    this.pincel.esquecerCores();
    this.pedir();
  }

  parar() { cancelAnimationFrame(this.pedido); }

  // ---- os gestos e os botões

  girar(dx: number, dy: number) { this.camera.girar(dx, dy); this.pedir(); }
  soltar() { this.camera.soltar(); this.pedir(); }
  girarUmQuarto() { this.camera.girarUmQuarto(); this.pedir(); }
  levar(dx: number, dy: number) { this.segue = false; this.camera.deslocar(dx, dy); this.pedir(); }
  aproximar(vezes: number, deslizando = false) { this.segue = false; this.camera.aproximar(vezes, deslizando); this.pedir(); }
  verTudo() { this.segue = false; this.camera.verTudo(); this.pedir(); }

  // ---- o que a tela pergunta

  /** Onde vai a etiqueta de um solo, em px, e quem fica na frente de quem. */
  etiqueta(id: number): { x: number; y: number; ordem: number } | null {
    const b = this.blocos.get(id);
    if (!b) return null;
    const [x, y] = this.camera.ponto(b.x + 0.5, alturas(b, this.modo).topo + folgaDaEtiqueta(b, this.modo), b.z + 0.5);
    return { x, y, ordem: 500 + Math.round(this.camera.frente(b.x, b.z) * 10) };
  }

  /** O solo desenhado num ponto da tela: o da frente, se houver mais de um. */
  solo(x: number, y: number): number | null {
    for (const b of this.emOrdem().reverse()) {
      const { base, topo } = alturas(b, this.modo);
      const ponto = (altura: number) => ([a, c]: Ponto) => this.camera.ponto(a, altura, c);
      const faces = [
        ([[b.x, b.z], [b.x + 1, b.z], [b.x + 1, b.z + 1], [b.x, b.z + 1]] as Ponto[]).map(ponto(topo)),
        ...this.camera.paredes(b.x, b.z, 1).map(({ de, ate }) => [...[de, ate].map(ponto(topo)), ...[ate, de].map(ponto(base))]),
      ];
      if (faces.some((f) => dentro(f, x, y))) return b.solo.id;
    }
    return null;
  }

  // ---- o enquadramento

  private medirCamera() {
    const { coberto, aoLado } = this.escolhas;
    this.camera.medir({ ...this.tela, coberto, aoLado }, this.terreno);
  }

  /** O terreno ou a tela mudaram de tamanho: a câmera vai direto para o lugar. Na primeira vez, chega girando. */
  private enquadrar() {
    this.medirCamera();
    if (this.tela.largura < 2 || !this.blocos.size) return;
    this.olhar();
    this.camera.pular(this.comecou || this.semMovimento ? 0 : -0.5);
    this.comecou = true;
  }

  private olhar() {
    const { aberto, setor } = this.escolhas;
    const b = aberto === null ? null : this.blocos.get(aberto);
    const lugar = setor === null ? null : this.terreno.lugares[setor];
    this.segue = !!b;
    if (b) this.camera.verSolo(b.x, b.z, SOLTO, this.alturaDe(b));
    else if (lugar) this.camera.verArea(lugar.x, lugar.z, lugar.colunas, lugar.fileiras);
    else this.camera.verTudo();
  }

  private alturaDe(b: Bloco) {
    const { agua, terra } = alturas(b, this.modo);
    return agua + terra;
  }

  // ---- o tempo

  private pedir() {
    if (!this.pedido) this.pedido = requestAnimationFrame((agora) => this.quadro(agora));
  }

  private quadro(agora: number) {
    this.pedido = 0;
    this.mexendo = false;
    const dt = this.antes ? Math.min(0.05, (agora - this.antes) / 1000) : 0.016;
    this.pincel.tempo += dt;
    this.andar(dt);
    this.pincel.limpar();
    this.desenhar();
    this.aoDesenhar();
    this.antes = this.mexendo ? agora : 0;
    if (this.mexendo && !this.semMovimento) this.pedir();
  }

  private andar(dt: number) {
    const ir: Aproximacao = (de, ate, ritmo, folga = 0.001) => {
      if (this.semMovimento || Math.abs(ate - de) <= folga) return ate;
      this.mexendo = true;
      return de + (ate - de) * (1 - Math.exp(-dt * ritmo));
    };
    const { aberto, acesos, simples } = this.escolhas;
    this.modo.detalhe = ir(this.modo.detalhe, simples ? 0 : 1, 6, 0.004);
    this.modo.nasce = ir(this.modo.nasce, 1, 2.4);

    for (const b of this.blocos.values()) {
      const { solo } = b;
      const cor = this.cor(solo);
      b.nivel = ir(b.nivel, this.nivel(solo), 3.2);
      b.cor = [ir(b.cor[0], cor[0], 7, 0.6), ir(b.cor[1], cor[1], 7, 0.6), ir(b.cor[2], cor[2], 7, 0.6)];
      b.rega = ir(b.rega, solo.regando ? 1 : 0, 4);
      // Ao desligar, a cor fica até os jatos secarem
      if (solo.regando) b.corretor = ir(b.corretor, solo.corrigindo ? 1 : 0, 6);
      b.molho = ir(b.molho, solo.regando ? solo.progresso ?? 0.5 : 0, solo.regando ? 1.6 : 0.8, 0.004);
      b.solto = ir(b.solto, solo.id === aberto ? 1 : 0, 7);
      b.aceso = ir(b.aceso, (aberto === null ? acesos.has(solo.id) : solo.id === aberto) ? 1 : 0.2, 8);
      // A água e os jatos correm enquanto durar a rega
      if (b.rega > 0) this.mexendo = true;
    }
    const b = aberto === null ? null : this.blocos.get(aberto);
    if (this.segue && b) this.camera.acompanhar(SOLTO, this.alturaDe(b));
    this.camera.andar(ir);
  }

  private valor(solo: SoloNaCena) { return this.escolhas.medida === 'umidade' ? solo.umidade : solo.ph; }

  private nivel(solo: SoloNaCena): number {
    const valor = this.valor(solo);
    if (valor === null) return 0;
    return this.escolhas.medida === 'umidade' ? valor / 100 : nivelDoPh(valor);
  }

  private cor(solo: SoloNaCena): Cor {
    const valor = this.valor(solo);
    if (valor === null) return this.pincel.cor('sem-dado');
    if (this.escolhas.medida === 'ph') return corNaEscala(CORES_DO_PH, valor);
    const qual = solo.regando && solo.corrigindo ? '-de-ph' : '';
    return misturar(this.pincel.cor(`agua-rasa${qual}`), this.pincel.cor(`agua-cheia${qual}`), Math.min(1, Math.max(0, (valor - 20) / 55)));
  }

  // ---- o desenho

  /** De trás para a frente, com o aberto por cima de todos. */
  private emOrdem(): Bloco[] {
    return [...this.blocos.values()].sort((a, b) =>
      Number(a.solto > 0.01) - Number(b.solto > 0.01) || this.camera.frente(a.x, a.z) - this.camera.frente(b.x, b.z));
  }

  private desenhar() {
    this.chao();
    for (const b of this.emOrdem()) new DesenhoDoBloco(this.pincel, this.camera, b, this.modo).desenhar();
  }

  /** Uma base clara embaixo de cada setor: é ela que junta os solos dele. */
  private chao() {
    const p = this.pincel;
    const SOBRA = 0.13;
    const bases = this.terreno.lugares
      .map((l, i) => ({ l, aceso: Math.max(0.2, ...this.setores[i].map((s) => this.blocos.get(s.id)!.aceso)) }))
      .sort((a, b) => this.camera.frente(a.l.x + a.l.colunas / 2, a.l.z + a.l.fileiras / 2) - this.camera.frente(b.l.x + b.l.colunas / 2, b.l.z + b.l.fileiras / 2));
    for (const { l, aceso } of bases) {
      const [x0, x1, z0, z1] = [l.x - SOBRA, l.x + l.colunas + SOBRA, l.z - SOBRA, l.z + l.fileiras + SOBRA];
      const quinas = (altura: number) => ([[x0, z0], [x1, z0], [x1, z1], [x0, z1]] as Ponto[]).map(([x, z]) => this.camera.ponto(x, altura, z));
      const cima = misturar(p.cor('pedra'), p.cor('painel'), 0.35 + 0.65 * aceso);
      const borda = this.camera.zoom * 0.14;
      p.placa(quinas(-0.09), misturar(cima, p.cor('lado-da-base'), 0.55), borda, 0.18 * aceso);
      p.placa(quinas(0), cima, borda);
    }
  }
}

/** Se um ponto está dentro de um polígono. */
function dentro(poligono: readonly Ponto[], x: number, y: number): boolean {
  let sim = false;
  poligono.forEach(([ax, ay], i) => {
    const [bx, by] = poligono[(i || poligono.length) - 1];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) sim = !sim;
  });
  return sim;
}
