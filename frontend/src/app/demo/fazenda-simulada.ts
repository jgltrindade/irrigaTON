import {
  Acao, Agendamento, Comando, Configuracao, Decisao, Fazenda, Grandeza, Irrigador, Leitura, MotivoDaDecisao,
  PedidoDeAgendamento, Previsao, Sensor, Setor,
} from '../dados/modelos';

/**
 * Uma fazenda inteira dentro do navegador, para a demonstração no GitHub Pages: faz o papel
 * da API, do banco e do simulador de aparelhos. Segue as mesmas regras da API de verdade
 * (MotorDeDecisao, Calendario, o caminho de um comando) e a física do iot/simulador: o solo
 * seca em minutos e cada segundo de rega devolve 1,5% de umidade.
 *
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

const configuracao: Configuracao = {
  irrigacao: {
    umidadeMinima: 30,
    umidadeCritica: 15,
    duracaoDaRegaSegundos: 10,
    esperaEntreRegasMinutos: 2,
    leituraValidaPorMinutos: 2,
    chuvaMinimaMm: 2,
    probabilidadeMinima: 60,
    intervaloDeAvaliacaoSegundos: 30,
  },
  ph: { minimo: 5.5, maximo: 6.5 },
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
}

const novaArea = (umidade: number, secagem: number, ph: number): Area => ({ umidade, secagem, ph, phDoSolo: ph });

interface SensorSimulado {
  cadastro: Sensor;
  /** Cada sensor tem um pequeno desvio próprio, como no simulador. */
  desvio: number;
  /** O solo de um sensor sem irrigador, que ninguém rega. */
  soloProprio: Area;
}

/** Onde um aparelho fica, ou o erro que impede. */
interface Lugar {
  setorId?: number | null;
  irrigadorId?: string | null;
  erro?: Resposta;
}

interface Lido {
  em: number;
  valor: number;
}

interface Tarefa {
  quando: number;
  fazer: (agora: number) => void;
}

const iso = (ms: number) => new Date(ms).toISOString();
const arredondar = (n: number) => Math.round(n * 10) / 10;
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

/** Um sensor que ainda não leu nada. O desvio próprio e o solo de quem não tem irrigador dependem do que ele mede. */
function novoSensor(c: Pick<Sensor, 'id' | 'nome' | 'mede' | 'setorId' | 'irrigadorId' | 'online' | 'criadoEm'>): SensorSimulado {
  const desvios: Record<Grandeza, number> = { Umidade: 2.5, Ph: 0.05 };
  return {
    cadastro: {
      ...c, tipo: 'Sensor', removidoEm: null,
      ultimaLeituraEm: null, ultimaUmidade: null, ultimoPh: null, ultimaTemperatura: null,
    },
    desvio: ruido(desvios[c.mede]),
    soloProprio: novaArea(36, 0.05, 6.2),
  };
}

export class FazendaSimulada {
  private agora: number;
  private emitindo = false;
  private readonly ouvintes = new Set<Ouvinte>();

  private setores: Setor[] = [];
  private irrigadores: Irrigador[] = [];
  private readonly areas = new Map<string, Area>();
  private sensores: SensorSimulado[] = [];
  private readonly leituras = new Map<string, Lido[]>();
  private decisoes: Decisao[] = [];
  private comandos: Comando[] = [];
  private agendamentos: Agendamento[] = [];
  private tarefas: Tarefa[] = [];
  private readonly ultimoMotivo = new Map<string, MotivoDaDecisao>();
  private readonly previsao: Previsao;

  private proximaLeitura: number;
  private proximaAvaliacao: number;
  private proximoId = { setor: 3, decisao: 1, leitura: 1, agendamento: 4 };

  constructor(agora: number) {
    const inicio = agora - 30 * MINUTO;
    this.agora = inicio;
    this.proximaLeitura = inicio;
    this.proximaAvaliacao = inicio + 20_000;
    this.previsao = { consultadaEm: iso(agora - 8 * MINUTO), horas: 6, chuvaMm: 1.4, probabilidadeMaxima: 45 };
    this.montarFazenda(inicio);
    this.avancarAte(agora);
    this.emitindo = true;
    setInterval(() => this.avancarAte(Date.now()), 500);
  }

  /** Recebe os eventos ao vivo, como o /api/eventos. Devolve a função que cancela. */
  ouvir(ouvinte: Ouvinte) {
    this.ouvintes.add(ouvinte);
    return () => void this.ouvintes.delete(ouvinte);
  }

  // ---- A fazenda do começo, parecida com a do simulador

  private montarFazenda(t: number) {
    const criadoEm = iso(t - 3 * 24 * 60 * MINUTO);
    this.setores = [
      { id: 1, nome: 'Talhão Norte', criadoEm },
      { id: 2, nome: 'Talhão Sul', criadoEm },
    ];

    // Linha 4 está com a regra desligada e seca devagar: mostra um solo pedindo água
    const linhas: [string, string, number, number, number, number, boolean][] = [
      ['irrigador-01', 'Linha 1', 1, 38, 0.9, 6.1, true],
      ['irrigador-02', 'Linha 2', 1, 31, 1.25, 6.3, true],
      ['irrigador-03', 'Linha 3', 2, 44, 0.75, 6, true],
      ['irrigador-04', 'Linha 4', 2, 26, 0.15, 5.1, false],
      ['irrigador-05', 'Linha 5', 2, 40, 0.6, 6.2, true],
    ];
    for (const [id, nome, setorId, umidade, secagem, ph, regaAutomatica] of linhas) {
      this.irrigadores.push({
        id, tipo: 'Irrigador', nome, setorId, online: true, criadoEm, removidoEm: null,
        ligado: false, desligaEm: null, estadoInformadoEm: iso(t), regaAutomatica,
      });
      this.areas.set(id, novaArea(umidade, secagem, ph));
    }

    for (let n = 1; n <= 9; n++) {
      const irrigadorId = n <= 8 ? `irrigador-0${Math.ceil(n / 2)}` : null;
      this.sensores.push(novoSensor({
        id: `sensor-0${n}`, nome: `Sensor ${n}`, mede: 'Umidade', setorId: n <= 4 ? 1 : 2,
        online: n !== 6, irrigadorId, criadoEm,
      }));
    }
    // Umidade e pH são independentes: as Linhas 1 a 3 só têm umidade, a 4 tem os dois e a 5 só tem pH
    for (const n of [4, 5]) {
      this.sensores.push(novoSensor({
        id: `ph-0${n}`, nome: `Sensor pH ${n}`, mede: 'Ph', setorId: 2, online: true,
        irrigadorId: `irrigador-0${n}`, criadoEm,
      }));
    }
    // O sensor 6 caiu antes da demonstração começar: aparece offline e fora da média
    const caido = this.sensores[5].cadastro;
    Object.assign(caido, { ultimaLeituraEm: iso(t - 25 * MINUTO), ultimaUmidade: 33.8, ultimaTemperatura: 22.4 });

    const agendamento = (a: Omit<Agendamento, 'criadoEm' | 'ultimaExecucaoEm' | 'proximaExecucaoEm'>): Agendamento => {
      const novo = { ...a, criadoEm, ultimaExecucaoEm: null, proximaExecucaoEm: null };
      return { ...novo, proximaExecucaoEm: proximaExecucao(novo, t) };
    };
    this.agendamentos = [
      agendamento({
        id: 1, nome: 'Manhã e fim de tarde', ativo: true, tipo: 'Horarios', horarios: ['06:00', '18:00'],
        intervaloMinutos: null, janelaInicio: null, janelaFim: null, dias: [1, 2, 3, 4, 5],
        duracaoSegundos: 20, pularSeNaoPrecisar: true, irrigadorIds: [], setorIds: [2],
      }),
      agendamento({
        id: 2, nome: 'Ciclo curto da Linha 2', ativo: true, tipo: 'Intervalo', horarios: [],
        intervaloMinutos: 30, janelaInicio: '06:00', janelaFim: '20:00', dias: [0, 1, 2, 3, 4, 5, 6],
        duracaoSegundos: 8, pularSeNaoPrecisar: true, irrigadorIds: ['irrigador-02'], setorIds: [],
      }),
      agendamento({
        id: 3, nome: 'Linha 4 no fim de semana', ativo: false, tipo: 'Horarios', horarios: ['07:30'],
        intervaloMinutos: null, janelaInicio: null, janelaFim: null, dias: [0, 6],
        duracaoSegundos: 45, pularSeNaoPrecisar: false, irrigadorIds: ['irrigador-04'], setorIds: [],
      }),
    ];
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
  }

  /** A física do simulador: secar pelo calor, molhar pelo tempo de bomba ligada. */
  private molharESecar(t: number) {
    const segundos = (t - this.agora) / 1000;
    if (segundos <= 0) return;
    const calor = temperatura(t) / 25;
    for (const i of this.irrigadores) {
      const area = this.areas.get(i.id);
      if (!area) continue;
      const fimDaRega = i.ligado && i.desligaEm ? Math.min(Date.parse(i.desligaEm), t) : this.agora;
      const regando = Math.max(0, (fimDaRega - this.agora) / 1000);
      area.umidade = Math.min(100, Math.max(0, area.umidade - segundos * 0.05 * area.secagem * calor + regando * 1.5));
      area.ph += (7 - area.ph) * (1 - Math.exp(-0.004 * regando));
      area.ph += (area.phDoSolo - area.ph) * (1 - Math.exp(-0.002 * segundos));
    }
    for (const s of this.sensores) {
      s.soloProprio.umidade = Math.max(20, s.soloProprio.umidade - segundos * 0.05 * s.soloProprio.secagem);
    }
    this.agora = t;
  }

  private medir(t: number) {
    for (const s of this.sensores) {
      const c = s.cadastro;
      if (!c.online || c.removidoEm) continue;
      const solo = (c.irrigadorId && this.areas.get(c.irrigadorId)) || s.soloProprio;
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

  private sensoresDe(irrigadorId: string) {
    return this.sensores.filter((s) => s.cadastro.irrigadorId === irrigadorId && !s.cadastro.removidoEm);
  }

  private sensoresQueMedem(mede: Grandeza, irrigadorId: string) {
    return this.sensoresDe(irrigadorId).filter((s) => s.cadastro.mede === mede);
  }

  /** Só os de umidade decidem a rega. */
  private sensoresDeUmidade(irrigadorId: string) {
    return this.sensoresQueMedem('Umidade', irrigadorId);
  }

  private media(irrigadorId: string, t: number) {
    const validas = this.sensoresDeUmidade(irrigadorId)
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
    const quantos = this.sensoresDeUmidade(i.id).length;
    if (!quantos) return nao('SemSensores', 'nenhum sensor de umidade associado: só rega por agendamento ou comando manual');
    const u = this.media(i.id, t);
    if (!u) {
      return nao('SemLeituraRecente', `${quantos === 1 ? '1 sensor de umidade associado' : `${quantos} sensores de umidade associados`}, ` +
        `nenhum com leitura válida nos últimos ${regras.leituraValidaPorMinutos} min`);
    }
    const ultimaRega = this.comandos.find((c) => c.irrigadorId === i.id && c.acao === 'Ligar' &&
      ['Pendente', 'Enviado', 'Confirmado'].includes(c.estado));
    if (ultimaRega && t - Date.parse(ultimaRega.criadoEm) < regras.esperaEntreRegasMinutos * MINUTO) {
      return nao('AguardandoIntervalo', `última rega há menos de ${regras.esperaEntreRegasMinutos} min`, u);
    }
    if (u.valor >= regras.umidadeMinima) return nao('UmidadeAdequada', `${u.texto} não está abaixo de ${regras.umidadeMinima}%`, u);
    if (u.valor < regras.umidadeCritica) return sim('UmidadeCritica', `${u.texto} é crítica: rega sem olhar a previsão`, regras.duracaoDaRegaSegundos, u);
    if (this.chuvaPrevista()) return nao('ChuvaPrevista', `${u.texto}, mas ${this.textoDaChuva()}`, u);
    return sim('SoloSeco', `${u.texto} e sem chuva prevista`, regras.duracaoDaRegaSegundos, u);
  }

  private decidirAgendado(i: Irrigador, t: number, duracao: number, pular: boolean): Veredito {
    if (!i.online) return nao('AparelhoOffline', 'irrigador offline: a rega agendada não aconteceu');
    if (i.ligado) return nao('IrrigadorLigado', 'o irrigador já estava regando');
    const u = this.media(i.id, t);
    if (!pular) return sim('Agendado', 'rega agendada, sem consultar a regra', duracao, u);
    if (!u) return sim('Agendado', 'rega agendada: sem leitura recente de umidade para dizer que não precisa', duracao, null);
    if (u.valor >= regras.umidadeMinima) {
      return nao('UmidadeAdequada', `rega agendada pulada: ${u.texto} não está abaixo de ${regras.umidadeMinima}%`, u);
    }
    if (u.valor >= regras.umidadeCritica && this.chuvaPrevista()) {
      return nao('ChuvaPrevista', `rega agendada pulada: ${u.texto}, mas ${this.textoDaChuva()}`, u);
    }
    return sim('Agendado', `rega agendada: ${u.texto}`, duracao, u);
  }

  private avaliar(t: number) {
    for (const i of this.irrigadores) {
      if (!i.regaAutomatica || i.removidoEm) continue;
      const v = this.decidir(i, t);
      // Como a API: só grava quando o motivo muda ou quando decide regar
      if (!v.regar && this.ultimoMotivo.get(i.id) === v.motivo) continue;
      this.ultimoMotivo.set(i.id, v.motivo);
      this.registrarDecisao(i.id, t, 'Regra', null, v);
      if (v.regar) this.criarComando(i.id, 'Ligar', v.duracao, 'Regra', t);
    }
  }

  private executarAgendamento(a: Agendamento, t: number) {
    const alvos = new Set([
      ...a.irrigadorIds,
      ...this.irrigadores.filter((i) => i.setorId !== null && a.setorIds.includes(i.setorId)).map((i) => i.id),
    ]);
    for (const id of alvos) {
      const i = this.irrigadores.find((x) => x.id === id && !x.removidoEm);
      if (!i) continue;
      const v = this.decidirAgendado(i, t, a.duracaoSegundos, a.pularSeNaoPrecisar);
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
    const c: Comando = {
      id: novoId(), irrigadorId, acao, duracaoSegundos: acao === 'Ligar' ? duracao : null, origem,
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
      Object.assign(c, { estado: 'Confirmado', respondidoEm: iso(agora) });
      Object.assign(i, acao === 'Ligar'
        ? { ligado: true, desligaEm: iso(agora + duracao! * 1000), estadoInformadoEm: iso(agora) }
        : { ligado: false, desligaEm: null, estadoInformadoEm: iso(agora) });
      this.emitir('comando', c);
      this.emitir('irrigador', i);
    });
    return c;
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
      case 'GET setores': return ok(this.setores);
      case 'GET irrigadores': return ok(this.fazenda().irrigadores);
      case 'GET sensores': return ok(this.fazenda().sensores);
      case 'GET agendamentos': return ok(this.agendamentos);
      case 'GET comandos': return ok(this.comandos.slice(0, limite));
      case 'GET decisoes': return ok(this.decisoes.slice(0, limite));
      case 'GET irrigadores/:id/comandos': return ok(this.comandos.filter((c) => c.irrigadorId === id).slice(0, limite));
      case 'GET irrigadores/:id/decisoes': return ok(this.decisoes.filter((d) => d.irrigadorId === id).slice(0, limite));
      case 'GET irrigadores/:id/umidade': 
        return ok(this.serie('Umidade', id, Number(parametros['minutos'] ?? 30), t)
          .map(({ em, valor, sensores }) => ({ em, umidade: arredondar(valor), sensores })));
      case 'GET irrigadores/:id/ph':
        return ok(this.serie('Ph', id, Number(parametros['minutos'] ?? 30), t)
          .map(({ em, valor, sensores }) => ({ em, ph: Math.round(valor * 100) / 100, sensores })));

      case 'POST irrigadores/:id/comandos': return this.comandoManual(id, dados, t);
      case 'POST setores/:id/comandos': return this.comandoDoSetor(Number(id), dados, t);

      case 'POST setores': return this.salvarSetor(null, dados);
      case 'PUT setores/:id': return this.salvarSetor(Number(id), dados);
      case 'DELETE setores/:id': return this.excluirSetor(Number(id));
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
      irrigadores: this.irrigadores.filter((i) => !i.removidoEm),
      sensores: this.sensores.map((s) => s.cadastro).filter((s) => !s.removidoEm),
    };
  }

  /** SerieDoSolo: a média dos sensores de umidade, ou dos de pH, associados hoje, ponto a ponto. */
  private serie(mede: Grandeza, irrigadorId: string, minutos: number, t: number) {
    const desde = t - minutos * MINUTO;
    const validade = regras.leituraValidaPorMinutos * MINUTO;
    const todas = this.sensoresQueMedem(mede, irrigadorId)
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
    const doSetor = this.irrigadores.filter((i) => i.setorId === setorId && !i.removidoEm);
    if (!doSetor.length) return problema(409, 'O setor não tem irrigadores.');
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
    if (valor === null || valor === undefined || valor === '') return { setorId: null };
    const setorId = Number(valor);
    return this.setores.some((s) => s.id === setorId) ? { setorId } : { erro: invalido({ setorId: 'Esse setor não existe.' }) };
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
      this.irrigadores.filter((i) => i.setorId === id).forEach((i) => (i.setorId = null));
      this.sensores.filter((s) => s.cadastro.setorId === id).forEach((s) => (s.cadastro.setorId = null));
      this.agendamentos.forEach((a) => (a.setorIds = a.setorIds.filter((s) => s !== id)));
      this.cadastroMudou();
    }
    return { status: 204, corpo: null };
  }

  private cadastrarIrrigador(dados: Record<string, unknown>, t: number): Resposta {
    const id = this.idValido(dados);
    if (id.erro) return id.erro;
    const nome = this.nome(dados, false);
    if (nome === null) return invalido({ nome: 'Dê um nome de até 80 caracteres.' });
    const setor = this.setorValido(dados['setorId']);
    if (setor.erro) return setor.erro;
    const antigo = this.irrigadores.find((i) => i.id === id.id);
    const irrigador: Irrigador = {
      id: id.id!, tipo: 'Irrigador', nome, setorId: setor.setorId!, online: true, criadoEm: antigo?.criadoEm ?? iso(t),
      removidoEm: null, ligado: false, desligaEm: null, estadoInformadoEm: iso(t), regaAutomatica: dados['regaAutomatica'] !== false,
    };
    this.irrigadores = [...this.irrigadores.filter((i) => i.id !== irrigador.id), irrigador];
    if (!this.areas.has(irrigador.id)) {
      this.areas.set(irrigador.id, novaArea(34 + ruido(6), 0.7 + Math.random() * 0.5, 6 + ruido(0.6)));
    }
    this.cadastroMudou();
    return { status: 201, corpo: { ...irrigador } };
  }

  private atualizarIrrigador(id: string, dados: Record<string, unknown>): Resposta {
    const i = this.irrigadores.find((x) => x.id === id && !x.removidoEm);
    if (!i) return naoEncontrado('Esse irrigador');
    const nome = this.nome(dados, false);
    if (nome === null) return invalido({ nome: 'Dê um nome de até 80 caracteres.' });
    const setor = this.setorValido(dados['setorId']);
    if (setor.erro) return setor.erro;
    Object.assign(i, { nome, setorId: setor.setorId, regaAutomatica: dados['regaAutomatica'] !== false });
    // Mudar o setor de um irrigador leva os sensores dele junto
    this.sensoresDe(i.id).forEach((s) => (s.cadastro.setorId = i.setorId));
    this.cadastroMudou();
    return { status: 200, corpo: { ...i } };
  }

  private removerIrrigador(id: string, t: number): Resposta {
    const i = this.irrigadores.find((x) => x.id === id && !x.removidoEm);
    if (i) {
      Object.assign(i, { removidoEm: iso(t), ligado: false, desligaEm: null });
      this.sensoresDe(id).forEach((s) => (s.cadastro.irrigadorId = null));
      this.agendamentos.forEach((a) => (a.irrigadorIds = a.irrigadorIds.filter((x) => x !== id)));
      this.cadastroMudou();
    }
    return { status: 204, corpo: null };
  }

  private associacao(dados: Record<string, unknown>): Lugar {
    const irrigadorId = dados['irrigadorId'] ? String(dados['irrigadorId']) : null;
    if (!irrigadorId) return this.setorValido(dados['setorId']);
    const irrigador = this.irrigadores.find((i) => i.id === irrigadorId && !i.removidoEm);
    if (!irrigador) return { erro: invalido({ irrigadorId: 'Esse irrigador não existe.' }) };
    // Um sensor associado fica no setor do irrigador
    return { setorId: irrigador.setorId, irrigadorId };
  }

  private cadastrarSensor(dados: Record<string, unknown>, t: number): Resposta {
    const id = this.idValido(dados);
    if (id.erro) return id.erro;
    const nome = this.nome(dados, false);
    if (nome === null) return invalido({ nome: 'Dê um nome de até 80 caracteres.' });
    const lugar = this.associacao(dados);
    if (lugar.erro) return lugar.erro;
    const sensor = novoSensor({
      id: id.id!, nome, mede: dados['mede'] === 'Ph' ? 'Ph' : 'Umidade', setorId: lugar.setorId ?? null,
      irrigadorId: lugar.irrigadorId ?? null, online: true, criadoEm: iso(t),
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
    const lugar = this.associacao(dados);
    if (lugar.erro) return lugar.erro;
    Object.assign(s.cadastro, { nome, setorId: lugar.setorId ?? null, irrigadorId: lugar.irrigadorId ?? null });
    this.cadastroMudou();
    return { status: 200, corpo: { ...s.cadastro } };
  }

  private removerSensor(id: string, t: number): Resposta {
    const s = this.sensores.find((x) => x.cadastro.id === id && !x.cadastro.removidoEm);
    if (s) {
      s.cadastro.removidoEm = iso(t);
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
    const irrigadorIds = pedido.irrigadorIds ?? [];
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
    if (!irrigadorIds.length && !setorIds.length) erros['alvos'] = 'Escolha pelo menos um irrigador ou setor.';
    else if (irrigadorIds.some((x) => !this.irrigadores.some((i) => i.id === x && !i.removidoEm)) ||
      setorIds.some((x) => !this.setores.some((s) => s.id === x))) {
      erros['alvos'] = 'Algum irrigador ou setor escolhido não existe mais.';
    }
    if (Object.keys(erros).length) return invalido(erros);

    const base: Agendamento = {
      id: atual?.id ?? this.proximoId.agendamento++, nome, ativo: pedido.ativo !== false, tipo: pedido.tipo!,
      horarios: pedido.tipo === 'Horarios' ? horarios : [],
      intervaloMinutos: pedido.tipo === 'Intervalo' ? Number(pedido.intervaloMinutos) : null,
      janelaInicio: pedido.tipo === 'Intervalo' ? inicio : null,
      janelaFim: pedido.tipo === 'Intervalo' ? fim : null,
      dias, duracaoSegundos: duracao, pularSeNaoPrecisar: pedido.pularSeNaoPrecisar !== false,
      irrigadorIds: [...new Set(irrigadorIds)], setorIds: [...new Set(setorIds)],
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
