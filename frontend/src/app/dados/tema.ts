import { Injectable, computed, effect, signal } from '@angular/core';

export type Tema = 'claro' | 'escuro';

/** Onde a escolha fica guardada. O index.html lê a mesma chave antes do Angular subir, para não piscar. */
export const CHAVE_DO_TEMA = 'irrigaton.tema';

function lerEscolha(): Tema | null {
  try {
    const valor = localStorage.getItem(CHAVE_DO_TEMA);
    return valor === 'claro' || valor === 'escuro' ? valor : null;
  } catch {
    return null;
  }
}

/**
 * Claro ou escuro. Até a pessoa escolher, segue o sistema; depois, a escolha vale
 * neste navegador. O tema vai para o atributo data-tema do <html>, que o CSS lê.
 */
@Injectable({ providedIn: 'root' })
export class TemaService {
  private readonly midia = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;
  private readonly escolhido = signal<Tema | null>(lerEscolha());
  private readonly doSistema = signal<Tema>(this.midia?.matches ? 'escuro' : 'claro');

  readonly tema = computed<Tema>(() => this.escolhido() ?? this.doSistema());

  constructor() {
    this.midia?.addEventListener('change', (e) => this.doSistema.set(e.matches ? 'escuro' : 'claro'));
    effect(() => {
      document.documentElement.dataset['tema'] = this.tema();
    });
  }

  alternar() {
    const novo: Tema = this.tema() === 'escuro' ? 'claro' : 'escuro';
    this.escolhido.set(novo);
    try {
      localStorage.setItem(CHAVE_DO_TEMA, novo);
    } catch {
      // Sem armazenamento (navegação privada restrita): vale só até fechar a aba.
    }
  }
}
