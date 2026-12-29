// As contas do consumo de água: somar dias e solos, e dizer a quantidade em litros ou, sem vazão, em tempo.
import { formatarLitros, formatarTempo } from './formatos';
import { Consumo, ConsumoDoDia } from './modelos';

export type Agua = Omit<ConsumoDoDia, 'dia'>;

export const SEM_AGUA: Agua = { segundos: 0, litros: 0, segundosSemVazao: 0 };

export function somar(partes: Iterable<Agua>): Agua {
  const total = { ...SEM_AGUA };
  for (const p of partes) {
    total.segundos += p.segundos;
    total.litros += p.litros;
    total.segundosSemVazao += p.segundosSemVazao;
  }
  return total;
}

/** O consumo de alguns solos juntos, dia a dia. */
export function porDia(consumo: Consumo, solos: (id: number) => boolean): ConsumoDoDia[] {
  const dentro = consumo.solos.filter((s) => solos(s.soloId));
  return consumo.dias.map((dia, n) => ({ dia, ...somar(dentro.map((s) => s.dias[n])) }));
}

/** O último dia da lista é hoje. */
export function deHoje(consumo: Consumo | null, solo: number): Agua {
  return consumo?.solos.find((s) => s.soloId === solo)?.dias.at(-1) ?? SEM_AGUA;
}

/** "1.240 L"; sem nenhuma vazão conhecida, o tempo: "12 min". */
export function descreverAgua(a: Agua): string {
  return a.litros === 0 && a.segundosSemVazao > 0 ? formatarTempo(a.segundos) : formatarLitros(a.litros);
}
