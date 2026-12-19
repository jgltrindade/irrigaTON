import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { Comando, Configuracao, Decisao, Dispositivo, Leitura, Previsao } from './modelos';

@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);

  configuracao() {
    return firstValueFrom(this.http.get<Configuracao>('/api/configuracao'));
  }

  dispositivos() {
    return firstValueFrom(this.http.get<Dispositivo[]>('/api/dispositivos'));
  }

  /** As leituras vêm da mais nova para a mais antiga. */
  leituras(id: string, limite: number) {
    return firstValueFrom(
      this.http.get<Leitura[]>(`/api/dispositivos/${encodeURIComponent(id)}/leituras`, { params: { limite } }),
    );
  }

  decisoes(id: string, limite: number) {
    return firstValueFrom(
      this.http.get<Decisao[]>(`/api/dispositivos/${encodeURIComponent(id)}/decisoes`, { params: { limite } }),
    );
  }

  comandos(id: string, limite: number) {
    return firstValueFrom(
      this.http.get<Comando[]>(`/api/dispositivos/${encodeURIComponent(id)}/comandos`, { params: { limite } }),
    );
  }

  /** Nulo quando a API ainda não tem uma previsão confiável (ela responde 503). */
  async previsao(): Promise<Previsao | null> {
    try {
      return await firstValueFrom(this.http.get<Previsao>('/api/previsao'));
    } catch (erro) {
      if (erro instanceof HttpErrorResponse && erro.status === 503) return null;
      throw erro;
    }
  }

  enviarComando(id: string, acao: 'Ligar' | 'Desligar', duracaoSegundos?: number) {
    return firstValueFrom(
      this.http.post<Comando>(`/api/dispositivos/${encodeURIComponent(id)}/comandos`, { acao, duracaoSegundos }),
    );
  }
}

/** Tira a explicação de um erro da API (ProblemDetails) para mostrar na tela. */
export function mensagemDeErro(erro: unknown): string {
  if (erro instanceof HttpErrorResponse) {
    const corpo = erro.error as { detail?: string; errors?: Record<string, string[]> } | null;
    const validacao = corpo?.errors && Object.values(corpo.errors).flat()[0];
    if (validacao) return validacao;
    if (corpo?.detail) return corpo.detail;
    if (erro.status === 0) return 'A API não respondeu. Confira se ela está rodando.';
    return `A API respondeu ${erro.status}.`;
  }
  return 'Algo deu errado ao falar com a API.';
}
