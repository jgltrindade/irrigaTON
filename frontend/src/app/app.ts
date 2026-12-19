import { Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { FazendaStore } from './dados/fazenda.store';
import { TemaService } from './dados/tema';

@Component({
  selector: 'app-root',
  imports: [RouterLink, RouterLinkActive, RouterOutlet],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  protected readonly store = inject(FazendaStore);
  protected readonly tema = inject(TemaService);

  constructor() {
    this.store.iniciar();
  }
}
