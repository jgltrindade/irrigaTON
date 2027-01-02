import { Component, ElementRef, Injector, afterNextRender, computed, inject, signal, viewChildren } from '@angular/core';
import { CartaoDeAgendamento } from '../componentes/cartao-de-agendamento';
import { Chave } from '../componentes/chave';
import { EscolhaDoDia } from '../componentes/escolha-do-dia';
import { PainelDoAgendamento, pedidoDe } from '../componentes/painel-do-agendamento';
import { ResumoDoDia } from '../componentes/resumo-do-dia';
import { ApiService, mensagemDeErro } from '../dados/api.service';
import { agendamentosDoDia, diaDaSemana, falarMomento, minutosDe, noDia } from '../dados/dia-dos-agendamentos';
import { FazendaStore } from '../dados/fazenda.store';
import { diaDe, formatarHoraCurta } from '../dados/formatos';
import { descreverQuando } from '../dados/mesclagem';
import { Agendamento } from '../dados/modelos';
import { Relogio } from '../dados/relogio';

/** As regas de rotina, um dia por vez: escolhe-se o dia, e o resumo e os cartões falam dele. */
@Component({
  selector: 'app-pagina-agendamentos',
  imports: [CartaoDeAgendamento, Chave, EscolhaDoDia, PainelDoAgendamento, ResumoDoDia],
  templateUrl: './pagina-agendamentos.html',
  styleUrl: './pagina-agendamentos.css',
})
export class PaginaAgendamentos {
  private readonly api = inject(ApiService);
  private readonly relogio = inject(Relogio);
  private readonly injector = inject(Injector);
  protected readonly store = inject(FazendaStore);
  private readonly troca = viewChildren<unknown, ElementRef<HTMLElement>>('troca', { read: ElementRef });

  protected readonly quando = descreverQuando;

  /** De minuto em minuto: a página não se redesenha a cada segundo do relógio. */
  protected readonly agora = computed(() => Math.floor(this.relogio.agora() / 60_000) * 60_000);
  protected readonly hoje = computed(() => diaDe(this.agora()));
  protected readonly minuto = computed(() => minutosDe(formatarHoraCurta(this.agora())));

  /** Nulo é hoje, e continua sendo hoje depois da meia-noite. */
  private readonly escolhido = signal<string | null>(null);
  protected readonly dia = computed(() => {
    const dia = this.escolhido();
    return dia !== null && dia > this.hoje() ? dia : this.hoje();
  });
  protected readonly ehHoje = computed(() => this.dia() === this.hoje());
  protected readonly doDia = computed(() => agendamentosDoDia(this.store.agendamentos(), this.dia(), this.ehHoje() ? this.minuto() : null));
  protected readonly noDia = computed(() => noDia(this.dia(), this.hoje()));

  protected readonly destaque = signal<number | null>(null);

  /** O resumo e os cartões entram do lado para onde o dia andou. */
  protected irPara(dia: string) {
    const sentido = Math.sign(dia.localeCompare(this.dia()));
    this.destaque.set(null);
    this.escolhido.set(dia);
    if (!sentido || globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    afterNextRender(() => {
      for (const { nativeElement: el } of this.troca()) {
        el.animate?.([{ opacity: 0.25, transform: `translateX(${sentido * 14}px)` }, { opacity: 1, transform: 'none' }],
          { duration: 300, easing: 'cubic-bezier(0.22, 0.9, 0.28, 1)' });
      }
    }, { injector: this.injector });
  }

  protected async ligar(a: Agendamento, campo: HTMLInputElement) {
    const ativo = campo.checked;
    try {
      this.store.atualizarLocal(await this.api.salvarAgendamento({ ...pedidoDe(a), ativo }, a.id));
      this.store.recado.set({ texto: `${a.nome} ${ativo ? 'ligado' : 'pausado'}.`, erro: false });
    } catch (e) {
      campo.checked = !ativo;
      this.store.recado.set({ texto: mensagemDeErro(e), erro: true });
    }
  }

  /** Um novo leva a página para o dia da próxima rega dele; um editado, só se deixou de regar no dia aberto. */
  protected aoSalvar({ agendamento: a, novo }: { agendamento: Agendamento; novo: boolean }) {
    const em = a.proximaExecucaoEm === null ? null : Date.parse(a.proximaExecucaoEm);
    if (em !== null && (novo || !a.dias.includes(diaDaSemana(this.dia())))) this.irPara(diaDe(em));
    const proxima = em === null ? '' : ` A próxima é ${falarMomento({ dia: diaDe(em), minutos: minutosDe(formatarHoraCurta(em)) }, this.hoje())}.`;
    this.store.recado.set({ texto: `${novo ? 'Rega agendada' : 'Agendamento salvo'}.${proxima}`, erro: false });
    this.destaque.set(a.id);
    afterNextRender(() => document.getElementById(`agendamento-${a.id}`)?.scrollIntoView?.({ block: 'center', behavior: 'smooth' }), { injector: this.injector });
  }
}
