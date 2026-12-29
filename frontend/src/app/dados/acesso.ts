import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { catchError, throwError } from 'rxjs';
import { ambiente } from '../ambiente';
import { ApiService, mensagemDeErro } from './api.service';

/** `verificando` só até a primeira resposta da API: evita piscar a tela de entrada para quem já entrou. */
export type EstadoDoAcesso = 'verificando' | 'fora' | 'dentro';

/** Quem está usando o painel. A sessão é um cookie que o JavaScript não lê: quem diz se ela vale é a API. */
@Injectable({ providedIn: 'root' })
export class AcessoService {
  private readonly api = inject(ApiService);

  // A demonstração não tem API nem entrada
  readonly estado = signal<EstadoDoAcesso>(ambiente.demo ? 'dentro' : 'verificando');
  /** A sessão terminou com o painel aberto. */
  readonly expirou = signal(false);
  readonly erroAoSair = signal<string | null>(null);

  async verificar() {
    if (this.estado() !== 'verificando') return;
    try {
      await this.api.acesso();
      this.estado.set('dentro');
    } catch (erro) {
      // Com a API fora do ar não dá para saber: abre o painel, que avisa e tenta de novo sozinho
      if (!semSessao(erro)) this.estado.set('dentro');
    }
  }

  async entrar(usuario: string, senha: string) {
    await this.api.entrar(usuario, senha);
    this.expirou.set(false);
    this.estado.set('dentro');
  }

  async sair() {
    this.erroAoSair.set(null);
    try {
      await this.api.sair();
      location.reload(); // recomeça do zero, sem nada da fazenda na memória
    } catch (erro) {
      this.erroAoSair.set(`Você continua no painel. ${mensagemDeErro(erro)}`);
    }
  }

  /** A API respondeu que não há sessão. */
  perder() {
    if (this.estado() === 'dentro') this.expirou.set(true);
    this.estado.set('fora');
  }
}

function semSessao(erro: unknown) {
  return erro instanceof HttpErrorResponse && erro.status === 401;
}

/** Qualquer pedido recusado por falta de sessão leva à tela de entrada. Na própria entrada, 401 é senha errada. */
export const interceptadorDoAcesso: HttpInterceptorFn = (pedido, proximo) => {
  const acesso = inject(AcessoService);
  return proximo(pedido).pipe(catchError((erro: unknown) => {
    if (semSessao(erro) && !pedido.url.endsWith('/api/entrar')) acesso.perder();
    return throwError(() => erro);
  }));
};
