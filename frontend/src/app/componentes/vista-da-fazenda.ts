import { Component, Injectable, inject, signal } from '@angular/core';
import { FundoQueDesliza } from './fundo-que-desliza';

export type VistaDosSolos = 'cards' | '3d';
export const CHAVE_DA_VISTA_DA_FAZENDA = 'irrigaton.vista-da-fazenda';
const CHAVE_DO_3D_SIMPLES = 'irrigaton.3d-simples';

/** Os solos em cards ou a fazenda inteira em 3D, e se o 3D mostra só o essencial: as escolhas valem neste navegador. */
@Injectable({ providedIn: 'root' })
export class VistaDaFazenda {
  private readonly escolhida = signal<VistaDosSolos>(ler(CHAVE_DA_VISTA_DA_FAZENDA) === '3d' ? '3d' : 'cards');
  private readonly soOEssencial = signal(ler(CHAVE_DO_3D_SIMPLES) === 'sim');
  readonly vista = this.escolhida.asReadonly();
  readonly simples = this.soOEssencial.asReadonly();

  escolher(vista: VistaDosSolos) {
    this.escolhida.set(vista);
    guardar(CHAVE_DA_VISTA_DA_FAZENDA, vista);
  }

  simplificar(simples: boolean) {
    this.soOEssencial.set(simples);
    guardar(CHAVE_DO_3D_SIMPLES, simples ? 'sim' : 'nao');
  }
}

function ler(chave: string): string | null {
  try {
    return localStorage.getItem(chave);
  } catch {
    return null;
  }
}

function guardar(chave: string, valor: string) {
  try {
    localStorage.setItem(chave, valor);
  } catch {
    // Sem armazenamento (navegação privada restrita): vale só até fechar a aba.
  }
}

/** Os dois jeitos de ver os solos, com o fundo que desliza de um para o outro. */
@Component({
  selector: 'app-troca-de-vista-da-fazenda',
  imports: [FundoQueDesliza],
  template: `
    <div appFundoQueDesliza [folga]="4" role="group" aria-label="Ver os solos em">
      <button type="button" [attr.aria-pressed]="escolha.vista() === 'cards'" (click)="escolha.escolher('cards')">
        <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="6.6" height="6.6" rx="2" /><rect x="13.4" y="4" width="6.6" height="6.6" rx="2" /><rect x="4" y="13.4" width="6.6" height="6.6" rx="2" /><rect x="13.4" y="13.4" width="6.6" height="6.6" rx="2" /></svg>
        <span>Cards</span>
      </button>
      <button type="button" [attr.aria-pressed]="escolha.vista() === '3d'" (click)="escolha.escolher('3d')">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3.2 7.8 4.4v8.8L12 20.8l-7.8-4.4V7.6Z" /><path d="m4.4 7.8 7.6 4.3 7.6-4.3M12 12.1v8.5" /></svg>
        <span>3D</span>
      </button>
    </div>
  `,
  styles: `
    div { display: flex; border-radius: 99px; background: var(--painel); box-shadow: var(--sombra); }
    button {
      display: flex; align-items: center; justify-content: center; gap: 0.4rem; min-height: 2.5rem; padding: 0 1rem;
      border: 0; border-radius: 99px; background: none; color: var(--tinta-suave); font-size: 0.9375rem; font-weight: 700;
      cursor: pointer; transition: color 180ms 50ms;
    }
    button[aria-pressed='true'] { color: var(--sobre-selecionado); }
    svg { flex: none; width: 1.2rem; height: 1.2rem; fill: none; stroke: currentColor; stroke-width: 1.9; stroke-linecap: round; stroke-linejoin: round; }

    /* Só os ícones enquanto os nomes empurrariam os setores para uma segunda fileira */
    @media (max-width: 1320px) {
      button { width: 2.75rem; padding: 0; }
      span { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
    }
    @media (max-width: 600px) { button { min-height: 2.75rem; } }
  `,
})
export class TrocaDeVistaDaFazenda {
  protected readonly escolha = inject(VistaDaFazenda);
}
