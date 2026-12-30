import { Injectable, computed, inject } from '@angular/core';
import { resumirChuva } from './chuva';
import { FazendaStore } from './fazenda.store';
import { Relogio } from './relogio';
import { HORA, horasDoTempo, tempoDeAgora, trechosDoTempo } from './tempo';

/** A previsão da fazenda pronta para desenhar: a mesma no cartão da página e no painel do botão flutuante. */
@Injectable({ providedIn: 'root' })
export class TempoDaFazenda {
  private readonly store = inject(FazendaStore);
  private readonly agora = inject(Relogio).agora;
  /** O começo da hora: o que só muda de hora em hora não é refeito a cada segundo. */
  private readonly horaAtual = computed(() => Math.floor(this.agora() / HORA) * HORA);

  readonly chuva = computed(() => resumirChuva(this.store.previsao()));
  readonly trechos = computed(() => trechosDoTempo(this.store.previsao(), this.horaAtual()));
  readonly horas = computed(() => horasDoTempo(this.store.previsao(), this.horaAtual()));
  readonly momento = computed(() => tempoDeAgora(this.store.previsao(), this.agora()));
  readonly titulo = computed(() => (this.trechos().length ? 'Próximas 12 horas' : this.chuva().titulo));
}
