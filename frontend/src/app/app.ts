import { Component, computed, inject } from '@angular/core';
import { ControleDaBomba } from './componentes/controle-da-bomba';
import { GraficoDeUmidade } from './componentes/grafico-de-umidade';
import { IconeDeEstado } from './componentes/icone-de-estado';
import { ListaDeDecisoes } from './componentes/lista-de-decisoes';
import { MedidorDeSolo } from './componentes/medidor-de-solo';
import { TabelaDeComandos } from './componentes/tabela-de-comandos';
import { formatarHoraCurta, formatarNumero, haQuantoTempo } from './dados/formatos';
import { PainelStore } from './dados/painel.store';
import { Relogio } from './dados/relogio';

@Component({
  selector: 'app-root',
  imports: [ControleDaBomba, GraficoDeUmidade, IconeDeEstado, ListaDeDecisoes, MedidorDeSolo, TabelaDeComandos],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  protected readonly store = inject(PainelStore);
  protected readonly agora = inject(Relogio).agora;

  protected readonly numero = formatarNumero;
  protected readonly horaCurta = formatarHoraCurta;
  protected readonly haQuanto = haQuantoTempo;

  protected readonly regras = computed(() => this.store.configuracao()?.irrigacao ?? null);

  /** A leitura só vale para o medidor se for recente; depois disso, mostra "sem leitura". */
  protected readonly leituraRecente = computed(() => {
    const l = this.store.ultimaLeitura();
    return l && this.agora() - Date.parse(l.medidaEm) < 2 * 60_000 ? l : null;
  });

  constructor() {
    this.store.iniciar();
  }

  protected trocarVaso(evento: Event) {
    this.store.selecionar((evento.target as HTMLSelectElement).value);
  }
}
