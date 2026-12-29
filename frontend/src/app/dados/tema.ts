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
 * Troca o tema de uma vez só. As cores têm transições para outros momentos (o fundo do cubo espera a água
 * escoar, por exemplo), e na troca de tema elas deixariam partes da página para trás por até 2 s. Com
 * data-trocando-tema, o CSS global desliga só as transições de cor; ler uma medida aplica as cores novas ali
 * mesmo, e então as transições voltam.
 */
function aplicarTema(tema: Tema) {
  const raiz = document.documentElement;
  if (raiz.dataset['tema'] === tema) return;
  raiz.dataset['trocandoTema'] = '';
  raiz.dataset['tema'] = tema;
  void document.body.offsetHeight;
  delete raiz.dataset['trocandoTema'];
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
    effect(() => aplicarTema(this.tema()));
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
