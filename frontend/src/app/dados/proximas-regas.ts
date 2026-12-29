import { formatarQuando } from './formatos';
import { descreverAlvos } from './mesclagem';
import { Agendamento } from './modelos';

/** Os agendamentos ligados, do mais próximo ao mais distante. */
export function agendamentosAtivos(agendamentos: readonly Agendamento[]) {
  return agendamentos
    .filter((a) => a.ativo && a.proximaExecucaoEm)
    .sort((a, b) => Date.parse(a.proximaExecucaoEm!) - Date.parse(b.proximaExecucaoEm!));
}

/** Todas as regas ativas: a régua mostra as que cabem nas próximas horas e cita a primeira além. */
export function regasDaRegua(
  agendamentos: readonly Agendamento[], setores: Map<number, string>, solos: Map<number, string>, agora: number,
) {
  return agendamentosAtivos(agendamentos).map((a) => ({
    id: a.id,
    em: a.proximaExecucaoEm!,
    nome: a.nome,
    detalhe: `${descreverAlvos(a, setores, solos)}, ${a.duracaoSegundos} s`,
    quando: formatarQuando(a.proximaExecucaoEm!, agora),
  }));
}
