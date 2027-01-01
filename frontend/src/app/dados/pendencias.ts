// O que precisa de alguém: só o que o sistema não resolve sozinho.
// Solo seco com a regra ligada não entra, porque a regra rega (ou explica por que adiou).
// A exceção é o limite diário: aí a regra parou, e alguém precisa ver se o sensor está certo.
// pH fora da faixa e umidade acima da máxima entram: água nenhuma resolve. Com a correção de pH ligada, o aviso
// segue, e diz o que ela está fazendo: é uma função em beta, e quem cuida do solo precisa saber.
import { avisoDaCorrecao } from './correcao-de-ph';
import { formatarNumero, formatarTempo, haQuantoTempo } from './formatos';
import { Limites, limiteDiarioDe, limitesDe } from './limites';
import { irrigadorLigado, phMedio, umidadeMedia } from './mesclagem';
import { Comando, Irrigador, Sensor, Solo } from './modelos';

export type AcaoDaPendencia =
  | { tipo: 'regar'; irrigadorId: string }
  | { tipo: 'repetir'; comando: Comando }
  | { tipo: 'abrir' }
  | { tipo: 'cadastro' };

export interface Pendencia {
  /** Estável entre atualizações, para a lista não piscar. */
  chave: string;
  tom: 'critico' | 'atencao';
  texto: string;
  /** O motivo em duas ou três palavras, sem o nome do solo, para a aba do cartão dele. */
  curto: string;
  detalhe: string;
  /** O solo de que se trata, para marcar o cartão dele. */
  soloId: number | null;
  acao: AcaoDaPendencia;
}

export interface Contexto {
  solos: readonly Solo[];
  irrigadores: readonly Irrigador[];
  sensores: readonly Sensor[];
  comandos: readonly Comando[];
  agora: number;
  validadeMs: number;
  /** Para os solos que não definiram os próprios. */
  limitesPadrao: Limites;
  limiteDiarioPadrao: number | null;
  /** Quantos segundos o solo já foi regado hoje. */
  regadoHoje: (solo: number) => number;
}

/** Um sensor parado por mais que isto vira pendência (antes disso, é só uma queda passageira). */
export const SENSOR_PARADO_MS = 5 * 60_000;
/** Comandos que falharam há mais que isto já não pedem nada. */
export const COMANDO_RECENTE_MS = 10 * 60_000;

const nome = (a: Irrigador | Sensor) => a.nome || a.id;

export function calcularPendencias(c: Contexto): Pendencia[] {
  const lista: Pendencia[] = [];

  for (const solo of c.solos) {
    const irrigador = c.irrigadores.find((i) => i.soloId === solo.id) ?? null;
    const sensores = c.sensores.filter((s) => s.soloId === solo.id);
    const deUmidade = sensores.filter((s) => s.mede === 'Umidade');
    const u = umidadeMedia(sensores, c.agora, c.validadeMs);
    const limites = limitesDe(solo, c.limitesPadrao);
    const parados = sensores.filter((s) => !s.ultimaLeituraEm || c.agora - Date.parse(s.ultimaLeituraEm) >= SENSOR_PARADO_MS);
    const avisar = (p: Omit<Pendencia, 'soloId' | 'tom'> & { tom?: Pendencia['tom'] }) =>
      lista.push({ tom: 'atencao', soloId: solo.id, ...p });

    if (irrigador && !irrigador.online) {
      avisar({
        chave: `offline-${irrigador.id}`, tom: 'critico',
        texto: `${solo.nome} está com o irrigador offline`,
        curto: 'Irrigador offline',
        detalhe: 'Ele não recebe comandos nem regas agendadas até reconectar.',
        acao: { tipo: 'abrir' },
      });
      continue;
    }

    // Um solo que só mede, ou só com sensores de pH, está certo: foi uma escolha. Vazio, ninguém terminou de montar.
    if (sensores.length === 0) {
      avisar({
        chave: `sem-sensores-${solo.id}`,
        texto: `${solo.nome} não tem ${irrigador ? 'sensores' : 'nenhum aparelho'}`,
        curto: irrigador ? 'Sem sensores' : 'Sem aparelhos',
        detalhe: irrigador
          ? 'Sem sensor, a regra automática nunca rega este solo.'
          : 'Associe a ele um irrigador ou os sensores que medem ali.',
        acao: { tipo: 'cadastro' },
      });
    } else if (deUmidade.length > 0 && u.valor === null) {
      avisar({
        chave: `sem-leitura-${solo.id}`,
        texto: `${solo.nome} está sem leitura`,
        curto: 'Sem leitura',
        detalhe: (deUmidade.length === 1
          ? 'O sensor de umidade não mandou leitura válida nos últimos minutos.'
          : `Nenhum dos ${deUmidade.length} sensores de umidade mandou leitura válida nos últimos minutos.`) +
          (irrigador ? ' Sem leitura, a regra não decide.' : ''),
        acao: { tipo: 'abrir' },
      });
    } else {
      // Um sensor parado há muito tempo deixa a média com menos pontos do que devia
      for (const s of parados.filter((p) => p.mede === 'Umidade')) {
        avisar({
          chave: `sensor-parado-${s.id}`,
          texto: `${nome(s)}, de ${solo.nome}, parou de medir`,
          curto: 'Sensor parado',
          detalhe: `Última leitura ${haQuantoTempo(s.ultimaLeituraEm, c.agora)}. A média segue com os outros sensores.`,
          acao: { tipo: 'abrir' },
        });
      }
    }

    // O pH não depende da umidade: um sensor parado ou um solo fora da faixa vale por si
    const ph = phMedio(sensores, c.agora, c.validadeMs);
    for (const s of parados.filter((p) => p.mede === 'Ph')) {
      avisar({
        chave: `sensor-parado-${s.id}`,
        texto: `${nome(s)}, de ${solo.nome}, parou de medir`,
        curto: 'Sensor de pH parado',
        detalhe: `Última leitura ${haQuantoTempo(s.ultimaLeituraEm, c.agora)}. ` +
          (ph.valor === null ? 'O pH deste solo ficou sem medida.' : 'A média do pH segue com os outros sensores.'),
        acao: { tipo: 'abrir' },
      });
    }
    if (ph.valor !== null && (ph.valor < limites.ph.minimo || ph.valor > limites.ph.maximo)) {
      const baixo = ph.valor < limites.ph.minimo;
      avisar({
        chave: `ph-${solo.id}`,
        texto: `${solo.nome} com pH ${baixo ? 'baixo' : 'alto'}`,
        curto: `pH ${baixo ? 'baixo' : 'alto'}`,
        detalhe: `pH ${formatarNumero(ph.valor)}, ${baixo ? 'abaixo' : 'acima'} da faixa de ` +
          `${formatarNumero(limites.ph.minimo)} a ${formatarNumero(limites.ph.maximo)}. ${avisoDaCorrecao(irrigador?.correcao)}`,
        acao: { tipo: 'abrir' },
      });
    }

    const { maxima } = limites.umidade;
    if (u.valor !== null && maxima !== null && u.valor > maxima) {
      avisar({
        chave: `umido-${solo.id}`,
        texto: `${solo.nome} com umidade alta`,
        curto: 'Umidade alta',
        detalhe: `${formatarNumero(u.valor)}%, acima da máxima de ${formatarNumero(maxima)}%. ` + (irrigador
          ? 'A regra não rega assim: veja se há rega demais nos agendamentos ou água acumulada.'
          : 'Veja se há rega demais ou água acumulada.'),
        acao: { tipo: 'abrir' },
      });
    }

    // A menos de um segundo do limite, a regra já não tem o que regar
    const limiteDiario = limiteDiarioDe(solo, c.limiteDiarioPadrao);
    if (irrigador?.regaAutomatica && limiteDiario !== null && c.regadoHoje(solo.id) >= limiteDiario - 1
      && u.valor !== null && u.valor < limites.umidade.minima) {
      avisar({
        chave: `limite-${solo.id}`,
        texto: `${solo.nome} chegou ao limite de rega do dia`,
        curto: 'Limite do dia',
        detalhe: `Já regou ${formatarTempo(limiteDiario)} hoje e o sensor ainda marca ${formatarNumero(u.valor)}%. ` +
          'A regra só volta a regar amanhã: veja se o sensor está medindo certo ou se falta água na linha.',
        acao: { tipo: 'abrir' },
      });
    }

    // Sem irrigador, ou com a regra desligada, ninguém rega sozinho
    const regaSozinho = irrigador !== null && (irrigador.regaAutomatica || irrigadorLigado(irrigador, c.agora));
    if (!regaSozinho && u.valor !== null && u.valor < limites.umidade.minima) {
      const critico = u.valor < limites.umidade.critica;
      avisar({
        chave: `seco-${solo.id}`, tom: critico ? 'critico' : 'atencao',
        texto: `${solo.nome} com ${critico ? 'umidade crítica' : 'solo seco'}`,
        curto: critico ? 'Umidade crítica' : 'Solo seco',
        detalhe: `${formatarNumero(u.valor)}% e ` + (irrigador
          ? 'a regra automática está desligada: só rega se alguém mandar ou num agendamento.'
          : 'este solo não tem irrigador: a rega é por sua conta.'),
        acao: irrigador ? { tipo: 'regar', irrigadorId: irrigador.id } : { tipo: 'abrir' },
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
    const solo = c.solos.find((s) => s.id === irrigador.soloId);
    const pedido = cmd.acao === 'Ligar' ? `regar ${cmd.duracaoSegundos} s` : 'desligar';
    lista.push({
      chave: `comando-${cmd.id}`, tom: 'atencao', soloId: irrigador.soloId,
      texto: `${solo?.nome ?? nome(irrigador)} ${cmd.estado === 'Recusado' ? 'recusou' : 'não confirmou'} o pedido de ${pedido}`,
      curto: cmd.estado === 'Recusado' ? 'Pedido recusado' : 'Sem resposta',
      detalhe: cmd.erro ? cmd.erro.charAt(0).toUpperCase() + cmd.erro.slice(1) + '.' : 'O irrigador não respondeu.',
      acao: { tipo: 'repetir', comando: cmd },
    });
  }

  const sensoresSoltos = c.sensores.filter((s) => s.soloId === null);
  const soltos = [...c.irrigadores.filter((i) => i.soloId === null), ...sensoresSoltos];
  if (soltos.length) {
    lista.push({
      chave: 'aparelhos-soltos', tom: 'atencao', soloId: null,
      texto: soltos.length === 1 ? `${nome(soltos[0])} não está em nenhum solo` : `${soltos.length} aparelhos não estão em nenhum solo`,
      curto: 'Fora de um solo',
      detalhe: [
        sensoresSoltos.length ? 'As leituras chegam, mas não entram em nenhuma média.' : '',
        sensoresSoltos.length < soltos.length ? 'Sem solo, um irrigador não rega pela regra nem por agendamento.' : '',
      ].filter(Boolean).join(' '),
      acao: { tipo: 'cadastro' },
    });
  }

  const peso = { critico: 0, atencao: 1 };
  return lista.sort((a, b) => peso[a.tom] - peso[b.tom]);
}
