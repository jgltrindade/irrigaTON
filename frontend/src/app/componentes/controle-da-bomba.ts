import { Component, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService, mensagemDeErro } from '../dados/api.service';
import { FazendaStore } from '../dados/fazenda.store';

/** Ligar ou desligar o irrigador na mão. O resultado aparece na tabela de comandos, ao vivo. */
@Component({
  selector: 'app-controle-da-bomba',
  imports: [FormsModule],
  template: `
    <form (ngSubmit)="ligar()">
      <label for="duracao">Regar por</label>
      <div class="linha">
        <input id="duracao" name="duracao" type="number" inputmode="numeric" min="1" [max]="maximo()"
               [(ngModel)]="duracao" [placeholder]="duracaoPadrao()" [disabled]="!online()" />
        <span class="unidade">segundos</span>
      </div>
      <div class="acoes">
        <button type="submit" class="principal" [disabled]="!online() || enviando()">
          Ligar o irrigador
        </button>
        <button type="button" (click)="desligar()" [disabled]="!online() || enviando()">
          Desligar
        </button>
      </div>
      <p class="aviso" aria-live="polite">
        @if (!online()) {
          O irrigador está offline. Os comandos voltam a funcionar quando ele reconectar.
        } @else if (erro()) {
          {{ erro() }}
        }
      </p>
    </form>
  `,
  styles: `
    form { display: grid; gap: 0.5rem; }
    label { font-weight: 600; }
    .linha { display: flex; align-items: center; gap: 0.5rem; }
    input {
      width: 6rem;
      padding: 0.45rem 0.6rem;
      border: 1px solid var(--tinta-suave);
      border-radius: var(--raio);
      background: var(--pedra);
      font-size: 1.125rem;
      font-stretch: var(--largo);
    }
    .unidade { color: var(--tinta-suave); }
    .acoes { display: flex; flex-wrap: wrap; gap: 0.5rem; margin-top: 0.25rem; }
    button {
      padding: 0.55rem 1rem;
      border-radius: var(--raio);
      border: 1px solid var(--tinta);
      background: transparent;
      font-weight: 600;
      cursor: pointer;
    }
    button.principal { background: var(--agua); border-color: var(--agua); color: #fff; }
    button:disabled { opacity: 0.45; cursor: not-allowed; }
    .aviso { min-height: 1.5em; font-size: 0.875rem; color: var(--tinta-suave); max-width: 32ch; }
  `,
})
export class ControleDaBomba {
  private readonly api = inject(ApiService);
  private readonly store = inject(FazendaStore);

  readonly irrigadorId = input.required<string>();
  readonly online = input(false);
  readonly duracaoPadrao = input(10);
  readonly maximo = input(300);

  protected duracao: number | null = null;
  protected readonly enviando = signal(false);
  protected readonly erro = signal<string | null>(null);


  protected ligar() {
    void this.enviar('Ligar', this.duracao ?? this.duracaoPadrao());
  }

  protected desligar() {
    void this.enviar('Desligar');
  }

  private async enviar(acao: 'Ligar' | 'Desligar', duracao?: number) {
    this.enviando.set(true);
    this.erro.set(null);
    try {
      this.store.registrarComando(await this.api.comandarIrrigador(this.irrigadorId(), acao, duracao));
    } catch (e) {
      this.erro.set(mensagemDeErro(e));
    } finally {
      this.enviando.set(false);
    }
  }
}
