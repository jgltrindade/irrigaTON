// Os mesmos formatos que a API devolve (JSON em camelCase, enums como texto).

export interface Setor {
  id: number;
  nome: string;
  criadoEm: string;
}

/**
 * Um pedaço de terra da fazenda: uma linha, um canteiro, um viveiro. Existe sem aparelho nenhum;
 * o irrigador e os sensores dele são os que têm este `soloId`.
 */
export interface Solo {
  id: number;
  nome: string;
  setorId: number | null;
  /** Nulos quando o solo segue os padrões da fazenda. */
  limitesDeUmidade: LimitesDeUmidade | null;
  faixaDePh: FaixaDePh | null;
  /** O que está plantado, só para informar. */
  cultura: string | null;
  /** Quanto a regra pode regar por dia. Nulo quando segue o padrão da fazenda. */
  limiteDiarioMinutos: number | null;
  /** Se a chuva prevista adia a rega. Desligado nas estufas e em outros lugares aonde ela não chega. */
  consideraChuva: boolean;
  /** Beta. Nula quando o pH deste solo só avisa. */
  correcaoDePh?: CorrecaoDePh | null;
  criadoEm: string;
}

/** Para que lado a água corrigida leva o pH. */
export type SentidoDoPh = 'Baixar' | 'Subir';
/** O que o corretor no cano do irrigador sabe fazer. */
export type CorretorDePh = SentidoDoPh | 'Ambos';

/** Quando a rega de um solo vai com correção de pH. */
export interface CorrecaoDePh {
  /** Quanto o pH precisa passar da faixa boa. */
  tolerancia: number;
  maximoPorDia: number;
}

/** Vem separada do irrigador, porque muda com as leituras e com o tempo. */
export interface CorrecaoDoIrrigador {
  irrigadorId: string;
  /** Nula quando o solo dele deixou de corrigir. */
  correcao: EstadoDaCorrecao | null;
}

/** Onde a correção está agora. O sentido só vem quando a rega de agora ou a próxima leva corretor. */
export interface EstadoDaCorrecao {
  situacao: 'NaFaixa' | 'PertoDaFaixa' | 'Pronta' | 'Corrigindo' | 'Esperando' | 'SemConfirmacao' | 'LimiteDoDia' | 'SemLeitura' | 'SemCorretor';
  sentido: SentidoDoPh | null;
  /** Até quando espera a última fazer efeito. */
  ate: string | null;
  /** Quantas correções já foram hoje. */
  hoje: number;
}

/** Em %. Abaixo da mínima, a regra rega; abaixo da crítica, rega mesmo com chuva; acima da máxima, o painel avisa. */
export interface LimitesDeUmidade {
  minima: number;
  critica: number;
  /** Nula quando não há um máximo. */
  maxima: number | null;
}

/** O solo inteiro, com quem está nele: quem fica de fora do pedido fica sem solo. */
export interface PedidoDeSolo {
  nome: string;
  setorId: number | null;
  irrigadorId: string | null;
  sensorIds: string[];
  /** Nulos deixam o solo com os padrões da fazenda. */
  limitesDeUmidade: LimitesDeUmidade | null;
  faixaDePh: FaixaDePh | null;
  cultura: string | null;
  limiteDiarioMinutos: number | null;
  consideraChuva: boolean;
  correcaoDePh?: CorrecaoDePh | null;
}

/** Uma cultura pronta: escolher uma preenche os limites do solo. */
export interface Cultura {
  nome: string;
  umidade: LimitesDeUmidade;
  ph: FaixaDePh;
}

interface Aparelho {
  id: string;
  nome: string;
  /** Nulo quando não está em nenhum solo. Um solo tem no máximo um irrigador, e quantos sensores quiser. */
  soloId: number | null;
  online: boolean;
  criadoEm: string;
  removidoEm: string | null;
}

/** O que um sensor mede. Cada um mede uma coisa só; só os de umidade entram na regra. */
export type Grandeza = 'Umidade' | 'Ph';

export interface Sensor extends Aparelho {
  tipo: 'Sensor';
  mede: Grandeza;
  ultimaLeituraEm: string | null;
  /** Em %, só nos sensores de umidade. */
  ultimaUmidade: number | null;
  /** De 0 a 14, só nos sensores de pH. */
  ultimoPh: number | null;
  ultimaTemperatura: number | null;
}

export interface Irrigador extends Aparelho {
  tipo: 'Irrigador';
  ligado: boolean;
  desligaEm: string | null;
  estadoInformadoEm: string | null;
  regaAutomatica: boolean;
  /** Nula quando ninguém informou: aí o consumo dele só existe em tempo de rega. */
  vazaoLitrosPorMinuto: number | null;
  /** Beta. Nulo quando não há corretor de pH no cano dele. */
  corretorDePh?: CorretorDePh | null;
  /** Beta. Quem junta é o painel, com o que chega em CorrecaoDoIrrigador. Nulo quando o solo dele não corrige o pH. */
  correcao?: EstadoDaCorrecao | null;
}

export interface Fazenda {
  setores: Setor[];
  solos: Solo[];
  irrigadores: Irrigador[];
  sensores: Sensor[];
  /** Só dos irrigadores cujo solo corrige o pH. */
  correcoes: CorrecaoDoIrrigador[];
}

export interface Leitura {
  id: number;
  sensorId: string;
  medidaEm: string;
  recebidaEm: string;
  umidadeSolo: number | null;
  ph: number | null;
  temperatura: number;
  motivoInvalida: string | null;
}

/** A média dos sensores de uma grandeza num momento: a umidade em %, ou o pH. */
export interface PontoDaSerie {
  em: string;
  valor: number;
  sensores: number;
}

export type MotivoDaDecisao =
  | 'AparelhoOffline'
  | 'IrrigadorLigado'
  | 'SemSensores'
  | 'SemLeituraRecente'
  | 'AguardandoIntervalo'
  | 'UmidadeAdequada'
  | 'LimiteDiario'
  | 'UmidadeCritica'
  | 'SemPrevisao'
  | 'ChuvaPrevista'
  | 'SoloSeco'
  | 'Agendado';

export interface Decisao {
  id: number;
  irrigadorId: string;
  decididaEm: string;
  origem: 'Regra' | 'Agendamento';
  agendamentoId: number | null;
  regar: boolean;
  motivo: MotivoDaDecisao;
  descricao: string;
  duracaoSegundos: number | null;
  umidadeSolo: number | null;
  sensoresUsados: number;
  chuvaPrevistaMm: number | null;
  probabilidadeDeChuva: number | null;
}

export type EstadoDoComando = 'Pendente' | 'Enviado' | 'Confirmado' | 'Recusado' | 'SemResposta';
export type Acao = 'Ligar' | 'Desligar';

export interface Comando {
  id: string;
  irrigadorId: string;
  acao: Acao;
  duracaoSegundos: number | null;
  origem: 'Regra' | 'Manual' | 'Agendamento';
  criadoEm: string;
  estado: EstadoDoComando;
  /** Beta. Só numa rega que leva corretor de pH. */
  correcaoDePh?: SentidoDoPh | null;
  /** Se o aparelho disse que dosou. Nula enquanto ele não responde, ou se a rega é só de água. */
  correcaoConfirmada?: boolean | null;
  tentativas: number;
  ultimoEnvioEm: string | null;
  respondidoEm: string | null;
  erro: string | null;
}

export interface ComandosDoSetor {
  comandos: Comando[];
  offline: string[];
}

export type TipoDeAgendamento = 'Horarios' | 'Intervalo';

export interface Agendamento {
  id: number;
  nome: string;
  ativo: boolean;
  tipo: TipoDeAgendamento;
  horarios: string[];
  intervaloMinutos: number | null;
  janelaInicio: string | null;
  janelaFim: string | null;
  /** 0 = domingo ... 6 = sábado */
  dias: number[];
  duracaoSegundos: number;
  pularSeNaoPrecisar: boolean;
  soloIds: number[];
  setorIds: number[];
  criadoEm: string;
  ultimaExecucaoEm: string | null;
  proximaExecucaoEm: string | null;
}

export type PedidoDeAgendamento = Pick<
  Agendamento,
  | 'nome' | 'ativo' | 'tipo' | 'horarios' | 'intervaloMinutos' | 'janelaInicio' | 'janelaFim'
  | 'dias' | 'duracaoSegundos' | 'pularSeNaoPrecisar' | 'soloIds' | 'setorIds'
>;

/** Quanta água cada solo recebeu, dia a dia, no fuso da fazenda. */
export interface Consumo {
  /** "2026-12-18", do mais antigo até hoje. */
  dias: string[];
  solos: ConsumoDoSolo[];
}

export interface ConsumoDoSolo {
  soloId: number;
  dias: ConsumoDoDia[];
}

export interface ConsumoDoDia {
  dia: string;
  segundos: number;
  /** Só das regas com vazão conhecida. */
  litros: number;
  /** A parte do tempo que não deu para converter em litros. */
  segundosSemVazao: number;
}

/** O tempo na hora que começa em `em`. Nulo é o que o serviço não informou. */
export interface HoraPrevista {
  em: string;
  chuvaMm: number | null;
  probabilidade: number | null;
  /** A parte do céu coberta por nuvens, em %. */
  nuvens: number | null;
  dia: boolean | null;
}

export interface Previsao {
  consultadaEm: string;
  /** As horas que a regra leva em conta, com a chuva somada e a maior chance delas. */
  horas: number;
  chuvaMm: number;
  probabilidadeMaxima: number | null;
  /** O tempo hora a hora, para o relógio do painel. Vai além das horas da regra. */
  porHora: HoraPrevista[];
}

/** A faixa em que o pH do solo está bom. */
export interface FaixaDePh {
  minimo: number;
  maximo: number;
}

export interface Configuracao {
  irrigacao: {
    umidadeMinima: number;
    umidadeCritica: number;
    umidadeMaxima: number | null;
    umidadePorSegundo: number;
    folgaDaRega: number;
    regaMinimaSegundos: number;
    regaMaximaSegundos: number;
    limiteDiarioMinutos: number | null;
    esperaEntreRegasMinutos: number;
    leituraValidaPorMinutos: number;
    chuvaMinimaMm: number;
    probabilidadeMinima: number;
    intervaloDeAvaliacaoSegundos: number;
  };
  ph: FaixaDePh;
  culturas: Cultura[];
  duracaoMaximaSegundos: number;
  fusoHorario: string;
  intervaloMinimoMinutos: number;
}
