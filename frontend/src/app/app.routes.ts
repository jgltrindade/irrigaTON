import { inject } from '@angular/core';
import { CanActivateFn, Router, Routes } from '@angular/router';

/**
 * Montar uma página ocupa o navegador por um instante. Um quadro antes disso, a cápsula do seletor já saiu do lugar:
 * o toque responde na hora e o deslize segue enquanto a página é montada.
 */
const depoisDeUmQuadro: CanActivateFn = () => !inject(Router).navigated || new Promise<true>((pronto) => {
  requestAnimationFrame(() => setTimeout(() => pronto(true)));
  // Numa aba escondida não há quadros
  setTimeout(() => pronto(true), 100);
});
const canActivate = [depoisDeUmQuadro];

export const rotas: Routes = [
  { path: '', canActivate, title: 'Fazenda | IrrigaTON', loadComponent: () => import('./paginas/pagina-fazenda').then((m) => m.PaginaFazenda) },
  { path: 'solos/:id', canActivate, title: 'Solo | IrrigaTON', loadComponent: () => import('./paginas/pagina-solo').then((m) => m.PaginaSolo) },
  { path: 'agendamentos', canActivate, title: 'Agendamentos | IrrigaTON', loadComponent: () => import('./paginas/pagina-agendamentos').then((m) => m.PaginaAgendamentos) },
  { path: 'cadastro', canActivate, title: 'Cadastro | IrrigaTON', loadComponent: () => import('./paginas/pagina-cadastro').then((m) => m.PaginaCadastro) },
  { path: 'aparelhos', redirectTo: 'cadastro' }, // o endereço antigo da página
  { path: '**', redirectTo: '' },
];
