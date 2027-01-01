import { Component, computed, inject, input, output, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { FazendaStore } from '../dados/fazenda.store';
import { emMeio, plural } from '../dados/formatos';
import { Comando } from '../dados/modelos';
import { BotoesDeRega } from './botoes-de-rega';
import { FolhaDoPe } from './folha-do-pe';
import { IconeDeEstado } from './icone-de-estado';

/**
 * "Precisa de você": uma linha com o total e o aviso mais grave, que abre a lista inteira num painel, do pé da
 * tela no celular e pela direita no computador. Assim os solos ficam perto do topo, tenha a fazenda um aviso ou vinte.
 *
 * No painel, o aviso que se resolve em outra tela é um toque na linha toda; o que se resolve ali mesmo
 * (regar, pedir de novo) traz os botões.
 */
@Component({
  selector: 'app-avisos-da-fazenda',
  host: { '[class.compacta]': 'compacta()' },
  imports: [BotoesDeRega, FolhaDoPe, IconeDeEstado, RouterLink],
  template: `
    @if (primeiro(); as p) {
      <button type="button" class="linha" aria-haspopup="dialog" (click)="folha.abrir()">
        <span [class]="'bola ' + p.tom" aria-hidden="true"><app-icone-de-estado [tom]="p.tom" /></span>
        <span class="texto">
          <strong>Precisa de você <span class="conta">{{ total() }}</span></strong>
          <span class="resumo">{{ resumo() }}</span>
        </span>
        <svg class="seta" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5.5 6.5 6.5L9 18.5" /></svg>
      </button>
    } @else {
      <p class="linha">
        <span class="bola bom" aria-hidden="true"><app-icone-de-estado tom="bom" /></span>
        <span class="texto">
          <strong>Nada precisa de você agora</strong>
          <span class="resumo">A regra e os agendamentos estão cuidando da fazenda.</span>
        </span>
      </p>
    }

    <app-folha-do-pe #folha titulo="Precisa de você">
      <span conta class="conta">{{ total() }}</span>
      @if (folha.montado()) {
          <!-- Fecham o painel e deixam na página só esses solos -->
          @if (solos()) {
            <div class="filtros" role="group" aria-label="Mostrar na página">
              <button type="button" (click)="ver('pendentes')">Ver só {{ plural(solos(), 'solo', 'solos') }} com aviso</button>
              @if (offline()) { <button type="button" (click)="ver('offline')">Só {{ offline() }} offline</button> }
            </div>
          }
          <ul>
            @if (falhaAoParar(); as falha) {
              <li>
                <div class="aviso">
                  <span class="bola critico" aria-hidden="true"><app-icone-de-estado tom="critico" /></span>
                  <div class="texto">
                    <strong>{{ falha.texto }}</strong>
                    <span>{{ falha.detalhe }}</span>
                    <button type="button" class="repetir" (click)="store.pararTodos()"
                            [disabled]="store.enviando().has('todos')">Tentar de novo</button>
                  </div>
                </div>
              </li>
            }
            @for (p of store.pendencias(); track p.chave) {
              <li>
                @switch (p.acao.tipo) {
                  @case ('regar') {
                    <div class="aviso">
                      <span [class]="'bola ' + p.tom" aria-hidden="true"><app-icone-de-estado [tom]="p.tom" /></span>
                      <div class="texto">
                        <strong>{{ p.texto }}</strong>
                        <span>{{ p.detalhe }}</span>
                        <app-botoes-de-rega [irrigadorId]="$any(p.acao).irrigadorId" [nome]="nome($any(p.acao).irrigadorId)" />
                      </div>
                    </div>
                  }
                  @case ('repetir') {
                    <div class="aviso">
                      <span [class]="'bola ' + p.tom" aria-hidden="true"><app-icone-de-estado [tom]="p.tom" /></span>
                      <div class="texto">
                        <strong>{{ p.texto }}</strong>
                        <span>{{ p.detalhe }}</span>
                        <button type="button" class="repetir" (click)="store.repetir(comando(p.acao))"
                                [disabled]="store.enviando().has('irrigador:' + comando(p.acao).irrigadorId)">Pedir de novo</button>
                      </div>
                    </div>
                  }
                  @default {
                    <a class="aviso" [routerLink]="p.acao.tipo === 'abrir' ? ['/solos', p.soloId] : '/cadastro'"
                       [queryParams]="p.acao.tipo === 'abrir' ? null : { solo: p.soloId }">
                      <span [class]="'bola ' + p.tom" aria-hidden="true"><app-icone-de-estado [tom]="p.tom" /></span>
                      <span class="texto">
                        <strong>{{ p.texto }}</strong>
                        <span>{{ p.detalhe }}</span>
                      </span>
                      <svg class="seta" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5.5 6.5 6.5L9 18.5" /></svg>
                    </a>
                  }
                }
              </li>
            }
            @if (!total()) {
              <li class="nada">Tudo resolvido. A regra e os agendamentos estão cuidando da fazenda.</li>
            }
          </ul>
      }
    </app-folha-do-pe>
  `,
  styles: `
    :host { display: block; min-width: 0; }

    .linha {
      display: flex; align-items: center; gap: 0.75rem;
      width: 100%; min-height: 3.5rem; padding: 0.5rem 0.625rem;
      border: 0; border-radius: 14px; background: none; color: inherit; text-align: left;
    }
    button.linha { cursor: pointer; }
    button.linha:active, a.aviso:active { background: var(--painel-2); }
    @media (hover: hover) { button.linha:hover, a.aviso:hover { background: var(--painel-2); } }

    .bola {
      display: grid; place-items: center; flex: none;
      width: 2.25rem; height: 2.25rem; border-radius: 50%; font-size: 1.1rem;
    }
    .bola.critico { background: var(--critico-fundo); color: var(--critico); }
    .bola.atencao { background: var(--atencao-fundo); color: var(--atencao); }
    .bola.bom { background: var(--bom-fundo); color: var(--bom); }

    .texto { display: grid; flex: 1; gap: 0.15rem; min-width: 0; }
    .texto > span { font-size: 0.875rem; line-height: 1.45; color: var(--tinta-suave); }
    .texto > strong { line-height: 1.35; }
    strong { font-weight: 750; }
    /* Sempre numa linha, para os solos não descerem quando o aviso muda */
    .texto > .resumo { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; line-height: 1.35; }

    @media (max-width: 840px) {
      :host(.compacta) .linha { gap: 0.5rem; min-height: 2.75rem; padding: 0 0.4rem; }
      :host(.compacta) .linha .bola { width: 1.9rem; height: 1.9rem; font-size: 1rem; }
      :host(.compacta) .linha .resumo { position: absolute; width: 1px; height: 1px; clip-path: inset(50%); }
      :host(.compacta) .linha strong { white-space: nowrap; font-size: 0.9375rem; }
      :host(.compacta) .linha .conta { margin-left: 0; }
    }
    /* Com alguém regando ao lado, a seta é a primeira a sair; depois, as letras encolhem */
    @media (max-width: 380px) { :host(.compacta) .linha .seta { display: none; } }
    @media (max-width: 350px) { :host(.compacta) .linha strong { font-size: 0.8125rem; } }

    .conta {
      display: inline-grid; place-items: center; min-width: 1.6em; margin-left: 0.25rem; padding: 0.05rem 0.5rem;
      border-radius: 999px; background: var(--atencao-fundo); color: var(--atencao);
      font-size: 0.8125rem; font-weight: 700; letter-spacing: 0;
    }

    svg { fill: none; stroke: currentColor; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; }
    .seta { flex: none; width: 1.15rem; height: 1.15rem; color: var(--tinta-suave); }

    .filtros { display: flex; flex-wrap: wrap; gap: 0.5rem; padding: 0 1.25rem 0.5rem; }
    .filtros button {
      min-height: 2.75rem; padding: 0.4rem 1rem; border: 0; border-radius: 999px;
      background: var(--painel-2); font-weight: 700; font-size: 0.875rem; cursor: pointer;
    }

    ul {
      list-style: none; margin: 0; padding: 0 0.625rem;
    }
    li + li { border-top: 1px solid var(--linha); }
    .aviso {
      display: flex; align-items: center; gap: 0.75rem; padding: 0.8rem 0.625rem;
      border-radius: 14px; color: inherit; text-decoration: none;
    }
    .aviso .bola { align-self: flex-start; }
    app-botoes-de-rega, .repetir { margin-top: 0.5rem; }
    .repetir {
      justify-self: start; min-height: 2.5rem; padding: 0.4rem 1rem; border: 0; border-radius: 999px;
      background: var(--painel-2); font-weight: 700; font-size: 0.875rem; cursor: pointer;
    }
    .repetir:disabled { opacity: 0.45; cursor: not-allowed; }
    .nada { padding: 1rem 0.625rem 1.5rem; color: var(--tinta-suave); }
  `,
})
export class AvisosDaFazenda {
  protected readonly store = inject(FazendaStore);
  protected readonly plural = plural;
  /** Quantos solos têm aviso e quantos estão offline: um solo pode ter mais de um aviso. */
  readonly solos = input(0);
  readonly offline = input(0);
  /** Só o total, numa linha mais baixa, na vista em 3D do celular. O aviso mais grave continua na lista e no leitor de tela. */
  readonly compacta = input(false);
  readonly filtrar = output<'pendentes' | 'offline'>();
  private readonly folha = viewChild.required(FolhaDoPe);

  /** "Parar todos" que não chegou a sair também é aviso, e o mais urgente, enquanto alguém ainda rega. */
  protected readonly falhaAoParar = computed(() => {
    const detalhe = this.store.falhas()['todos'];
    return detalhe && this.store.regando().length
      ? { tom: 'critico' as const, texto: 'Não deu para parar os irrigadores', detalhe } : null;
  });
  protected readonly total = computed(() => this.store.pendencias().length + (this.falhaAoParar() ? 1 : 0));
  /** O mais grave: a lista já vem com os críticos na frente. */
  protected readonly primeiro = computed(() => this.falhaAoParar() ?? this.store.pendencias()[0] ?? null);

  /** O mais grave em poucas palavras: "Feijão carioca: irrigador offline". A frase inteira está na lista. */
  protected readonly resumo = computed(() => {
    const p = this.primeiro();
    const solo = p && 'soloId' in p && p.soloId !== null ? this.store.nomeDoSolo().get(p.soloId) : null;
    return p && 'curto' in p && solo ? `${solo}: ${emMeio(p.curto)}` : p?.texto;
  });

  protected ver(filtro: 'pendentes' | 'offline') {
    this.folha().fechar();
    this.filtrar.emit(filtro);
  }

  protected nome(irrigadorId: string) {
    return this.store.nomeDoIrrigador().get(irrigadorId) ?? irrigadorId;
  }

  protected comando(acao: unknown) {
    return (acao as { comando: Comando }).comando;
  }
}
