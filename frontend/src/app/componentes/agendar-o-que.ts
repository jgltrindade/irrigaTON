import { Component, computed, inject, input, output } from '@angular/core';
import { FazendaStore } from '../dados/fazenda.store';
import { juntar } from '../dados/mesclagem';
import { PedidoDeAgendamento, Solo } from '../dados/modelos';
import { PlantaDaCultura } from './planta-da-cultura';

/** A primeira parte da frase: os setores inteiros e os solos que o agendamento rega. */
@Component({
  selector: 'app-agendar-o-que',
  imports: [PlantaDaCultura],
  template: `
    @for (g of grupos(); track g.id) {
      <section [class.todo]="g.todo">
        @if (g.id !== null) {
          <button type="button" class="setor" [attr.aria-pressed]="g.todo" (click)="alternarSetor(g.id)">
            <span class="quem">
              <strong>{{ g.nome }}</strong>
              <small>{{ g.todo ? 'O setor inteiro, com os solos que entrarem depois' : 'Tocar para regar o setor inteiro' }}</small>
            </span>
            <span class="bola" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg></span>
          </button>
        } @else {
          <h3>{{ g.nome }}</h3>
        }
        <div class="fichas">
          @for (s of g.fichas; track s.id) {
            <button type="button" [attr.aria-pressed]="g.todo || r().soloIds.includes(s.id)" (click)="alternarSolo(s)">
              <app-planta-da-cultura [cultura]="s.cultura" /> {{ s.nome }}{{ regavel(s) ? '' : ', sem irrigador' }}
            </button>
          }
        </div>
        @if (g.deFora.length) { <p>{{ juntar(g.deFora) }} {{ g.deFora.length > 1 ? 'ficam' : 'fica' }} de fora: sem irrigador.</p> }
      </section>
    } @empty {
      <p>Nenhum solo ainda. Crie o primeiro no Cadastro.</p>
    }
  `,
  styles: `
    :host { display: grid; gap: 0.7rem; }
    section { padding: 0.7rem 0.85rem 0.85rem; border-radius: 18px; background: var(--painel-2); }
    .todo { background: var(--agua-clara); }
    button { border: 0; background: none; color: inherit; cursor: pointer; }
    .setor { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; width: 100%; min-height: 3rem; margin-bottom: 0.5rem; padding: 0; text-align: left; }
    strong, small { display: block; }
    strong, h3 { font-size: 1rem; font-weight: 750; }
    h3 { min-height: 2rem; }
    small, p { color: var(--tinta-suave); font-size: 0.85rem; line-height: 1.4; }
    section p { margin-top: 0.5rem; }

    .bola {
      display: grid; place-items: center; flex: none; width: 1.75rem; height: 1.75rem; border-radius: 50%;
      box-shadow: inset 0 0 0 2px var(--borda-campo); color: transparent;
    }
    svg { width: 1rem; height: 1rem; fill: none; stroke: currentColor; stroke-width: 3; stroke-linecap: round; stroke-linejoin: round; }
    [aria-pressed='true'] > .bola { background: var(--agua); box-shadow: none; color: var(--sobre-agua); }

    .fichas { display: flex; flex-wrap: wrap; gap: 0.4rem; }
    .fichas button {
      display: flex; align-items: center; gap: 0.4rem; min-height: 2.75rem; padding: 0.2rem 0.85rem 0.2rem 0.3rem; border-radius: 1.4rem;
      background: var(--painel); box-shadow: inset 0 0 0 1px var(--linha); font-size: 0.95rem; font-weight: 650; line-height: 1.25; text-align: left;
    }
    .fichas [aria-pressed='true'] { background: var(--agua); box-shadow: none; color: var(--sobre-agua); }
    app-planta-da-cultura { width: 2.15rem; height: 2.15rem; border-radius: 50%; }
  `,
})
export class AgendarOQue {
  private readonly store = inject(FazendaStore);
  readonly r = input.required<PedidoDeAgendamento>();
  readonly mudou = output<Partial<PedidoDeAgendamento>>();

  protected readonly juntar = juntar;
  protected readonly regavel = (s: Solo) => this.store.irrigadorPorSolo().has(s.id);

  /** Um solo que só mede não tem o que regar. Se já estava marcado, aparece, para dar para tirar. */
  protected readonly grupos = computed(() => {
    const { setorIds, soloIds } = this.r();
    const solos = this.store.solos();
    const grupo = (id: number | null, nome: string) => {
      const daqui = solos.filter((s) => s.setorId === id);
      const aparece = (s: Solo) => this.regavel(s) || soloIds.includes(s.id);
      return {
        id, nome, todo: id !== null && setorIds.includes(id),
        fichas: daqui.filter(aparece), deFora: daqui.filter((s) => !aparece(s)).map((s) => s.nome),
      };
    };
    const semSetor = grupo(null, 'Sem setor');
    return [...this.store.setores().map((s) => grupo(s.id, s.nome)), ...(semSetor.fichas.length || semSetor.deFora.length ? [semSetor] : [])];
  });

  /** Quem já vem pelo setor não precisa estar marcado à parte. */
  protected alternarSetor(id: number) {
    const { setorIds, soloIds } = this.r();
    const daqui = new Set(this.store.solos().filter((s) => s.setorId === id).map((s) => s.id));
    this.mudou.emit({
      setorIds: setorIds.includes(id) ? setorIds.filter((x) => x !== id) : [...setorIds, id],
      soloIds: soloIds.filter((x) => !daqui.has(x)),
    });
  }

  /** Tocar num solo do setor inteiro tira só ele: ficam os outros, um a um. */
  protected alternarSolo(s: Solo) {
    const { setorIds, soloIds } = this.r();
    if (s.setorId !== null && setorIds.includes(s.setorId)) {
      const outros = this.store.solos().filter((x) => x.setorId === s.setorId && x.id !== s.id && this.regavel(x)).map((x) => x.id);
      return this.mudou.emit({ setorIds: setorIds.filter((x) => x !== s.setorId), soloIds: [...soloIds, ...outros] });
    }
    this.mudou.emit({ soloIds: soloIds.includes(s.id) ? soloIds.filter((x) => x !== s.id) : [...soloIds, s.id] });
  }
}
