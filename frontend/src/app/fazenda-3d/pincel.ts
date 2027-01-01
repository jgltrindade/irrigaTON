import { NomeDaPlanta, desenhoDaPlanta } from '../componentes/plantas';
import { Grandeza } from '../dados/modelos';
import { Ponto } from './camera';
import { Cor, acaso, emCss, lerCor, misturar } from './cores';

/** O canvas com as cores do tema e as peças que o cubo dos cards também tem: plantas, sensores e jatos. */
export class Pincel {
  tempo = 0;
  private escala = 1;
  private readonly cores = new Map<string, Cor>();
  private readonly carimbos = new Map<string, HTMLCanvasElement>();
  private readonly caminhos = new Map<string, Path2D>();

  constructor(private readonly tela: HTMLCanvasElement, readonly c: CanvasRenderingContext2D) {}

  /** Acompanha o tamanho do canvas na página. Acima de 2 pontos por px, a diferença não se vê e só pesa. */
  medir(): { largura: number; altura: number } {
    const { width: largura, height: altura } = this.tela.getBoundingClientRect();
    this.escala = Math.min(2, devicePixelRatio || 1);
    this.tela.width = Math.round(largura * this.escala);
    this.tela.height = Math.round(altura * this.escala);
    return { largura, altura };
  }

  limpar() {
    this.reto();
    this.c.clearRect(0, 0, this.tela.width, this.tela.height);
    this.c.lineCap = this.c.lineJoin = 'round';
  }

  /** O tema mudou: as cores são lidas de novo. */
  esquecerCores() {
    this.cores.clear();
    this.carimbos.clear();
  }

  /** Uma variável do styles.css, sem os dois traços. */
  cor(nome: string): Cor {
    let cor = this.cores.get(nome);
    if (!cor) this.cores.set(nome, (cor = lerCor(getComputedStyle(document.documentElement).getPropertyValue(`--${nome}`))));
    return cor;
  }

  /** De volta ao desenho direto na tela, em px. */
  reto() { this.c.setTransform(this.escala, 0, 0, this.escala, 0, 0); }

  /** O que vier é desenhado deitado numa face: (0, 0) fica em `o`, (1, 0) em `u` e (0, 1) em `v`. */
  naFace(o: Ponto, u: Ponto, v: Ponto) {
    const e = this.escala;
    this.c.setTransform((u[0] - o[0]) * e, (u[1] - o[1]) * e, (v[0] - o[0]) * e, (v[1] - o[1]) * e, o[0] * e, o[1] * e);
  }

  poligono(pontos: readonly Ponto[], cor: string) {
    const c = this.c;
    c.beginPath();
    for (const [x, y] of pontos) c.lineTo(x, y);
    c.closePath();
    c.fillStyle = cor;
    c.fill();
  }

  /** Uma forma com os cantos redondos e uma sombra embaixo, para o chão de cada setor. */
  placa(pontos: readonly Ponto[], cor: Cor, borda: number, sombra = 0) {
    const c = this.c;
    c.save();
    c.lineWidth = borda;
    c.strokeStyle = emCss(cor);
    if (sombra) {
      c.shadowColor = emCss(this.cor('sombra-do-chao'), sombra);
      c.shadowBlur = 18 * this.escala;
      c.shadowOffsetY = 8 * this.escala;
    }
    this.poligono(pontos, emCss(cor));
    c.stroke();
    c.restore();
  }

  /** Uma planta em pé. `k` é quantos px tem a unidade do desenho. Fica guardada pronta, para muitas caberem num quadro. */
  planta(nome: NomeDaPlanta, [x, y]: Ponto, k: number, virada = false) {
    const c = this.c;
    const pronta = this.carimbo(nome, Math.max(1, Math.round(k * this.escala * 12)) / 12);
    c.save();
    c.translate(x, y);
    if (virada) c.scale(-1, 1);
    c.drawImage(pronta, -36 * k, -60 * k, 72 * k, 74 * k);
    c.restore();
  }

  private carimbo(nome: NomeDaPlanta, k: number): HTMLCanvasElement {
    const chave = `${nome} ${k}`;
    const guardado = this.carimbos.get(chave);
    if (guardado) return guardado;
    const folha = document.createElement('canvas');
    folha.width = Math.ceil(72 * k);
    folha.height = Math.ceil(74 * k);
    const c = folha.getContext('2d')!;
    const { tracos, escala } = desenhoDaPlanta(nome);
    c.setTransform(k * escala, 0, 0, k * escala, 36 * k, 60 * k);
    c.lineCap = c.lineJoin = 'round';
    for (const t of tracos) {
      let caminho = this.caminhos.get(t.d);
      if (!caminho) this.caminhos.set(t.d, (caminho = new Path2D(t.d)));
      const cor = emCss(this.cor(`planta-${t.cor}`));
      if (t.linha) {
        c.strokeStyle = cor;
        c.lineWidth = t.linha;
        c.stroke(caminho);
      } else {
        c.fillStyle = cor;
        c.fill(caminho);
      }
    }
    // Aproximar com os dedos passa por muitos tamanhos: os antigos não fazem falta
    if (this.carimbos.size > 120) this.carimbos.clear();
    this.carimbos.set(chave, folha);
    return folha;
  }

  /** O sensor fincado na grama: azul com a gota na umidade, roxo no pH, cinza com a luz vermelha sem sinal. */
  sensor(mede: Grandeza, semSinal: boolean, [x, y]: Ponto, k: number) {
    const c = this.c;
    const cor = (nome: string) => emCss(this.cor(nome));
    const ph = mede === 'Ph';
    c.save();
    c.translate(x, y);
    c.scale(k, k);
    c.fillStyle = 'rgb(11 26 16 / 0.2)';
    c.beginPath();
    c.ellipse(0, 0, 12, 5, 0, 0, 7);
    c.fill();
    c.fillStyle = cor('sensor-ponta');
    for (const a of ph ? [-3] : [-7.5, 2.5]) c.fillRect(a, -16, 5.5, 16);
    c.fillStyle = semSinal ? cor('sensor-sem-sinal') : cor(ph ? 'ph' : 'agua');
    c.beginPath();
    c.roundRect(-13, -41, 26, 28, 9);
    c.fill();
    c.fillStyle = semSinal ? '#fff' : cor(ph ? 'painel' : 'sobre-agua');
    if (ph) {
      c.font = '800 14px "Manrope Variable", sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'alphabetic';
      c.fillText('pH', 0, -22);
    } else {
      c.beginPath();
      c.moveTo(0, -36);
      c.lineTo(5.4, -26.7);
      c.arc(0, -23.4, 6.4, -0.55, Math.PI + 0.55);
      c.closePath();
      c.fill();
    }
    c.fillStyle = cor(semSinal ? 'critico' : 'sensor-luz');
    c.strokeStyle = cor('painel');
    c.lineWidth = 1.8;
    c.beginPath();
    c.arc(12, -39, 4.2, 0, 7);
    c.fill();
    c.stroke();
    c.restore();
  }

  /** As gotas que um bico joga em volta. Em px: até onde vão, quanto sobem e o tamanho de cada uma. */
  jato([x, y]: Ponto, forca: number, gotas: { quantas: number; semente: number; corretor: number; raio: number; altura: number; tamanho: number; achatamento: number }) {
    const c = this.c;
    c.save();
    c.globalAlpha *= forca;
    const [gota, respingo] = ['gota', 'jato'].map((nome) => emCss(misturar(this.cor(nome), this.cor(`${nome}-de-ph`), gotas.corretor)));
    for (let i = 0; i < gotas.quantas; i++) {
      const t = (this.tempo * 1.2 + i / gotas.quantas + gotas.semente) % 1;
      const longe = gotas.raio * t * (0.75 + 0.25 * acaso(i));
      const sobe = gotas.altura * 4 * t * (1 - t) * (i % 2 ? 1 : 0.7);
      c.fillStyle = i % 3 ? gota : respingo;
      c.beginPath();
      c.ellipse(x + Math.cos(i * 2.4) * longe, y - sobe + Math.sin(i * 2.4) * longe * gotas.achatamento, gotas.tamanho, gotas.tamanho * 1.35, 0, 0, 7);
      c.fill();
    }
    c.restore();
  }
}
