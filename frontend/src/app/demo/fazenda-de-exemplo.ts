import { Agendamento, CorrecaoDePh, CorretorDePh, FaixaDePh, LimitesDeUmidade } from '../dados/modelos';

/**
 * A fazenda com que a demonstração abre: um sítio com estufas, horta, roça na várzea e café na encosta.
 * Cada situação que o painel sabe mostrar aparece em algum solo, com uma causa que existe na vida real.
 * Só dados: quem faz a terra secar e a regra decidir é a FazendaSimulada.
 */

interface SensorDeExemplo {
  id: string;
  nome: string;
  mede: 'Umidade' | 'Ph';
  /** Parou de medir há tantos minutos, com esta última leitura. */
  parado?: { haMinutos: number; umidade: number };
}

interface IrrigadorDeExemplo {
  id: string;
  nome: string;
  /** Nula: ninguém mediu a vazão, e o consumo só existe em tempo de rega. */
  vazao: number | null;
  regaAutomatica: boolean;
  online: boolean;
  /** Mais ou menos quantos segundos rega num dia, para inventar a semana que passou. */
  porDia: number;
  /** O corretor de pH no cano dele, se tiver. */
  corretorDePh?: CorretorDePh;
  /** Quantos segundos já regou hoje, quando não é só uma parte do dia normal. */
  hoje?: number;
}

export interface SoloDeExemplo {
  nome: string;
  setor: string | null;
  cultura: string | null;
  /** Para as culturas que não vêm prontas. As prontas trazem os seus. */
  limites?: { umidade: LimitesDeUmidade; ph: FaixaDePh | null };
  limiteDiarioMinutos?: number;
  /** Falso nas estufas: a chuva não chega à terra delas. */
  consideraChuva?: boolean;
  correcaoDePh?: CorrecaoDePh;
  terra: {
    umidade: number;
    /** 1 seca uns 3% por minuto. */
    secagem: number;
    ph: number;
    /** Daqui não seca mais: segura um problema no lugar enquanto a página fica aberta. */
    piso?: number;
    /** Com a página aberta, o pH pula para este valor e volta ao normal, de tantos em tantos segundos. */
    phQueVaiEVolta?: { outro: number; segundos: number };
  };
  irrigador?: IrrigadorDeExemplo;
  sensores: SensorDeExemplo[];
}

const umidade = (id: string, nome: string, parado?: SensorDeExemplo['parado']): SensorDeExemplo =>
  ({ id: `umidade-${id}`, nome, mede: 'Umidade', parado });
const ph = (id: string, nome: string): SensorDeExemplo => ({ id: `ph-${id}`, nome, mede: 'Ph' });
const gotejo = (
  id: string, nome: string, vazao: number | null, porDia: number,
  resto: Partial<Pick<IrrigadorDeExemplo, 'regaAutomatica' | 'online' | 'hoje' | 'corretorDePh'>> = {},
): IrrigadorDeExemplo => ({ id: `gotejo-${id}`, nome, vazao, porDia, regaAutomatica: true, online: true, ...resto });

const ESTUFAS = 'Estufas da sede';
const HORTA = 'Horta do açude';
const VARZEA = 'Várzea do ribeirão';
const CAFE = 'Encosta do café';

export const SETORES = [ESTUFAS, HORTA, VARZEA, CAFE];

export const SOLOS: SoloDeExemplo[] = [
  // Tudo em ordem: umidade e pH medidos, e a regra regando
  {
    nome: 'Estufa do tomate', setor: ESTUFAS, cultura: 'Tomate', consideraChuva: false, correcaoDePh: { tolerancia: 0.3, maximoPorDia: 4 },
    terra: { umidade: 42, secagem: 0.9, ph: 6.2 },
    irrigador: gotejo('tomate', 'Gotejo do tomate', 28, 2600, { corretorDePh: 'Ambos' }),
    sensores: [umidade('tomate-porta', 'Sensor da porta'), umidade('tomate-fundo', 'Sensor do fundo'), ph('tomate', 'pH do tomate')],
  },
  // pH alto: a água do poço é calcária
  {
    nome: 'Estufa do pimentão', setor: ESTUFAS, cultura: 'Pimentão', consideraChuva: false, correcaoDePh: { tolerancia: 0.3, maximoPorDia: 4 },
    terra: { umidade: 46, secagem: 1.1, ph: 7.4 },
    irrigador: gotejo('pimentao', 'Gotejo do pimentão', 24, 2300, { corretorDePh: 'Baixar' }),
    sensores: [umidade('pimentao', 'Sensor do pimentão'), ph('pimentao', 'pH do pimentão')],
  },
  // Só umidade
  {
    nome: 'Bancada do morango', setor: ESTUFAS, cultura: 'Morango', consideraChuva: false,
    terra: { umidade: 50, secagem: 0.7, ph: 6 },
    irrigador: gotejo('morango', 'Gotejo do morango', 12, 1500),
    sensores: [umidade('morango-cima', 'Sensor de cima'), umidade('morango-baixo', 'Sensor de baixo')],
  },
  // Só mede: as bandejas são regadas à mão
  {
    nome: 'Viveiro de mudas', setor: ESTUFAS, cultura: 'Mudas variadas', consideraChuva: false,
    limites: { umidade: { minima: 45, critica: 30, maxima: 75 }, ph: null },
    terra: { umidade: 60, secagem: 0.04, ph: 6, piso: 50 },
    sensores: [umidade('viveiro', 'Sensor das bandejas'), ph('viveiro', 'pH das bandejas')],
  },
  // Seco com a regra desligada, e o irrigador não respondeu ao último pedido (veja COMANDO_SEM_RESPOSTA)
  {
    nome: 'Alface crespa', setor: HORTA, cultura: 'Alface',
    terra: { umidade: 34, secagem: 0.05, ph: 6.4, piso: 29 },
    irrigador: gotejo('alface', 'Gotejo da alface', 18, 700, { regaAutomatica: false }),
    sensores: [umidade('alface-cerca', 'Sensor da cerca'), umidade('alface-meio', 'Sensor do meio')],
  },
  // Sem leitura: o único sensor de umidade parou, e a regra não tem com o que decidir
  {
    nome: 'Cenoura Brasília', setor: HORTA, cultura: 'Cenoura',
    terra: { umidade: 38, secagem: 0.05, ph: 6.3, piso: 25 },
    irrigador: gotejo('cenoura', 'Gotejo da cenoura', 18, 900),
    sensores: [umidade('cenoura', 'Sensor da cenoura', { haMinutos: 190, umidade: 36.4 }), ph('cenoura', 'pH da cenoura')],
  },
  // Sem cultura, nos padrões da fazenda, e sem vazão: o consumo aparece em tempo
  {
    nome: 'Canteiro das ervas', setor: HORTA, cultura: null,
    terra: { umidade: 41, secagem: 0.8, ph: 6.1 },
    irrigador: gotejo('ervas', 'Gotejo das ervas', null, 600),
    sensores: [umidade('ervas', 'Sensor das ervas')],
  },
  // Ainda sem aparelhos: os dela estão soltos, esperando a instalação (veja SOLTOS)
  {
    nome: 'Canteiro da abóbora', setor: HORTA, cultura: 'Abóbora',
    terra: { umidade: 36, secagem: 0.3, ph: 6.2 },
    sensores: [],
  },
  // Umidade alta: a beira do ribeirão encharca sem ninguém regar
  {
    nome: 'Milho verde', setor: VARZEA, cultura: 'Milho',
    terra: { umidade: 75, secagem: 0.03, ph: 6.1, piso: 71 },
    irrigador: gotejo('milho', 'Gotejo do milho', 40, 300, { hoje: 0 }),
    sensores: [umidade('milho-beira', 'Sensor da beira do ribeirão'), umidade('milho-alto', 'Sensor do alto da roça')],
  },
  // Irrigador offline
  {
    nome: 'Feijão carioca', setor: VARZEA, cultura: 'Feijão',
    terra: { umidade: 33, secagem: 0.04, ph: 6, piso: 22 },
    irrigador: gotejo('feijao', 'Gotejo do feijão', 36, 1900, { online: false, hoje: 0 }),
    sensores: [umidade('feijao-porteira', 'Sensor da porteira'), umidade('feijao-barranco', 'Sensor do barranco')],
  },
  // Limite do dia: um sensor parou e o outro segue marcando seco, por mais que se regue
  {
    nome: 'Batata Ágata', setor: VARZEA, cultura: 'Batata', limiteDiarioMinutos: 30,
    terra: { umidade: 29, secagem: 0.02, ph: 5.5, piso: 25 },
    irrigador: gotejo('batata', 'Gotejo da batata', 36, 1450, { hoje: 1800 }),
    sensores: [
      umidade('batata-cabeceira', 'Sensor da cabeceira'),
      umidade('batata-leira', 'Sensor do pé da leira', { haMinutos: 320, umidade: 41.2 }),
    ],
  },
  // Só pH, e baixo: falta calcário. Sem sensor de umidade, rega só pelo agendamento
  {
    nome: 'Catuaí da encosta', setor: CAFE, cultura: 'Café',
    terra: { umidade: 35, secagem: 0.2, ph: 4.6 },
    irrigador: gotejo('catuai', 'Gotejo do Catuaí', 60, 1080),
    sensores: [ph('catuai', 'pH do Catuaí')],
  },
  {
    nome: 'Café novo', setor: CAFE, cultura: 'Café',
    terra: { umidade: 39, secagem: 0.6, ph: 5.6 },
    irrigador: gotejo('cafe-novo', 'Gotejo do café novo', 45, 1400),
    sensores: [
      umidade('cafe-novo-primeira', 'Sensor da primeira rua'), umidade('cafe-novo-ultima', 'Sensor da última rua'),
      ph('cafe-novo', 'pH do café novo'),
    ],
  },
  // Para ver o aviso chegar e ir embora: 7 segundos sem ele, 7 segundos com pH alto, e assim por diante.
  // Sem máxima de umidade e sem secar de vez, regar à vontade não traz outro aviso
  {
    nome: 'Canteiro de teste', setor: null, cultura: 'Cenoura',
    limites: { umidade: { minima: 32, critica: 18, maxima: null }, ph: { minimo: 5.7, maximo: 6.8 } },
    terra: { umidade: 48, secagem: 1, ph: 6.2, piso: 44, phQueVaiEVolta: { outro: 7.4, segundos: 7 } },
    irrigador: gotejo('teste', 'Gotejo do canteiro de teste', 18, 400),
    sensores: [umidade('teste', 'Sensor do canteiro de teste'), ph('teste', 'pH do canteiro de teste')],
  },
  // Fora dos setores, com uma cultura que não vem pronta. Está sendo regado quando a página abre (veja REGA_NA_ABERTURA)
  {
    nome: 'Pomar de limão', setor: null, cultura: 'Limão-taiti',
    limites: { umidade: { minima: 25, critica: 15, maxima: 80 }, ph: { minimo: 5.5, maximo: 6.8 } },
    terra: { umidade: 62, secagem: 0.35, ph: 6.2 },
    irrigador: gotejo('limao', 'Gotejo do limão', 50, 900),
    sensores: [umidade('limao', 'Sensor do limoeiro')],
  },
];

/** Comprados para o canteiro da abóbora, já ligados, mas ainda sem solo. */
export const SOLTOS = {
  irrigador: gotejo('abobora', 'Gotejo da abóbora', 20, 0),
  sensor: umidade('abobora', 'Sensor da abóbora'),
};

export const COMANDO_SEM_RESPOSTA = { irrigador: 'gotejo-alface', haMinutos: 3, segundos: 30 };
export const REGA_NA_ABERTURA = { irrigador: 'gotejo-limao', haSegundos: 4, segundos: 25 };

/**
 * A chuva que se esperava antes e a de agora: a regra segurou a rega por ela, e depois a previsão mudou.
 * Em `chuva`, os mm de cada hora, a partir da hora da consulta.
 */
export const PREVISOES: { haMinutos: number; chuva: Record<number, number>; probabilidadeMaxima: number }[] = [
  { haMinutos: 70, chuva: { 3: 2.4, 4: 1.8 }, probabilidadeMaxima: 70 },
  { haMinutos: 12, chuva: { 4: 0.9, 5: 0.5 }, probabilidadeMaxima: 45 },
];
/** O céu coberto, em %, em cada hora a partir da consulta. Depois da última, fica quase limpo. */
export const NUVENS = [10, 15, 20, 55, 90, 95, 85, 40];

type AgendamentoDeExemplo =
  Pick<Agendamento, 'nome' | 'ativo' | 'tipo' | 'dias' | 'duracaoSegundos' | 'pularSeNaoPrecisar'>
  & Partial<Pick<Agendamento, 'horarios' | 'intervaloMinutos' | 'janelaInicio' | 'janelaFim'>>
  & { solos?: string[]; setores?: string[] };

const TODO_DIA = [0, 1, 2, 3, 4, 5, 6];

export const AGENDAMENTOS: AgendamentoDeExemplo[] = [
  {
    nome: 'Horta cedo e no fim da tarde', ativo: true, tipo: 'Horarios', horarios: ['06:00', '17:30'], dias: TODO_DIA,
    duracaoSegundos: 20, pularSeNaoPrecisar: true, setores: [HORTA],
  },
  {
    nome: 'Pulsos no Catuaí', ativo: true, tipo: 'Intervalo', intervaloMinutos: 20, dias: TODO_DIA,
    duracaoSegundos: 15, pularSeNaoPrecisar: true, solos: ['Catuaí da encosta'],
  },
  {
    nome: 'Estufas nas horas quentes', ativo: true, tipo: 'Intervalo', intervaloMinutos: 40, janelaInicio: '10:00', janelaFim: '16:00',
    dias: TODO_DIA, duracaoSegundos: 8, pularSeNaoPrecisar: true, solos: ['Estufa do pimentão', 'Bancada do morango'],
  },
  {
    nome: 'Pomar aos domingos', ativo: false, tipo: 'Horarios', horarios: ['07:00'], dias: [0],
    duracaoSegundos: 45, pularSeNaoPrecisar: false, solos: ['Pomar de limão'],
  },
];
