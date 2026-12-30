import { Component, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationCancel, NavigationEnd, NavigationError, NavigationStart, Router, RouterLink, RouterOutlet } from '@angular/router';
import { ambiente } from './ambiente';
import { ChuvaFlutuante } from './componentes/chuva-flutuante';
import { FundoQueDesliza } from './componentes/fundo-que-desliza';
import { Recado } from './componentes/recado';
import { TelaDeEntrada } from './componentes/tela-de-entrada';
import { AcessoService } from './dados/acesso';
import { FazendaStore } from './dados/fazenda.store';
import { TemaService } from './dados/tema';

/** O começo do endereço, que é a seção: '' na Fazenda, 'solos' na página de um solo. */
const secaoDe = (url: string) => url.split(/[?#]/)[0].split('/')[1] ?? '';

@Component({
  selector: 'app-root',
  imports: [ChuvaFlutuante, FundoQueDesliza, Recado, RouterLink, RouterOutlet, TelaDeEntrada],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  protected readonly store = inject(FazendaStore);
  protected readonly acesso = inject(AcessoService);
  protected readonly tema = inject(TemaService);
  protected readonly demo = ambiente.demo;
  private readonly router = inject(Router);
  /** A seção no seletor: muda no toque, sem esperar a página nova ficar pronta. */
  protected readonly secao = signal(secaoDe(this.router.url));

  constructor() {
    this.router.events.pipe(takeUntilDestroyed()).subscribe((e) => {
      if (e instanceof NavigationStart) this.secao.set(secaoDe(e.url));
      // Um endereço antigo pode ter levado a outra seção, ou a troca não aconteceu
      if (e instanceof NavigationEnd || e instanceof NavigationCancel || e instanceof NavigationError) this.secao.set(secaoDe(this.router.url));
    });
    void this.acesso.verificar();
    effect(() => {
      const dentro = this.acesso.estado() === 'dentro';
      untracked(() => dentro ? this.store.iniciar() : this.store.desligar());
    });
  }
}
