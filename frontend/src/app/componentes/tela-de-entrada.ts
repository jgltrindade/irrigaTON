import { Component, ElementRef, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AcessoService } from '../dados/acesso';
import { mensagemDeErro } from '../dados/api.service';
import { CuboDeTerra } from './cubo-de-terra';

/** A porta do painel: usuário e senha. Fica no lugar da página enquanto não há uma sessão. */
@Component({
  selector: 'app-tela-de-entrada',
  imports: [FormsModule, CuboDeTerra],
  template: `
    <main>
      <app-cubo-de-terra [umidade]="48" [comLimites]="false" aria-hidden="true" />
      <form (ngSubmit)="entrar()">
        <h1>Entrar no painel</h1>
        @if (acesso.expirou() && !erro()) {
          <p class="aviso" role="status">Sua sessão terminou. Entre de novo para continuar.</p>
        }
        <label class="campo">
          <span>Usuário</span>
          <input name="usuario" [(ngModel)]="usuario" autocomplete="username" autocapitalize="none" spellcheck="false" />
        </label>
        <label class="campo">
          <span>Senha</span>
          <input #campoDaSenha name="senha" type="password" [(ngModel)]="senha" autocomplete="current-password" />
        </label>
        @if (erro(); as texto) {
          <p class="aviso critico" role="alert">{{ texto }}</p>
        }
        <button type="submit" class="botao botao-agua" [disabled]="entrando()">{{ entrando() ? 'Entrando…' : 'Entrar' }}</button>
      </form>
    </main>
  `,
  styles: `
    main {
      width: 100%;
      max-width: 23rem;
      margin: clamp(0.5rem, 5vh, 3.5rem) auto 0;
    }

    app-cubo-de-terra {
      display: block;
      width: 11rem;
      margin: 0 auto 1.25rem;
    }

    form {
      display: grid;
      gap: 1.125rem;
      padding: 1.75rem 1.5rem 1.5rem;
      border-radius: var(--raio-bloco);
      background: var(--painel);
      box-shadow: var(--sombra);
    }

    h1 {
      font-size: 1.5rem;
      font-weight: 800;
      letter-spacing: -0.02em;
    }

    input {
      width: 100%;
      min-height: 2.875rem;
    }

    .aviso {
      padding: 0.65rem 0.875rem;
      border-radius: var(--raio);
      background: var(--atencao-fundo);
      color: var(--atencao);
      font-size: 0.9375rem;
      font-weight: 600;
    }

    .aviso.critico {
      background: var(--critico-fundo);
      color: var(--critico);
    }

    .botao {
      min-height: 2.875rem;
      margin-top: 0.25rem;
    }
  `,
})
export class TelaDeEntrada {
  protected readonly acesso = inject(AcessoService);
  private readonly campoDaSenha = viewChild.required<ElementRef<HTMLInputElement>>('campoDaSenha');

  protected usuario = '';
  protected senha = '';
  protected readonly entrando = signal(false);
  protected readonly erro = signal<string | null>(null);

  protected async entrar() {
    if (this.entrando()) return;
    if (!this.usuario.trim() || !this.senha) {
      this.erro.set('Preencha o usuário e a senha.');
      return;
    }
    this.entrando.set(true);
    this.erro.set(null);
    try {
      await this.acesso.entrar(this.usuario.trim(), this.senha);
    } catch (erro) {
      this.erro.set(mensagemDeErro(erro));
      this.senha = '';
      this.campoDaSenha().nativeElement.focus();
    } finally {
      this.entrando.set(false);
    }
  }
}
