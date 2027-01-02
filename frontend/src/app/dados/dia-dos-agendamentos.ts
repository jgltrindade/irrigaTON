// Os agendamentos vistos por um dia: as contas da página de Agendamentos, em funções puras.
// Um dia é o texto que diaDe devolve ("2027-01-03"), já no fuso da fazenda; uma hora são os minutos desde a meia-noite.
import { formatarTempo, plural } from './formatos';
import { juntar } from './mesclagem';
import { Agendamento, Irrigador, PedidoDeAgendamento, Solo } from './modelos';

const DIA_MS = 86_400_000;
export const DIAS_DA_SEMANA = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
export const DIAS_CURTOS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

const comMaiuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
export const minutosDe = (hora: string) => Number(hora.slice(0, 2)) * 60 + Number(hora.slice(3, 5));
export const horaDe = (minutos: number) =>
  `${String(Math.floor(minutos / 60)).padStart(2, '0')}:${String(minutos % 60).padStart(2, '0')}`;

// ---- O calendário

const meiaNoite = (dia: string) => Date.parse(`${dia}T00:00:00Z`);
export const diaDaSemana = (dia: string) => new Date(meiaNoite(dia)).getUTCDay();
export const somarDias = (dia: string, n: number) => new Date(meiaNoite(dia) + n * DIA_MS).toISOString().slice(0, 10);
const diasEntre = (de: string, ate: string) => Math.round((meiaNoite(ate) - meiaNoite(de)) / DIA_MS);
const numero = (dia: string) => Number(dia.slice(8));
const mes = (dia: string) => MESES[Number(dia.slice(5, 7)) - 1];

/** "domingo, 3 de janeiro". */
export const diaPorExtenso = (dia: string) => `${DIAS_DA_SEMANA[diaDaSemana(dia)]}, ${numero(dia)} de ${mes(dia)}`;

/** "dom, 3" ou, em outro mês, "qua, 10 fev". */
export const diaCurto = (dia: string, hoje: string) =>
  `${DIAS_CURTOS[diaDaSemana(dia)]}, ${numero(dia)}${dia.slice(0, 7) === hoje.slice(0, 7) ? '' : ` ${mes(dia).slice(0, 3)}`}`;

/** "Amanhã", "Domingo" ou, passada a semana, "Quarta, 10 fev". */
export function tituloDoDia(dia: string, hoje: string): string {
  const faltam = diasEntre(hoje, dia);
  const semana = comMaiuscula(DIAS_DA_SEMANA[diaDaSemana(dia)]);
  return faltam === 0 ? 'Hoje' : faltam === 1 ? 'Amanhã' : faltam < 7 ? semana : `${semana}, ${numero(dia)} ${mes(dia).slice(0, 3)}`;
}

/** No meio de uma frase: "hoje", "amanhã", "no domingo", "na quarta" ou "em 10 de fevereiro". */
export function noDia(dia: string, hoje: string): string {
  const faltam = diasEntre(hoje, dia);
  const d = diaDaSemana(dia);
  if (faltam === 0) return 'hoje';
  if (faltam === 1) return 'amanhã';
  return faltam < 7 ? `${d === 0 || d === 6 ? 'no' : 'na'} ${DIAS_DA_SEMANA[d]}` : `em ${numero(dia)} de ${mes(dia)}`;
}

/** Um mês da folhinha, tantos meses à frente de hoje. */
export function diasDoMes(hoje: string, aFrente: number) {
  const [ano, m] = [Number(hoje.slice(0, 4)), Number(hoje.slice(5, 7)) - 1 + aFrente];
  const primeiro = new Date(Date.UTC(ano, m, 1)).toISOString().slice(0, 10);
  const quantos = new Date(Date.UTC(ano, m + 1, 0)).getUTCDate();
  return {
    titulo: `${comMaiuscula(mes(primeiro))} de ${primeiro.slice(0, 4)}`,
    /** Quantas casas ficam vazias antes do dia 1, com a semana começando no domingo. */
    vazios: diaDaSemana(primeiro),
    dias: Array.from({ length: quantos }, (_, i) => {
      const dia = somarDias(primeiro, i);
      return { dia, numero: i + 1, passou: dia < hoje };
    }),
  };
}

// ---- As regas de um dia

type Regra = Pick<Agendamento, 'tipo' | 'horarios' | 'intervaloMinutos' | 'janelaInicio' | 'janelaFim'>;

/** Como o Calendario da API: os horários em ordem ou, de tempo em tempo, do começo ao fim da janela. */
export function horariosDoDia(a: Regra): number[] {
  if (a.tipo === 'Horarios') return [...new Set(a.horarios.filter(Boolean).map(minutosDe))].sort((x, y) => x - y);
  const passo = a.intervaloMinutos ?? 0;
  const horarios: number[] = [];
  if (!(passo >= 1)) return horarios;
  const fim = a.janelaFim ? minutosDe(a.janelaFim) : 1439;
  for (let m = a.janelaInicio ? minutosDe(a.janelaInicio) : 0; m <= fim; m += passo) horarios.push(m);
  return horarios;
}

export interface AgendamentoDoDia {
  agendamento: Agendamento;
  horarios: number[];
  /** Os que ainda não passaram: em outro dia, todos. */
  faltam: number[];
}

/**
 * Quem rega num dia, de quem rega antes a quem já terminou, e quem não rega nele.
 * Um pausado fica no lugar que teria ligado: desligar a chave não embaralha os cartões.
 */
export function agendamentosDoDia(
  agendamentos: readonly Agendamento[], dia: string, agora: number | null,
): { regam: AgendamentoDoDia[]; outros: Agendamento[] } {
  const semana = diaDaSemana(dia);
  const porNome = (a: Agendamento, b: Agendamento) => a.nome.localeCompare(b.nome, 'pt-BR') || a.id - b.id;
  const vez = (x: AgendamentoDoDia) => x.faltam[0] ?? 2000 + (x.horarios[0] ?? 0);
  const regam = agendamentos.filter((a) => a.dias.includes(semana)).map((agendamento) => {
    const horarios = horariosDoDia(agendamento);
    return { agendamento, horarios, faltam: agora === null ? horarios : horarios.filter((m) => m > agora) };
  });
  return {
    regam: regam.sort((x, y) => vez(x) - vez(y) || porNome(x.agendamento, y.agendamento)),
    outros: agendamentos.filter((a) => !a.dias.includes(semana)).sort(porNome),
  };
}

/** Quantos agendamentos ligados regam numa data: os pontos do calendário. */
export const quantosRegam = (agendamentos: readonly Agendamento[], dia: string) =>
  agendamentos.filter((a) => a.ativo && a.dias.includes(diaDaSemana(dia))).length;

// ---- As próximas

export interface Momento { dia: string; minutos: number }

export function proximosMomentos(a: Regra & Pick<Agendamento, 'ativo' | 'dias'>, hoje: string, agora: number, quantos: number): Momento[] {
  const momentos: Momento[] = [];
  const horarios = a.ativo ? horariosDoDia(a) : [];
  for (let d = 0; d <= 7 && momentos.length < quantos; d++) {
    const dia = somarDias(hoje, d);
    if (!a.dias.includes(diaDaSemana(dia))) continue;
    for (const minutos of horarios) if ((d > 0 || minutos > agora) && momentos.length < quantos) momentos.push({ dia, minutos });
  }
  return momentos;
}

/** "hoje às 17:30", "domingo às 06:00" ou, na outra semana, "sexta, dia 8, às 06:00". */
export function falarMomento({ dia, minutos }: Momento, hoje: string): string {
  const faltam = diasEntre(hoje, dia);
  const semana = DIAS_DA_SEMANA[diaDaSemana(dia)];
  const quando = faltam === 0 ? 'hoje' : faltam === 1 ? 'amanhã' : faltam < 7 ? semana : `${semana}, dia ${numero(dia)},`;
  return `${quando} às ${horaDe(minutos)}`;
}

/** "18 min", "3 h 20" ou "2 dias". Vazio quando já é hora. */
export function quantoFalta(ms: number): string {
  const minutos = Math.round(ms / 60_000);
  if (minutos < 1) return '';
  return minutos < 1440 ? formatarTempo(minutos * 60) : plural(Math.round(minutos / 1440), 'dia', 'dias');
}

// ---- O que ele rega

type Alvos = Pick<Agendamento, 'setorIds' | 'soloIds'>;
type Irrigadores = ReadonlyMap<number, Pick<Irrigador, 'vazaoLitrosPorMinuto'>>;

/** Os solos que recebem água: os dos setores e os avulsos, menos quem não tem irrigador. */
export const solosRegados = (a: Alvos, solos: readonly Solo[], irrigadores: Irrigadores) =>
  solos.filter((s) => irrigadores.has(s.id) && ((s.setorId !== null && a.setorIds.includes(s.setorId)) || a.soloIds.includes(s.id)));

/** Os litros de uma rega, e os solos que ficam fora da conta por não terem a vazão cadastrada. */
export function aguaPorRega(a: Alvos & Pick<Agendamento, 'duracaoSegundos'>, solos: readonly Solo[], irrigadores: Irrigadores) {
  let litros = 0;
  const semVazao: string[] = [];
  for (const s of solosRegados(a, solos, irrigadores)) {
    const vazao = irrigadores.get(s.id)?.vazaoLitrosPorMinuto;
    if (vazao) litros += (vazao * a.duracaoSegundos) / 60;
    else semVazao.push(s.nome);
  }
  return { litros, semVazao };
}

const parteDoDia = (m: number) => (m < 720 ? 'de manhã' : m < 1080 ? 'à tarde' : 'à noite');

/** Para quem não quer dar nome: "Horta do açude, de manhã". */
export function nomeSugerido(a: Regra, alvos: readonly string[]): string {
  if (!alvos.length) return '';
  const horarios = horariosDoDia(a);
  const partes = new Set(horarios.map(parteDoDia));
  const quando = a.tipo === 'Intervalo' ? `a cada ${intervaloFalado(a.intervaloMinutos ?? 0)}`
    : partes.size === 1 ? [...partes][0]
    : horarios.length <= 3 ? `às ${juntar(horarios.map(horaDe))}` : `${horarios.length} vezes ao dia`;
  const resto = `${alvos.length > 1 ? ` e mais ${alvos.length - 1}` : ''}${quando ? `, ${quando}` : ''}`;
  return alvos[0].slice(0, 80 - resto.length) + resto;
}

/** "45 s", "2 min" ou "1 min 30 s": a duração exata de uma rega, sem quebrar a linha entre o número e a unidade. */
export function duracaoFalada(segundos: number): string {
  const [min, s] = [Math.floor(segundos / 60), segundos % 60];
  return [min && `${min}\u00a0min`, (s || !min) && `${s}\u00a0s`].filter(Boolean).join(' ');
}

/** "20 min" ou "2 h", como no resto do painel. */
export const intervaloFalado = (minutos: number) => (minutos > 0 && minutos % 60 === 0 ? `${minutos / 60} h` : `${minutos} min`);

// ---- O que falta para salvar

/** As partes da frase que monta um agendamento: regar o quê, quando e por quanto tempo. */
export type Parte = 'oque' | 'quando' | 'quanto';
export const PARTES: readonly Parte[] = ['oque', 'quando', 'quanto'];

/** O que impede de salvar, como a API confere, e em que parte da frase se resolve. */
export function faltaNoPedido(
  r: PedidoDeAgendamento, limites: { intervaloMinimo: number; duracaoMaxima: number },
): { parte: Parte; texto: string } | null {
  const inteiro = (n: number | null, de: number, ate: number) => Number.isInteger(n) && n! >= de && n! <= ate;
  if (!r.soloIds.length && !r.setorIds.length) return { parte: 'oque', texto: 'Escolha pelo menos um solo ou setor.' };
  if (!r.dias.length) return { parte: 'quando', texto: 'Marque pelo menos um dia.' };
  if (r.tipo === 'Horarios') {
    const quantos = horariosDoDia(r).length;
    if (!quantos) return { parte: 'quando', texto: 'Escolha pelo menos um horário.' };
    if (quantos > 24) return { parte: 'quando', texto: 'São até 24 horários por dia. Para mais, use de tempo em tempo.' };
  } else {
    if (!inteiro(r.intervaloMinutos, limites.intervaloMinimo, 1440)) {
      return { parte: 'quando', texto: `O intervalo vai de ${limites.intervaloMinimo} minutos a 24 horas.` };
    }
    if (r.janelaInicio && r.janelaFim && r.janelaFim <= r.janelaInicio) return { parte: 'quando', texto: 'O fim precisa ser depois do começo.' };
  }
  if (!inteiro(r.duracaoSegundos, 1, limites.duracaoMaxima)) {
    return { parte: 'quanto', texto: `A rega dura de 1 a ${limites.duracaoMaxima} segundos.` };
  }
  return null;
}

/** Onde, na frase, fica o campo de que a API reclamou. */
export const parteDoErro = (campo: string): Parte =>
  campo === 'alvos' ? 'oque' : campo === 'nome' || campo === 'duracaoSegundos' ? 'quanto' : 'quando';

