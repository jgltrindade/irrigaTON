// Regras para juntar um evento ao que o painel já mostra. Funções puras: recebem a lista e devolvem outra.
import { Comando, Decisao, Leitura } from './modelos';

export const JANELA_MS = 30 * 60 * 1000; // o gráfico mostra os últimos 30 minutos

/**
 * Leituras em ordem de medição. Uma leitura atrasada (guardada durante uma queda)
 * entra no lugar certo, e não no fim. Leituras inválidas ficam fora do painel.
 */
export function mesclarLeitura(leituras: Leitura[], nova: Leitura, agora: number): Leitura[] {
  if (nova.motivoInvalida !== null || leituras.some((l) => l.id === nova.id)) return leituras;

  const medida = Date.parse(nova.medidaEm);
  const inicio = agora - JANELA_MS;
  if (medida < inicio) return leituras;

  const resultado = leituras.filter((l) => Date.parse(l.medidaEm) >= inicio);
  let i = resultado.length;
  while (i > 0 && Date.parse(resultado[i - 1].medidaEm) > medida) i--;
  resultado.splice(i, 0, nova);
  return resultado;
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

/** Trechos em que a bomba ficou ligada, para pintar no gráfico. */
export function trechosComBombaLigada(leituras: Leitura[]): { inicio: number; fim: number }[] {
  const trechos: { inicio: number; fim: number }[] = [];
  let inicio: number | null = null;
  let anterior: number | null = null;

  for (const l of leituras) {
    const t = Date.parse(l.medidaEm);
    if (l.bombaLigada && inicio === null) inicio = anterior ?? t;
    if (!l.bombaLigada && inicio !== null) {
      trechos.push({ inicio, fim: t });
      inicio = null;
    }
    anterior = t;
  }
  if (inicio !== null && anterior !== null) trechos.push({ inicio, fim: anterior });
  return trechos;
}
