import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CartaoDeIrrigador } from '../componentes/cartao-de-irrigador';
import { ComandoDeSetor } from '../componentes/comando-de-setor';
import { IconeDeEstado, Tom } from '../componentes/icone-de-estado';
import { FazendaStore } from '../dados/fazenda.store';
import { daquiAQuanto, formatarHora, formatarHoraCurta, formatarNumero, formatarQuando, plural } from '../dados/formatos';
import { descreverAlvos, irrigadorLigado } from '../dados/mesclagem';
import { Comando, EstadoDoComando, Irrigador } from '../dados/modelos';
import { Relogio } from '../dados/relogio';

const ESTADOS: Record<EstadoDoComando, { texto: string; tom: Tom }> = {
  Pendente: { texto: 'Na fila', tom: 'andamento' },
  Enviado: { texto: 'Esperando', tom: 'andamento' },
  Confirmado: { texto: 'Confirmado', tom: 'bom' },
  Recusado: { texto: 'Recusado', tom: 'critico' },
  SemResposta: { texto: 'Sem resposta', tom: 'atencao' },
};

interface Grupo {
  id: number | null;
  nome: string;
  irrigadores: Irrigador[];
  sensores: number;
}

/** A fazenda inteira: cada setor com os seus irrigadores, e o que vem por aí. */
@Component({
  selector: 'app-pagina-fazenda',
  imports: [CartaoDeIrrigador, ComandoDeSetor, IconeDeEstado, RouterLink],
  templateUrl: './pagina-fazenda.html',
  styleUrl: './pagina-fazenda.css',
})
export class PaginaFazenda {
  protected readonly store = inject(FazendaStore);
  protected readonly agora = inject(Relogio).agora;

  protected readonly numero = formatarNumero;
  protected readonly hora = formatarHora;
  protected readonly horaCurta = formatarHoraCurta;
  protected readonly plural = plural;
  protected readonly estado = (c: Comando) => ESTADOS[c.estado];

  protected readonly grupos = computed((): Grupo[] => {
    const irrigadores = this.store.irrigadores();
    const sensores = this.store.sensores();
    const grupos: Grupo[] = this.store.setores().map((s) => ({
      id: s.id,
      nome: s.nome,
      irrigadores: irrigadores.filter((i) => i.setorId === s.id),
      sensores: sensores.filter((x) => x.setorId === s.id).length,
    }));
    const soltos = irrigadores.filter((i) => i.setorId === null);
    if (soltos.length) grupos.push({ id: null, nome: 'Sem setor', irrigadores: soltos, sensores: 0 });
    return grupos;
  });

  protected readonly sensoresSoltos = computed(() => this.store.sensores().filter((s) => !s.irrigadorId).length);

  protected readonly regando = computed(() =>
    this.store.irrigadores().filter((i) => irrigadorLigado(i, this.agora())).length);

  protected readonly foraDoAr = computed(() => ({
    irrigadores: this.store.irrigadores().filter((i) => !i.online).length,
    sensores: this.store.sensores().filter((s) => !s.online).length,
  }));

  protected readonly proximas = computed(() =>
    this.store.agendamentos()
      .filter((a) => a.ativo && a.proximaExecucaoEm)
      .sort((a, b) => Date.parse(a.proximaExecucaoEm!) - Date.parse(b.proximaExecucaoEm!))
      .slice(0, 5)
      .map((a) => ({
        ...a,
        quando: formatarQuando(a.proximaExecucaoEm!, this.agora()),
        falta: daquiAQuanto(a.proximaExecucaoEm!, this.agora()),
        alvos: descreverAlvos(a, this.store.nomeDoSetor(), this.store.nomeDoIrrigador()),
      })));

  protected nome(irrigadorId: string) {
    return this.store.nomeDoIrrigador().get(irrigadorId) ?? irrigadorId;
  }

  protected pedido(c: Comando) {
    return c.acao === 'Ligar' ? `regar ${c.duracaoSegundos} s` : 'desligar';
  }
}
