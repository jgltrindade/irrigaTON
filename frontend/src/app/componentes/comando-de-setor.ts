import { Component, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService, mensagemDeErro } from '../dados/api.service';
import { FazendaStore } from '../dados/fazenda.store';
import { juntar } from '../dados/mesclagem';
import { Acao } from '../dados/modelos';

/** Ligar ou desligar todos os irrigadores de um setor de uma vez. */
@Component({
  selector: 'app-comando-de-setor',
  imports: [FormsModule],
  template: `
    <form (ngSubmit)="enviar('Ligar')">
      <label [for]="'duracao-' + setorId()">Regar o setor por</label>
      <input [id]="'duracao-' + setorId()" [name]="'duracao-' + setorId()" type="number" inputmode="numeric"
             min="1" [max]="maximo()" [(ngModel)]="duracao" [placeholder]="duracaoPadrao()" />
      <span class="unidade">s</span>
      <button type="submit" class="botao botao-agua" [disabled]="enviando()">Regar</button>
      <button type="button" class="botao" (click)="enviar('Desligar')" [disabled]="enviando()">Desligar</button>
    </form>
    <p class="retorno" aria-live="polite">{{ retorno() }}</p>
  `,
  styles: `
    :host { display: block; }
    form { display: flex; flex-wrap: wrap; align-items: center; gap: 0.4rem; }
    label { font-size: 0.875rem; color: var(--tinta-suave); }
    input { width: 4.5rem; }
    .unidade { color: var(--tinta-suave); margin-right: 0.25rem; }
    .retorno { font-size: 0.8125rem; color: var(--tinta-suave); min-height: 1.25em; margin-top: 0.25rem; }
    .retorno:empty { display: none; }
  `,
})
export class ComandoDeSetor {
  private readonly api = inject(ApiService);
  private readonly store = inject(FazendaStore);

  readonly setorId = input.required<number>();
  readonly duracaoPadrao = input(10);
  readonly maximo = input(300);

  protected duracao: number | null = null;
  protected readonly enviando = signal(false);
  protected readonly retorno = signal('');

  protected async enviar(acao: Acao) {
    this.enviando.set(true);
    this.retorno.set('');
    try {
      const resposta = await this.api.comandarSetor(
        this.setorId(), acao, acao === 'Ligar' ? this.duracao ?? this.duracaoPadrao() : undefined);
      resposta.comandos.forEach((c) => this.store.registrarComando(c));

      const n = resposta.comandos.length;
      const nomes = this.store.nomeDoIrrigador();
      const fora = resposta.offline.map((id) => nomes.get(id) ?? id);
      this.retorno.set(
        `${n === 1 ? '1 comando enviado' : `${n} comandos enviados`}.` +
        (fora.length ? ` ${juntar(fora)} ${fora.length === 1 ? 'está offline e ficou' : 'estão offline e ficaram'} de fora.` : ''),
      );
    } catch (e) {
      this.retorno.set(mensagemDeErro(e));
    } finally {
      this.enviando.set(false);
    }
  }
}
