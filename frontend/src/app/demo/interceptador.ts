import { HttpErrorResponse, HttpInterceptorFn, HttpResponse } from '@angular/common/http';
import { defer, of, throwError, timer } from 'rxjs';
import { mergeMap } from 'rxjs/operators';
import { fazendaSimulada } from './fazenda-simulada';

/**
 * Na demonstração, os pedidos para /api/ não saem do navegador: a fazenda simulada responde,
 * com os mesmos códigos e o mesmo formato de erro (Problem Details) da API de verdade.
 * Um pequeno atraso deixa ver os estados de "enviando" da tela.
 */
export const interceptadorDaDemo: HttpInterceptorFn = (pedido, proximo) => {
  const caminho = new URL(pedido.url, location.origin).pathname;
  if (!caminho.startsWith('/api/')) return proximo(pedido);

  const parametros = Object.fromEntries(pedido.params.keys().map((k) => [k, pedido.params.get(k) ?? '']));
  return timer(pedido.method === 'GET' ? 90 : 220).pipe(
    mergeMap(() => defer(() => {
      const r = fazendaSimulada().responder(pedido.method, caminho.slice('/api/'.length), parametros, pedido.body);
      return r.status < 400
        ? of(new HttpResponse({ status: r.status, body: r.corpo, url: pedido.url }))
        : throwError(() => new HttpErrorResponse({ status: r.status, error: r.corpo, url: pedido.url }));
    })),
  );
};
