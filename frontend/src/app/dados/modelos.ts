// Os mesmos formatos que a API devolve (JSON em camelCase, enums como texto).

export interface Dispositivo {
  id: string;
  online: boolean;
  criadoEm: string;
  ultimaLeituraEm: string | null;
}

export interface Leitura {
  id: number;
  dispositivoId: string;
  medidaEm: string;
  recebidaEm: string;
  umidadeSolo: number;
  temperatura: number;
  bombaLigada: boolean;
  motivoInvalida: string | null;
}

export type MotivoDaDecisao =
  | 'AparelhoOffline'
  | 'SemLeituraRecente'
  | 'BombaLigada'
  | 'AguardandoIntervalo'
  | 'UmidadeAdequada'
  | 'UmidadeCritica'
  | 'SemPrevisao'
  | 'ChuvaPrevista'
  | 'SoloSeco';

export interface Decisao {
  id: number;
  dispositivoId: string;
  decididaEm: string;
  regar: boolean;
  motivo: MotivoDaDecisao;
  descricao: string;
  duracaoSegundos: number | null;
  umidadeSolo: number | null;
  chuvaPrevistaMm: number | null;
  probabilidadeDeChuva: number | null;
}

export type EstadoDoComando = 'Pendente' | 'Enviado' | 'Confirmado' | 'Recusado' | 'SemResposta';

export interface Comando {
  id: string;
  dispositivoId: string;
  acao: 'Ligar' | 'Desligar';
  duracaoSegundos: number | null;
  origem: 'Regra' | 'Manual';
  criadoEm: string;
  estado: EstadoDoComando;
  tentativas: number;
  ultimoEnvioEm: string | null;
  respondidoEm: string | null;
  erro: string | null;
}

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
    chuvaMinimaMm: number;
    probabilidadeMinima: number;
  };
  duracaoMaximaSegundos: number;
}
