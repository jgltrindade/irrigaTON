// Os limites de cada solo: os que ele definiu para si ou, se não definiu, os padrões da fazenda.
import { formatarNumero } from './formatos';
import { Configuracao, FaixaDePh, LimitesDeUmidade, Solo } from './modelos';

export interface Limites {
  umidade: LimitesDeUmidade;
  ph: FaixaDePh;
}

/** Valem só até a configuração chegar da API. */
export const LIMITES_PADRAO: Limites = {
  umidade: { minima: 30, critica: 15, maxima: null },
  ph: { minimo: 5.5, maximo: 6.5 },
};

export function limitesPadrao(c: Configuracao | null): Limites {
  if (!c) return LIMITES_PADRAO;
  const { umidadeMinima, umidadeCritica, umidadeMaxima } = c.irrigacao;
  return { umidade: { minima: umidadeMinima, critica: umidadeCritica, maxima: umidadeMaxima }, ph: c.ph };
}

/** Umidade e pH são independentes: um solo pode definir só um dos dois. */
export function limitesDe(solo: Solo | null, padrao: Limites): Limites {
  return { umidade: solo?.limitesDeUmidade ?? padrao.umidade, ph: solo?.faixaDePh ?? padrao.ph };
}

/** Até onde a regra leva a umidade quando rega: a mínima mais a folga, sem passar da máxima. */
export function alvoDaRega(l: LimitesDeUmidade, folga: number): number {
  return Math.min(l.minima + folga, l.maxima ?? 100);
}

/** O limite diário que vale no solo, em segundos. Nulo quando não há limite (zero na configuração desliga). */
export function limiteDiarioDe(solo: Solo | null, padraoMinutos: number | null): number | null {
  const minutos = solo?.limiteDiarioMinutos ?? padraoMinutos;
  return minutos ? minutos * 60 : null;
}

/** "mínima 30%, crítica 15% e sem máxima" */
export function descreverUmidade(l: LimitesDeUmidade): string {
  const maxima = l.maxima === null ? 'sem máxima' : `máxima ${formatarNumero(l.maxima)}%`;
  return `mínima ${formatarNumero(l.minima)}%, crítica ${formatarNumero(l.critica)}% e ${maxima}`;
}

/** Num formulário, um campo vazio é nulo. */
export type Rascunho<T> = { [campo in keyof T]: T[campo] | null };

/** As mesmas regras e os mesmos textos da API, para avisar antes de salvar. */
export function erroNaUmidade({ minima, critica, maxima }: Rascunho<LimitesDeUmidade>): string | null {
  if (minima === null || critica === null) return 'Informe a mínima e a crítica, ou use os limites padrão.';
  if (critica < 0 || minima > 100 || (maxima !== null && maxima > 100)) return 'Os limites de umidade vão de 0 a 100%.';
  if (critica >= minima) return 'A umidade crítica precisa ficar abaixo da mínima.';
  if (maxima !== null && maxima <= minima) return 'A umidade máxima precisa ficar acima da mínima.';
  return null;
}

export function erroNoPh({ minimo, maximo }: Rascunho<FaixaDePh>): string | null {
  if (minimo === null || maximo === null) return 'Informe o mínimo e o máximo do pH, ou use a faixa padrão.';
  if (minimo < 0 || maximo > 14) return 'O pH vai de 0 a 14.';
  if (minimo >= maximo) return 'O pH mínimo precisa ficar abaixo do máximo.';
  return null;
}

export function erroNoLimiteDiario(minutos: number | null): string | null {
  if (minutos === null) return 'Informe os minutos, ou use o limite padrão.';
  if (!Number.isInteger(minutos) || minutos < 1 || minutos > 1440) return 'O limite diário vai de 1 a 1440 minutos.';
  return null;
}
