import { Routes } from '@angular/router';

export const rotas: Routes = [
  { path: '', title: 'Fazenda | IrrigaTON', loadComponent: () => import('./paginas/pagina-fazenda').then((m) => m.PaginaFazenda) },
  { path: 'solos/:id', title: 'Solo | IrrigaTON', loadComponent: () => import('./paginas/pagina-solo').then((m) => m.PaginaSolo) },
  { path: 'agendamentos', title: 'Agendamentos | IrrigaTON', loadComponent: () => import('./paginas/pagina-agendamentos').then((m) => m.PaginaAgendamentos) },
  { path: 'cadastro', title: 'Cadastro | IrrigaTON', loadComponent: () => import('./paginas/pagina-cadastro').then((m) => m.PaginaCadastro) },
  { path: 'aparelhos', redirectTo: 'cadastro' }, // o endereço antigo da página
  { path: '**', redirectTo: '' },
];
