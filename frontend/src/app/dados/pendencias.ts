// O que precisa de alguém: só o que o sistema não resolve sozinho.
// Solo seco com a regra ligada não entra, porque a regra rega (ou explica por que adiou).
// pH fora da faixa entra: água nenhuma resolve.
import { formatarNumero, haQuantoTempo } from './formatos';
import { MediaDosSensores, irrigadorLigado, phMedio, umidadeMedia } from './mesclagem';
import { Comando, FaixaDePh, Irrigador, Sensor } from './modelos';

export type AcaoDaPendencia =
  | { tipo: 'regar'; irrigadorId: string }
  | { tipo: 'repetir'; comando: Comando }
  | { tipo: 'abrir'; irrigadorId: string }
  | { tipo: 'aparelhos' };

export interface Pendencia {
  /** Estável entre atualizações, para a lista não piscar. */
  chave: string;
  tom: 'critico' | 'atencao';
  texto: string;
  detalhe: string;
  irrigadorId: string | null;
  acao: AcaoDaPendencia;
}

export interface Contexto {
  irrigadores: readonly Irrigador[];
  sensores: readonly Sensor[];
  comandos: readonly Comando[];
  agora: number;
  validadeMs: number;
  minima: number;
  critica: number;
  faixaDePh: FaixaDePh;
}

/** Um sensor parado por mais que isto vira pendência (antes disso, é só uma queda passageira). */
export const SENSOR_PARADO_MS = 5 * 60_000;
/** Comandos que falharam há mais que isto já não pedem nada. */
export const COMANDO_RECENTE_MS = 10 * 60_000;

const nome = (i: Irrigador) => i.nome || i.id;
const nomeDoSensor = (s: Sensor) => s.nome || s.id;

export function umidadesPorIrrigador(c: Contexto): Map<string, MediaDosSensores> {
  return new Map(c.irrigadores.map((i) => [
    i.id, umidadeMedia(c.sensores.filter((s) => s.irrigadorId === i.id), c.agora, c.validadeMs),
  ]));
}

export function calcularPendencias(c: Contexto): Pendencia[] {
  const lista: Pendencia[] = [];
  const umidades = umidadesPorIrrigador(c);

  for (const i of c.irrigadores) {
    const u = umidades.get(i.id)!;
    const sensores = c.sensores.filter((s) => s.irrigadorId === i.id);
    const deUmidade = sensores.filter((s) => s.mede === 'Umidade');
    const parados = sensores.filter((s) => !s.ultimaLeituraEm || c.agora - Date.parse(s.ultimaLeituraEm) >= SENSOR_PARADO_MS);

    if (!i.online) {
      lista.push({
        chave: `offline-${i.id}`, tom: 'critico', irrigadorId: i.id,
        texto: `${nome(i)} está offline`,
        detalhe: 'Não recebe comandos nem regas agendadas até reconectar.',
        acao: { tipo: 'abrir', irrigadorId: i.id },
      });
      continue;
    }

    // Só com sensores de pH está certo: é um solo em que ninguém quis medir a umidade
    if (sensores.length === 0) {
      lista.push({
        chave: `sem-sensores-${i.id}`, tom: 'atencao', irrigadorId: i.id,
        texto: `${nome(i)} não tem sensores`,
        detalhe: 'Sem sensor, a regra automática nunca rega este irrigador.',
        acao: { tipo: 'aparelhos' },
      });
    } else if (deUmidade.length > 0 && u.valor === null) {
      lista.push({
        chave: `sem-leitura-${i.id}`, tom: 'atencao', irrigadorId: i.id,
        texto: `${nome(i)} está sem leitura`,
        detalhe: (deUmidade.length === 1
          ? 'O sensor de umidade não mandou leitura válida nos últimos minutos.'
          : `Nenhum dos ${deUmidade.length} sensores de umidade mandou leitura válida nos últimos minutos.`) +
          ' Sem leitura, a regra não decide.',
        acao: { tipo: 'abrir', irrigadorId: i.id },
      });
    } else {
      // Um sensor parado há muito tempo deixa a média com menos pontos do que devia
      for (const s of parados.filter((p) => p.mede === 'Umidade')) {
        lista.push({
          chave: `sensor-parado-${s.id}`, tom: 'atencao', irrigadorId: i.id,
          texto: `${nomeDoSensor(s)}, de ${nome(i)}, parou de medir`,
          detalhe: `Última leitura ${haQuantoTempo(s.ultimaLeituraEm, c.agora)}. A média segue com os outros sensores.`,
          acao: { tipo: 'abrir', irrigadorId: i.id },
        });
      }
    }

    // O pH não depende da umidade: um sensor parado ou um solo fora da faixa vale por si
    const ph = phMedio(sensores, c.agora, c.validadeMs);
    for (const s of parados.filter((p) => p.mede === 'Ph')) {
      lista.push({
        chave: `sensor-parado-${s.id}`, tom: 'atencao', irrigadorId: i.id,
        texto: `${nomeDoSensor(s)}, de ${nome(i)}, parou de medir`,
        detalhe: `Última leitura ${haQuantoTempo(s.ultimaLeituraEm, c.agora)}. ` +
          (ph.valor === null ? 'O pH deste solo ficou sem medida.' : 'A média do pH segue com os outros sensores.'),
        acao: { tipo: 'abrir', irrigadorId: i.id },
      });
    }
    if (ph.valor !== null && (ph.valor < c.faixaDePh.minimo || ph.valor > c.faixaDePh.maximo)) {
      const baixo = ph.valor < c.faixaDePh.minimo;
      lista.push({
        chave: `ph-${i.id}`, tom: 'atencao', irrigadorId: i.id,
        texto: `${nome(i)} com pH ${baixo ? 'baixo' : 'alto'}`,
        detalhe: `pH ${formatarNumero(ph.valor)}, ${baixo ? 'abaixo' : 'acima'} da faixa de ` +
          `${formatarNumero(c.faixaDePh.minimo)} a ${formatarNumero(c.faixaDePh.maximo)}. Regar não corrige: é preciso tratar o solo.`,
        acao: { tipo: 'abrir', irrigadorId: i.id },
      });
    }

    // Com a regra desligada, ninguém rega sozinho
    if (!i.regaAutomatica && u.valor !== null && u.valor < c.minima && !irrigadorLigado(i, c.agora)) {
      const critico = u.valor < c.critica;
      lista.push({
        chave: `seco-${i.id}`, tom: critico ? 'critico' : 'atencao', irrigadorId: i.id,
        texto: `${nome(i)} com ${critico ? 'umidade crítica' : 'solo seco'}`,
        detalhe: `${formatarNumero(u.valor)}% e a regra automática está desligada: só rega se alguém mandar ou num agendamento.`,
        acao: { tipo: 'regar', irrigadorId: i.id },
      });
    }
  }

  // O último comando de cada irrigador que falhou há pouco
  const vistos = new Set<string>();
  for (const cmd of [...c.comandos].sort((a, b) => Date.parse(b.criadoEm) - Date.parse(a.criadoEm))) {
    if (vistos.has(cmd.irrigadorId)) continue;
    vistos.add(cmd.irrigadorId);
    if (cmd.estado !== 'Recusado' && cmd.estado !== 'SemResposta') continue;
    if (c.agora - Date.parse(cmd.criadoEm) > COMANDO_RECENTE_MS) continue;
    const irrigador = c.irrigadores.find((i) => i.id === cmd.irrigadorId);
    if (!irrigador || !irrigador.online) continue; // offline já está na lista
    const pedido = cmd.acao === 'Ligar' ? `regar ${cmd.duracaoSegundos} s` : 'desligar';
    lista.push({
      chave: `comando-${cmd.id}`, tom: 'atencao', irrigadorId: irrigador.id,
      texto: `${nome(irrigador)} ${cmd.estado === 'Recusado' ? 'recusou' : 'não confirmou'} o pedido de ${pedido}`,
      detalhe: cmd.erro ? cmd.erro.charAt(0).toUpperCase() + cmd.erro.slice(1) + '.' : 'O irrigador não respondeu.',
      acao: { tipo: 'repetir', comando: cmd },
    });
  }

  const soltos = c.sensores.filter((s) => !s.irrigadorId);
  if (soltos.length) {
    lista.push({
      chave: 'sensores-soltos', tom: 'atencao', irrigadorId: null,
      texto: soltos.length === 1 ? `${nomeDoSensor(soltos[0])} não mede para nenhum irrigador` : `${soltos.length} sensores não medem para nenhum irrigador`,
      detalhe: 'As leituras chegam, mas não entram em nenhuma média.',
      acao: { tipo: 'aparelhos' },
    });
  }

  const peso = { critico: 0, atencao: 1 };
  return lista.sort((a, b) => peso[a.tom] - peso[b.tom]);
}
