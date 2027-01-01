import { daquiAQuanto, formatarNumero } from '../dados/formatos';
import { Limites } from '../dados/limites';
import { MediaDosSensores, irrigadorLigado } from '../dados/mesclagem';
import { Comando, FaixaDePh, Irrigador, LimitesDeUmidade } from '../dados/modelos';
import { formatarDuracao } from './botoes-de-rega';
import { Tom } from './icone-de-estado';

/** `texto` fala sozinho; `curto` vai embaixo do número, onde o nome da medida já está escrito. */
export interface SituacaoDaMedida {
  tom: Tom;
  texto: string;
  curto: string;
}

const SEM_LEITURA: SituacaoDaMedida = { tom: 'neutro', texto: 'Sem leitura recente', curto: 'Sem leitura' };

/** A umidade do solo em palavras, com os limites dele. */
export function situacaoDaUmidade(valor: number | null, { minima, critica, maxima }: LimitesDeUmidade): SituacaoDaMedida {
  if (valor === null) return SEM_LEITURA;
  if (valor < critica) return { tom: 'critico', texto: 'Umidade crítica', curto: 'Crítica' };
  if (valor < minima) return { tom: 'atencao', texto: 'Solo seco', curto: 'Baixa' };
  if (maxima !== null && valor > maxima) return { tom: 'atencao', texto: 'Umidade alta', curto: 'Alta' };
  return { tom: 'bom', texto: 'Umidade adequada', curto: 'Adequada' };
}

/** O pH do solo em palavras. */
export function situacaoDoPh(valor: number | null, faixa: FaixaDePh): SituacaoDaMedida {
  if (valor === null) return SEM_LEITURA;
  if (valor < faixa.minimo) return { tom: 'atencao', texto: 'pH baixo', curto: 'Baixo' };
  if (valor > faixa.maximo) return { tom: 'atencao', texto: 'pH alto', curto: 'Alto' };
  return { tom: 'bom', texto: 'pH adequado', curto: 'Adequado' };
}

/**
 * O que a linha embaixo dos botões de rega diz, do mais urgente ao menos: o pedido que não saiu, offline, o caminho do
 * último comando ou a regra desligada. Nulo quando está tudo normal. É uma linha só, para o cartão não mudar de tamanho.
 * Sem sensor de umidade a regra não decide nada, então não importa se está desligada.
 */
export function linhaDaRega(
  irrigador: Irrigador, falhou: boolean, ultimo: Comando | undefined, medeUmidade: boolean, agora: number,
): Retorno | null {
  if (falhou) return { tom: 'critico', texto: 'Não deu para enviar o pedido.', curto: 'Não deu para enviar o pedido.' };
  if (!irrigador.online) return { tom: 'neutro', texto: 'Offline: os comandos voltam quando ele reconectar.', curto: 'Offline: sem comandos agora.' };
  const correcao = irrigador.correcao;
  const subir = correcao?.sentido === 'Subir';
  if (correcao?.situacao === 'Corrigindo' && irrigadorLigado(irrigador, agora)) {
    return { tom: 'andamento', texto: `Regando com correção para ${subir ? 'subir' : 'baixar'} o pH.`, curto: `Regando e ${subir ? 'subindo' : 'baixando'} o pH` };
  }
  const retorno = retornoDoComando(ultimo, agora);
  if (retorno) return retorno;
  if (medeUmidade && !irrigador.regaAutomatica && !irrigadorLigado(irrigador, agora)) {
    return { tom: 'atencao', texto: 'Regra automática desligada.', curto: 'Regra automática desligada.' };
  }
  if (correcao?.situacao === 'Pronta') {
    const texto = `A próxima rega ${subir ? 'sobe' : 'baixa'} o pH`;
    return { tom: 'neutro', texto: `${texto}.`, curto: texto };
  }
  return null;
}

/** "Média de 2 sensores", "1 de 3 sensores com leitura", "Nenhum sensor associado". */
export function descreverSensores(u: MediaDosSensores): string {
  if (u.total === 0) return 'Nenhum sensor associado';
  if (u.usados === u.total) return u.total === 1 ? 'Leitura de 1 sensor' : `Média de ${u.total} sensores`;
  return `${u.usados} de ${u.total} sensores com leitura`;
}

/** Uma medida do solo pronta para mostrar. `falta` diz quando nem todo sensor entrou na conta. */
export interface MedidaDoSolo { rotulo: string; valor: string; situacao: SituacaoDaMedida; falta: string | null }

/** O que o solo tem de sensor, na ordem: umidade e pH. */
export function medidasDoSolo(umidade: MediaDosSensores, ph: MediaDosSensores, limites: Limites): MedidaDoSolo[] {
  const juntas = umidade.total > 0 && ph.total > 0;
  // Com uma medida só, quantos sensores leram vai na nota ao lado
  const falta = (m: MediaDosSensores) => (juntas && m.usados > 0 && m.usados < m.total ? descreverSensores(m) : null);
  return [
    ...(umidade.total ? [{
      rotulo: 'Umidade',
      valor: umidade.valor === null ? '—' : `${formatarNumero(umidade.valor)}%`,
      situacao: situacaoDaUmidade(umidade.valor, limites.umidade),
      falta: falta(umidade),
    }] : []),
    ...(ph.total ? [{
      rotulo: 'pH do solo',
      valor: ph.valor === null ? '—' : formatarNumero(ph.valor),
      situacao: situacaoDoPh(ph.valor, limites.ph),
      falta: falta(ph),
    }] : []),
  ];
}

/** O que ocupa a outra metade quando o solo não tem as duas medidas. */
export function notaDoSolo(umidade: MediaDosSensores, ph: MediaDosSensores, temIrrigador: boolean): string | null {
  if (umidade.total && ph.total) return null;
  if (umidade.total) return descreverSensores(umidade);
  if (!temIrrigador) return ph.total ? 'Sem sensor de umidade.' : 'Nenhum sensor associado.';
  return ph.total
    ? 'Sem sensor de umidade: a regra não rega.'
    : 'Nenhum sensor associado: só rega por agendamento ou por você.';
}

const QUEM = { Manual: 'Você pediu', Regra: 'A regra pediu', Agendamento: 'Um agendamento pediu' } as const;
const DE_QUEM = { Manual: 'seu pedido', Regra: 'regra', Agendamento: 'agendamento' } as const;

/** O texto inteiro e a versão que cabe numa linha do cartão. */
export interface Retorno { tom: Tom; texto: string; curto: string }

/** Quanto o retorno fica na tela: o que deu certo some logo; o que deu errado fica mais, para dar tempo de ver. */
const NOVIDADE_MS: Partial<Record<Comando['estado'], number>> = { Confirmado: 8_000, Recusado: 20_000, SemResposta: 20_000 };

/** O caminho do último comando, numa frase curta, enquanto ainda é novidade. Esperando a resposta, até 1 min. */
export function retornoDoComando(c: Comando | undefined, agora: number): Retorno | null {
  if (!c) return null;
  const desde = Date.parse(c.respondidoEm ?? c.criadoEm);
  if (agora - desde > (NOVIDADE_MS[c.estado] ?? 60_000)) return null;

  // O resultado vem primeiro: no cartão mais estreito, é o que não pode sumir
  const curto = `${DE_QUEM[c.origem]}${c.acao === 'Ligar' ? `, ${formatarDuracao(c.duracaoSegundos ?? 0)}` : ' para parar'}`;
  const pedido = c.acao === 'Ligar' ? `${QUEM[c.origem]} ${formatarDuracao(c.duracaoSegundos ?? 0)} de rega` : `${QUEM[c.origem]} para parar`;
  switch (c.estado) {
    case 'Confirmado': return { tom: 'bom', texto: `${pedido}: confirmado.`, curto: `Confirmado: ${curto}` };
    case 'Recusado': return { tom: 'critico', texto: `${pedido}: recusado${c.erro ? `, ${c.erro}` : ''}.`, curto: `Recusado: ${curto}` };
    case 'SemResposta': return { tom: 'atencao', texto: `${pedido}: o irrigador não respondeu.`, curto: `Sem resposta: ${curto}` };
    default: return { tom: 'andamento', texto: `${pedido}: esperando o irrigador.`, curto: `Esperando: ${curto}` };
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
