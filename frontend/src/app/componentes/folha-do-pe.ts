import { Component, ElementRef, input, signal, viewChild } from '@angular/core';

/**
 * Um painel que sobe do pé da tela, por cima da página. Fecha no X, tocando fora ou com Esc.
 * O conteúdo pode esperar a primeira abertura com @if (folha.montado()); depois fica, para não sumir na descida.
 */
@Component({
  selector: 'app-folha-do-pe',
  template: `
    <!-- Tocar fora fecha: o fundo escuro conta como o próprio dialog -->
    <dialog #painel [attr.aria-label]="titulo()" (click)="$event.target === painel && fechar()">
      <div class="folha">
        <header>
          <h2>{{ titulo() }} <ng-content select="[conta]" /></h2>
          <div class="acoes"><ng-content select="[acoes]" /></div>
          <button type="button" class="fechar" aria-label="Fechar" (click)="fechar()">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </header>
        <div class="miolo"><ng-content /></div>
      </div>
    </dialog>
  `,
  styles: `
    dialog {
      position: fixed; inset: auto 0 0; width: 100%; max-width: 560px; margin: 0 auto; padding: 0;
      border: 0; border-radius: 24px 24px 0 0; background: var(--painel); color: var(--tinta);
      overflow: hidden; transform: translateY(100%);
      transition: transform 340ms var(--curva), display 340ms allow-discrete, overlay 340ms allow-discrete;
    }
    dialog[open] { transform: none; }
    dialog::backdrop {
      background: rgb(10 14 22 / 0.5); opacity: 0;
      transition: opacity 240ms ease-out, display 340ms allow-discrete, overlay 340ms allow-discrete;
    }
    dialog[open]::backdrop { opacity: 1; }
    @starting-style {
      dialog[open] { transform: translateY(100%); }
      dialog[open]::backdrop { opacity: 0; }
    }

    /* Só o miolo rola: o título e o botão de fechar ficam à mão */
    .folha { display: flex; flex-direction: column; max-height: 85dvh; }
    .miolo {
      min-height: 0; padding-bottom: calc(1rem + env(safe-area-inset-bottom));
      overflow-y: auto; overscroll-behavior: contain;
    }
    header { display: flex; align-items: center; gap: 0.5rem; padding: 1rem 0.75rem 0.5rem 1.25rem; }
    h2 { font-size: 1.25rem; font-weight: 800; }
    .acoes { margin-left: auto; }
    .fechar {
      display: grid; place-items: center; flex: none; width: 2.75rem; height: 2.75rem; border: 0; border-radius: 50%;
      background: var(--painel-2); color: inherit; cursor: pointer;
    }
    .fechar svg {
      width: 1.15rem; height: 1.15rem; fill: none; stroke: currentColor; stroke-width: 2.2; stroke-linecap: round;
    }
  `,
})
export class FolhaDoPe {
  readonly titulo = input.required<string>();
  readonly montado = signal(false);
  private readonly painel = viewChild.required<ElementRef<HTMLDialogElement>>('painel');

  abrir() {
    this.montado.set(true);
    this.painel().nativeElement.showModal();
  }

  fechar() {
    this.painel().nativeElement.close();
  }
}
