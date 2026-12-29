import { Component, effect, inject, untracked } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { ambiente } from './ambiente';
import { ChuvaFlutuante } from './componentes/chuva-flutuante';
import { TelaDeEntrada } from './componentes/tela-de-entrada';
import { AcessoService } from './dados/acesso';
import { FazendaStore } from './dados/fazenda.store';
import { TemaService } from './dados/tema';

@Component({
  selector: 'app-root',
  imports: [ChuvaFlutuante, RouterLink, RouterLinkActive, RouterOutlet, TelaDeEntrada],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  protected readonly store = inject(FazendaStore);
  protected readonly acesso = inject(AcessoService);
  protected readonly tema = inject(TemaService);
  protected readonly demo = ambiente.demo;

  constructor() {
    void this.acesso.verificar();
    effect(() => {
      const dentro = this.acesso.estado() === 'dentro';
      untracked(() => dentro ? this.store.iniciar() : this.store.desligar());
    });
  }
}
