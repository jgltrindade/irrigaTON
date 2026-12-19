import { Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { IconeDeEstado } from './componentes/icone-de-estado';
import { FazendaStore } from './dados/fazenda.store';

@Component({
  selector: 'app-root',
  imports: [IconeDeEstado, RouterLink, RouterLinkActive, RouterOutlet],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  protected readonly store = inject(FazendaStore);

  constructor() {
    this.store.iniciar();
  }
}
