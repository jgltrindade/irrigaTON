import { HttpInterceptorFn } from '@angular/common/http';
import { interceptadorDaDemo } from './demo/interceptador';
import { FonteSimulada } from './demo/fonte-simulada';

/**
 * A demonstração do GitHub Pages: sem API. Uma fazenda simulada no navegador responde
 * aos pedidos e manda os eventos ao vivo. Entra no lugar do ambiente.ts pelo angular.json.
 */
(globalThis as { EventSource: unknown }).EventSource = FonteSimulada;

export const ambiente: { demo: boolean; interceptores: HttpInterceptorFn[] } = {
  demo: true,
  interceptores: [interceptadorDaDemo],
};
