import { diaDe, formatarHoraCurta, formatarNumero } from './formatos';
import { HoraPrevista, Previsao } from './modelos';

export const HORA = 3_600_000;
/** O relógio dá uma volta: as próximas 12 horas. */
export const HORAS_DO_RELOGIO = 12;

export type Tempo = 'sol' | 'parcial' | 'nublado' | 'chuva' | 'noite';

/** Horas seguidas com o mesmo tempo, em ms. */
export interface Trecho {
  tempo: Tempo;
  inicio: number;
  fim: number;
}

/** O tempo de uma hora. Nulo quando o serviço não disse o bastante para saber. */
export function tempoDaHora(h: HoraPrevista): Tempo | null {
  if ((h.chuvaMm ?? 0) >= 0.1) return 'chuva';
  if (h.dia === false) return 'noite';
  if (h.dia === null || h.nuvens === null) return null;
  return h.nuvens <= 30 ? 'sol' : h.nuvens <= 70 ? 'parcial' : 'nublado';
}

const temSol = (t: Tempo | null) => t === 'sol' || t === 'parcial';

/** As horas a partir da atual, com o tempo de cada uma. A previsão guardada pode começar antes de agora. */
function horasDaqui(p: Previsao | null, agora: number) {
  return (p?.porHora ?? [])
    .map((h) => ({ ...h, inicio: Date.parse(h.em), tempo: tempoDaHora(h) }))
    .filter((h) => h.inicio + HORA > agora);
}

export interface HoraDoTempo {
  tempo: Tempo;
  inicio: number;
  chuvaMm: number;
}

/** As horas do relógio, uma a uma, sem as que o serviço não soube dizer. */
export function horasDoTempo(p: Previsao | null, agora: number): HoraDoTempo[] {
  return horasDaqui(p, agora).slice(0, HORAS_DO_RELOGIO)
    .flatMap(({ tempo, inicio, chuvaMm }) => (tempo ? [{ tempo, inicio, chuvaMm: chuvaMm ?? 0 }] : []));
}

export function trechosDoTempo(p: Previsao | null, agora: number): Trecho[] {
  const trechos: Trecho[] = [];
  for (const h of horasDoTempo(p, agora)) {
    const ultimo = trechos.at(-1);
    if (ultimo?.tempo === h.tempo && ultimo.fim === h.inicio) ultimo.fim += HORA;
    else trechos.push({ tempo: h.tempo, inicio: h.inicio, fim: h.inicio + HORA });
  }
  return trechos;
}

/** "17h" ou, num fuso de meia hora, "17h30". */
export function horaCheia(ms: number): string {
  const [h, m] = formatarHoraCurta(ms).split(':');
  return `${Number(h)}h${m === '00' ? '' : m}`;
}

/** A hora com a preposição: "às 17h", "das 17h", "até as 17h", mas "à 1h", "da 1h", "até a 1h". */
export function comHora(preposicao: 'às' | 'das' | 'até as', ms: number): string {
  const hora = horaCheia(ms);
  return `${hora.startsWith('1h') ? preposicao.replace('s', '') : preposicao} ${hora}`;
}

function dia(ms: number, agora: number) {
  const d = diaDe(ms);
  return d === diaDe(agora) ? 'hoje' : d === diaDe(agora + 24 * HORA) ? 'amanhã' : 'depois de amanhã';
}

export interface Fato {
  valor: string;
  detalhe: string;
}

/** Até quando tem sol e quando ele volta; sem sol agora, quando ele aparece. */
export function resumirSol(p: Previsao | null, agora: number): Fato | null {
  const horas = horasDaqui(p, agora);
  if (!horas.some((h) => h.tempo)) return null;
  const primeira = horas.findIndex((h) => temSol(h.tempo));
  if (primeira < 0) return { valor: 'sem sol', detalhe: `nas próximas ${horas.length} h` };

  const fim = horas.findIndex((h, i) => i > primeira && !temSol(h.tempo));
  const ate = fim < 0 ? '' : comHora('até as', horas[fim].inicio);
  if (primeira > 0) return { valor: `${dia(horas[primeira].inicio, agora)} ${comHora('às', horas[primeira].inicio)}`, detalhe: ate };
  if (fim < 0) return { valor: 'o tempo todo', detalhe: `nas próximas ${horas.length} h` };

  const volta = horas.find((h, i) => i > fim && temSol(h.tempo));
  if (!volta) return { valor: ate, detalhe: '' };
  const quando = dia(volta.inicio, agora);
  return { valor: ate, detalhe: `volta ${quando === 'hoje' ? '' : quando + ' '}${comHora('às', volta.inicio)}` };
}

/** Quanto chove nas horas do relógio, e quando. A regra faz a conta dela, com menos horas (chuva.ts). */
export function resumirChuvaDoDia(p: Previsao | null, agora: number): Fato | null {
  const horas = horasDaqui(p, agora).slice(0, HORAS_DO_RELOGIO);
  if (!horas.some((h) => h.tempo)) return null;
  const molhadas = horas.filter((h) => h.tempo === 'chuva');
  if (!molhadas.length) return { valor: 'sem chuva', detalhe: `nas próximas ${horas.length} h` };

  const chuvas = trechosDoTempo(p, agora).filter((t) => t.tempo === 'chuva');
  const { inicio, fim } = chuvas[0];
  const chovendo = inicio <= agora;
  // Sem um fim só à vista: ou chove de novo depois, ou a chuva vai além do relógio
  const semFim = chuvas.length > 1 || fim >= horas.at(-1)!.inicio + HORA;
  const quando = semFim ? (chovendo ? 'a partir de agora' : `a partir ${comHora('das', inicio)}`)
    : chovendo ? `termina ${comHora('às', fim)}`
    : `${comHora('das', inicio)} ${comHora('às', fim)}`;
  const chances = molhadas.flatMap((h) => (h.probabilidade === null ? [] : [h.probabilidade]));
  return {
    valor: `${formatarNumero(molhadas.reduce((mm, h) => mm + h.chuvaMm!, 0))} mm`,
    detalhe: chances.length ? `${quando}, até ${Math.max(...chances)}%` : quando,
  };
}

export const NOMES_DO_TEMPO: Record<Tempo, string> = {
  sol: 'Sol', parcial: 'Sol e nuvens', nublado: 'Nublado', chuva: 'Chuva', noite: 'Noite',
};

/** O tempo de agora e até quando ele vai. Sol com e sem nuvens conta como um só. */
export function tempoDeAgora(p: Previsao | null, agora: number) {
  const horas = horasDaqui(p, agora);
  const tempo = horas[0]?.tempo;
  if (!tempo) return null;
  const muda = horas.find((h) => (temSol(tempo) ? !temSol(h.tempo) : h.tempo !== tempo));
  return { tempo, nome: NOMES_DO_TEMPO[tempo], ate: muda ? comHora('até as', muda.inicio) : '' };
}
