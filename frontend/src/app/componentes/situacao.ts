import { daquiAQuanto } from '../dados/formatos';
import { UmidadeDoIrrigador, irrigadorLigado } from '../dados/mesclagem';
import { Irrigador } from '../dados/modelos';
import { Tom } from './icone-de-estado';

/** Como o irrigador está agora, numa etiqueta: a mesma ordem de prioridade da regra. */
export function situacaoDoIrrigador(
  irrigador: Irrigador, umidade: UmidadeDoIrrigador, agora: number, minima: number, critica: number,
): { tom: Tom; texto: string } {
  if (!irrigador.online) return { tom: 'critico', texto: 'Offline' };
  if (irrigadorLigado(irrigador, agora)) {
    const fim = irrigador.desligaEm ? `, desliga ${daquiAQuanto(irrigador.desligaEm, agora)}` : '';
    return { tom: 'andamento', texto: `Regando${fim}` };
  }
  if (umidade.total === 0) return { tom: 'atencao', texto: 'Sem sensores' };
  if (umidade.valor === null) return { tom: 'neutro', texto: 'Sem leitura recente' };
  if (umidade.valor < critica) return { tom: 'critico', texto: 'Umidade crítica' };
  if (umidade.valor < minima) return { tom: 'atencao', texto: 'Solo seco' };
  return { tom: 'bom', texto: 'Umidade adequada' };
}

/** "Média de 2 sensores", "1 de 3 sensores com leitura", "Nenhum sensor associado". */
export function descreverSensores(u: UmidadeDoIrrigador): string {
  if (u.total === 0) return 'Nenhum sensor associado';
  if (u.usados === u.total) return u.total === 1 ? 'Leitura de 1 sensor' : `Média de ${u.total} sensores`;
  return `${u.usados} de ${u.total} sensores com leitura`;
}
