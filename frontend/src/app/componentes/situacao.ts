import { daquiAQuanto } from '../dados/formatos';
import { MediaDosSensores, irrigadorLigado } from '../dados/mesclagem';
import { Comando, FaixaDePh, Irrigador } from '../dados/modelos';
import { formatarDuracao } from './botoes-de-rega';
import { Tom } from './icone-de-estado';

/** O pH do solo em palavras. */
export function situacaoDoPh(valor: number | null, faixa: FaixaDePh): { tom: Tom; texto: string } {
  if (valor === null) return { tom: 'neutro', texto: 'Sem leitura recente' };
  if (valor < faixa.minimo) return { tom: 'atencao', texto: 'pH baixo' };
  if (valor > faixa.maximo) return { tom: 'atencao', texto: 'pH alto' };
  return { tom: 'bom', texto: 'pH adequado' };
}

/**
 * Como o irrigador está agora, numa etiqueta: a mesma ordem de prioridade da regra.
 * Um solo que só tem sensor de pH fala do pH.
 */
export function situacaoDoIrrigador(
  irrigador: Irrigador, umidade: MediaDosSensores, ph: MediaDosSensores, agora: number,
  minima: number, critica: number, faixa: FaixaDePh,
): { tom: Tom; texto: string } {
  if (!irrigador.online) return { tom: 'critico', texto: 'Offline' };
  if (irrigadorLigado(irrigador, agora)) {
    const fim = irrigador.desligaEm ? `, desliga ${daquiAQuanto(irrigador.desligaEm, agora)}` : '';
    return { tom: 'andamento', texto: `Regando${fim}` };
  }
  if (umidade.total === 0 && ph.total > 0) return situacaoDoPh(ph.valor, faixa);
  if (umidade.total === 0) return { tom: 'atencao', texto: 'Sem sensores' };
  if (umidade.valor === null) return { tom: 'neutro', texto: 'Sem leitura recente' };
  if (umidade.valor < critica) return { tom: 'critico', texto: 'Umidade crítica' };
  if (umidade.valor < minima) return { tom: 'atencao', texto: 'Solo seco' };
  return { tom: 'bom', texto: 'Umidade adequada' };
}

/** "Média de 2 sensores", "1 de 3 sensores com leitura", "Nenhum sensor associado". */
export function descreverSensores(u: MediaDosSensores): string {
  if (u.total === 0) return 'Nenhum sensor associado';
  if (u.usados === u.total) return u.total === 1 ? 'Leitura de 1 sensor' : `Média de ${u.total} sensores`;
  return `${u.usados} de ${u.total} sensores com leitura`;
}

/** Os dois tipos numa linha só: "2 sensores de umidade e 1 de pH", "1 sensor de pH". Com um tipo de umidade só, como acima. */
export function descreverSensoresDoSolo(umidade: MediaDosSensores, ph: MediaDosSensores): string {
  if (ph.total === 0) return descreverSensores(umidade);
  const contar = (m: MediaDosSensores) => (m.usados === m.total ? `${m.total}` : `${m.usados} de ${m.total}`);
  const nome = (m: MediaDosSensores) => (m.total === 1 ? 'sensor' : 'sensores');
  if (umidade.total === 0) return `${contar(ph)} ${nome(ph)} de pH`;
  return `${contar(umidade)} ${nome(umidade)} de umidade e ${contar(ph)} de pH`;
}

const QUEM = { Manual: 'Você pediu', Regra: 'A regra pediu', Agendamento: 'Um agendamento pediu' } as const;

/** O caminho do último comando, numa frase curta, enquanto ainda é novidade (1 min). */
export function retornoDoComando(c: Comando | undefined, agora: number): { tom: Tom; texto: string } | null {
  if (!c) return null;
  const desde = Date.parse(c.respondidoEm ?? c.criadoEm);
  if (agora - desde > 60_000) return null;

  const pedido = c.acao === 'Ligar' ? `${QUEM[c.origem]} ${formatarDuracao(c.duracaoSegundos ?? 0)} de rega` : `${QUEM[c.origem]} para parar`;
  switch (c.estado) {
    case 'Confirmado': return { tom: 'bom', texto: `${pedido}: confirmado.` };
    case 'Recusado': return { tom: 'critico', texto: `${pedido}: recusado${c.erro ? `, ${c.erro}` : ''}.` };
    case 'SemResposta': return { tom: 'atencao', texto: `${pedido}: o irrigador não respondeu.` };
    default: return { tom: 'andamento', texto: `${pedido}: esperando o irrigador.` };
  }
}

/**
 * Quanto da rega já passou, de 0 a 1: o bloco enche de água de acordo.
 * A duração vem do último pedido de rega do irrigador; sem ele (ou sem hora para desligar), é null.
 */
export function progressoDaRega(irrigador: Irrigador, ultimo: Comando | undefined, agora: number): number | null {
  if (!irrigadorLigado(irrigador, agora) || !irrigador.desligaEm) return null;
  if (!ultimo || ultimo.acao !== 'Ligar' || !ultimo.duracaoSegundos) return null;
  const total = ultimo.duracaoSegundos * 1000;
  const falta = Date.parse(irrigador.desligaEm) - agora;
  // Uma folga para o atraso entre o pedido e o aparelho; além disso, o pedido é de outra rega
  if (falta > total + 5_000) return null;
  return Math.min(1, Math.max(0, 1 - falta / total));
}
