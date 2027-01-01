// Regras do painel em funções puras: recebem os dados e devolvem outros, sem tocar em nada.
import { Agendamento, Comando, Decisao, Grandeza, Irrigador, Leitura, PontoDaSerie, Sensor } from './modelos';

export const JANELA_MS = 30 * 60 * 1000; // o gráfico mostra os últimos 30 minutos

/** Troca o item de mesmo id, ou põe no fim se for novo. */
export function substituir<T extends { id: string | number }>(lista: readonly T[], item: T): T[] {
  return lista.some((x) => x.id === item.id) ? lista.map((x) => (x.id === item.id ? item : x)) : [...lista, item];
}

/** Decisões da mais nova para a mais antiga. */
export function mesclarDecisao(decisoes: Decisao[], nova: Decisao, limite: number): Decisao[] {
  if (decisoes.some((d) => d.id === nova.id)) return decisoes;
  return [nova, ...decisoes].slice(0, limite);
}

/** Um comando muda de estado várias vezes: substitui o que já existe, ou entra no topo. */
export function mesclarComando(comandos: Comando[], novo: Comando, limite: number): Comando[] {
  const outros = comandos.filter((c) => c.id !== novo.id);
  return [novo, ...outros]
    .sort((a, b) => Date.parse(b.criadoEm) - Date.parse(a.criadoEm))
    .slice(0, limite);
}

export function irrigadorLigado(irrigador: Irrigador, agora: number): boolean {
  return irrigador.ligado && (irrigador.desligaEm === null || Date.parse(irrigador.desligaEm) > agora);
}

/** A média dos sensores de um solo que medem a mesma coisa. */
export interface MediaDosSensores {
  /** Média dos sensores válidos; nula quando nenhum tem leitura recente. */
  valor: number | null;
  usados: number;
  /** Quantos sensores medem isto; zero quando o solo não tem este tipo de sensor. */
  total: number;
}

/** A última leitura de um sensor, na grandeza que ele mede. */
export const ultimoValor = (s: Sensor): number | null => (s.mede === 'Ph' ? s.ultimoPh : s.ultimaUmidade);

/** Entra na média: online e com leitura recente. */
export function leituraValida(s: Sensor, agora: number, validadeMs: number): boolean {
  return s.online && ultimoValor(s) !== null && s.ultimaLeituraEm !== null &&
    agora - Date.parse(s.ultimaLeituraEm) <= validadeMs;
}

/** Offline, ou calado há mais tempo do que a leitura vale: aparece apagado no desenho do solo. */
export function semSinal(s: Sensor, agora: number, validadeMs: number): boolean {
  return !s.online || s.ultimaLeituraEm === null || agora - Date.parse(s.ultimaLeituraEm) > validadeMs;
}

function mediaDe(mede: Grandeza, sensores: readonly Sensor[], agora: number, validadeMs: number): MediaDosSensores {
  const todos = sensores.filter((s) => s.mede === mede);
  const validos = todos.filter((s) => leituraValida(s, agora, validadeMs));
  const valor = validos.length === 0
    ? null
    : Math.round((validos.reduce((soma, s) => soma + ultimoValor(s)!, 0) / validos.length) * 10) / 10;
  return { valor, usados: validos.length, total: todos.length };
}

/** A mesma conta da regra: média dos sensores de umidade online com leitura recente. */
export const umidadeMedia = (sensores: readonly Sensor[], agora: number, validadeMs: number) =>
  mediaDe('Umidade', sensores, agora, validadeMs);

/** A média dos sensores de pH. Não depende dos de umidade, e a regra não usa. */
export const phMedio = (sensores: readonly Sensor[], agora: number, validadeMs: number) =>
  mediaDe('Ph', sensores, agora, validadeMs);

/** A última leitura de cada sensor, para a série andar com as leituras ao vivo. */
export type UltimasLeituras = Record<string, { em: number; valor: number }>;

/**
 * Junta uma leitura ao vivo na série de umidade ou de pH do solo, como a API calcula:
 * em cada leitura, a média da última leitura de cada sensor que ainda vale.
 * Leituras da outra grandeza não entram. Leituras atrasadas não mexem na série (entram quando a página recarregar).
 */
export function avancarSerie(
  mede: Grandeza, serie: PontoDaSerie[], ultimas: UltimasLeituras, leitura: Leitura, validadeMs: number, agora: number,
): { serie: PontoDaSerie[]; ultimas: UltimasLeituras } {
  const em = Date.parse(leitura.medidaEm);
  const fim = serie.at(-1);
  const valor = mede === 'Ph' ? leitura.ph : leitura.umidadeSolo;
  if (valor === null || leitura.motivoInvalida !== null || (fim && em < Date.parse(fim.em))) return { serie, ultimas };

  const novas = { ...ultimas, [leitura.sensorId]: { em, valor } };
  const validas = Object.values(novas).filter((u) => em - u.em <= validadeMs);
  const media = validas.reduce((soma, u) => soma + u.valor, 0) / validas.length;
  // O pH anda devagar: com uma casa só, a linha viraria uma escada
  const casas = mede === 'Ph' ? 100 : 10;
  const ponto = { em: leitura.medidaEm, valor: Math.round(media * casas) / casas, sensores: validas.length };

  const inicio = agora - JANELA_MS;
  return { serie: [...serie.filter((p) => Date.parse(p.em) >= inicio), ponto], ultimas: novas };
}

/**
 * Os trechos em que o irrigador regou, a partir dos comandos confirmados:
 * do momento da confirmação até o fim da duração, ou até um "desligar" confirmado antes disso.
 */
export function trechosDeRega(comandos: readonly Comando[], agora: number): { inicio: number; fim: number }[] {
  const confirmados = comandos
    .filter((c) => c.estado === 'Confirmado')
    .map((c) => ({ c, em: Date.parse(c.respondidoEm ?? c.ultimoEnvioEm ?? c.criadoEm) }))
    .sort((a, b) => a.em - b.em);

  const trechos: { inicio: number; fim: number }[] = [];
  confirmados.forEach(({ c, em }, i) => {
    if (c.acao !== 'Ligar' || !c.duracaoSegundos) return;
    let fim = Math.min(em + c.duracaoSegundos * 1000, agora);
    const seguinte = confirmados[i + 1];
    if (seguinte) fim = Math.min(fim, seguinte.em);
    if (fim > em) trechos.push({ inicio: em, fim });
  });
  return trechos;
}

const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const DIAS_CURTOS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

/** "a", "a e b", "a, b e c". */
export function juntar(itens: readonly string[]): string {
  if (itens.length <= 1) return itens.join('');
  return `${itens.slice(0, -1).join(', ')} e ${itens.at(-1)}`;
}

export function descreverDias(dias: readonly number[]): string {
  const d = [...new Set(dias)].sort();
  if (d.length === 7) return 'Todo dia';
  if (d.join() === '1,2,3,4,5') return 'De segunda a sexta';
  if (d.join() === '0,6') return 'Sábado e domingo';
  if (d.length === 1) return `${d[0] === 0 || d[0] === 6 ? 'Aos' : 'Às'} ${DIAS[d[0]]}s`;
  return juntar(d.map((x) => DIAS_CURTOS[x])).replace(/^./, (l) => l.toUpperCase());
}

/** "Todo dia às 06:00 e 18:00" ou "De segunda a sexta, a cada 15 min, das 06:00 às 18:00". */
export function descreverQuando(a: Pick<Agendamento, 'tipo' | 'horarios' | 'intervaloMinutos' | 'janelaInicio' | 'janelaFim' | 'dias'>): string {
  const dias = descreverDias(a.dias);
  if (a.tipo === 'Horarios') return `${dias} às ${juntar(a.horarios)}`;

  const n = a.intervaloMinutos ?? 0;
  const intervalo = n % 60 === 0 ? `${n / 60} h` : `${n} min`;
  const janela = a.janelaInicio || a.janelaFim
    ? `, das ${a.janelaInicio ?? '00:00'} às ${a.janelaFim ?? '23:59'}`
    : '';
  return `${dias}, a cada ${intervalo}${janela}`;
}

/** "Talhão Sul e Linha 2": os setores e solos que um agendamento rega, pelo nome. */
export function descreverAlvos(
  a: Pick<Agendamento, 'setorIds' | 'soloIds'>, setores: Map<number, string>, solos: Map<number, string>,
): string {
  const nomes = [
    ...a.setorIds.map((id) => setores.get(id) ?? `setor ${id}`),
    ...a.soloIds.map((id) => solos.get(id) ?? `solo ${id}`),
  ];
  return nomes.length ? juntar(nomes) : 'nenhum solo';
}
