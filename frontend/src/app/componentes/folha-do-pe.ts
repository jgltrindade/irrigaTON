import { Component, ElementRef, input, output, signal, viewChild } from '@angular/core';

/**
 * Um painel que sobe do pé da tela, por cima da página. Fecha no X, tocando fora ou com Esc.
 * Em telas largas, entra pela direita e ocupa a altura toda, com a página ainda à vista ao lado.
 * Quem tem mais de uma tela dentro liga [podeVoltar], e o header ganha a seta de voltar.
 * Uma tela em passos usa [alta], para a altura não pular de um para o outro, e prende o que não deve rolar:
 * (fixo) embaixo do título e (rodape) no pé.
 * O conteúdo pode esperar a primeira abertura com @if (folha.montado()); depois fica, para não sumir na descida.
 */
@Component({
  selector: 'app-folha-do-pe',
  template: `
    <!-- Tocar fora fecha: o fundo escuro conta como o próprio dialog -->
    <dialog #painel [class.alta]="alta()" [attr.aria-label]="titulo()" (click)="aoTocar($event)" (close)="fechou.emit()">
      <ng-content select="app-recado" />
      <div class="folha">
        <header>
          @if (podeVoltar()) {
            <button type="button" class="redondo voltar" aria-label="Voltar" (click)="voltou.emit()">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7" /></svg>
            </button>
          }
          <ng-content select="[antes]" />
          <div class="titulo">
            <h2 #cabeca tabindex="-1">{{ titulo() }} <ng-content select="[conta]" /></h2>
            @if (sub()) { <p>{{ sub() }}</p> }
          </div>
          <div class="acoes"><ng-content select="[acoes]" /></div>
          <button type="button" class="redondo fechar" aria-label="Fechar" (click)="fechar()">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </header>
        <ng-content select="[fixo]" />
        <div #miolo class="miolo"><ng-content /></div>
        <ng-content select="[rodape]" />
      </div>
    </dialog>
  `,
  styles: `
    dialog {
      position: fixed; inset: auto 0 0; width: 100%; max-width: 560px; margin: 0 auto; padding: 0;
      border: 0; border-radius: 24px 24px 0 0; background: var(--painel); color: var(--tinta);
      overflow: visible; transform: translateY(100%);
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
    .folha { display: flex; flex-direction: column; max-height: 85dvh; border-radius: inherit; overflow: hidden; }
    .alta .folha { height: min(46rem, 90dvh); max-height: none; }
    .miolo {
      flex: 1 1 auto; min-height: 0; padding-bottom: calc(1rem + env(safe-area-inset-bottom));
      overflow-y: auto; overscroll-behavior: contain;
    }
    .alta .miolo { padding-bottom: 1rem; }
    header { display: flex; align-items: center; gap: 0.5rem; padding: 1rem 0.75rem 0.5rem 1.25rem; }
    .titulo { flex: 0 1 auto; min-width: 0; }
    .titulo:has(p) { padding-left: 0.25rem; }
    h2 { font-size: 1.25rem; font-weight: 800; overflow-wrap: anywhere; }
    /* O foco vem para o título quando a tela de dentro troca: serve ao leitor de tela, não é um controle */
    h2:focus { outline: none; }
    p { font-size: 0.875rem; line-height: 1.35; color: var(--tinta-suave); }
    .acoes { margin-left: auto; }
    .redondo {
      display: grid; place-items: center; flex: none; width: 2.75rem; height: 2.75rem; border: 0; border-radius: 50%;
      background: var(--painel-2); color: inherit; cursor: pointer;
    }
    .redondo svg {
      width: 1.15rem; height: 1.15rem; fill: none; stroke: currentColor; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round;
    }
    header:has(.voltar) { padding-left: 0.75rem; }

    @media (min-width: 841px) {
      dialog {
        inset: 0 0 0 auto; width: 28rem; height: 100dvh; max-height: none; margin: 0;
        border-radius: 24px 0 0 24px; transform: translateX(100%);
      }
      .folha, .alta .folha { height: 100%; max-height: none; }
      @starting-style { dialog[open] { transform: translateX(100%); } }
    }
  `,
})
export class FolhaDoPe {
  readonly titulo = input.required<string>();
  readonly sub = input('');
  readonly podeVoltar = input(false);
  readonly alta = input(false);
  readonly voltou = output();
  readonly fechou = output();
  readonly montado = signal(false);
  private readonly painel = viewChild.required<ElementRef<HTMLDialogElement>>('painel');
  private readonly cabeca = viewChild.required<ElementRef<HTMLElement>>('cabeca');
  private readonly miolo = viewChild.required<ElementRef<HTMLElement>>('miolo');

  /** Sem devolver nada: um false na expressão do template cancelaria o toque nos campos e botões de dentro. */
  protected aoTocar(evento: Event) {
    if (evento.target === this.painel().nativeElement) this.fechar();
  }

  abrir() {
    this.montado.set(true);
    this.painel().nativeElement.showModal();
  }

  /** Depois de trocar a tela de dentro: volta ao alto e leva o foco ao título, já que o botão tocado sumiu. */
  aoTopo() {
    this.miolo().nativeElement.scrollTop = 0;
    this.cabeca().nativeElement.focus({ preventScroll: true });
  }

  fechar() {
    this.painel().nativeElement.close();
  }
}
