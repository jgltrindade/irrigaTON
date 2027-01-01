import {
  Acao, Agendamento, Comando, Configuracao, Consumo, CorrecaoDePh, CorretorDePh, Cultura, Decisao, EstadoDaCorrecao, FaixaDePh, Fazenda, Grandeza, Irrigador, Leitura, LimitesDeUmidade,
  HoraPrevista, MotivoDaDecisao, PedidoDeAgendamento, Previsao, Sensor, SentidoDoPh, Setor, Solo,
} from '../dados/modelos';
import {
  alvoDaRega, erroNaUmidade, erroNoLimiteDiario, erroNoPh, limiteDiarioDe, limitesDe, limitesPadrao,
} from '../dados/limites';
import {
  AGENDAMENTOS, COMANDO_SEM_RESPOSTA, NUVENS, PREVISOES, REGA_NA_ABERTURA, SETORES, SOLOS, SOLTOS,
} from './fazenda-de-exemplo';

/**
 * Uma fazenda inteira dentro do navegador, para a demonstração no GitHub Pages: faz o papel
 * da API, do banco e do simulador de aparelhos. Segue as mesmas regras da API de verdade
 * (MotorDeDecisao, Calendario, o caminho de um comando) e a física do iot/simulador: o solo
 * seca em minutos e cada segundo de rega devolve 1,5% de umidade.
 *
 * Os setores, solos e aparelhos do começo estão em fazenda-de-exemplo.ts.
 * Começa 30 minutos no passado e anda até agora sem avisar ninguém, para as telas já
 * abrirem com histórico. Depois anda junto com o relógio e manda os eventos ao vivo.
 * Nada é guardado: recarregar a página começa uma fazenda nova.
 */

export interface Resposta {
  status: number;
  corpo: unknown;
}

type Ouvinte = (tipo: string, dados: unknown) => void;

const MINUTO = 60_000;
const PASSO_DA_LEITURA_MS = 5_000;
const HISTORICO_MS = 40 * MINUTO;
const FUSO_MS = -3 * 60 * MINUTO; // America/Sao_Paulo, sem horário de verão desde 2019
const DURACAO_MAXIMA = 300;
/** O ritmo da correção de pH (OpcoesDeCorrecao). Curto como a terra daqui, que seca em minutos; de verdade, seriam horas. */
export const ritmoDaCorrecao = { esperaMinutos: 5, mediaMinutos: 5 };

const cultura = (nome: string, minima: number, critica: number, maxima: number, minimo: number, maximo: number): Cultura =>
  ({ nome, umidade: { minima, critica, maxima }, ph: { minimo, maximo } });

/** As mesmas da seção Culturas do appsettings.json da API. */
const culturas = [
  cultura('Alface', 40, 25, 70, 6, 6.8),
  cultura('Batata', 35, 20, 60, 5, 6),
  cultura('Café', 26, 12, 60, 5, 6),
  cultura('Cenoura', 32, 18, 60, 5.7, 6.8),
  cultura('Feijão', 28, 15, 60, 5.5, 6.8),
  cultura('Milho', 28, 14, 65, 5.5, 7),
  cultura('Morango', 38, 25, 65, 5.5, 6.5),
  cultura('Pimentão', 35, 20, 65, 5.5, 6.8),
  cultura('Tomate', 34, 20, 65, 5.8, 6.8),
];
const prontos = (nome: string | null) => {
  const cultura = culturas.find((c) => c.nome === nome);
  return cultura ? { limitesDeUmidade: { ...cultura.umidade }, faixaDePh: { ...cultura.ph } } : { limitesDeUmidade: null, faixaDePh: null };
};
const SEM_OLHAR_A_CHUVA = 'e este solo não considera a previsão de chuva';
const SEM_CULTURA = { cultura: null, limitesDeUmidade: null, faixaDePh: null };

const configuracao: Configuracao = {
  irrigacao: {
    umidadeMinima: 30,
    umidadeCritica: 15,
    umidadeMaxima: null,
    umidadePorSegundo: 1.5,
    folgaDaRega: 10,
    regaMinimaSegundos: 5,
    regaMaximaSegundos: 60,
    limiteDiarioMinutos: 120,
    esperaEntreRegasMinutos: 2,
    leituraValidaPorMinutos: 2,
    chuvaMinimaMm: 2,
    probabilidadeMinima: 60,
    intervaloDeAvaliacaoSegundos: 30,
  },
  ph: { minimo: 5.5, maximo: 6.5 },
  culturas,
  duracaoMaximaSegundos: DURACAO_MAXIMA,
  fusoHorario: 'America/Sao_Paulo',
  intervaloMinimoMinutos: 5,
};
const regras = configuracao.irrigacao;

interface Area {
  umidade: number;
  /** O ritmo em que esta área seca: sol, tipo de solo, inclinação. */
  secagem: number;
  ph: number;
  /** Para onde o pH volta, depois que a água da rega o puxa um pouco para o neutro. */
  phDoSolo: number;
  /** A umidade abaixo da qual esta área não seca mais. */
  piso: number;
}

const novaArea = (umidade: number, secagem: number, ph: number, piso = 0): Area => ({ umidade, secagem, ph, phDoSolo: ph, piso });

interface SensorSimulado {
  cadastro: Sensor;
  /** Cada sensor tem um pequeno desvio próprio, como no simulador. */
  desvio: number;
  /** A terra em que um sensor sem solo está espetado, que ninguém rega. */
  terraPropria: Area;
}

/** O setor ou o solo pedido, ou o erro que impede. */
interface Lugar {
  id?: number | null;
  erro?: Resposta;
}

interface Lido {
  em: number;
  valor: number;
}

/** O tempo de rega de um solo num dia, por irrigador e vazão, para os litros saírem na hora de responder. */
interface Regado {
  solo: number;
  dia: string;
  irrigador: string;
  vazao: number | null;
  segundos: number;
}

interface Tarefa {
  quando: number;
  fazer: (agora: number) => void;
}

const iso = (ms: number) => new Date(ms).toISOString();
/** "2026-12-18", no fuso da fazenda. */
const diaDe = (ms: number) => iso(ms + FUSO_MS).slice(0, 10);
const DIA = 24 * 60 * MINUTO;
const arredondar = (n: number) => Math.round(n * 10) / 10;
const duasCasas = (n: number) => Math.round(n * 100) / 100;

/** As 36 horas a partir da consulta. É dia das 6h às 19h, no fuso da fazenda. */
function tempoPorHora(consulta: number, chuva: Record<number, number>, probabilidade: number): HoraPrevista[] {
  const primeira = Math.floor(consulta / (60 * MINUTO)) * 60 * MINUTO;
  return Array.from({ length: 36 }, (_, i) => {
    const em = primeira + i * 60 * MINUTO;
    const hora = new Date(em + FUSO_MS).getUTCHours();
    return {
      em: iso(em), chuvaMm: chuva[i] ?? 0, probabilidade: chuva[i] ? probabilidade : 5,
      nuvens: NUVENS[i] ?? 12, dia: hora >= 6 && hora < 19,
    };
  });
}
const numero = (n: number) => String(arredondar(n)).replace('.', ',');
const ruido = (amplitude: number) => (Math.random() * 2 - 1) * amplitude;
const novoId = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`;

/** A temperatura do simulador: um "dia" dura 10 minutos, entre 18 °C e 32 °C. */
const temperatura = (ms: number) => 25 + 7 * Math.sin((ms / 1000 / 600) * 2 * Math.PI);

const problema = (status: number, detail: string): Resposta => ({ status, corpo: { status, detail } });
const invalido = (erros: Record<string, string>): Resposta => ({
  status: 400,
  corpo: { status: 400, errors: Object.fromEntries(Object.entries(erros).map(([campo, texto]) => [campo, [texto]])) },
});
const naoEncontrado = (oQue: string) => problema(404, `${oQue} não existe.`);

/** Um sensor que ainda não leu nada. O desvio próprio depende do que ele mede. */
function novoSensor(c: Pick<Sensor, 'id' | 'nome' | 'mede' | 'soloId' | 'online' | 'criadoEm'>): SensorSimulado {
  const desvios: Record<Grandeza, number> = { Umidade: 2.5, Ph: 0.05 };
  return {
    cadastro: {
      ...c, tipo: 'Sensor', removidoEm: null,
      ultimaLeituraEm: null, ultimaUmidade: null, ultimoPh: null, ultimaTemperatura: null,
    },
    desvio: ruido(desvios[c.mede]),
    terraPropria: novaArea(36, 0.05, 6.2),
  };
}

export class FazendaSimulada {
  private agora: number;
  private emitindo = false;
  private readonly ouvintes = new Set<Ouvinte>();

  private setores: Setor[] = [];
  private solos: Solo[] = [];
  private irrigadores: Irrigador[] = [];
  /** A terra de cada solo, pelo id dele. */
  private readonly areas = new Map<number, Area>();
  private sensores: SensorSimulado[] = [];
  private readonly leituras = new Map<string, Lido[]>();
  private decisoes: Decisao[] = [];
  private comandos: Comando[] = [];
  private agendamentos: Agendamento[] = [];
  private tarefas: Tarefa[] = [];
  private readonly regados = new Map<string, Regado>();
  /** As regas que agora levam corretor de pH, pelo irrigador. */
  private readonly corrigindo = new Map<string, SentidoDoPh>();
  /** O último estado avisado ao painel, só de quem corrige. */
  private correcoes = new Map<string, EstadoDaCorrecao>();
  private readonly ultimoMotivo = new Map<string, MotivoDaDecisao>();
  private previsao: Previsao;

  private proximaLeitura: number;
  private proximaAvaliacao: number;
  private proximoId = {
    setor: SETORES.length + 1, solo: SOLOS.length + 1, decisao: 1, leitura: 1, agendamento: AGENDAMENTOS.length + 1,
  };

  constructor(agora: number) {
    const inicio = agora - 30 * MINUTO;
    this.agora = inicio;
    this.proximaLeitura = inicio;
    this.proximaAvaliacao = inicio + 20_000;
    const [antes, depois] = PREVISOES.map(({ haMinutos, chuva, probabilidadeMaxima }): Previsao => {
      const consulta = agora - haMinutos * MINUTO;
      return {
        consultadaEm: iso(consulta), horas: 6, probabilidadeMaxima,
        chuvaMm: arredondar(Object.values(chuva).reduce((a, b) => a + b, 0)),
        porHora: tempoPorHora(consulta, chuva, probabilidadeMaxima),
      };
    });
    this.previsao = antes;
    this.agendar(Date.parse(depois.consultadaEm), () => (this.previsao = depois));
    this.montarFazenda(inicio);
    this.agendar(agora - COMANDO_SEM_RESPOSTA.haMinutos * MINUTO, (t) =>
      this.comandoSemResposta(COMANDO_SEM_RESPOSTA.irrigador, COMANDO_SEM_RESPOSTA.segundos, t));
    this.agendar(agora - REGA_NA_ABERTURA.haSegundos * 1000, (t) =>
      this.criarComando(REGA_NA_ABERTURA.irrigador, 'Ligar', REGA_NA_ABERTURA.segundos, 'Manual', t));
    SOLOS.forEach(({ terra }, i) => {
      if (terra.phQueVaiEVolta) this.alternarPh(i + 1, terra.phQueVaiEVolta.outro, terra.ph, terra.phQueVaiEVolta.segundos, agora);
    });
    // Uma correção só no histórico, para a página abrir com a próxima pronta
    SOLOS.forEach(({ correcaoDePh = null }, i) => {
      const ligar = (para: CorrecaoDePh | null) => () => { this.solos[i].correcaoDePh = para; };
      if (!correcaoDePh) return;
      this.agendar(agora - 16 * MINUTO, ligar(correcaoDePh));
      this.agendar(agora - 10 * MINUTO, ligar(null));
      this.agendar(agora - 1000, ligar(correcaoDePh));
    });
    this.avancarAte(agora);
    this.atualizarCorrecoes(agora);
    this.emitindo = true;
    setInterval(() => this.avancarAte(Date.now()), 500);
  }

  /** Recebe os eventos ao vivo, como o /api/eventos. Devolve a função que cancela. */
  ouvir(ouvinte: Ouvinte) {
    this.ouvintes.add(ouvinte);
    return () => void this.ouvintes.delete(ouvinte);
  }

  // ---- A fazenda do começo, a de fazenda-de-exemplo.ts

  private montarFazenda(t: number) {
    const criadoEm = iso(t - 120 * DIA);
    this.setores = SETORES.map((nome, i) => ({ id: i + 1, nome, criadoEm }));
    const setorDe = new Map(this.setores.map((s) => [s.nome, s.id]));

    const cadastrarIrrigador = (i: NonNullable<(typeof SOLOS)[number]['irrigador']>, soloId: number | null) => {
      const irrigador: Irrigador = {
        id: i.id, tipo: 'Irrigador', nome: i.nome, soloId, online: i.online, criadoEm, removidoEm: null,
        ligado: false, desligaEm: null, estadoInformadoEm: iso(i.online ? t : t - 2 * 60 * MINUTO), regaAutomatica: i.regaAutomatica,
        vazaoLitrosPorMinuto: i.vazao, corretorDePh: i.corretorDePh ?? null,
      };
      this.irrigadores.push(irrigador);
      this.inventarConsumo(irrigador, i.porDia, i.hoje, t);
    };
    const cadastrarSensor = ({ id, nome, mede, parado }: (typeof SOLOS)[number]['sensores'][number], soloId: number | null) => {
      const sensor = novoSensor({ id, nome, mede, soloId, online: !parado, criadoEm });
      if (parado) {
        // Parou antes de a demonstração começar: aparece offline e fora da média
        Object.assign(sensor.cadastro, {
          ultimaLeituraEm: iso(t - parado.haMinutos * MINUTO), ultimaUmidade: parado.umidade, ultimaTemperatura: 22.4,
        });
      }
      this.sensores.push(sensor);
    };

    SOLOS.forEach((s, i) => {
      const id = i + 1;
      const limites = s.limites ? { limitesDeUmidade: { ...s.limites.umidade }, faixaDePh: s.limites.ph } : prontos(s.cultura);
      this.solos.push({
        id, nome: s.nome, setorId: s.setor === null ? null : setorDe.get(s.setor)!, cultura: s.cultura, ...limites,
        limiteDiarioMinutos: s.limiteDiarioMinutos ?? null, consideraChuva: s.consideraChuva ?? true, criadoEm,
      });
      this.areas.set(id, novaArea(s.terra.umidade, s.terra.secagem, s.terra.ph, s.terra.piso));
      if (s.irrigador) cadastrarIrrigador(s.irrigador, id);
      s.sensores.forEach((x) => cadastrarSensor(x, id));
    });
    cadastrarIrrigador(SOLTOS.irrigador, null);
    cadastrarSensor(SOLTOS.sensor, null);

    const soloDe = new Map(this.solos.map((s) => [s.nome, s.id]));
    this.agendamentos = AGENDAMENTOS.map(({ solos = [], setores = [], ...a }, i) => {
      const novo: Agendamento = {
        horarios: [], intervaloMinutos: null, janelaInicio: null, janelaFim: null, ...a, id: i + 1, criadoEm,
        soloIds: solos.map((nome) => soloDe.get(nome)!), setorIds: setores.map((nome) => setorDe.get(nome)!),
        ultimaExecucaoEm: null, proximaExecucaoEm: null,
      };
      return { ...novo, proximaExecucaoEm: proximaExecucao(novo, t) };
    });
  }

  /** Os seis dias de antes e o de hoje até aqui, cada dia um pouco diferente do outro. */
  private inventarConsumo(i: Irrigador, porDia: number, hoje: number | undefined, t: number) {
    const n = this.irrigadores.length;
    for (let atras = 6; atras >= 0; atras--) {
      const quando = t - atras * DIA;
      const variacao = 0.85 + 0.3 * Math.abs(Math.sin((Math.floor(quando / DIA) + 1) * (n + 1) * 1.7));
      const parte = atras === 0 ? ((t + FUSO_MS) % DIA) / DIA : 1;
      this.contarRega(i, quando, atras === 0 && hoje !== undefined ? hoje : Math.round(porDia * variacao * parte));
    }
  }

  private contarRega(i: Irrigador, t: number, segundos: number) {
    if (i.soloId === null || segundos <= 0) return;
    const dia = diaDe(t);
    const chave = [i.soloId, dia, i.id, i.vazaoLitrosPorMinuto].join('|');
    const antes = this.regados.get(chave)?.segundos ?? 0;
    this.regados.set(chave, {
      solo: i.soloId, dia, irrigador: i.id, vazao: i.vazaoLitrosPorMinuto, segundos: antes + segundos,
    });
  }

  /** EndpointsDeConsumo: a água de cada solo, dia a dia, com hoje no fim. */
  private consumo(quantos: number, t: number): Consumo {
    const dias = Array.from({ length: Math.min(31, Math.max(1, quantos)) }, (_, n) => diaDe(t - n * DIA)).reverse();
    const vazaoDeHoje = new Map(this.irrigadores.map((i) => [i.id, i.vazaoLitrosPorMinuto]));
    return {
      dias,
      solos: this.solos.map((s) => ({
        soloId: s.id,
        dias: dias.map((dia) => {
          const regas = [...this.regados.values()].filter((r) => r.solo === s.id && r.dia === dia)
            .map((r) => ({ segundos: r.segundos, vazao: r.vazao ?? vazaoDeHoje.get(r.irrigador) ?? null }));
          const total = (lista: { segundos: number }[]) => Math.round(lista.reduce((a, r) => a + r.segundos, 0));
          return {
            dia,
            segundos: total(regas),
            litros: arredondar(regas.reduce((a, r) => a + (r.segundos / 60) * (r.vazao ?? 0), 0)),
            segundosSemVazao: total(regas.filter((r) => r.vazao === null)),
          };
        }),
      })),
    };
  }

  // ---- O tempo

  /** Anda até `fim`, parando em cada coisa que acontece no caminho, na ordem. */
  private avancarAte(fim: number) {
    for (;;) {
      const proximo = Math.min(
        this.proximaLeitura,
        this.proximaAvaliacao,
        ...this.tarefas.map((t) => t.quando),
        ...this.irrigadores.filter((i) => i.ligado && i.desligaEm).map((i) => Date.parse(i.desligaEm!)),
        ...this.agendamentos.filter((a) => a.ativo && a.proximaExecucaoEm).map((a) => Date.parse(a.proximaExecucaoEm!)),
      );
      if (proximo > fim) break;
      this.molharESecar(proximo);
      this.acontecer(proximo);
    }
    this.molharESecar(fim);
  }

  private acontecer(t: number) {
    const tarefas = this.tarefas.filter((x) => x.quando <= t);
    this.tarefas = this.tarefas.filter((x) => x.quando > t);
    tarefas.forEach((x) => x.fazer(t));

    for (const i of this.irrigadores) {
      if (i.ligado && i.desligaEm && Date.parse(i.desligaEm) <= t) {
        Object.assign(i, { ligado: false, desligaEm: null, estadoInformadoEm: iso(t) });
        this.corrigindo.delete(i.id);
        this.emitir('irrigador', i);
      }
    }

    if (this.proximaLeitura <= t) {
      this.medir(t);
      this.proximaLeitura = t + PASSO_DA_LEITURA_MS;
    }

    for (const a of this.agendamentos) {
      if (a.ativo && a.proximaExecucaoEm && Date.parse(a.proximaExecucaoEm) <= t) {
        this.executarAgendamento(a, t);
        Object.assign(a, { ultimaExecucaoEm: iso(t), proximaExecucaoEm: proximaExecucao(a, t + 1000) });
        this.emitir('agendamento', a);
      }
    }

    if (this.proximaAvaliacao <= t) {
      this.avaliar(t);
      this.proximaAvaliacao = t + regras.intervaloDeAvaliacaoSegundos * 1000;
    }
    this.atualizarCorrecoes(t);
  }

  /** A física do simulador: secar pelo calor, molhar pelo tempo de bomba ligada. */
  private molharESecar(t: number) {
    const segundos = (t - this.agora) / 1000;
    if (segundos <= 0) return;
    const calor = temperatura(t) / 25;
    for (const [solo, area] of this.areas) {
      const i = this.irrigadorDe(solo);
      const fimDaRega = i?.ligado && i.desligaEm ? Math.min(Date.parse(i.desligaEm), t) : this.agora;
      const regando = Math.max(0, (fimDaRega - this.agora) / 1000);
      if (i) this.contarRega(i, this.agora, regando);
      // Sem irrigador, alguém rega à mão antes de secar de vez
      area.umidade = Math.min(100, Math.max(area.piso, i ? 0 : 20, area.umidade - segundos * 0.05 * area.secagem * calor + regando * 1.5));
      const corrige = i && this.corrigindo.get(i.id);
      area.ph += ((corrige ? (corrige === 'Baixar' ? 5 : 8.4) : 7) - area.ph) * (1 - Math.exp(-0.004 * regando));
      if (corrige) area.phDoSolo += (area.ph - area.phDoSolo) * (1 - Math.exp(-0.05 * regando));
      area.ph += (area.phDoSolo - area.ph) * (1 - Math.exp(-0.002 * segundos));
    }
    for (const s of this.sensores) {
      s.terraPropria.umidade = Math.max(20, s.terraPropria.umidade - segundos * 0.05 * s.terraPropria.secagem);
    }
    this.agora = t;
  }

  /** Daqui a tantos segundos, o pH do solo pula para `para` e os sensores dele já leem; depois volta, e recomeça. */
  private alternarPh(solo: number, para: number, volta: number, segundos: number, t: number) {
    this.agendar(t + segundos * 1000, (agora) => {
      const area = this.areas.get(solo);
      if (!area) return;
      area.ph = area.phDoSolo = para;
      this.medir(agora, this.sensoresQueMedem('Ph', solo));
      this.alternarPh(solo, volta, para, segundos, agora);
    });
  }

  private medir(t: number, sensores: readonly SensorSimulado[] = this.sensores) {
    for (const s of sensores) {
      const c = s.cadastro;
      if (!c.online || c.removidoEm) continue;
      const solo = (c.soloId !== null && this.areas.get(c.soloId)) || s.terraPropria;
      const leitura: Leitura = {
        id: this.proximoId.leitura++, sensorId: c.id, medidaEm: iso(t), recebidaEm: iso(t + 2),
        umidadeSolo: c.mede === 'Umidade' ? arredondar(Math.min(100, Math.max(0, solo.umidade + s.desvio + ruido(0.6)))) : null,
        ph: c.mede === 'Ph' ? Math.round((solo.ph + s.desvio + ruido(0.03)) * 100) / 100 : null,
        temperatura: arredondar(temperatura(t) + ruido(0.4)), motivoInvalida: null,
      };
      const lista = this.leituras.get(c.id) ?? [];
      lista.push({ em: t, valor: (leitura.umidadeSolo ?? leitura.ph)! });
      while (lista.length && lista[0].em < t - HISTORICO_MS) lista.shift();
      this.leituras.set(c.id, lista);
      Object.assign(c, {
        ultimaLeituraEm: leitura.medidaEm, ultimaUmidade: leitura.umidadeSolo, ultimoPh: leitura.ph,
        ultimaTemperatura: leitura.temperatura,
      });
      this.emitir('leitura', leitura);
      this.emitir('sensor', c);
    }
  }

  // ---- A regra (MotorDeDecisao)

  private irrigadorDe(solo: number) {
    return this.irrigadores.find((i) => i.soloId === solo && !i.removidoEm);
  }

  private sensoresQueMedem(mede: Grandeza, solo: number) {
    return this.sensores.filter((s) => s.cadastro.soloId === solo && s.cadastro.mede === mede && !s.cadastro.removidoEm);
  }

  /** Só os de umidade do solo em que o irrigador está decidem a rega dele. */
  private sensoresDeUmidade(i: Irrigador) {
    return i.soloId === null ? [] : this.sensoresQueMedem('Umidade', i.soloId);
  }

  /** Os limites de umidade do solo dele, ou os padrões. */
  private limitesDoIrrigador(i: Irrigador) {
    return limitesDe(this.solos.find((s) => s.id === i.soloId) ?? null, limitesPadrao(configuracao)).umidade;
  }

  private media(i: Irrigador, t: number) {
    const validas = this.sensoresDeUmidade(i)
      .map((s) => s.cadastro)
      .filter((s) => s.online && s.ultimaLeituraEm && t - Date.parse(s.ultimaLeituraEm) <= regras.leituraValidaPorMinutos * MINUTO)
      .map((s) => s.ultimaUmidade!);
    if (!validas.length) return null;
    const valor = arredondar(validas.reduce((a, b) => a + b, 0) / validas.length);
    const texto = validas.length === 1
      ? `umidade de ${numero(valor)}%`
      : `umidade média de ${numero(valor)}% em ${validas.length} sensores`;
    return { valor, sensores: validas.length, texto };
  }

  private consideraChuva(i: Irrigador) {
    return this.solos.find((s) => s.id === i.soloId)?.consideraChuva ?? true;
  }

  private chuvaPrevista() {
    const p = this.previsao;
    return p.chuvaMm >= regras.chuvaMinimaMm && (p.probabilidadeMaxima ?? 100) >= regras.probabilidadeMinima;
  }

  private textoDaChuva() {
    const p = this.previsao;
    return `a previsão é de ${numero(p.chuvaMm)} mm de chuva nas próximas ${p.horas} h` +
      (p.probabilidadeMaxima !== null ? `, com ${p.probabilidadeMaxima}% de chance` : '');
  }

  private decidir(i: Irrigador, t: number): Veredito {
    if (!i.online) return nao('AparelhoOffline', 'irrigador offline');
    if (i.ligado) return nao('IrrigadorLigado', 'o irrigador já está regando');
    const quantos = this.sensoresDeUmidade(i).length;
    if (!quantos) return nao('SemSensores', 'nenhum sensor de umidade associado: só rega por agendamento ou comando manual');
    const u = this.media(i, t);
    if (!u) {
      return nao('SemLeituraRecente', `${quantos === 1 ? '1 sensor de umidade associado' : `${quantos} sensores de umidade associados`}, ` +
        `nenhum com leitura válida nos últimos ${regras.leituraValidaPorMinutos} min`);
    }
    const ultimaRega = this.comandos.find((c) => c.irrigadorId === i.id && c.acao === 'Ligar' &&
      ['Pendente', 'Enviado', 'Confirmado'].includes(c.estado));
    if (ultimaRega && t - Date.parse(ultimaRega.criadoEm) < regras.esperaEntreRegasMinutos * MINUTO) {
      return nao('AguardandoIntervalo', `última rega há menos de ${regras.esperaEntreRegasMinutos} min`, u);
    }
    const limites = this.limitesDoIrrigador(i);
    const { minima, critica } = limites;
    if (u.valor >= minima) return nao('UmidadeAdequada', `${u.texto} não está abaixo de ${numero(minima)}%`, u);

    const limiteDiario = limiteDiarioDe(this.solos.find((s) => s.id === i.soloId) ?? null, regras.limiteDiarioMinutos);
    const restante = limiteDiario === null ? Infinity : Math.floor(limiteDiario - this.regadoHoje(i.soloId!, t));
    if (restante < 1) {
      return nao('LimiteDiario', `${u.texto}, mas o solo chegou ao limite de ${limiteDiario! / 60} min de rega por dia`, u);
    }

    const { segundos, texto } = this.tempoDeRega(u.valor, limites, restante);
    if (u.valor < critica) return sim('UmidadeCritica', `${u.texto} é crítica, sem olhar a previsão: ${texto}`, segundos, u);
    if (!this.consideraChuva(i)) return sim('SoloSeco', `${u.texto}, ${SEM_OLHAR_A_CHUVA}: ${texto}`, segundos, u);
    if (this.chuvaPrevista()) return nao('ChuvaPrevista', `${u.texto}, mas ${this.textoDaChuva()}`, u);
    return sim('SoloSeco', `${u.texto} e sem chuva prevista: ${texto}`, segundos, u);
  }

  /** Quanto regar e por quê: até o alvo, o máximo de uma vez ou o que resta do dia, o que for menor. */
  private tempoDeRega(umidade: number, limites: LimitesDeUmidade, restante: number) {
    const alvo = alvoDaRega(limites, regras.folgaDaRega);
    const preciso = Math.ceil((alvo - umidade) / regras.umidadePorSegundo);
    const segundos = Math.min(Math.max(preciso, regras.regaMinimaSegundos), regras.regaMaximaSegundos);
    if (restante < segundos) return { segundos: restante, texto: `${restante} s, o que resta do limite do dia` };
    return {
      segundos,
      texto: umidade + segundos * regras.umidadePorSegundo >= alvo
        ? `${segundos} s para chegar a ${numero(alvo)}%` : `${segundos} s, o máximo de uma vez`,
    };
  }

  private regadoHoje(solo: number, t: number) {
    const hoje = diaDe(t);
    return [...this.regados.values()].filter((r) => r.solo === solo && r.dia === hoje).reduce((a, r) => a + r.segundos, 0);
  }

  private decidirAgendado(i: Irrigador, t: number, duracao: number, pular: boolean): Veredito {
    if (!i.online) return nao('AparelhoOffline', 'irrigador offline: a rega agendada não aconteceu');
    if (i.ligado) return nao('IrrigadorLigado', 'o irrigador já estava regando');
    const u = this.media(i, t);
    if (!pular) return sim('Agendado', 'rega agendada, sem consultar a regra', duracao, u);
    if (!u) return sim('Agendado', 'rega agendada: sem leitura recente de umidade para dizer que não precisa', duracao, null);
    const { minima, critica } = this.limitesDoIrrigador(i);
    if (u.valor >= minima) {
      return nao('UmidadeAdequada', `rega agendada pulada: ${u.texto} não está abaixo de ${numero(minima)}%`, u);
    }
    if (u.valor >= critica && !this.consideraChuva(i)) {
      return sim('Agendado', `rega agendada: ${u.texto}, ${SEM_OLHAR_A_CHUVA}`, duracao, u);
    }
    if (u.valor >= critica && this.chuvaPrevista()) {
      return nao('ChuvaPrevista', `rega agendada pulada: ${u.texto}, mas ${this.textoDaChuva()}`, u);
    }
    return sim('Agendado', `rega agendada: ${u.texto}`, duracao, u);
  }

  // ---- A correção do pH (CorrecoesDePh e MotorDeCorrecao)

  private estadoDaCorrecao(i: Irrigador, t: number): EstadoDaCorrecao | null {
    const solo = this.solos.find((s) => s.id === i.soloId);
    const c = solo?.correcaoDePh;
    if (!solo || !c) return null;
    // Uma sem resposta conta: o aparelho pode ter dosado
    const feitas = this.comandos.filter((x) => x.irrigadorId === i.id && x.correcaoDePh && x.estado !== 'Recusado');
    const hoje = feitas.filter((x) => diaDe(Date.parse(x.criadoEm)) === diaDe(t)).length;
    const estado = (situacao: EstadoDaCorrecao['situacao'], sentido: SentidoDoPh | null = null, ate: string | null = null) =>
      ({ situacao, sentido, ate, hoje });

    const ultima = feitas.at(0);
    const agora = this.corrigindo.get(i.id) ?? (ultima && ['Pendente', 'Enviado'].includes(ultima.estado) ? ultima.correcaoDePh : null);
    if (agora) return estado('Corrigindo', agora);
    const validas = this.sensoresQueMedem('Ph', solo.id).map((s) => s.cadastro)
      .filter((s) => s.online && s.ultimaLeituraEm && t - Date.parse(s.ultimaLeituraEm) <= regras.leituraValidaPorMinutos * MINUTO);
    if (!validas.length) return estado('SemLeitura');
    // A média dos últimos minutos, e só do que foi medido depois da última correção
    const desde = Math.max(t - ritmoDaCorrecao.mediaMinutos * MINUTO, ultima ? Date.parse(ultima.criadoEm) + ultima.duracaoSegundos! * 1000 : 0);
    const medias = validas.map((s) => {
      const lidas = this.leituras.get(s.id)!.filter((l) => l.em >= desde);
      return lidas.length ? lidas.reduce((a, l) => a + l.valor, 0) / lidas.length : s.ultimoPh!;
    });
    const ph = duasCasas(medias.reduce((a, b) => a + b, 0) / medias.length);
    const faixa = limitesDe(solo, limitesPadrao(configuracao)).ph;
    if (ph >= faixa.minimo && ph <= faixa.maximo) return estado('NaFaixa');
    const sentido: SentidoDoPh = ph > faixa.maximo ? 'Baixar' : 'Subir';
    if (i.corretorDePh !== 'Ambos' && i.corretorDePh !== sentido) return estado('SemCorretor');
    if (duasCasas(sentido === 'Baixar' ? ph - faixa.maximo : faixa.minimo - ph) < c.tolerancia) return estado('PertoDaFaixa');
    if (hoje >= c.maximoPorDia) return estado('LimiteDoDia');
    const ate = ultima ? Date.parse(ultima.criadoEm) + ritmoDaCorrecao.esperaMinutos * MINUTO : 0;
    return ate > t ? estado(ultima!.correcaoConfirmada ? 'Esperando' : 'SemConfirmacao', null, iso(ate)) : estado('Pronta', sentido);
  }

  /** O sentido da correção que a próxima rega leva; nulo se ela vai só com água. */
  private proximaCorrecao(i: Irrigador, t: number): SentidoDoPh | null {
    const estado = this.estadoDaCorrecao(i, t);
    return estado?.situacao === 'Pronta' ? estado.sentido : null;
  }

  /** AvisoDeCorrecoes: conta ao painel só o que mudou. */
  private atualizarCorrecoes(t: number) {
    for (const { id: irrigadorId, removidoEm } of this.irrigadores) {
      const correcao = removidoEm ? null : this.estadoDaCorrecao(this.irrigadores.find((i) => i.id === irrigadorId)!, t);
      if (JSON.stringify(correcao) === JSON.stringify(this.correcoes.get(irrigadorId) ?? null)) continue;
      if (correcao) this.correcoes.set(irrigadorId, correcao);
      else this.correcoes.delete(irrigadorId);
      this.emitir('correcao', { irrigadorId, correcao });
    }
  }

  /** O porquê da rega conta também que ela vai corrigir o pH. */
  private comCorrecao(v: Veredito, i: Irrigador, t: number): Veredito {
    const sentido = v.regar ? this.proximaCorrecao(i, t) : null;
    return sentido ? { ...v, descricao: `${v.descricao}. Vai com correção para ${sentido === 'Baixar' ? 'baixar' : 'subir'} o pH, que está longe da faixa boa` } : v;
  }

  private avaliar(t: number) {
    for (const i of this.irrigadores) {
      if (!i.regaAutomatica || i.removidoEm) continue;
      const v = this.comCorrecao(this.decidir(i, t), i, t);
      // Como a API: só grava quando o motivo muda ou quando decide regar
      if (!v.regar && this.ultimoMotivo.get(i.id) === v.motivo) continue;
      this.ultimoMotivo.set(i.id, v.motivo);
      this.registrarDecisao(i.id, t, 'Regra', null, v);
      if (v.regar) this.criarComando(i.id, 'Ligar', v.duracao, 'Regra', t);
    }
  }

  private executarAgendamento(a: Agendamento, t: number) {
    const alvos = this.solos.filter((s) => a.soloIds.includes(s.id) || (s.setorId !== null && a.setorIds.includes(s.setorId)));
    for (const solo of alvos) {
      const i = this.irrigadorDe(solo.id);
      if (!i) continue; // um solo que só mede não tem o que ligar
      const v = this.comCorrecao(this.decidirAgendado(i, t, a.duracaoSegundos, a.pularSeNaoPrecisar), i, t);
      this.registrarDecisao(i.id, t, 'Agendamento', a.id, v);
      if (v.regar) this.criarComando(i.id, 'Ligar', v.duracao, 'Agendamento', t);
    }
  }

  private registrarDecisao(irrigadorId: string, t: number, origem: Decisao['origem'], agendamentoId: number | null, v: Veredito) {
    const d: Decisao = {
      id: this.proximoId.decisao++, irrigadorId, decididaEm: iso(t), origem, agendamentoId,
      regar: v.regar, motivo: v.motivo, descricao: v.descricao, duracaoSegundos: v.regar ? v.duracao : null,
      umidadeSolo: v.umidade?.valor ?? null, sensoresUsados: v.umidade?.sensores ?? 0,
      chuvaPrevistaMm: this.previsao.chuvaMm, probabilidadeDeChuva: this.previsao.probabilidadeMaxima,
    };
    this.decisoes.unshift(d);
    this.decisoes.length = Math.min(this.decisoes.length, 400);
    this.emitir('decisao', d);
  }

  // ---- O caminho de um comando: Pendente, Enviado, Confirmado

  private criarComando(irrigadorId: string, acao: Acao, duracao: number | null, origem: Comando['origem'], t: number) {
    const para = this.irrigadores.find((x) => x.id === irrigadorId);
    const c: Comando = {
      id: novoId(), irrigadorId, acao, duracaoSegundos: acao === 'Ligar' ? duracao : null, origem,
      correcaoDePh: acao === 'Ligar' && para ? this.proximaCorrecao(para, t) : null,
      criadoEm: iso(t), estado: 'Pendente', tentativas: 0, ultimoEnvioEm: null, respondidoEm: null, erro: null,
    };
    this.comandos.unshift(c);
    this.comandos.length = Math.min(this.comandos.length, 400);
    this.emitir('comando', c);

    this.agendar(t + 350, (agora) => {
      Object.assign(c, { estado: 'Enviado', tentativas: 1, ultimoEnvioEm: iso(agora) });
      this.emitir('comando', c);
    });
    this.agendar(t + 1100, (agora) => {
      const i = this.irrigadores.find((x) => x.id === irrigadorId);
      if (!i || !i.online) return;
      Object.assign(c, { estado: 'Confirmado', respondidoEm: iso(agora), correcaoConfirmada: c.correcaoDePh ? true : null });
      if (c.correcaoDePh) this.corrigindo.set(irrigadorId, c.correcaoDePh);
      else this.corrigindo.delete(irrigadorId);
      Object.assign(i, acao === 'Ligar'
        ? { ligado: true, desligaEm: iso(agora + duracao! * 1000), estadoInformadoEm: iso(agora) }
        : { ligado: false, desligaEm: null, estadoInformadoEm: iso(agora) });
      this.emitir('comando', c);
      this.emitir('irrigador', i);
    });
    return c;
  }

  /** Um pedido que o irrigador não confirmou, como a API o deixa depois de desistir. */
  private comandoSemResposta(irrigadorId: string, segundos: number, t: number) {
    this.comandos.unshift({
      id: novoId(), irrigadorId, acao: 'Ligar', duracaoSegundos: segundos, origem: 'Manual', criadoEm: iso(t),
      estado: 'SemResposta', tentativas: 3, ultimoEnvioEm: iso(t + 20_000), respondidoEm: null,
      erro: 'o aparelho não confirmou depois de 3 envio(s)',
    });
  }

  private agendar(quando: number, fazer: (agora: number) => void) {
    this.tarefas.push({ quando, fazer });
  }

  private emitir(tipo: string, dados: unknown) {
    if (!this.emitindo) return;
    const copia = JSON.parse(JSON.stringify(dados)) as unknown;
    this.ouvintes.forEach((ouvir) => ouvir(tipo, copia));
  }

  /** Avisa que o cadastro mudou: o painel recarrega a fazenda inteira. */
  private cadastroMudou() {
    this.emitir('cadastro', { em: iso(this.agora) });
  }

  // ---- A API HTTP

  /** Responde um pedido como a API faria. `caminho` vem sem o "/api/". */
  responder(metodo: string, caminho: string, parametros: Record<string, string>, corpo: unknown): Resposta {
    this.avancarAte(Date.now());
    const t = this.agora;
    const partes = caminho.split('/').filter(Boolean).map(decodeURIComponent);
    const [recurso, id, sub] = partes;
    const limite = Number(parametros['limite'] ?? 50);
    const dados = (corpo ?? {}) as Record<string, unknown>;
    const ok = (c: unknown, status = 200): Resposta => ({ status, corpo: JSON.parse(JSON.stringify(c ?? null)) as unknown });

    switch (`${metodo} ${recurso}${id ? '/:id' : ''}${sub ? `/${sub}` : ''}`) {
      case 'GET configuracao': return ok(configuracao);
      case 'GET previsao': return ok(this.previsao);
      case 'GET fazenda': return ok(this.fazenda());
      case 'GET consumo': return ok(this.consumo(Number(parametros['dias'] ?? 7), t));
      case 'GET setores': return ok(this.setores);
      case 'GET solos': return ok(this.solos);
      case 'GET irrigadores': return ok(this.fazenda().irrigadores);
      case 'GET sensores': return ok(this.fazenda().sensores);
      case 'GET agendamentos': return ok(this.agendamentos);
      case 'GET comandos': return ok(this.comandos.slice(0, limite));
      case 'GET decisoes': return ok(this.decisoes.slice(0, limite));
      case 'GET irrigadores/:id/comandos': return ok(this.comandos.filter((c) => c.irrigadorId === id).slice(0, limite));
      case 'GET irrigadores/:id/decisoes': return ok(this.decisoes.filter((d) => d.irrigadorId === id).slice(0, limite));
      case 'GET solos/:id/umidade':
        if (!this.solos.some((s) => s.id === Number(id))) return naoEncontrado('Esse solo');
        return ok(this.serie('Umidade', Number(id), Number(parametros['minutos'] ?? 30), t)
          .map(({ em, valor, sensores }) => ({ em, umidade: arredondar(valor), sensores })));
      case 'GET solos/:id/ph':
        if (!this.solos.some((s) => s.id === Number(id))) return naoEncontrado('Esse solo');
        return ok(this.serie('Ph', Number(id), Number(parametros['minutos'] ?? 30), t)
          .map(({ em, valor, sensores }) => ({ em, ph: Math.round(valor * 100) / 100, sensores })));

      case 'POST irrigadores/:id/comandos': return this.comandoManual(id, dados, t);
      case 'POST setores/:id/comandos': return this.comandoDoSetor(Number(id), dados, t);

      case 'POST setores': return this.salvarSetor(null, dados);
      case 'PUT setores/:id': return this.salvarSetor(Number(id), dados);
      case 'DELETE setores/:id': return this.excluirSetor(Number(id));
      case 'POST solos': return this.salvarSolo(null, dados, t);
      case 'PUT solos/:id': return this.salvarSolo(Number(id), dados, t);
      case 'DELETE solos/:id': return this.excluirSolo(Number(id));
      case 'POST irrigadores': return this.cadastrarIrrigador(dados, t);
      case 'PUT irrigadores/:id': return this.atualizarIrrigador(id, dados);
      case 'DELETE irrigadores/:id': return this.removerIrrigador(id, t);
      case 'POST sensores': return this.cadastrarSensor(dados, t);
      case 'PUT sensores/:id': return this.atualizarSensor(id, dados);
      case 'DELETE sensores/:id': return this.removerSensor(id, t);

      case 'POST agendamentos': return this.salvarAgendamento(null, dados, t);
      case 'PUT agendamentos/:id': return this.salvarAgendamento(Number(id), dados, t);
      case 'DELETE agendamentos/:id': return this.excluirAgendamento(Number(id));
      case 'POST agendamentos/:id/executar': return this.executarAgora(Number(id), t);

      case 'GET eventos': return problema(400, 'Os eventos chegam pelo EventSource.');
      default: return problema(404, `A demonstração não tem a rota ${metodo} /api/${caminho}.`);
    }
  }

  private fazenda(): Fazenda {
    return {
      setores: this.setores,
      solos: this.solos,
      irrigadores: this.irrigadores.filter((i) => !i.removidoEm),
      sensores: this.sensores.map((s) => s.cadastro).filter((s) => !s.removidoEm),
      correcoes: [...this.correcoes].map(([irrigadorId, correcao]) => ({ irrigadorId, correcao })),
    };
  }

  /** SerieDoSolo: a média dos sensores de umidade, ou dos de pH, associados hoje, ponto a ponto. */
  private serie(mede: Grandeza, solo: number, minutos: number, t: number) {
    const desde = t - minutos * MINUTO;
    const validade = regras.leituraValidaPorMinutos * MINUTO;
    const todas = this.sensoresQueMedem(mede, solo)
      .flatMap((s) => (this.leituras.get(s.cadastro.id) ?? []).map((l) => ({ ...l, sensor: s.cadastro.id })))
      .sort((a, b) => a.em - b.em);
    const ultimas = new Map<string, Lido>();
    const pontos: { em: string; valor: number; sensores: number }[] = [];
    for (const l of todas) {
      ultimas.set(l.sensor, l);
      if (l.em < desde) continue;
      const recentes = [...ultimas.values()].filter((u) => l.em - u.em <= validade);
      pontos.push({
        em: iso(l.em),
        valor: recentes.reduce((a, u) => a + u.valor, 0) / recentes.length,
        sensores: recentes.length,
      });
    }
    return pontos;
  }

  private lerComando(dados: Record<string, unknown>) {
    const texto = String(dados['acao'] ?? '').toLowerCase();
    const acao: Acao | null = texto === 'ligar' ? 'Ligar' : texto === 'desligar' ? 'Desligar' : null;
    const duracao = Number(dados['duracaoSegundos']);
    if (!acao) return { erro: invalido({ acao: 'Use ligar ou desligar.' }) };
    if (acao === 'Ligar' && !(Number.isInteger(duracao) && duracao >= 1 && duracao <= DURACAO_MAXIMA)) {
      return { erro: invalido({ duracaoSegundos: `Para ligar, informe de 1 a ${DURACAO_MAXIMA} segundos.` }) };
    }
    return { acao, duracao: acao === 'Ligar' ? duracao : null };
  }

  private comandoManual(id: string, dados: Record<string, unknown>, t: number): Resposta {
    const i = this.irrigadores.find((x) => x.id === id && !x.removidoEm);
    if (!i) return naoEncontrado('Esse irrigador');
    const pedido = this.lerComando(dados);
    if (pedido.erro) return pedido.erro;
    if (!i.online) return problema(409, 'O irrigador está offline: o comando não chegaria.');
    return { status: 202, corpo: { ...this.criarComando(i.id, pedido.acao!, pedido.duracao!, 'Manual', t) } };
  }

  private comandoDoSetor(setorId: number, dados: Record<string, unknown>, t: number): Resposta {
    if (!this.setores.some((s) => s.id === setorId)) return naoEncontrado('Esse setor');
    const pedido = this.lerComando(dados);
    if (pedido.erro) return pedido.erro;
    const doSetor = this.solos.filter((s) => s.setorId === setorId).map((s) => this.irrigadorDe(s.id)).filter((i) => i !== undefined);
    if (!doSetor.length) return problema(409, 'Nenhum solo do setor tem irrigador.');
    const online = doSetor.filter((i) => i.online);
    if (!online.length) return problema(409, 'Todos os irrigadores do setor estão offline.');
    const comandos = online.map((i) => ({ ...this.criarComando(i.id, pedido.acao!, pedido.duracao!, 'Manual', t) }));
    return { status: 202, corpo: { comandos, offline: doSetor.filter((i) => !i.online).map((i) => i.id) } };
  }

  // ---- Cadastro

  private nome(dados: Record<string, unknown>, obrigatorio: boolean) {
    const nome = String(dados['nome'] ?? '').trim();
    return (obrigatorio ? nome.length >= 1 : true) && nome.length <= 80 ? nome : null;
  }

  private setorValido(valor: unknown): Lugar {
    if (valor === null || valor === undefined || valor === '') return { id: null };
    const id = Number(valor);
    return this.setores.some((s) => s.id === id) ? { id } : { erro: invalido({ setorId: 'Esse setor não existe.' }) };
  }

  private soloValido(valor: unknown): Lugar {
    if (valor === null || valor === undefined || valor === '') return { id: null };
    const id = Number(valor);
    return this.solos.some((s) => s.id === id) ? { id } : { erro: invalido({ soloId: 'Esse solo não existe.' }) };
  }

  /** Um solo tem no máximo um irrigador: pelo cadastro do aparelho, não se tira o que já está lá. */
  private vagaParaIrrigador(valor: unknown, irrigador: string): Lugar {
    const solo = this.soloValido(valor);
    if (solo.erro || solo.id === null) return solo;
    const dono = this.irrigadorDe(solo.id!);
    if (!dono || dono.id === irrigador) return solo;
    const nome = this.solos.find((s) => s.id === solo.id)!.nome;
    return { erro: problema(409, `${nome} já tem um irrigador, ${dono.nome || dono.id}. Troque pelo cadastro do solo.`) };
  }

  private idValido(dados: Record<string, unknown>) {
    const id = String(dados['id'] ?? '').trim();
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return { erro: invalido({ id: 'Use de 1 a 64 letras, números, hífen ou sublinhado.' }) };
    const irrigador = this.irrigadores.find((i) => i.id === id && !i.removidoEm);
    const sensor = this.sensores.find((s) => s.cadastro.id === id && !s.cadastro.removidoEm);
    if (irrigador || sensor) return { erro: problema(409, `${id} já está cadastrado.`) };
    return { id };
  }

  private salvarSetor(id: number | null, dados: Record<string, unknown>): Resposta {
    const nome = this.nome(dados, true);
    if (!nome) return invalido({ nome: 'Dê um nome de 1 a 80 caracteres.' });
    if (this.setores.some((s) => s.id !== id && s.nome.toLowerCase() === nome.toLowerCase())) {
      return problema(409, `Já existe um setor chamado ${nome}.`);
    }
    if (id === null) {
      const setor: Setor = { id: this.proximoId.setor++, nome, criadoEm: iso(this.agora) };
      this.setores.push(setor);
      this.cadastroMudou();
      return { status: 201, corpo: { ...setor } };
    }
    const setor = this.setores.find((s) => s.id === id);
    if (!setor) return naoEncontrado('Esse setor');
    setor.nome = nome;
    this.cadastroMudou();
    return { status: 200, corpo: { ...setor } };
  }

  private excluirSetor(id: number): Resposta {
    if (this.setores.some((s) => s.id === id)) {
      this.setores = this.setores.filter((s) => s.id !== id);
      this.solos.filter((s) => s.setorId === id).forEach((s) => (s.setorId = null));
      this.agendamentos.forEach((a) => (a.setorIds = a.setorIds.filter((s) => s !== id)));
      this.cadastroMudou();
    }
    return { status: 204, corpo: null };
  }

  /** O solo e quem está nele, de uma vez: quem fica de fora do pedido fica sem solo. */
  private salvarSolo(id: number | null, dados: Record<string, unknown>, t: number): Resposta {
    const atual = this.solos.find((s) => s.id === id);
    if (id !== null && !atual) return naoEncontrado('Esse solo');
    const nome = this.nome(dados, true);
    if (!nome) return invalido({ nome: 'Dê um nome de 1 a 80 caracteres.' });
    const setor = this.setorValido(dados['setorId']);
    if (setor.erro) return setor.erro;

    const irrigadorId = dados['irrigadorId'] ? String(dados['irrigadorId']) : null;
    const sensorIds = ((dados['sensorIds'] ?? []) as unknown[]).map(String);
    if (irrigadorId && !this.irrigadores.some((i) => i.id === irrigadorId && !i.removidoEm)) {
      return invalido({ irrigadorId: 'Esse irrigador não existe.' });
    }
    if (sensorIds.some((x) => !this.sensores.some((s) => s.cadastro.id === x && !s.cadastro.removidoEm))) {
      return invalido({ sensorIds: 'Algum sensor escolhido não existe mais.' });
    }

    const umidade = dados['limitesDeUmidade'] as Partial<LimitesDeUmidade> | null | undefined;
    const limitesDeUmidade = umidade
      ? { minima: umidade.minima ?? null, critica: umidade.critica ?? null, maxima: umidade.maxima ?? null } : null;
    const erroDeUmidade = limitesDeUmidade && erroNaUmidade(limitesDeUmidade);
    if (erroDeUmidade) return invalido({ limitesDeUmidade: erroDeUmidade });

    const ph = dados['faixaDePh'] as Partial<FaixaDePh> | null | undefined;
    const faixaDePh = ph ? { minimo: ph.minimo ?? null, maximo: ph.maximo ?? null } : null;
    const erroDePh = faixaDePh && erroNoPh(faixaDePh);
    if (erroDePh) return invalido({ faixaDePh: erroDePh });

    const plantado = String(dados['cultura'] ?? '').trim() || null;
    if (plantado && plantado.length > 40) return invalido({ cultura: 'A cultura vai até 40 caracteres.' });
    const limiteDiarioMinutos = (dados['limiteDiarioMinutos'] ?? null) as number | null;
    const erroDoLimite = limiteDiarioMinutos !== null && erroNoLimiteDiario(limiteDiarioMinutos);
    if (erroDoLimite) return invalido({ limiteDiarioMinutos: erroDoLimite });

    const solo: Solo = atual ?? {
      id: this.proximoId.solo++, nome, setorId: null, ...SEM_CULTURA, limiteDiarioMinutos: null, consideraChuva: true, criadoEm: iso(t),
    };
    const consideraChuva = (dados['consideraChuva'] ?? true) as boolean;
    solo.correcaoDePh = (dados['correcaoDePh'] ?? null) as CorrecaoDePh | null;
    Object.assign(solo, { nome, setorId: setor.id, limitesDeUmidade, faixaDePh, cultura: plantado, limiteDiarioMinutos, consideraChuva });
    if (!atual) {
      this.solos.push(solo);
      this.areas.set(solo.id, novaArea(34 + ruido(6), 0.7 + Math.random() * 0.5, 6 + ruido(0.6)));
    }
    for (const i of this.irrigadores) {
      if (i.id === irrigadorId) i.soloId = solo.id;
      else if (i.soloId === solo.id) i.soloId = null;
    }
    for (const { cadastro: s } of this.sensores) {
      if (sensorIds.includes(s.id)) s.soloId = solo.id;
      else if (s.soloId === solo.id) s.soloId = null;
    }
    this.cadastroMudou();
    return { status: atual ? 200 : 201, corpo: { ...solo } };
  }

  private excluirSolo(id: number): Resposta {
    if (this.solos.some((s) => s.id === id)) {
      this.solos = this.solos.filter((s) => s.id !== id);
      this.areas.delete(id);
      this.irrigadores.filter((i) => i.soloId === id).forEach((i) => (i.soloId = null));
      this.sensores.filter((s) => s.cadastro.soloId === id).forEach((s) => (s.cadastro.soloId = null));
      this.agendamentos.forEach((a) => (a.soloIds = a.soloIds.filter((s) => s !== id)));
      this.cadastroMudou();
    }
    return { status: 204, corpo: null };
  }

  /** Nula sem vazão; o erro, se o número não fizer sentido. */
  private vazao(dados: Record<string, unknown>): { valor: number | null; erro?: Resposta } {
    const bruta = dados['vazaoLitrosPorMinuto'];
    if (bruta === null || bruta === undefined || bruta === '') return { valor: null };
    const valor = Number(bruta);
    return valor > 0 && valor <= 10_000 ? { valor } : {
      valor: null,
      erro: invalido({ vazaoLitrosPorMinuto: 'A vazão precisa ser maior que zero e ir até 10.000 litros por minuto.' }),
    };
  }

  private cadastrarIrrigador(dados: Record<string, unknown>, t: number): Resposta {
    const id = this.idValido(dados);
    if (id.erro) return id.erro;
    const nome = this.nome(dados, false);
    if (nome === null) return invalido({ nome: 'Dê um nome de até 80 caracteres.' });
    const vazao = this.vazao(dados);
    if (vazao.erro) return vazao.erro;
    const solo = this.vagaParaIrrigador(dados['soloId'], id.id!);
    if (solo.erro) return solo.erro;
    const antigo = this.irrigadores.find((i) => i.id === id.id);
    const irrigador: Irrigador = {
      id: id.id!, tipo: 'Irrigador', nome, soloId: solo.id!, online: true, criadoEm: antigo?.criadoEm ?? iso(t),
      removidoEm: null, ligado: false, desligaEm: null, estadoInformadoEm: iso(t), regaAutomatica: dados['regaAutomatica'] !== false,
      vazaoLitrosPorMinuto: vazao.valor,
    };
    this.irrigadores = [...this.irrigadores.filter((i) => i.id !== irrigador.id), irrigador];
    this.cadastroMudou();
    return { status: 201, corpo: { ...irrigador } };
  }

  private atualizarIrrigador(id: string, dados: Record<string, unknown>): Resposta {
    const i = this.irrigadores.find((x) => x.id === id && !x.removidoEm);
    if (!i) return naoEncontrado('Esse irrigador');
    const nome = this.nome(dados, false);
    if (nome === null) return invalido({ nome: 'Dê um nome de até 80 caracteres.' });
    const vazao = this.vazao(dados);
    if (vazao.erro) return vazao.erro;
    const solo = this.vagaParaIrrigador(dados['soloId'], id);
    if (solo.erro) return solo.erro;
    Object.assign(i, {
      nome, soloId: solo.id, regaAutomatica: dados['regaAutomatica'] !== false, vazaoLitrosPorMinuto: vazao.valor,
      corretorDePh: (dados['corretorDePh'] ?? null) as CorretorDePh | null,
    });
    this.cadastroMudou();
    return { status: 200, corpo: { ...i } };
  }

  private removerIrrigador(id: string, t: number): Resposta {
    const i = this.irrigadores.find((x) => x.id === id && !x.removidoEm);
    if (i) {
      Object.assign(i, { removidoEm: iso(t), ligado: false, desligaEm: null, soloId: null });
      this.cadastroMudou();
    }
    return { status: 204, corpo: null };
  }

  private cadastrarSensor(dados: Record<string, unknown>, t: number): Resposta {
    const id = this.idValido(dados);
    if (id.erro) return id.erro;
    const nome = this.nome(dados, false);
    if (nome === null) return invalido({ nome: 'Dê um nome de até 80 caracteres.' });
    const solo = this.soloValido(dados['soloId']);
    if (solo.erro) return solo.erro;
    const sensor = novoSensor({
      id: id.id!, nome, mede: dados['mede'] === 'Ph' ? 'Ph' : 'Umidade', soloId: solo.id!, online: true, criadoEm: iso(t),
    });
    this.sensores = [...this.sensores.filter((s) => s.cadastro.id !== sensor.cadastro.id), sensor];
    this.cadastroMudou();
    return { status: 201, corpo: { ...sensor.cadastro } };
  }

  private atualizarSensor(id: string, dados: Record<string, unknown>): Resposta {
    const s = this.sensores.find((x) => x.cadastro.id === id && !x.cadastro.removidoEm);
    if (!s) return naoEncontrado('Esse sensor');
    const nome = this.nome(dados, false);
    if (nome === null) return invalido({ nome: 'Dê um nome de até 80 caracteres.' });
    const solo = this.soloValido(dados['soloId']);
    if (solo.erro) return solo.erro;
    Object.assign(s.cadastro, { nome, soloId: solo.id });
    this.cadastroMudou();
    return { status: 200, corpo: { ...s.cadastro } };
  }

  private removerSensor(id: string, t: number): Resposta {
    const s = this.sensores.find((x) => x.cadastro.id === id && !x.cadastro.removidoEm);
    if (s) {
      Object.assign(s.cadastro, { removidoEm: iso(t), soloId: null });
      this.cadastroMudou();
    }
    return { status: 204, corpo: null };
  }

  // ---- Agendamentos

  private salvarAgendamento(id: number | null, dados: Record<string, unknown>, t: number): Resposta {
    const atual = id === null ? null : this.agendamentos.find((a) => a.id === id);
    if (id !== null && !atual) return naoEncontrado('Esse agendamento');

    const pedido = dados as Partial<PedidoDeAgendamento>;
    const erros: Record<string, string> = {};
    const nome = String(pedido.nome ?? '').trim();
    const duracao = Number(pedido.duracaoSegundos);
    const dias = [...new Set((pedido.dias ?? []).map(Number))].filter((d) => d >= 0 && d <= 6).sort();
    const hora = /^([01]\d|2[0-3]):[0-5]\d$/;
    const horarios = [...new Set(pedido.horarios ?? [])].sort();
    const inicio = pedido.janelaInicio || null;
    const fim = pedido.janelaFim || null;
    const soloIds = (pedido.soloIds ?? []).map(Number);
    const setorIds = (pedido.setorIds ?? []).map(Number);

    if (!nome || nome.length > 80) erros['nome'] = 'Dê um nome de 1 a 80 caracteres.';
    if (!(Number.isInteger(duracao) && duracao >= 1 && duracao <= DURACAO_MAXIMA)) {
      erros['duracaoSegundos'] = `A rega dura de 1 a ${DURACAO_MAXIMA} segundos.`;
    }
    if (!dias.length) erros['dias'] = 'Marque pelo menos um dia da semana.';
    if (pedido.tipo === 'Horarios') {
      if (!horarios.length || horarios.length > 24 || !horarios.every((h) => hora.test(h))) {
        erros['horarios'] = 'Informe de 1 a 24 horários no formato 06:30.';
      }
    } else if (pedido.tipo === 'Intervalo') {
      const intervalo = Number(pedido.intervaloMinutos);
      if (!(Number.isInteger(intervalo) && intervalo >= configuracao.intervaloMinimoMinutos && intervalo <= 1440)) {
        erros['intervaloMinutos'] = `O intervalo vai de ${configuracao.intervaloMinimoMinutos} a 1440 minutos.`;
      }
      if (inicio && !hora.test(inicio)) erros['janelaInicio'] = 'Use o formato 06:30.';
      if (fim && !hora.test(fim)) erros['janelaFim'] = 'Use o formato 18:00.';
      if (inicio && fim && hora.test(inicio) && hora.test(fim) && fim <= inicio) {
        erros['janelaFim'] = 'O fim da janela precisa ser depois do início.';
      }
    } else {
      erros['tipo'] = 'Escolha Horarios ou Intervalo.';
    }
    if (!soloIds.length && !setorIds.length) erros['alvos'] = 'Escolha pelo menos um solo ou setor.';
    else if (soloIds.some((x) => !this.solos.some((s) => s.id === x)) ||
      setorIds.some((x) => !this.setores.some((s) => s.id === x))) {
      erros['alvos'] = 'Algum solo ou setor escolhido não existe mais.';
    }
    if (Object.keys(erros).length) return invalido(erros);

    const base: Agendamento = {
      id: atual?.id ?? this.proximoId.agendamento++, nome, ativo: pedido.ativo !== false, tipo: pedido.tipo!,
      horarios: pedido.tipo === 'Horarios' ? horarios : [],
      intervaloMinutos: pedido.tipo === 'Intervalo' ? Number(pedido.intervaloMinutos) : null,
      janelaInicio: pedido.tipo === 'Intervalo' ? inicio : null,
      janelaFim: pedido.tipo === 'Intervalo' ? fim : null,
      dias, duracaoSegundos: duracao, pularSeNaoPrecisar: pedido.pularSeNaoPrecisar !== false,
      soloIds: [...new Set(soloIds)], setorIds: [...new Set(setorIds)],
      criadoEm: atual?.criadoEm ?? iso(t), ultimaExecucaoEm: atual?.ultimaExecucaoEm ?? null, proximaExecucaoEm: null,
    };
    base.proximaExecucaoEm = proximaExecucao(base, t);
    this.agendamentos = [...this.agendamentos.filter((a) => a.id !== base.id), base];
    this.emitir('agendamento', base);
    return { status: atual ? 200 : 201, corpo: { ...base } };
  }

  private excluirAgendamento(id: number): Resposta {
    if (this.agendamentos.some((a) => a.id === id)) {
      this.agendamentos = this.agendamentos.filter((a) => a.id !== id);
      this.cadastroMudou();
    }
    return { status: 204, corpo: null };
  }

  private executarAgora(id: number, t: number): Resposta {
    const a = this.agendamentos.find((x) => x.id === id);
    if (!a) return naoEncontrado('Esse agendamento');
    if (!a.ativo) return problema(409, 'O agendamento está desativado.');
    this.executarAgendamento(a, t);
    a.ultimaExecucaoEm = iso(t);
    this.emitir('agendamento', a);
    return { status: 202, corpo: null };
  }
}

interface Veredito {
  regar: boolean;
  motivo: MotivoDaDecisao;
  descricao: string;
  duracao: number;
  umidade: { valor: number; sensores: number } | null;
}

const nao = (motivo: MotivoDaDecisao, descricao: string, umidade: Veredito['umidade'] = null): Veredito =>
  ({ regar: false, motivo, descricao, duracao: 0, umidade });
const sim = (motivo: MotivoDaDecisao, descricao: string, duracao: number, umidade: Veredito['umidade']): Veredito =>
  ({ regar: true, motivo, descricao, duracao, umidade });

const minutosDe = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/**
 * O próximo horário de um agendamento depois de `depois`, como o Calendario da API,
 * no fuso da fazenda. Nula quando o agendamento está desativado.
 */
export function proximaExecucao(a: Pick<Agendamento, 'ativo' | 'tipo' | 'horarios' | 'intervaloMinutos' | 'janelaInicio' | 'janelaFim' | 'dias'>, depois: number): string | null {
  if (!a.ativo || !a.dias.length) return null;
  const local = depois + FUSO_MS;
  const meiaNoite = Math.floor(local / (24 * 60 * MINUTO)) * 24 * 60 * MINUTO;

  for (let dia = 0; dia <= 7; dia++) {
    const inicioDoDia = meiaNoite + dia * 24 * 60 * MINUTO;
    if (!a.dias.includes(new Date(inicioDoDia).getUTCDay())) continue;

    let minutos: number[];
    if (a.tipo === 'Horarios') {
      minutos = a.horarios.map(minutosDe).sort((x, y) => x - y);
    } else {
      const passo = a.intervaloMinutos ?? 60;
      const de = a.janelaInicio ? minutosDe(a.janelaInicio) : 0;
      const ate = a.janelaFim ? minutosDe(a.janelaFim) : 24 * 60 - 1;
      minutos = [];
      for (let m = de; m <= ate; m += passo) minutos.push(m);
    }
    const proximo = minutos.map((m) => inicioDoDia + m * MINUTO).find((quando) => quando > local);
    if (proximo !== undefined) return new Date(proximo - FUSO_MS).toISOString();
  }
  return null;
}

let instancia: FazendaSimulada | undefined;

/** A fazenda da demonstração, criada na primeira vez que alguém pede. */
export function fazendaSimulada() {
  return (instancia ??= new FazendaSimulada(Date.now()));
}
