const numero = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
const hora = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const horaCurta = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' });

export const formatarNumero = (valor: number) => numero.format(valor);
export const formatarHora = (data: string | number) => hora.format(new Date(data));
export const formatarHoraCurta = (data: string | number) => horaCurta.format(new Date(data));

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

/** Quanto o aparelho demorou para confirmar, em ms ou s. */
export function tempoDeResposta(enviadoEm: string | null, respondidoEm: string | null): string | null {
  if (!enviadoEm || !respondidoEm) return null;
  const ms = new Date(respondidoEm).getTime() - new Date(enviadoEm).getTime();
  return ms < 1000 ? `${Math.max(1, Math.round(ms))} ms` : `${formatarNumero(ms / 1000)} s`;
}
