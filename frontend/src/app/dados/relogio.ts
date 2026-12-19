import { Injectable, signal } from '@angular/core';

/** A hora atual, atualizada a cada segundo: faz o gráfico andar e os "há 5 s" contarem. */
@Injectable({ providedIn: 'root' })
export class Relogio {
  readonly agora = signal(Date.now());

  constructor() {
    setInterval(() => this.agora.set(Date.now()), 1000);
  }
}
