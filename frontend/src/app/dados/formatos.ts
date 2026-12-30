// Datas sempre no fuso da fazenda (o mesmo que os agendamentos usam), não no do navegador.
import { Grandeza } from './modelos';

const numero = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });

let fuso = 'America/Sao_Paulo';
let hora = criar({ hour: '2-digit', minute: '2-digit', second: '2-digit' });
let horaCurta = criar({ hour: '2-digit', minute: '2-digit' });
let diaEHora = criar({ weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
let soDia = criar({ year: 'numeric', month: '2-digit', day: '2-digit' });

function criar(opcoes: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat('pt-BR', { ...opcoes, timeZone: fuso });
}

/** Chamado quando a configuração da API chega. */
export function definirFuso(novo: string) {
  if (novo === fuso) return;
  fuso = novo;
  hora = criar({ hour: '2-digit', minute: '2-digit', second: '2-digit' });
  horaCurta = criar({ hour: '2-digit', minute: '2-digit' });
  diaEHora = criar({ weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  soDia = criar({ year: 'numeric', month: '2-digit', day: '2-digit' });
}

export const formatarNumero = (valor: number) => numero.format(valor);
/** "34,2%" ou "pH 6,2". */
export const formatarMedida = (mede: Grandeza, valor: number) =>
  mede === 'Ph' ? `pH ${formatarNumero(valor)}` : `${formatarNumero(valor)}%`;
export const formatarHora = (data: string | number) => hora.format(new Date(data));
export const formatarHoraCurta = (data: string | number) => horaCurta.format(new Date(data));

/** "hoje às 18:00", "amanhã às 06:00" ou "sáb., 20/12, 06:00". */
export function formatarQuando(data: string | number, agora: number): string {
  const d = new Date(data);
  const dia = soDia.format(d);
  if (dia === soDia.format(agora)) return `hoje às ${horaCurta.format(d)}`;
  if (dia === soDia.format(agora + 86_400_000)) return `amanhã às ${horaCurta.format(d)}`;
  if (dia === soDia.format(agora - 86_400_000)) return `ontem às ${horaCurta.format(d)}`;
  return diaEHora.format(d);
}

/** "agora", "há 12 s", "há 3 min", "há 2 h". */
export function haQuantoTempo(data: string | null, agora: number): string {
  if (!data) return 'nunca';
  const segundos = Math.max(0, Math.round((agora - new Date(data).getTime()) / 1000));
  if (segundos < 2) return 'agora';
  if (segundos < 60) return `há ${segundos} s`;
  const minutos = Math.floor(segundos / 60);
  if (minutos < 60) return `há ${minutos} min`;
  return `há ${Math.floor(minutos / 60)} h`;
}

/** "em 40 s", "em 12 min", "em 3 h". */
export function daquiAQuanto(data: string, agora: number): string {
  const segundos = Math.round((new Date(data).getTime() - agora) / 1000);
  if (segundos <= 1) return 'agora';
  if (segundos < 60) return `em ${segundos} s`;
  const minutos = Math.round(segundos / 60);
  if (minutos < 60) return `em ${minutos} min`;
  return `em ${Math.floor(minutos / 60)} h`;
}

/** Quanto o aparelho demorou para confirmar, em ms ou s. */
export function tempoDeResposta(enviadoEm: string | null, respondidoEm: string | null): string | null {
  if (!enviadoEm || !respondidoEm) return null;
  const ms = new Date(respondidoEm).getTime() - new Date(enviadoEm).getTime();
  return ms < 1000 ? `${Math.max(1, Math.round(ms))} ms` : `${formatarNumero(ms / 1000)} s`;
}

const diaDoCalendario = new Map<string, Intl.DateTimeFormat>();

/** O dia de um momento no fuso da fazenda, como a API escreve: "2026-12-18". */
export function diaDe(ms: number): string {
  if (!diaDoCalendario.has(fuso)) {
    diaDoCalendario.set(fuso, new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: fuso }));
  }
  return diaDoCalendario.get(fuso)!.format(ms);
}

const litrosInteiros = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });

/** "4,5 L", "38 L" ou "1.240 L". */
export const formatarLitros = (litros: number) =>
  `${litros < 10 ? formatarNumero(litros) : litrosInteiros.format(litros)} L`;

/** "45 s", "12 min" ou "1 h 05". */
export function formatarTempo(segundos: number): string {
  if (segundos < 60) return `${Math.round(segundos)} s`;
  const minutos = Math.round(segundos / 60);
  if (minutos < 60) return `${minutos} min`;
  const resto = minutos % 60;
  return `${Math.floor(minutos / 60)} h${resto ? ` ${String(resto).padStart(2, '0')}` : ''}`;
}

/** "1 sensor", "3 sensores". */
export const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/** Um texto curto no meio de uma frase: "Solo seco" vira "solo seco", e "pH alto" fica igual. */
export const emMeio = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);
