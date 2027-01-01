import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, firstValueFrom } from 'rxjs';
import {
  Acao, Agendamento, Comando, ComandosDoSetor, Configuracao, Consumo, Decisao, Fazenda, Grandeza, Irrigador,
  PedidoDeAgendamento, PedidoDeSolo, PontoDaSerie, Previsao, Sensor, Setor, Solo,
} from './modelos';

const id = encodeURIComponent;

@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);

  private pegar<T>(pedido: Observable<T>) {
    return firstValueFrom(pedido);
  }

  // ---- Acesso

  /** Quem está na sessão. Sem sessão, a API responde 401. */
  acesso() {
    return this.pegar(this.http.get<{ usuario: string }>('/api/acesso'));
  }

  entrar(usuario: string, senha: string) {
    return this.pegar(this.http.post<{ usuario: string }>('/api/entrar', { usuario, senha }));
  }

  sair() {
    return this.pegar(this.http.post<void>('/api/sair', {}));
  }

  // ---- Fazenda

  configuracao() {
    return this.pegar(this.http.get<Configuracao>('/api/configuracao'));
  }

  fazenda() {
    return this.pegar(this.http.get<Fazenda>('/api/fazenda'));
  }

  agendamentos() {
    return this.pegar(this.http.get<Agendamento[]>('/api/agendamentos'));
  }

  /** Nulo quando a API ainda não tem uma previsão confiável (ela responde 503). */
  async previsao(): Promise<Previsao | null> {
    try {
      return await this.pegar(this.http.get<Previsao>('/api/previsao'));
    } catch (erro) {
      if (erro instanceof HttpErrorResponse && erro.status === 503) return null;
      throw erro;
    }
  }

  // ---- Operação

  /** O histórico da umidade ou do pH. Cada rota dá ao valor o nome da medida; aqui os dois viram `valor`. */
  async serie(solo: number, mede: Grandeza, minutos: number): Promise<PontoDaSerie[]> {
    const campo = mede === 'Ph' ? 'ph' : 'umidade';
    const pontos = await this.pegar(this.http.get<{ em: string; umidade: number; ph: number; sensores: number }[]>(
      `/api/solos/${solo}/${campo}`, { params: { minutos } }));
    return pontos.map((p) => ({ em: p.em, valor: p[campo], sensores: p.sensores }));
  }

  /** A água de cada solo, do dia mais antigo até hoje. */
  consumo(dias: number) {
    return this.pegar(this.http.get<Consumo>('/api/consumo', { params: { dias } }));
  }

  decisoes(irrigador: string, limite: number) {
    return this.pegar(this.http.get<Decisao[]>(`/api/irrigadores/${id(irrigador)}/decisoes`, { params: { limite } }));
  }

  comandos(irrigador: string | null, limite: number) {
    const url = irrigador ? `/api/irrigadores/${id(irrigador)}/comandos` : '/api/comandos';
    return this.pegar(this.http.get<Comando[]>(url, { params: { limite } }));
  }

  comandarIrrigador(irrigador: string, acao: Acao, duracaoSegundos?: number) {
    return this.pegar(this.http.post<Comando>(`/api/irrigadores/${id(irrigador)}/comandos`, { acao, duracaoSegundos }));
  }

  comandarSetor(setor: number, acao: Acao, duracaoSegundos?: number) {
    return this.pegar(this.http.post<ComandosDoSetor>(`/api/setores/${setor}/comandos`, { acao, duracaoSegundos }));
  }

  // ---- Cadastro

  criarSetor(nome: string) {
    return this.pegar(this.http.post<Setor>('/api/setores', { nome }));
  }

  renomearSetor(setor: number, nome: string) {
    return this.pegar(this.http.put<Setor>(`/api/setores/${setor}`, { nome }));
  }

  excluirSetor(setor: number) {
    return this.pegar(this.http.delete<void>(`/api/setores/${setor}`));
  }

  /** Cria um solo ou, com o id, salva o que já existe. As associações vão junto, todas de uma vez. */
  salvarSolo(pedido: PedidoDeSolo, solo?: number) {
    return this.pegar(
      solo ? this.http.put<Solo>(`/api/solos/${solo}`, pedido) : this.http.post<Solo>('/api/solos', pedido),
    );
  }

  excluirSolo(solo: number) {
    return this.pegar(this.http.delete<void>(`/api/solos/${solo}`));
  }

  cadastrarIrrigador(pedido: { id: string; nome: string; soloId: number | null; vazaoLitrosPorMinuto: number | null }) {
    return this.pegar(this.http.post<Irrigador>('/api/irrigadores', { ...pedido, regaAutomatica: true }));
  }

  atualizarIrrigador(irrigador: Irrigador, mudancas: Partial<Pick<Irrigador, 'nome' | 'soloId' | 'regaAutomatica' | 'vazaoLitrosPorMinuto' | 'corretorDePh'>>) {
    const { nome, soloId, regaAutomatica, vazaoLitrosPorMinuto, corretorDePh } = { ...irrigador, ...mudancas };
    return this.pegar(this.http.put<Irrigador>(
      `/api/irrigadores/${id(irrigador.id)}`, { nome, soloId, regaAutomatica, vazaoLitrosPorMinuto, corretorDePh }));
  }

  removerIrrigador(irrigador: string) {
    return this.pegar(this.http.delete<void>(`/api/irrigadores/${id(irrigador)}`));
  }

  cadastrarSensor(pedido: { id: string; nome: string; mede: Grandeza; soloId: number | null }) {
    return this.pegar(this.http.post<Sensor>('/api/sensores', pedido));
  }

  atualizarSensor(sensor: Sensor, mudancas: Partial<Pick<Sensor, 'nome' | 'soloId'>>) {
    const { nome, soloId } = { ...sensor, ...mudancas };
    return this.pegar(this.http.put<Sensor>(`/api/sensores/${id(sensor.id)}`, { nome, soloId }));
  }

  removerSensor(sensor: string) {
    return this.pegar(this.http.delete<void>(`/api/sensores/${id(sensor)}`));
  }

  // ---- Agendamentos

  salvarAgendamento(pedido: PedidoDeAgendamento, agendamento?: number) {
    return this.pegar(
      agendamento
        ? this.http.put<Agendamento>(`/api/agendamentos/${agendamento}`, pedido)
        : this.http.post<Agendamento>('/api/agendamentos', pedido),
    );
  }

  excluirAgendamento(agendamento: number) {
    return this.pegar(this.http.delete<void>(`/api/agendamentos/${agendamento}`));
  }

  executarAgendamento(agendamento: number) {
    return this.pegar(this.http.post<void>(`/api/agendamentos/${agendamento}/executar`, {}));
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

/** Os erros de validação por campo, para mostrar ao lado de cada campo do formulário. */
export function errosPorCampo(erro: unknown): Record<string, string> {
  if (!(erro instanceof HttpErrorResponse)) return {};
  const erros = (erro.error as { errors?: Record<string, string[]> } | null)?.errors ?? {};
  return Object.fromEntries(Object.entries(erros).map(([campo, textos]) => [campo, textos[0]]));
}
