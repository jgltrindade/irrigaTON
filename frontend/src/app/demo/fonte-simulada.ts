import { fazendaSimulada } from './fazenda-simulada';

/**
 * Faz o papel do EventSource do /api/eventos na demonstração: recebe os eventos da
 * fazenda simulada e os entrega no mesmo formato do SSE da API (o JSON em `data`).
 */
export class FonteSimulada {
  onopen: ((e: Event) => void) | null = null;
  onerror: ((e: Event) => void) | null = null;
  onmessage: ((e: MessageEvent<string>) => void) | null = null;
  readyState = 0;
  readonly withCredentials = false;
  private readonly ouvintes = new Map<string, Set<(e: MessageEvent<string>) => void>>();
  private readonly cancelar: () => void;

  constructor(readonly url: string) {
    this.cancelar = fazendaSimulada().ouvir((tipo, dados) => this.entregar(tipo, dados));
    // Como o SSE: abre um instante depois, e só então os eventos começam a chegar
    setTimeout(() => {
      if (this.readyState === 2) return;
      this.readyState = 1;
      this.onopen?.(new Event('open'));
    }, 120);
  }

  addEventListener(tipo: string, ouvinte: (e: MessageEvent<string>) => void) {
    if (!this.ouvintes.has(tipo)) this.ouvintes.set(tipo, new Set());
    this.ouvintes.get(tipo)!.add(ouvinte);
  }

  removeEventListener(tipo: string, ouvinte: (e: MessageEvent<string>) => void) {
    this.ouvintes.get(tipo)?.delete(ouvinte);
  }

  close() {
    this.readyState = 2;
    this.cancelar();
  }

  private entregar(tipo: string, dados: unknown) {
    if (this.readyState !== 1) return;
    const evento = new MessageEvent<string>(tipo, { data: JSON.stringify(dados) });
    this.ouvintes.get(tipo)?.forEach((ouvir) => ouvir(evento));
  }
}
