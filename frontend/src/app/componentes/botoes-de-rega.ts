import { Component, computed, inject, input } from '@angular/core';
import { FazendaStore } from '../dados/fazenda.store';
import { daquiAQuanto } from '../dados/formatos';
import { Relogio } from '../dados/relogio';

/** "10 s", "30 s", "1 min", "1 min 30 s". */
export function formatarDuracao(segundos: number): string {
  if (segundos < 60) return `${segundos} s`;
  const resto = segundos % 60;
  return `${Math.floor(segundos / 60)} min${resto ? ` ${resto} s` : ''}`;
}

/**
 * Regar com um toque: um botão por duração pronta, e "Parar" no lugar enquanto rega.
 * Serve para um irrigador ou para um setor inteiro.
 */
@Component({
  selector: 'app-botoes-de-rega',
  template: `
    <div class="camadas" [class.grande]="grande()">
      <!-- As durações guardam o lugar enquanto rega: quem está em volta não muda de tamanho -->
      <div class="controle" [class.guardado]="regandoAgora()">
        <span class="rotulo" [id]="rotuloId()">Regar</span>
        <span class="opcoes" role="group" [attr.aria-labelledby]="rotuloId()">
          @for (s of store.duracoes(); track s) {
            <button type="button" (click)="regar(s)" [disabled]="ocupado() || !online()"
                    [attr.aria-label]="'Regar ' + nome() + ' por ' + duracao(s)">
              {{ duracao(s) }}
            </button>
          }
        </span>
        @if (setorId() !== null && algumRegando()) {
          <button type="button" class="parar" (click)="parar()" [disabled]="ocupado()" [attr.aria-label]="'Parar ' + nome()">
            Parar
          </button>
        }
      </div>
      @if (regandoAgora()) {
        <div class="controle">
          <span class="regando">
            <span class="gotas" aria-hidden="true"></span>
            @if (desligaEm(); as fim) { <span><span class="sr-only">Regando. </span>Desliga {{ fim }}</span> } @else { Regando }
          </span>
          <button type="button" class="parar" (click)="parar()" [disabled]="ocupado() || !online()"
                  [attr.aria-label]="'Parar ' + nome()">Parar</button>
        </div>
      }
    </div>
    @if (comFalha() && falha(); as f) {
      <p class="falha" role="alert">{{ f }}</p>
    }
  `,
  styles: `
    :host { display: block; }
    .camadas { display: grid; grid-template-columns: minmax(0, 1fr); }
    .controle { grid-area: 1 / 1; display: flex; flex-wrap: wrap; align-items: center; align-content: center; gap: 0.4rem 0.5rem; }
    .guardado { visibility: hidden; }
    /* Nos mais estreitos, "Parar" ao lado das durações do setor não cabe com o rótulo: ele fica só para o leitor de tela */
    @media (max-width: 350px) {
      .controle:has(.opcoes ~ .parar) .rotulo { position: absolute; clip-path: inset(50%); }
    }
    .rotulo { font-weight: 700; font-size: 0.8125rem; }

    /* Cada duração é uma ficha redonda; o azul da água aparece ao apontar */
    .opcoes { display: inline-flex; flex-wrap: wrap; gap: 0.35rem; }
    .opcoes button, .parar {
      min-height: 2.25rem;
      padding: 0.35rem 0.85rem;
      border: 0;
      border-radius: 999px;
      font-weight: 700;
      font-size: 0.875rem;
      cursor: pointer;
      white-space: nowrap;
      transition: background-color 160ms var(--curva), color 160ms var(--curva), transform 160ms var(--curva);
    }
    .opcoes button { background: var(--rega-fundo, var(--painel-2)); color: var(--tinta); }
    .opcoes button:hover:not(:disabled) { background: var(--agua); color: var(--sobre-agua); }
    .opcoes button:active:not(:disabled), .parar:active:not(:disabled) { transform: scale(0.96); }
    .opcoes button:disabled { color: var(--tinta-suave); cursor: not-allowed; opacity: 0.6; }

    .parar { background: var(--tinta); color: var(--painel); }
    .parar:disabled { opacity: 0.45; cursor: not-allowed; }

    .regando { display: inline-flex; align-items: center; gap: 0.45rem; color: var(--agua); font-weight: 700; font-size: 0.875rem; }
    .gotas {
      width: 0.7rem; height: 0.7rem; border-radius: 50% 50% 50% 0; transform: rotate(-45deg);
      background: var(--agua); animation: pingar 1.1s ease-in-out infinite;
    }
    @keyframes pingar { 50% { transform: rotate(-45deg) translate(2px, 2px); opacity: 0.4; } }

    .grande .opcoes button, .grande .parar { min-height: 2.75rem; padding: 0.5rem 1.15rem; font-size: 1rem; }
    .grande .rotulo, .grande .regando { font-size: 1rem; }

    .falha { margin-top: 0.35rem; font-size: 0.8125rem; font-weight: 600; color: var(--critico); }
  `,
})
export class BotoesDeRega {
  protected readonly store = inject(FazendaStore);
  private readonly agora = inject(Relogio).agora;

  readonly irrigadorId = input<string | null>(null);
  readonly setorId = input<number | null>(null);
  readonly nome = input('');
  readonly online = input(true);
  readonly grande = input(false);
  /** Mostra o erro embaixo dos botões. Num cartão, ele fica no balão do alto e na linha reservada, para o cartão não crescer. */
  readonly comFalha = input(true);

  protected readonly duracao = formatarDuracao;

  private readonly alvo = computed(() =>
    this.irrigadorId() ? `irrigador:${this.irrigadorId()}` : `setor:${this.setorId()}`);
  protected readonly rotuloId = computed(() => `regar-${this.alvo().replace(':', '-')}`);
  protected readonly ocupado = computed(() => this.store.enviando().has(this.alvo()));
  protected readonly falha = computed(() => this.store.falhas()[this.alvo()] ?? null);

  private readonly irrigador = computed(() => this.store.irrigadores().find((i) => i.id === this.irrigadorId()) ?? null);

  /** Para um irrigador: está regando? Para um setor, o controle segue oferecendo as durações. */
  protected readonly regandoAgora = computed(() => {
    const id = this.irrigadorId();
    return id !== null && this.store.regando().some((i) => i.id === id);
  });

  protected readonly algumRegando = computed(() => {
    const setores = this.store.setorDoIrrigador();
    return this.store.regando().some((i) => setores.get(i.id) === this.setorId());
  });

  protected readonly desligaEm = computed(() => {
    const fim = this.irrigador()?.desligaEm;
    return fim ? daquiAQuanto(fim, this.agora()) : null;
  });

  protected regar(segundos: number) {
    const id = this.irrigadorId();
    if (id) void this.store.regar(id, segundos);
    else if (this.setorId() !== null) void this.store.comandarSetor(this.setorId()!, 'Ligar', segundos);
  }

  protected parar() {
    const id = this.irrigadorId();
    if (id) void this.store.parar(id);
    else if (this.setorId() !== null) void this.store.comandarSetor(this.setorId()!, 'Desligar');
  }
}
