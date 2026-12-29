import { formatarNumero } from './formatos';
import { Configuracao, Previsao } from './modelos';

type Regras = Pick<Configuracao['irrigacao'], 'chuvaMinimaMm' | 'probabilidadeMinima'>;

/** A previsão em palavras: um título, o detalhe e se chove. */
export function resumirChuva(p: Previsao | null) {
  if (!p) return { titulo: 'Previsão indisponível', detalhe: 'O serviço do tempo ainda não respondeu', chove: false };
  if (p.chuvaMm <= 0) return { titulo: `Sem chuva nas próximas ${p.horas} h`, detalhe: 'A regra rega normalmente', chove: false };
  const chance = p.probabilidadeMaxima === null ? '' : `, até ${p.probabilidadeMaxima}% de chance`;
  return { titulo: `Chuva nas próximas ${p.horas} h`, detalhe: `${formatarNumero(p.chuvaMm)} mm${chance}`, chove: true };
}

/** O que a previsão muda na rega. A mesma conta do motor de decisão da API: sem a chance, vale só a quantidade. */
export function efeitoNaRega(p: Previsao | null, regras: Regras | null): string {
  if (!p) return 'Enquanto a previsão não chega, a regra rega os solos secos por segurança.';
  if (!regras) return '';
  const minimo = `${formatarNumero(regras.chuvaMinimaMm)} mm e ${regras.probabilidadeMinima}% de chance`;
  return p.chuvaMm >= regras.chuvaMinimaMm && (p.probabilidadeMaxima ?? 100) >= regras.probabilidadeMinima
    ? 'A regra espera a chuva e adia a rega. Só um solo em umidade crítica é regado mesmo assim.'
    : `A regra rega normalmente. Ela só espera a chuva a partir de ${minimo} nas próximas ${p.horas} h.`;
}
