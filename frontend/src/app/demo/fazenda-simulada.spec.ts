import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Agendamento, Comando, Configuracao, Consumo, CorrecaoDoIrrigador, Decisao, Fazenda, Irrigador, Previsao, Solo } from '../dados/modelos';
import { limitesPadrao } from '../dados/limites';
import { calcularPendencias } from '../dados/pendencias';
import { SETORES, SOLOS } from './fazenda-de-exemplo';
import { FazendaSimulada, proximaExecucao, ritmoDaCorrecao } from './fazenda-simulada';
import appsettings from '../../../../backend/IrrigaTon.Api/appsettings.json';

// 19/12/2026 (sábado), 15:00 em São Paulo
const AGORA = Date.parse('2026-12-19T18:00:00Z');

describe('proximaExecucao, no fuso da fazenda', () => {
  const base = { ativo: true, horarios: [], intervaloMinutos: null, janelaInicio: null, janelaFim: null };

  it('pula para o próximo dia marcado', () => {
    const diasUteis = { ...base, tipo: 'Horarios' as const, horarios: ['06:00', '18:00'], dias: [1, 2, 3, 4, 5] };
    expect(proximaExecucao(diasUteis, AGORA)).toBe('2026-12-21T09:00:00.000Z');
  });

  it('usa o horário de hoje que ainda não passou', () => {
    const todoDia = { ...base, tipo: 'Horarios' as const, horarios: ['18:00', '06:00'], dias: [0, 1, 2, 3, 4, 5, 6] };
    expect(proximaExecucao(todoDia, AGORA)).toBe('2026-12-19T21:00:00.000Z');
  });

  it('anda de intervalo em intervalo dentro da janela', () => {
    const ciclo = { ...base, tipo: 'Intervalo' as const, intervaloMinutos: 45, janelaInicio: '06:00', janelaFim: '20:00', dias: [6] };
    expect(proximaExecucao(ciclo, AGORA)).toBe('2026-12-19T18:45:00.000Z'); // 06:00 + 13 × 45 min = 15:45 em São Paulo
  });

  it('não tem próxima quando está desativado', () => {
    expect(proximaExecucao({ ...base, ativo: false, tipo: 'Horarios', horarios: ['06:00'], dias: [1] }, AGORA)).toBeNull();
  });
});

describe('FazendaSimulada', () => {
  let fazenda: FazendaSimulada;
  /** O id do solo, pelo nome dele. */
  const solo = (nome: string) => get<Fazenda>('fazenda').solos.find((s) => s.nome === nome)!.id;
  const get = <T>(caminho: string, parametros: Record<string, string> = {}) =>
    fazenda.responder('GET', caminho, parametros, null).corpo as T;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(AGORA);
    fazenda = new FazendaSimulada(AGORA);
  });

  afterEach(() => vi.useRealTimers());

  it('dá a previsão hora a hora, com a mesma chuva do total da regra', () => {
    const p = get<Previsao>('previsao');
    expect(p.porHora.length).toBe(36);
    const mm = p.porHora.slice(0, p.horas).reduce((a, h) => a + h.chuvaMm!, 0);
    expect(mm).toBeCloseTo(p.chuvaMm);
    // 15:00 em São Paulo: ainda é dia, e às 19:00 já é noite
    const as = (hora: string) => p.porHora.find((h) => h.em === `2026-12-19T${hora}:00:00.000Z`)!;
    expect([as('18').dia, as('21').dia, as('22').dia]).toEqual([true, true, false]);
  });

  it('abre com meia hora de histórico: leituras, decisões da regra e regas', () => {
    const { solos, irrigadores, sensores } = get<Fazenda>('fazenda');
    expect(solos).toHaveLength(15);
    expect(irrigadores).toHaveLength(14); // o viveiro e o canteiro da abóbora não têm, e um está solto
    expect(sensores.filter((s) => s.online).every((s) => s.ultimaLeituraEm)).toBe(true);
    expect(get<Decisao[]>('decisoes').some((d) => d.regar && d.origem === 'Regra')).toBe(true);
    const falhas = get<Comando[]>('comandos').filter((c) => ['Recusado', 'SemResposta'].includes(c.estado));
    expect(falhas.map((c) => [c.irrigadorId, c.estado])).toEqual([['gotejo-alface', 'SemResposta']]);
    expect(get<unknown[]>('solos/1/umidade', { minutos: '30' }).length).toBeGreaterThan(100);
  });

  it.each(['00:10', '06:20', '12:00', '15:00', '21:45'])('mostra cada aviso do painel ao abrir às %s', (hora) => {
    const agora = Date.parse(`2026-12-19T${hora}:00-03:00`);
    vi.setSystemTime(agora);
    fazenda = new FazendaSimulada(agora);
    const { solos, irrigadores, sensores } = get<Fazenda>('fazenda');
    const consumo = get<Consumo>('consumo');
    const configuracao = get<Configuracao>('configuracao');
    const pendencias = calcularPendencias({
      solos, irrigadores, sensores, comandos: get<Comando[]>('comandos'), agora, validadeMs: 2 * 60_000,
      limitesPadrao: limitesPadrao(configuracao), limiteDiarioPadrao: configuracao.irrigacao.limiteDiarioMinutos,
      regadoHoje: (id) => consumo.solos.find((s) => s.soloId === id)!.dias.at(-1)!.segundos,
    });
    const por = new Map(pendencias.map((p) => [p.chave.replace(/-[^-]*\d.*$/, ''), solos.find((s) => s.id === p.soloId)?.nome ?? null]));
    const avisos: Record<string, string | null> = {
      'offline-gotejo-feijao': 'Feijão carioca',
      'sem-sensores': 'Canteiro da abóbora',
      'sem-leitura': 'Cenoura Brasília',
      'sensor-parado-umidade-batata-leira': 'Batata Ágata',
      'umido': 'Milho verde',
      'aparelhos-soltos': null,
    };
    for (const [aviso, nome] of Object.entries(avisos)) expect([aviso, por.get(aviso)]).toEqual([aviso, nome]);
    const textos = pendencias.map((p) => p.texto);
    expect(textos).toContain('Estufa do pimentão com pH alto');
    expect(textos).toContain('Catuaí da encosta com pH baixo');
    // Logo depois da meia-noite o limite do dia recomeça, e às 6h a horta acabou de ser regada
    if (hora !== '00:10') expect(textos).toContain('Batata Ágata chegou ao limite de rega do dia');
    if (hora !== '06:20') expect(textos).toContain('Alface crespa com solo seco');
    expect(textos).toContain('Alface crespa não confirmou o pedido de regar 30 s');
    // O resto está em ordem: nenhum aviso além dos planejados
    const emOrdem = ['Estufa do tomate', 'Bancada do morango', 'Viveiro de mudas', 'Canteiro das ervas', 'Café novo', 'Canteiro de teste', 'Pomar de limão'];
    expect(emOrdem.filter((nome) => pendencias.some((p) => p.soloId === solo(nome)))).toEqual([]);
  });

  it('abre com um solo sendo regado e com os motivos da regra variados', () => {
    expect(get<Decisao[]>('decisoes', { limite: '400' }).length).toBeLessThan(400);
    const motivos = new Set(get<Decisao[]>('decisoes', { limite: '400' }).map((d) => d.motivo));
    for (const motivo of ['UmidadeAdequada', 'SoloSeco', 'UmidadeCritica', 'ChuvaPrevista', 'LimiteDiario', 'SemSensores',
      'SemLeituraRecente', 'AparelhoOffline', 'Agendado'] as const) {
      expect(motivos).toContain(motivo);
    }
    vi.advanceTimersByTime(3_000);
    expect(get<Irrigador[]>('irrigadores').find((i) => i.id === 'gotejo-limao')!.ligado).toBe(true);
  });

  it('no canteiro de teste, o pH passa 7 s normal e 7 s alto, e avisa o painel na hora', () => {
    const avisos: [number, boolean][] = [];
    const parar = fazenda.ouvir((tipo, dados) => {
      const s = dados as { id: string; ultimoPh: number };
      if (tipo !== 'sensor' || s.id !== 'ph-teste') return;
      const alto = s.ultimoPh > 6.8;
      if (alto !== (avisos.at(-1)?.[1] ?? false)) avisos.push([(Date.now() - AGORA) / 1000, alto]);
    });
    vi.advanceTimersByTime(36_000);
    parar();
    expect(avisos).toEqual([[7, true], [14, false], [21, true], [28, false], [35, true]]);
  });

  it('a rega leva corretor com o pH longe da faixa, e a correção espera fazer efeito', () => {
    // Como a API: a correção vem ao lado do irrigador, e só para quem corrige
    const correcao = (id: string) => get<Fazenda>('fazenda').correcoes.find((c) => c.irrigadorId === id)?.correcao;
    const avisos: unknown[] = [];
    fazenda.ouvir((tipo, dados) => { if (tipo === 'correcao') avisos.push((dados as CorrecaoDoIrrigador).correcao?.situacao); });
    const comCorretor = () => get<Comando[]>('irrigadores/gotejo-pimentao/comandos').filter((c) => c.correcaoDePh);
    expect(correcao('gotejo-pimentao')).toMatchObject({ situacao: 'Pronta', sentido: 'Baixar', hoje: 1 });
    expect(comCorretor()).toHaveLength(1);

    fazenda.responder('POST', 'irrigadores/gotejo-pimentao/comandos', {}, { acao: 'ligar', duracaoSegundos: 10 });
    vi.advanceTimersByTime(3_000);
    expect(correcao('gotejo-pimentao')).toMatchObject({ situacao: 'Corrigindo', sentido: 'Baixar' });
    expect(comCorretor()[0]).toMatchObject({ estado: 'Confirmado', correcaoConfirmada: true });
    vi.advanceTimersByTime(10_000);
    expect(correcao('gotejo-pimentao')).toMatchObject({ situacao: 'Esperando', sentido: null, hoje: 2 });
    expect(avisos).toEqual(['Corrigindo', 'Esperando']);

    fazenda.responder('POST', 'irrigadores/gotejo-pimentao/comandos', {}, { acao: 'ligar', duracaoSegundos: 10 });
    expect(comCorretor()).toHaveLength(2);
    expect(correcao('gotejo-tomate')).toMatchObject({ situacao: 'NaFaixa' });
    expect(correcao('gotejo-morango')).toBeUndefined();
  });

  it('usa nomes de verdade, sem repetir nem numerar', () => {
    const { setores, solos, irrigadores, sensores } = get<Fazenda>('fazenda');
    const nomes = [...setores, ...solos, ...irrigadores, ...sensores].map((x) => x.nome);
    expect(new Set(nomes).size).toBe(nomes.length);
    expect(nomes.filter((n) => !n || /\d/.test(n))).toEqual([]);
    expect(SOLOS.every((s) => s.setor === null || SETORES.includes(s.setor))).toBe(true);
    const alvos = get<Agendamento[]>('agendamentos').flatMap((a) => [...a.soloIds, ...a.setorIds]);
    expect(alvos.length).toBeGreaterThan(4);
    expect(alvos.every((id) => Number.isInteger(id))).toBe(true);
  });

  it('tem um solo só com umidade, um com os dois e um só com pH, e a regra não usa o pH', () => {
    const { sensores } = get<Fazenda>('fazenda');
    const mede = (nome: string) => sensores.filter((s) => s.soloId === solo(nome)).map((s) => s.mede);
    expect(mede('Bancada do morango')).toEqual(['Umidade', 'Umidade']);
    expect(mede('Estufa do tomate')).toEqual(['Umidade', 'Umidade', 'Ph']);
    expect(mede('Catuaí da encosta')).toEqual(['Ph']);
    expect(sensores.filter((s) => s.mede === 'Ph').every((s) => s.ultimoPh !== null && s.ultimaUmidade === null)).toBe(true);

    const catuai = solo('Catuaí da encosta');
    expect(get<unknown[]>(`solos/${catuai}/umidade`)).toEqual([]);
    expect(get<unknown[]>(`solos/${solo('Bancada do morango')}/ph`)).toEqual([]);
    const historico = get<{ ph: number; sensores: number }[]>(`solos/${catuai}/ph`, { minutos: '30' });
    expect(historico.length).toBeGreaterThan(100);
    expect(historico.every((p) => p.ph > 4.3 && p.ph < 5 && p.sensores === 1)).toBe(true);
    const daRegra = get<Decisao[]>('irrigadores/gotejo-catuai/decisoes').filter((d) => d.origem === 'Regra');
    expect(daRegra.map((d) => d.motivo)).toEqual(['SemSensores']);
    expect(get<Decisao[]>('irrigadores/gotejo-tomate/decisoes').every((d) => d.sensoresUsados <= 2)).toBe(true);
  });

  it('cadastra um sensor de pH, que passa a medir', () => {
    const r = fazenda.responder('POST', 'sensores', {}, { id: 'ph-novo', nome: '', mede: 'Ph', soloId: 1 });
    expect(r.status).toBe(201);
    vi.advanceTimersByTime(6_000);
    const novo = get<Fazenda>('fazenda').sensores.find((s) => s.id === 'ph-novo')!;
    expect(novo.ultimoPh).toBeGreaterThan(4);
    expect(novo.ultimaUmidade).toBeNull();
  });

  it('o viveiro só mede: não rega, e segue com o histórico dele', () => {
    const { solos, irrigadores } = get<Fazenda>('fazenda');
    const viveiro = solos.find((s) => s.nome === 'Viveiro de mudas')!;
    expect(irrigadores.some((i) => i.soloId === viveiro.id)).toBe(false);
    expect(get<unknown[]>(`solos/${viveiro.id}/umidade`, { minutos: '30' }).length).toBeGreaterThan(100);
  });

  it('cria um solo com aparelhos que estavam em outros, e eles mudam para ele', () => {
    const r = fazenda.responder('POST', 'solos', {}, { nome: 'Estufa do pepino', setorId: 2, irrigadorId: 'gotejo-tomate', sensorIds: ['umidade-pimentao', 'umidade-abobora'] });
    expect(r.status).toBe(201);
    const { id } = r.corpo as Solo;
    const { irrigadores, sensores } = get<Fazenda>('fazenda');
    expect(irrigadores.filter((i) => i.soloId === id).map((i) => i.id)).toEqual(['gotejo-tomate']);
    expect(irrigadores.some((i) => i.soloId === 1)).toBe(false);
    expect(sensores.filter((s) => s.soloId === id).map((s) => s.id)).toEqual(['umidade-pimentao', 'umidade-abobora']);
  });

  it('salvar um solo solta quem ficou de fora, e excluir solta todos e tira dos agendamentos', () => {
    const id = solo('Estufa do pimentão');
    const agendado = () => get<Agendamento[]>('agendamentos').some((a) => a.soloIds.includes(id));
    expect(agendado()).toBe(true);
    fazenda.responder('PUT', `solos/${id}`, {}, { nome: 'Estufa do pimentão', setorId: 1, irrigadorId: 'gotejo-pimentao', sensorIds: ['umidade-pimentao'] });
    const onde = (sensor: string) => get<Fazenda>('fazenda').sensores.find((s) => s.id === sensor)!.soloId;
    expect([onde('umidade-pimentao'), onde('ph-pimentao')]).toEqual([id, null]);

    expect(fazenda.responder('DELETE', `solos/${id}`, {}, null).status).toBe(204);
    expect(onde('umidade-pimentao')).toBeNull();
    expect(get<Fazenda>('fazenda').irrigadores.find((i) => i.id === 'gotejo-pimentao')!.soloId).toBeNull();
    expect(agendado()).toBe(false);
  });

  it('a regra usa os limites do solo, e sem eles volta aos padrões', () => {
    const salvar = (limitesDeUmidade: unknown, faixaDePh: unknown = null) => fazenda.responder('PUT', `solos/${solo('Café novo')}`, {}, {
      nome: 'Café novo', setorId: 4, irrigadorId: 'gotejo-cafe-novo', sensorIds: ['umidade-cafe-novo-primeira'], limitesDeUmidade, faixaDePh,
    });
    const ultima = () => get<Decisao[]>('irrigadores/gotejo-cafe-novo/decisoes')[0];
    // A fazenda pode abrir logo depois de uma rega: espera a água chegar aos sensores
    for (let n = 0; n < 10 && ultima().motivo !== 'UmidadeAdequada'; n++) vi.advanceTimersByTime(30_000);
    expect(ultima().motivo).toBe('UmidadeAdequada');

    // Uma mínima bem acima do que o solo tem: a próxima avaliação rega
    expect(salvar({ minima: 95, critica: 90, maxima: 99 }).status).toBe(200);
    vi.advanceTimersByTime(31_000);
    expect(ultima()).toMatchObject({ regar: true, motivo: 'UmidadeCritica' });

    const recusado = salvar({ minima: 20, critica: 30 });
    expect(recusado.corpo).toEqual({ status: 400, errors: { limitesDeUmidade: ['A umidade crítica precisa ficar abaixo da mínima.'] } });
    expect(salvar(null, { minimo: 7, maximo: 6 }).status).toBe(400);

    expect((salvar(null).corpo as Solo).limitesDeUmidade).toBeNull();
  });

  it('rega o tempo de chegar à mínima mais a folga, e explica', () => {
    const daRegra = get<Decisao[]>('decisoes', { limite: '400' }).filter((d) => d.regar && d.origem === 'Regra');
    expect(daRegra.length).toBeGreaterThan(3);
    const { solos, irrigadores } = get<Fazenda>('fazenda');
    for (const d of daRegra) {
      const regado = solos.find((s) => s.id === irrigadores.find((i) => i.id === d.irrigadorId)!.soloId)!;
      const alvo = (regado.limitesDeUmidade?.minima ?? 30) + 10; // a mínima da cultura, ou a da fazenda, mais a folga
      expect(d.duracaoSegundos).toBe(Math.ceil((alvo - d.umidadeSolo!) / 1.5));
      expect(d.descricao).toContain(`${d.duracaoSegundos} s para chegar a ${alvo}%`);
    }
  });

  it('a chuva prevista adia a rega a céu aberto, e não a das estufas', () => {
    const { solos, setores, irrigadores } = get<Fazenda>('fazenda');
    const estufas = setores.find((s) => s.nome === 'Estufas da sede')!.id;
    expect(solos.filter((s) => !s.consideraChuva).map((s) => s.nome)).toEqual(solos.filter((s) => s.setorId === estufas).map((s) => s.nome));

    const cobertos = new Set(irrigadores.filter((i) => solos.some((s) => s.id === i.soloId && !s.consideraChuva)).map((i) => i.id));
    const decisoes = get<Decisao[]>('decisoes', { limite: '400' });
    expect(decisoes.some((d) => d.motivo === 'ChuvaPrevista')).toBe(true);
    expect(decisoes.filter((d) => d.motivo === 'ChuvaPrevista' && cobertos.has(d.irrigadorId))).toEqual([]);
    const semEsperar = decisoes.filter((d) => d.motivo === 'SoloSeco' && cobertos.has(d.irrigadorId));
    expect(semEsperar.length).toBeGreaterThan(0);
    expect(semEsperar[0].descricao).toMatch(/^umidade (de|média de) .*, e este solo não considera a previsão de chuva: \d+ s/);
  });

  it('guarda se o solo considera a chuva, e considera quando o pedido não diz', () => {
    const salvar = (mais: object) => fazenda.responder('PUT', `solos/${solo('Canteiro das ervas')}`, {}, {
      nome: 'Canteiro das ervas', setorId: 2, irrigadorId: 'gotejo-ervas', sensorIds: ['umidade-ervas'], ...mais,
    }).corpo as Solo;
    expect(salvar({ consideraChuva: false }).consideraChuva).toBe(false);
    expect(salvar({}).consideraChuva).toBe(true);
  });

  it('para no limite diário do solo e volta a regar no dia seguinte', () => {
    const r = fazenda.responder('PUT', `solos/${solo('Canteiro das ervas')}`, {}, {
      nome: 'Canteiro das ervas', setorId: 2, irrigadorId: 'gotejo-ervas', sensorIds: ['umidade-ervas'], limiteDiarioMinutos: 1,
    });
    expect(r.status).toBe(200);
    const daRegra = () => get<Decisao[]>('irrigadores/gotejo-ervas/decisoes', { limite: '400' }).filter((d) => d.origem === 'Regra');

    vi.advanceTimersByTime(30 * 60_000);
    expect(daRegra()[0]).toMatchObject({ regar: false, motivo: 'LimiteDiario' });
    expect(daRegra()[0].descricao).toMatch(/limite de 1 min de rega por dia$/);

    vi.setSystemTime(Date.parse('2026-12-20T03:10:00Z')); // 00:10 em São Paulo
    fazenda.responder('GET', 'fazenda', {}, null);
    expect(daRegra()[0].decididaEm > '2026-12-20T03:00:00Z').toBe(true);
    expect(daRegra().some((d) => d.regar && d.decididaEm > '2026-12-20T03:00:00Z')).toBe(true);
  });

  it('mede a água em litros pela vazão, e uma rega nova entra na conta de hoje', () => {
    const hoje = (nome: string) => {
      const c = get<Consumo>('consumo', { dias: '7' });
      expect(c.dias).toHaveLength(7);
      expect(c.dias.at(-1)).toBe('2026-12-19');
      return c.solos.find((s) => s.soloId === solo(nome))!.dias.at(-1)!;
    };
    const antes = hoje('Alface crespa');
    fazenda.responder('POST', 'irrigadores/gotejo-alface/comandos', {}, { acao: 'ligar', duracaoSegundos: 60 });
    vi.advanceTimersByTime(70_000);
    const depois = hoje('Alface crespa');
    expect(depois.segundos - antes.segundos).toBe(60);
    expect(depois.litros - antes.litros).toBeCloseTo(18, 5); // 18 L/min
    expect(hoje('Viveiro de mudas')).toMatchObject({ segundos: 0, litros: 0 }); // o viveiro não tem irrigador
  });

  it('sem vazão, sobra o tempo de rega até alguém informar', () => {
    const irrigador = (vazaoLitrosPorMinuto: number | null) =>
      fazenda.responder('PUT', 'irrigadores/gotejo-alface', {}, { nome: 'Gotejo da alface', soloId: null, regaAutomatica: false, vazaoLitrosPorMinuto });
    expect(irrigador(-2).status).toBe(400);

    const estufa = (fazenda.responder('POST', 'solos', {}, { nome: 'Estufa do pepino' }).corpo as Solo).id;
    fazenda.responder('PUT', 'irrigadores/gotejo-alface', {}, { nome: '', soloId: estufa, regaAutomatica: false });
    fazenda.responder('POST', 'irrigadores/gotejo-alface/comandos', {}, { acao: 'ligar', duracaoSegundos: 30 });
    vi.advanceTimersByTime(40_000);
    const hoje = () => get<Consumo>('consumo').solos.find((s) => s.soloId === estufa)!.dias.at(-1)!;
    expect(hoje()).toMatchObject({ segundos: 30, litros: 0, segundosSemVazao: 30 });

    irrigador(20);
    expect(hoje()).toMatchObject({ segundos: 30, litros: 10, segundosSemVazao: 0 });
  });

  it('as culturas prontas são as mesmas da API', () => {
    const { culturas } = get<Configuracao>('configuracao');
    const daApi = (appsettings as { Culturas: { Nome: string; Umidade: Record<string, number>; Ph: Record<string, number> }[] }).Culturas;
    expect(culturas).toEqual(daApi.map((c) => ({
      nome: c.Nome,
      umidade: { minima: c.Umidade['Minima'], critica: c.Umidade['Critica'], maxima: c.Umidade['Maxima'] },
      ph: { minimo: c.Ph['Minimo'], maximo: c.Ph['Maximo'] },
    })));
  });

  it('o ritmo da correção de pH é o da API', () => {
    const { EsperaMinutos, MediaMinutos } = (appsettings as { CorrecaoDePh: Record<string, number> }).CorrecaoDePh;
    expect(ritmoDaCorrecao).toEqual({ esperaMinutos: EsperaMinutos, mediaMinutos: MediaMinutos });
  });

  it('um solo que já tem irrigador não recebe outro pelo cadastro do aparelho', () => {
    const r = fazenda.responder('PUT', 'irrigadores/gotejo-tomate', {}, { nome: '', soloId: 2, regaAutomatica: true });
    expect(r.status).toBe(409);
    expect(fazenda.responder('PUT', 'irrigadores/gotejo-tomate', {}, { nome: 'Bomba', soloId: 1, regaAutomatica: true }).status).toBe(200);
  });

  it('leva um comando manual até a confirmação e liga o irrigador', () => {
    const eventos: string[] = [];
    fazenda.ouvir((tipo) => eventos.push(tipo));

    const resposta = fazenda.responder('POST', 'irrigadores/gotejo-alface/comandos', {}, { acao: 'ligar', duracaoSegundos: 20 });
    expect(resposta.status).toBe(202);
    expect((resposta.corpo as Comando).estado).toBe('Pendente');

    vi.advanceTimersByTime(2_000);
    const alface = get<Fazenda>('fazenda').irrigadores.find((i) => i.id === 'gotejo-alface') as Irrigador;
    expect(alface.ligado).toBe(true);
    expect(get<Comando[]>('irrigadores/gotejo-alface/comandos')[0].estado).toBe('Confirmado');
    expect(eventos).toContain('irrigador');
  });

  it('responde os erros no formato da API', () => {
    const fora = fazenda.responder('POST', 'irrigadores/gotejo-tomate/comandos', {}, { acao: 'ligar', duracaoSegundos: 900 });
    expect(fora.status).toBe(400);
    expect(fora.corpo).toEqual({ status: 400, errors: { duracaoSegundos: ['Para ligar, informe de 1 a 300 segundos.'] } });

    const repetido = fazenda.responder('POST', 'setores', {}, { nome: 'horta do AÇUDE' });
    expect(repetido.status).toBe(409);
  });
});
