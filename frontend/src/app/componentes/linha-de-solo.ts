import { Component, computed, inject, input } from '@angular/core';
import { FazendaStore } from '../dados/fazenda.store';
import { Solo } from '../dados/modelos';
import { IconeDeAparelho } from './icone-de-aparelho';
import { IconeDeEstado } from './icone-de-estado';
import { PlantaDaCultura } from './planta-da-cultura';

/** Um solo numa linha do Cadastro: a planta, o nome, que aparelhos tem e, só quando há, o que foge do normal. */
@Component({
  selector: 'button[app-linha-de-solo]',
  imports: [IconeDeAparelho, IconeDeEstado, PlantaDaCultura],
  host: { type: 'button' },
  styleUrl: './linha-do-cadastro.css',
  template: `
    <app-planta-da-cultura [cultura]="solo().cultura" />
    <span class="quem">
      <strong>{{ solo().nome }}</strong>
      <span class="detalhe">
        @for (t of tipos(); track t.tipo) {
          <span class="tipo"><app-icone-de-aparelho [tipo]="t.tipo" />{{ t.quantos > 1 ? t.quantos : '' }}<span class="sr-only">{{ t.nome }}</span></span>
        } @empty { Sem aparelhos }
      </span>
    </span>
    <span class="agora">
      @if (offline(); as n) { <span class="estado estado-critico"><app-icone-de-estado tom="critico" /> {{ n }} offline</span> }
      @if (irrigador()?.regaAutomatica === false) { <small title="Regra automática desligada">Sem regra</small> }
    </span>
    <svg class="seta" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7" /></svg>
  `,
  styles: `
    .tipo { display: inline-flex; align-items: center; gap: 0.2rem; font-weight: 700; }
  `,
})
export class LinhaDeSolo {
  private readonly store = inject(FazendaStore);
  readonly solo = input.required<Solo>();

  protected readonly irrigador = computed(() => this.store.irrigadorPorSolo().get(this.solo().id));
  private readonly sensores = computed(() => this.store.sensoresPorSolo().get(this.solo().id) ?? []);
  protected readonly offline = computed(() =>
    this.sensores().filter((s) => !s.online).length + (this.irrigador()?.online === false ? 1 : 0));
  protected readonly tipos = computed(() => {
    const quantos = (mede: string) => this.sensores().filter((s) => s.mede === mede).length;
    return [
      { tipo: 'Irrigador' as const, nome: 'irrigador', quantos: this.irrigador() ? 1 : 0 },
      { tipo: 'Umidade' as const, nome: 'de umidade', quantos: quantos('Umidade') },
      { tipo: 'Ph' as const, nome: 'de pH', quantos: quantos('Ph') },
    ].filter((t) => t.quantos);
  });
}
