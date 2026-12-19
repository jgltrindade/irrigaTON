import { Routes } from '@angular/router';

export const rotas: Routes = [
  { path: '', title: 'Fazenda | IrrigaTON', loadComponent: () => import('./paginas/pagina-fazenda').then((m) => m.PaginaFazenda) },
  { path: 'irrigadores/:id', title: 'Irrigador | IrrigaTON', loadComponent: () => import('./paginas/pagina-irrigador').then((m) => m.PaginaIrrigador) },
  { path: 'agendamentos', title: 'Agendamentos | IrrigaTON', loadComponent: () => import('./paginas/pagina-agendamentos').then((m) => m.PaginaAgendamentos) },
  { path: 'aparelhos', title: 'Aparelhos | IrrigaTON', loadComponent: () => import('./paginas/pagina-aparelhos').then((m) => m.PaginaAparelhos) },
  { path: '**', redirectTo: '' },
];
