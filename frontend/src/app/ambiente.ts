import { HttpInterceptorFn } from '@angular/common/http';

/**
 * Como o painel fala com a API. Este é o normal: pedidos de verdade para /api/.
 * O build da demonstração (`--configuration demo`) troca este arquivo pelo ambiente.demo.ts.
 */
export const ambiente: { demo: boolean; interceptores: HttpInterceptorFn[] } = {
  demo: false,
  interceptores: [],
};
