import { formatarNumero, plural } from './formatos';
import { Configuracao, Previsao, Solo } from './modelos';

type Regras = Pick<Configuracao['irrigacao'], 'chuvaMinimaMm' | 'probabilidadeMinima'>;

/** A previsão em palavras: um título, o detalhe e se chove. */
export function resumirChuva(p: Previsao | null) {
  if (!p) return { titulo: 'Previsão indisponível', detalhe: 'O serviço do tempo ainda não respondeu', chove: false };
  if (p.chuvaMm <= 0) return { titulo: `Sem chuva nas próximas ${p.horas} h`, detalhe: 'A regra rega normalmente', chove: false };
  const chance = p.probabilidadeMaxima === null ? '' : `, até ${p.probabilidadeMaxima}% de chance`;
  return { titulo: `Chuva nas próximas ${p.horas} h`, detalhe: `${formatarNumero(p.chuvaMm)} mm${chance}`, chove: true };
}

/**
 * O que a previsão muda na rega dos solos que têm irrigador. A mesma conta do motor de decisão da API: sem a chance,
 * vale só a quantidade.
 */
export function efeitoNaRega(p: Previsao | null, regras: Regras | null, regados: readonly Pick<Solo, 'consideraChuva'>[] = []): string {
  if (!p) return 'Enquanto a previsão não chega, a regra rega os solos secos por segurança.';
  if (!regras) return '';
  const minimo = `${formatarNumero(regras.chuvaMinimaMm)} mm e ${regras.probabilidadeMinima}% de chance`;
  if (p.chuvaMm < regras.chuvaMinimaMm || (p.probabilidadeMaxima ?? 100) < regras.probabilidadeMinima) {
    return `A regra rega normalmente. Ela só espera a chuva a partir de ${minimo} nas próximas ${p.horas} h.`;
  }
  const semEsperar = regados.filter((s) => !s.consideraChuva).length;
  if (semEsperar && semEsperar === regados.length) return 'A regra rega normalmente: nenhum solo espera a chuva.';
  return 'A regra espera a chuva e adia a rega. Só um solo em umidade crítica é regado mesmo assim.' +
    (semEsperar ? ` ${plural(semEsperar, 'solo não espera', 'solos não esperam')} a chuva.` : '');
}
