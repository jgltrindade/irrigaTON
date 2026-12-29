/**
 * O movimento da água dentro do cubo de terra (CuboDeTerra), quadro a quadro, sem nada de Angular.
 *
 * São duas bordas que se encontram: o nível (a linha azul), que ondula e sobe com a leitura, e a frente
 * da rega, que desce da grama em dedos, como a água se infiltra na terra. A terra molhada pelas duas tem
 * a mesma cor, e a frente termina um pouco abaixo da linha: quando se encontram, não sobra emenda. A linha
 * ainda se ergue de leve onde a frente está chegando. Quando a rega acaba, a parte de cima seca descendo,
 * até a água sumir dentro da linha.
 *
 * A água que enche o bloco atrás do cubo também sobe dentro da terra, na mesma altura, e para na linha:
 * o solo só guarda água até a umidade dele. Quando a rega acaba, as duas escoam juntas.
 */

/** As medidas do cubo: o meio e o topo do desenho, a meia largura e a meia altura da grama, a fundura das faces. */
export interface MedidasDoCubo {
  cx: number;
  topo: number;
  meiaLargura: number;
  meiaAltura: number;
  profundidade: number;
}

/**
 * O bloco que enche de água atrás do cubo, em unidades do desenho: a altura dele, e quanto o fundo dele
 * fica abaixo das pontas de baixo dos lados do cubo.
 */
export interface CaixaDaAgua {
  altura: number;
  abaixo: number;
}

export interface EstadoDoSolo {
  umidade: number | null;
  regando: boolean;
  /** Quanto da rega já passou, de 0 a 1; nulo quando não se sabe a duração. */
  progresso: number | null;
}

/** Os caminhos de um quadro; em cada par, a face esquerda e a direita. */
export interface QuadroDaAgua {
  linha: string;
  molhada: readonly [string, string];
  /** Uma camada por item de CAMADAS_DA_FRENTE. */
  encharcada: readonly (readonly [string, string])[];
  /** A água que sobe na terra, nas duas faces: a de trás, mais alta e mais fraca, e a da frente. */
  subindo: readonly [string, string];
}

const QUANTAS_CAMADAS = 11;
const FOLGA_MAXIMA = 13;
/**
 * A borda da frente é macia: camadas iguais, cada uma um pouco maior e mais fraca que a de dentro. Somadas,
 * elas escurecem a terra em passos iguais, até a última, que é opaca. folga em unidades do desenho.
 */
export const CAMADAS_DA_FRENTE = Array.from({ length: QUANTAS_CAMADAS }, (_, i) => ({
  folga: FOLGA_MAXIMA * (1 - i / (QUANTAS_CAMADAS - 1)),
  opacidade: 1 / (QUANTAS_CAMADAS - i),
}));

type Ponto = [number, number];

const TAU = Math.PI * 2;
const PONTOS_POR_FACE = 14;
/** A frente começa escondida acima da grama e termina escondida abaixo da linha. */
const ANTES_DA_GRAMA = 26;
const ALEM_DA_LINHA = 24;
/** Com esta parte da rega, a frente já entrou inteira na linha. */
const FIM_DA_DESCIDA = 0.8;
/** Sem saber a duração, a frente desce neste tempo. */
const DESCIDA_SEM_DURACAO_S = 8;
/** Depois da rega: uma pausa, e a água escorre para dentro da linha. */
const PAUSA_S = 0.3;
const SECAGEM_S = 2.8;
const ALTURA_DA_ONDA = 4.6;
/** A face esquerda passa um fio por baixo da direita, para a terra seca não aparecer na quina. */
const SOBRA_NA_QUINA = 0.8;

/** A linha nunca passa daqui para fora da face: é meia grossura dela. */
const MARGEM_DA_LINHA = 1.7;
/** Perto da margem, a linha encosta de leve, em vez de bater nela. */
const MACIEZ = 2;

/** O bloco nunca começa vazio, enche em passos de um segundo e escoa neste tempo: igual ao CSS dele. */
const CHEIO_NO_COMECO = 0.05;
const PASSO_DO_BLOCO_S = 1;
const ESPERA_PARA_ESCOAR_S = 0.4;
const ESCOAMENTO_S = 1.4;
/** Quanto a camada de trás da água na terra passa da frente. */
const CAMADA_DE_TRAS = 5;

const limitar = (x: number) => Math.max(0, Math.min(1, x));
const suave = (x: number) => x * x * (3 - 2 * x);
/** Rápida no começo e cada vez mais lenta: é assim que a água entra na terra, e o encontro fica manso. */
const infiltrar = (x: number) => 1 - (1 - x) ** 1.6;
/** A curva cubic-bezier(0.5, 0, 0.25, 1), a do escoamento do bloco. */
const escoar = (x: number) => {
  if (x >= 1) return 1;
  let [de, ate] = [0, 1];
  for (let i = 0; i < 16; i++) {
    const s = (de + ate) / 2;
    if (1.5 * (1 - s) ** 2 * s + 0.75 * (1 - s) * s ** 2 + s ** 3 < x) de = s;
    else ate = s;
  }
  return suave(de);
};
/** Quanto andar até o alvo em dt segundos; vale para qualquer dt, mesmo num quadro atrasado. */
const passo = (dt: number, constante: number) => 1 - Math.exp(-dt / constante);
const n = (x: number) => Math.round(x * 100) / 100;

/** Uma curva suave pelos pontos (Catmull-Rom em Bézier), sem o M do começo. */
function curva(p: readonly Ponto[]): string {
  let d = `${n(p[0][0])} ${n(p[0][1])}`;
  for (let i = 0; i < p.length - 1; i++) {
    const a = p[i - 1] ?? p[i];
    const b = p[i];
    const c = p[i + 1];
    const e = p[i + 2] ?? c;
    d += `C${n(b[0] + (c[0] - a[0]) / 6)} ${n(b[1] + (c[1] - a[1]) / 6)}` +
      ` ${n(c[0] - (e[0] - b[0]) / 6)} ${n(c[1] - (e[1] - b[1]) / 6)} ${n(c[0])} ${n(c[1])}`;
  }
  return d;
}

export class AguaDoCubo {
  private estado: EstadoDoSolo = { umidade: null, regando: false, progresso: null };
  /** O nível, em unidades acima da base, e a velocidade dele. */
  private nivel: number | null = null;
  private velocidade = 0;
  /** 0 com a água parada, 1 com ela ondulando. */
  private agitacao = 0;
  /** Se há água da rega na terra acima da linha. */
  private molhando = false;
  private descida = 0;
  private frente = -ANTES_DA_GRAMA;
  private secagem = 0;
  private desdeQueParou = 0;
  private regandoHa = 0;
  /** O progresso chega de segundo em segundo; entre um e outro, ele segue no ritmo dos dois últimos. */
  private ritmo = 0;
  private desdeOProgresso = 0;
  /** Quanto o bloco de trás está cheio, de 0 a 1: de onde saiu, para onde vai e há quanto tempo. */
  private cheio = { de: 0, para: 0, ha: 0 };

  /** t em segundos: cada cubo começa num ponto diferente, para dois cubos não ondularem juntos. */
  constructor(
    private readonly medidas: MedidasDoCubo,
    private t = 0,
    public caixa: CaixaDaAgua = { altura: medidas.profundidade, abaixo: 0 },
  ) {}

  atualizar(novo: EstadoDoSolo) {
    const antes = this.estado;
    if (novo.regando && !antes.regando) {
      this.molhando = true;
      this.regandoHa = 0;
      this.ritmo = 0;
      this.desdeOProgresso = 0;
    } else if (!novo.regando && antes.regando) {
      this.desdeQueParou = 0;
    } else if (novo.progresso !== antes.progresso) {
      const andou = (novo.progresso ?? 0) - (antes.progresso ?? 0);
      this.ritmo = novo.progresso !== null && antes.progresso !== null && andou > 0 && this.desdeOProgresso > 0.2
        ? andou / this.desdeOProgresso : 0;
      this.desdeOProgresso = 0;
    }
    this.estado = novo;
    if (this.cheioAlvo !== this.cheio.para) this.cheio = { de: this.cheioAgora, para: this.cheioAlvo, ha: 0 };
    if (novo.umidade === null) this.nivel = null;
    // A primeira leitura já aparece no lugar, sem subir do fundo
    else if (this.nivel === null) this.saltar();
  }

  /** Anda dt segundos. Devolve se ainda há o que mover. */
  avancar(dt: number): boolean {
    const { regando } = this.estado;
    this.t += dt;
    this.cheio.ha += dt;
    this.andarONivel(dt);
    this.agitacao += ((regando ? 1 : 0) - this.agitacao) * passo(dt, regando ? 0.7 : 1);
    if (regando) this.descer(dt);
    else if (this.molhando) this.secar(dt);
    if (regando || this.molhando) return true;
    if (this.agitacao < 0.01 && this.chegou()) {
      this.assentar();
      return false;
    }
    return true;
  }

  /** Vai direto para onde a água estaria, sem ondas: para quem pede menos movimento. */
  assentar() {
    const { regando, progresso } = this.estado;
    this.saltar();
    this.cheio = { de: this.cheioAlvo, para: this.cheioAlvo, ha: 0 };
    this.agitacao = 0;
    this.molhando = regando;
    this.secagem = 0;
    this.descida = regando ? limitar((progresso ?? 1) / FIM_DA_DESCIDA) : 0;
    this.frente = this.fundura(this.descida);
  }

  desenhar(): QuadroDaAgua {
    const vazio = ['', ''] as const;
    const faces = [this.face(0), this.face(1)] as const;
    const encharcada = CAMADAS_DA_FRENTE.map(({ folga }) => this.molhando
      ? [this.faixa(faces[0], folga, folga ? 0 : SOBRA_NA_QUINA), this.faixa(faces[1], folga, 0)] as const
      : vazio);
    if (this.nivel === null) return { linha: '', molhada: vazio, encharcada, subindo: vazio };
    const [esq, dir] = faces.map((f) => curva(f.map((q): Ponto => [q.x, q.nivel])));
    const { cx, meiaLargura } = this.medidas;
    const fundo = this.base(cx) + this.medidas.profundidade + 10;
    return {
      linha: `M${esq}L${dir}`,
      molhada: [
        `M${esq}h${SOBRA_NA_QUINA}V${fundo}H${cx - meiaLargura}Z`,
        `M${dir}V${fundo}H${cx}Z`,
      ],
      encharcada,
      subindo: this.cheioAgora > 0 ? [this.subindo(CAMADA_DE_TRAS, 2.4), this.subindo(0, 0)] : vazio,
    };
  }

  /** A altura da água na terra em x, em unidades acima da base: a do bloco de trás, sem passar da linha. */
  aguaEm(x: number): number {
    return this.medidas.profundidade - this.superficieEm(x, 0, 0);
  }

  /** A altura da linha em x, em unidades acima da base. */
  nivelEm(x: number): number {
    return this.medidas.profundidade - this.linhaEm(x);
  }

  /** Quanto falta, em x, para a frente tocar a linha: negativo quando já entrou nela. */
  distanciaEm(x: number): number {
    return this.linhaEm(x) - this.frenteEm(x);
  }

  /** Sem saber a duração da rega, o bloco fica na umidade do solo. */
  private get cheioAlvo() {
    const { umidade, regando, progresso } = this.estado;
    return regando ? CHEIO_NO_COMECO + (1 - CHEIO_NO_COMECO) * limitar(progresso ?? (umidade ?? 0) / 100) : 0;
  }

  private get cheioAgora() {
    const { de, para, ha } = this.cheio;
    const quanto = para > 0 ? limitar(ha / PASSO_DO_BLOCO_S) : escoar(limitar((ha - ESPERA_PARA_ESCOAR_S) / ESCOAMENTO_S));
    return de + (para - de) * quanto;
  }

  private get alvo() {
    return (limitar((this.estado.umidade ?? 0) / 100)) * this.medidas.profundidade;
  }

  /** Da grama até a linha parada. */
  private get vao() {
    return this.medidas.profundidade - (this.nivel ?? 0);
  }

  private saltar() {
    this.nivel = this.estado.umidade === null ? null : this.alvo;
    this.velocidade = 0;
  }

  private chegou() {
    return this.nivel === null || (Math.abs(this.nivel - this.alvo) < 0.05 && Math.abs(this.velocidade) < 0.05);
  }

  /** Uma mola sem balanço: a linha sai e chega devagar, e uma leitura nova no meio não dá tranco. */
  private andarONivel(dt: number) {
    if (this.nivel === null) return;
    const w = 2.2;
    const x = this.nivel - this.alvo;
    const c = this.velocidade + w * x;
    const e = Math.exp(-w * dt);
    this.nivel = this.alvo + (x + c * dt) * e;
    this.velocidade = (this.velocidade - w * c * dt) * e;
  }

  private descer(dt: number) {
    this.regandoHa += dt;
    this.desdeOProgresso += dt;
    const { progresso } = this.estado;
    const agora = progresso === null
      ? (this.regandoHa / DESCIDA_SEM_DURACAO_S) * FIM_DA_DESCIDA
      : progresso + this.ritmo * Math.min(1.5, this.desdeOProgresso);
    const alvo = limitar(agora / FIM_DA_DESCIDA);
    this.descida += Math.max(0, alvo - this.descida) * passo(dt, 0.4);
    // Se a rega recomeçou enquanto secava, a terra volta a molhar
    this.secagem -= this.secagem * passo(dt, 0.25);
    this.andarAFrente();
  }

  private secar(dt: number) {
    this.desdeQueParou += dt;
    // A água que já entrou na terra continua descendo
    this.descida += (1 - this.descida) * passo(dt, 0.7);
    this.andarAFrente();
    if (this.desdeQueParou > PAUSA_S) this.secagem = Math.min(1, this.secagem + dt / SECAGEM_S);
    if (this.secagem >= 1) {
      this.molhando = false;
      this.descida = 0;
      this.secagem = 0;
      this.frente = -ANTES_DA_GRAMA;
    }
  }

  /** A frente só desce, mesmo quando o nível sobe ao encontro dela. */
  private andarAFrente() {
    this.frente = Math.min(this.vao + ALEM_DA_LINHA, Math.max(this.frente, this.fundura(this.descida)));
  }

  private fundura(descida: number) {
    return -ANTES_DA_GRAMA + infiltrar(descida) * (this.vao + ANTES_DA_GRAMA + ALEM_DA_LINHA);
  }

  /** O y da borda da grama em x: desce até a quina da frente e sobe de novo. */
  private base(x: number) {
    const { cx, topo, meiaLargura, meiaAltura } = this.medidas;
    return topo + meiaAltura + meiaAltura * (1 - Math.abs(x - cx) / meiaLargura);
  }

  // Daqui para baixo, funduras: 0 na borda da grama, crescendo para baixo

  /** Duas ondas em sentidos opostos, cujas alturas respiram: nenhuma crista se repete igual. */
  private ondaEm(x: number) {
    const { t } = this;
    const a = Math.sin(TAU * (x / 128 - t * 0.3)) * (0.7 + 0.3 * Math.sin(t * 0.9));
    const b = Math.sin(TAU * (x / 71 + t * 0.22) + 1.3) * (0.6 + 0.4 * Math.sin(t * 0.63 + 1));
    return ALTURA_DA_ONDA * this.agitacao * (a + b * 0.55) / 1.3;
  }

  /** Os dedos da infiltração: a água desce mais depressa em alguns pontos. Mudam bem devagar. */
  private dedosEm(x: number, fase: number) {
    const lento = this.t * 0.16;
    return Math.sin(TAU * (x / 104) + lento + fase) * 0.5 +
      Math.sin(TAU * (x / 57) - lento * 1.4 + fase * 2.3) * 0.33 +
      Math.sin(TAU * (x / 33) + lento * 0.8 + fase * 4.1) * 0.17;
  }

  private frenteEm(x: number) {
    // Os dedos crescem conforme a água desce
    const altura = 5 + 8 * limitar((this.frente + ANTES_DA_GRAMA) / 60);
    return this.frente + altura * this.dedosEm(x, 0.7);
  }

  /** A borda de cima da água, que só aparece depois da rega, quando a terra seca de cima para baixo. */
  private secaEm(x: number) {
    if (this.secagem < 0.001) return -60;
    const y = -ANTES_DA_GRAMA + suave(this.secagem) * (this.vao + ANTES_DA_GRAMA + ALEM_DA_LINHA);
    return y + 8 * this.dedosEm(x, 3.9);
  }

  private linhaEm(x: number) {
    const parada = this.vao - this.ondaEm(x);
    if (!this.molhando) return this.dentroDaFace(parada);
    // Onde uma borda está chegando, a linha se ergue para recebê-la
    const perto = (y: number) => Math.exp(-(((parada - y - 5) / 9) ** 2));
    return this.dentroDaFace(parada - 4.5 * Math.max(perto(this.frenteEm(x)), perto(this.secaEm(x))));
  }

  /** A fundura da superfície da água na terra: ondula como a de trás e se encosta na linha quando chega nela. */
  private superficieEm(x: number, acima: number, fase: number) {
    const { altura, abaixo } = this.caixa;
    const { t } = this;
    const onda = 2.6 * Math.sin(TAU * (x / 96 + t * 0.24) + fase) + 1.6 * Math.sin(TAU * (x / 58 - t * 0.17) + fase * 1.7);
    const livre = this.medidas.profundidade + abaixo - this.cheioAgora * altura - acima - onda * this.agitacao;
    return Math.max(this.linhaEm(x), livre);
  }

  private subindo(acima: number, fase: number) {
    const { cx, meiaLargura, profundidade } = this.medidas;
    const faces = ([0, 1] as const).map((lado) => curva(this.xs(lado).map((x): Ponto => [x, this.base(x) + this.superficieEm(x, acima, fase)])));
    return `M${faces[0]}L${faces[1]}V${this.base(cx) + profundidade + 10}H${cx - meiaLargura}Z`;
  }

  /**
   * Com o solo cheio (ou quase vazio), a crista da onda passaria da borda do cubo. Aqui ela se achata
   * contra a borda, e a linha continua ondulando só para dentro.
   */
  private dentroDaFace(y: number) {
    const abaixoDe = (borda: number, v: number) => borda + MACIEZ * Math.log1p(Math.exp((v - borda) / MACIEZ));
    const fundo = this.medidas.profundidade;
    return fundo - abaixoDe(MARGEM_DA_LINHA, fundo - abaixoDe(MARGEM_DA_LINHA, y));
  }

  private xs(lado: 0 | 1) {
    const { cx, meiaLargura } = this.medidas;
    const de = lado === 0 ? cx - meiaLargura : cx;
    return Array.from({ length: PONTOS_POR_FACE + 1 }, (_, i) => de + (meiaLargura * i) / PONTOS_POR_FACE);
  }

  private face(lado: 0 | 1) {
    return this.xs(lado).map((x) => {
      const y = this.base(x);
      return { x, nivel: y + this.linhaEm(x), cima: y + this.secaEm(x), baixo: y + this.frenteEm(x) };
    });
  }

  private faixa(face: ReturnType<AguaDoCubo['face']>, folga: number, sobra: number) {
    const cima = face.map((q): Ponto => [q.x, Math.min(q.cima, q.baixo) - folga]);
    const baixo = face.map((q): Ponto => [q.x, q.baixo + folga]).reverse();
    return `M${curva(cima)}${sobra ? `h${sobra}L${n(baixo[0][0] + sobra)} ${n(baixo[0][1])}` : ''}L${curva(baixo)}Z`;
  }
}
