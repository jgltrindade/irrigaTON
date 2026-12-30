import { Grandeza, Irrigador, Sensor, Setor, Solo } from './modelos';

export type Aparelho = Irrigador | Sensor;

/** Um irrigador e um sensor podem ter o mesmo id no broker: o tipo faz parte de quem ele é. */
export type ChaveDeAparelho = `irrigador:${string}` | `sensor:${string}`;

export const chaveDe = (a: Aparelho): ChaveDeAparelho => (a.tipo === 'Irrigador' ? `irrigador:${a.id}` : `sensor:${a.id}`);

export const chamar = (a: Aparelho) => a.nome || a.id;

export const tipoDe = (a: Aparelho): 'Irrigador' | Grandeza => (a.tipo === 'Irrigador' ? 'Irrigador' : a.mede);

const NOMES = { Irrigador: 'irrigador', Umidade: 'sensor de umidade', Ph: 'sensor de pH' };
export const oQueE = (a: Aparelho) => NOMES[tipoDe(a)];

export const comMaiuscula = (texto: string) => texto.charAt(0).toUpperCase() + texto.slice(1);

export const porNome = (a: { nome: string }, b: { nome: string }) => a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true });
export const porNomeDeAparelho = (a: Aparelho, b: Aparelho) => chamar(a).localeCompare(chamar(b), 'pt-BR', { numeric: true });

/** Um setor com os solos dele, ou os solos sem setor. */
export interface Grupo {
  id: number | 'sem';
  nome: string;
  setor: Setor | null;
  solos: Solo[];
}

/** Os setores na ordem da fazenda e, no fim, os solos que ainda não têm setor. */
export function agruparPorSetor(setores: readonly Setor[], solos: readonly Solo[]): Grupo[] {
  const emOrdem = [...solos].sort(porNome);
  const grupos: Grupo[] = setores.map((s) => ({ id: s.id, nome: s.nome, setor: s, solos: emOrdem.filter((x) => x.setorId === s.id) }));
  const sem = emOrdem.filter((s) => s.setorId === null);
  return sem.length ? [...grupos, { id: 'sem', nome: 'Sem setor', setor: null, solos: sem }] : grupos;
}

// ---- Busca: sem acento e sem diferença de maiúscula, para "feijao" achar "Feijão carioca"

const simples = (texto: string) => texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const casa = (busca: string, ...textos: (string | null)[]) => textos.some((t) => t !== null && simples(t).includes(simples(busca)));

/** Pelo nome ou pelo que está plantado. */
export const buscarSolos = (solos: readonly Solo[], busca: string) =>
  solos.filter((s) => casa(busca, s.nome, s.cultura)).sort(porNome);

/** Pelo nome, pelo id do broker, pelo tipo ou pelo solo em que está. */
export const buscarAparelhos = <T extends Aparelho>(aparelhos: readonly T[], busca: string, nomeDoSolo: ReadonlyMap<number, string>) =>
  aparelhos.filter((a) => casa(busca, a.nome, a.id, oQueE(a), a.soloId === null ? null : nomeDoSolo.get(a.soloId) ?? null));

// ---- Filtros da aba Aparelhos

export type FiltroDeAparelhos = 'todos' | 'offline' | 'sem-solo' | 'Irrigador' | Grandeza;

export const FILTROS: readonly { id: FiltroDeAparelhos; nome: string }[] = [
  { id: 'todos', nome: 'Todos' },
  { id: 'offline', nome: 'Offline' },
  { id: 'sem-solo', nome: 'Sem solo' },
  { id: 'Irrigador', nome: 'Irrigadores' },
  { id: 'Umidade', nome: 'Umidade' },
  { id: 'Ph', nome: 'pH' },
];

export function passaNoFiltro(a: Aparelho, filtro: FiltroDeAparelhos): boolean {
  if (filtro === 'todos') return true;
  if (filtro === 'offline') return !a.online;
  if (filtro === 'sem-solo') return a.soloId === null;
  return tipoDe(a) === filtro;
}

/** Um sensor sem leitura válida fica fora da média, mesmo online. */
export const leituraRecente = (s: Sensor, agora: number, validadeMs: number) =>
  s.ultimaLeituraEm !== null && agora - Date.parse(s.ultimaLeituraEm) <= validadeMs;

/** Offline, sem solo ou sem leitura: aparece na frente na lista de aparelhos. */
export const precisaDeAlguem = (a: Aparelho, agora: number, validadeMs: number) =>
  !a.online || a.soloId === null || (a.tipo === 'Sensor' && !leituraRecente(a, agora, validadeMs));
