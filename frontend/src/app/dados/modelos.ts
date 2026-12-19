// Os mesmos formatos que a API devolve (JSON em camelCase, enums como texto).

export interface Setor {
  id: number;
  nome: string;
  criadoEm: string;
}

interface Aparelho {
  id: string;
  nome: string;
  setorId: number | null;
  online: boolean;
  criadoEm: string;
  removidoEm: string | null;
}

export interface Sensor extends Aparelho {
  tipo: 'Sensor';
  irrigadorId: string | null;
  ultimaLeituraEm: string | null;
  ultimaUmidade: number | null;
  ultimaTemperatura: number | null;
}

export interface Irrigador extends Aparelho {
  tipo: 'Irrigador';
  ligado: boolean;
  desligaEm: string | null;
  estadoInformadoEm: string | null;
  regaAutomatica: boolean;
}

export interface Fazenda {
  setores: Setor[];
  irrigadores: Irrigador[];
  sensores: Sensor[];
}

export interface Leitura {
  id: number;
  sensorId: string;
  medidaEm: string;
  recebidaEm: string;
  umidadeSolo: number;
  temperatura: number;
  motivoInvalida: string | null;
}

/** Um ponto da umidade média de um irrigador. */
export interface PontoDeUmidade {
  em: string;
  umidade: number;
  sensores: number;
}

export type MotivoDaDecisao =
  | 'AparelhoOffline'
  | 'IrrigadorLigado'
  | 'SemSensores'
  | 'SemLeituraRecente'
  | 'AguardandoIntervalo'
  | 'UmidadeAdequada'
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
  irrigadorIds: string[];
  setorIds: number[];
  criadoEm: string;
  ultimaExecucaoEm: string | null;
  proximaExecucaoEm: string | null;
}

export type PedidoDeAgendamento = Pick<
  Agendamento,
  | 'nome' | 'ativo' | 'tipo' | 'horarios' | 'intervaloMinutos' | 'janelaInicio' | 'janelaFim'
  | 'dias' | 'duracaoSegundos' | 'pularSeNaoPrecisar' | 'irrigadorIds' | 'setorIds'
>;

export interface Previsao {
  consultadaEm: string;
  horas: number;
  chuvaMm: number;
  probabilidadeMaxima: number | null;
}

export interface Configuracao {
  irrigacao: {
    umidadeMinima: number;
    umidadeCritica: number;
    duracaoDaRegaSegundos: number;
    esperaEntreRegasMinutos: number;
    leituraValidaPorMinutos: number;
    chuvaMinimaMm: number;
    probabilidadeMinima: number;
    intervaloDeAvaliacaoSegundos: number;
  };
  duracaoMaximaSegundos: number;
  fusoHorario: string;
  intervaloMinimoMinutos: number;
}
