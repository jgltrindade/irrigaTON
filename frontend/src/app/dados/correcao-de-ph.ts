import { formatarHoraCurta, formatarNumero } from './formatos';
import { CorrecaoDePh, CorretorDePh, EstadoDaCorrecao, FaixaDePh } from './modelos';

/** Beta: a correção do pH pela água da rega, em palavras. Quem decide é a API (MotorDeCorrecao). */

export const CORRETORES: { valor: CorretorDePh | null; texto: string }[] = [
  { valor: null, texto: 'Não tem' },
  { valor: 'Baixar', texto: 'Só baixa o pH (ácido)' },
  { valor: 'Subir', texto: 'Só sobe o pH (alcalino)' },
  { valor: 'Ambos', texto: 'Baixa e sobe' },
];

/** Um ponto de partida: longe o bastante da faixa para não corrigir por ruído do sensor. */
export const CORRECAO_PADRAO: CorrecaoDePh = { tolerancia: 0.3, maximoPorDia: 4 };

const arredondar = (n: number) => Math.round(n * 100) / 100;

/** De onde em diante cada lado é corrigido; nulo no lado que o corretor não alcança. */
export function ondeCorrige(faixa: FaixaDePh, tolerancia: number | null, corretor: CorretorDePh | null) {
  const vale = tolerancia !== null && corretor !== null;
  return {
    abaixo: vale && corretor !== 'Baixar' ? arredondar(faixa.minimo - tolerancia) : null,
    acima: vale && corretor !== 'Subir' ? arredondar(faixa.maximo + tolerancia) : null,
  };
}

/** "abaixo de 5,2 ou acima de 7,1", só com os lados que o corretor alcança. */
export function descreverOnde({ abaixo, acima }: { abaixo: number | null; acima: number | null }): string {
  return [abaixo === null ? '' : `abaixo de ${formatarNumero(abaixo)}`, acima === null ? '' : `acima de ${formatarNumero(acima)}`]
    .filter(Boolean).join(' ou ');
}

export interface TextoDaCorrecao { tom: 'bom' | 'atencao' | 'neutro' | 'andamento'; titulo: string; texto: string }

/** O que fazer com um pH fora da faixa, no aviso do solo. */
export function avisoDaCorrecao(e: EstadoDaCorrecao | null | undefined): string {
  switch (e?.situacao) {
    case 'Pronta': return 'A próxima rega já vai com a correção.';
    case 'Corrigindo': return 'A rega de agora leva a correção.';
    case 'Esperando': return 'A última correção ainda está fazendo efeito.';
    case 'SemConfirmacao': return 'O irrigador não confirmou a última correção: veja o corretor no cano.';
    case 'LimiteDoDia': return 'As correções de hoje acabaram: veja o corretor e o sensor.';
    case 'SemCorretor': return 'O corretor deste solo não vai nesse sentido: é preciso tratar o solo.';
    case 'NaFaixa': case 'PertoDaFaixa': return 'Ainda é pouco para a correção agir.';
    default: return 'Regar não corrige: é preciso tratar o solo.';
  }
}

/** O estado da correção na página do solo: o que vai acontecer na próxima rega e por quê. */
export function descreverCorrecao(e: EstadoDaCorrecao, onde: string, maximoPorDia: number): TextoDaCorrecao {
  const verbo = e.sentido === 'Subir' ? 'subir' : 'baixar';
  switch (e.situacao) {
    case 'Corrigindo':
      return { tom: 'andamento', titulo: `${e.sentido === 'Subir' ? 'Subindo' : 'Baixando'} o pH agora`, texto: 'Esta rega leva corretor na água. O aparelho mede a água e dosa.' };
    case 'Pronta':
      return { tom: 'andamento', titulo: `Pronta para ${verbo} o pH`, texto: 'O pH está longe da faixa boa. A próxima rega, de quem for, vai com correção.' };
    case 'Esperando':
      return { tom: 'neutro', titulo: 'Esperando fazer efeito', texto: `A próxima correção só depois das ${formatarHoraCurta(e.ate!)}. Até lá, rega só com água. Hoje: ${e.hoje} de ${maximoPorDia}.` };
    case 'SemConfirmacao':
      return { tom: 'atencao', titulo: 'O corretor não confirmou', texto: `O irrigador não disse se dosou. Veja o corretor no cano. A próxima tentativa é depois das ${formatarHoraCurta(e.ate!)}.` };
    case 'LimiteDoDia':
      return { tom: 'atencao', titulo: 'Limite de correções do dia', texto: `Já foram ${e.hoje} hoje, e o pH segue longe da faixa. Veja o corretor e o sensor. A rega continua, só com água.` };
    case 'SemLeitura':
      return { tom: 'atencao', titulo: 'Travada: sem leitura de pH', texto: 'Sem saber o pH, ela não corrige. A rega continua, só com água.' };
    case 'SemCorretor':
      return { tom: 'atencao', titulo: 'Fora do alcance do corretor', texto: `O irrigador deste solo só corrige ${onde}.` };
    case 'PertoDaFaixa':
      return { tom: 'neutro', titulo: 'Ainda não precisa', texto: `O pH médio saiu da faixa boa, mas só é corrigido ${onde}.` };
    default:
      return { tom: 'bom', titulo: 'Não precisa', texto: `O pH médio está na faixa boa. Só é corrigido ${onde}.` };
  }
}
