import { HttpErrorResponse } from '@angular/common/http';
import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiService } from '../dados/api.service';
import { FazendaStore } from '../dados/fazenda.store';
import { Agendamento, Irrigador, PedidoDeAgendamento, Setor, Solo } from '../dados/modelos';
import { Relogio } from '../dados/relogio';
import { PaginaAgendamentos } from './pagina-agendamentos';

const SEXTA_9H42 = Date.parse('2027-01-01T09:42:00-03:00');
const TODO_DIA = [0, 1, 2, 3, 4, 5, 6];
const agendamento = (id: number, nome: string, mais: Partial<Agendamento> = {}) => ({
  id, nome, ativo: true, tipo: 'Horarios', horarios: ['06:00', '17:30'], intervaloMinutos: null, janelaInicio: null, janelaFim: null,
  dias: TODO_DIA, duracaoSegundos: 20, pularSeNaoPrecisar: true, soloIds: [], setorIds: [1], criadoEm: '', ultimaExecucaoEm: null,
  proximaExecucaoEm: '2027-01-01T20:30:00Z', ...mais,
}) as Agendamento;
const solo = (id: number, nome: string, setorId: number | null, cultura: string | null = null) => ({ id, nome, setorId, cultura }) as Solo;

describe('PaginaAgendamentos', () => {
  const agendamentos = signal<Agendamento[]>([]);
  const setores = signal([{ id: 1, nome: 'Horta' }, { id: 2, nome: 'Encosta' }] as Setor[]);
  const solos = signal([solo(1, 'Alface', 1, 'Alface'), solo(2, 'Cenoura', 1, 'Cenoura'), solo(3, 'Ervas', 1), solo(4, 'Catuaí', 2, 'Café'), solo(5, 'Pomar', null)]);
  const recado = signal<{ texto: string; erro: boolean } | null>(null);
  const store = {
    agendamentos, setores, solos, recado, carregado: signal(true),
    nomeDoSolo: computed(() => new Map(solos().map((s) => [s.id, s.nome]))),
    nomeDoSetor: computed(() => new Map(setores().map((s) => [s.id, s.nome]))),
    irrigadorPorSolo: computed(() => new Map(([[1, 30], [2, 30], [4, 60], [5, null]] as const).map(([id, v]) => [id, { soloId: id, vazaoLitrosPorMinuto: v } as Irrigador]))),
    limitesPadrao: signal({ umidade: { minima: 30, critica: 15, maxima: null } }),
    configuracao: signal({ duracaoMaximaSegundos: 300, intervaloMinimoMinutos: 5, fusoHorario: 'America/Sao_Paulo' }),
    atualizarLocal: (a: Agendamento) => agendamentos.update((l) => [...l.filter((x) => x.id !== a.id), a]),
  };
  const api = {
    salvarAgendamento: vi.fn(async (p: PedidoDeAgendamento, id?: number) => ({ ...agendamento(id ?? 50, p.nome), ...p, proximaExecucaoEm: p.ativo ? '2027-01-06T09:00:00Z' : null }) as Agendamento),
    excluirAgendamento: vi.fn(async (_: number) => undefined), executarAgendamento: vi.fn(async (_: number) => undefined),
  };
  const recusa = (errors: Record<string, string[]>) => new HttpErrorResponse({ status: 400, error: { errors } });

  async function montar() {
    const f = TestBed.createComponent(PaginaAgendamentos);
    const el = f.nativeElement as HTMLElement;
    f.detectChanges();
    // O jsdom não abre um dialog como modal
    for (const d of el.querySelectorAll('dialog')) {
      d.showModal = () => d.setAttribute('open', '');
      d.close = () => { d.removeAttribute('open'); d.dispatchEvent(new Event('close')); };
    }
    await f.whenStable();
    const pronto = async () => { await new Promise((r) => setTimeout(r)); await f.whenStable(); };
    const aberto = () => el.querySelector<HTMLElement>('dialog[open]');
    const acha = (texto: string, raiz: ParentNode) => {
      const alvo = [...raiz.querySelectorAll<HTMLElement>('button, [role=button]')]
        .find((x) => x.getAttribute('aria-label') === texto || x.textContent!.replace(/\s+/g, ' ').trim().startsWith(texto));
      if (!alvo) throw new Error(`não achei ${texto}`);
      return alvo;
    };
    const toca = async (texto: string) => { acha(texto, aberto() ?? el).click(); await pronto(); };
    const escreve = async (rotulo: string, valor: string) => {
      const campo = aberto()!.querySelector<HTMLInputElement>(`input[aria-label="${rotulo}"]`)!;
      campo.value = valor;
      campo.dispatchEvent(new Event('input', { bubbles: true }));
      await pronto();
      return campo;
    };
    const texto = (sel: string, raiz: ParentNode = el) => raiz.querySelector(sel)?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
    return {
      el, pronto, aberto, acha, toca, escreve, texto,
      cartoes: () => [...el.querySelectorAll('app-cartao-de-agendamento h2')].map((h) => h.textContent!.trim()),
      outros: () => [...el.querySelectorAll('.outros strong')].map((h) => h.textContent!.trim()),
      resumo: () => texto('app-resumo-do-dia .titulo'),
      escolhido: () => texto('app-escolha-do-dia [aria-pressed=true]'),
      chave: async (rotulo: string) => { const c = el.querySelector<HTMLInputElement>(`input[aria-label="${rotulo}"]`)!; c.click(); await pronto(); return c; },
    };
  }

  beforeEach(() => {
    vi.clearAllMocks();
    recado.set(null);
    agendamentos.set([
      agendamento(1, 'Horta cedo e tarde'),
      agendamento(2, 'Pulsos no Catuaí', { tipo: 'Intervalo', horarios: [], intervaloMinutos: 20, dias: [1, 3, 5], setorIds: [], soloIds: [4], proximaExecucaoEm: '2027-01-01T13:00:00Z' }),
      agendamento(3, 'Pomar aos domingos', { horarios: ['07:00'], dias: [0], setorIds: [], soloIds: [5], ativo: false, proximaExecucaoEm: null }),
    ]);
    TestBed.configureTestingModule({ providers: [
      { provide: FazendaStore, useValue: store }, { provide: ApiService, useValue: api }, { provide: Relogio, useValue: { agora: signal(SEXTA_9H42) } },
    ] });
  });

  it('abre em hoje: a próxima rega, quem rega em ordem e, à parte, quem não rega', async () => {
    const p = await montar();
    expect(p.escolhido()).toBe('Hoje');
    expect(p.resumo()).toBe('Próxima rega em 18 min');
    expect(p.cartoes()).toEqual(['Pulsos no Catuaí', 'Horta cedo e tarde']);
    expect(p.outros()).toEqual(['Pomar aos domingos']);
    expect(p.texto('.outros h2')).toBe('Não regam hoje');
  });

  it('amanhã está a um toque, e outro dia sai do calendário', async () => {
    const p = await montar();
    await p.toca('Amanhã');
    expect(p.resumo()).toBe('Amanhã, 2 regas');
    expect(p.cartoes()).toEqual(['Horta cedo e tarde']);

    await p.toca('Outro dia');
    expect(p.aberto()!.querySelectorAll('.folhinha button:disabled')).toHaveLength(0);
    await p.toca('Próximo mês');
    await p.toca('quarta, 10 de fevereiro, 2 agendamentos');
    expect(p.aberto()).toBeNull();
    expect(p.escolhido()).toBe('qua, 10 fev');
    expect(p.resumo()).toBe('Quarta, 10 fev, 74 regas');
    expect(p.texto('.outros h2')).toBe('Não regam em 10 de fevereiro');

    await p.toca('Hoje');
    expect(p.resumo()).toBe('Próxima rega em 18 min');
  });

  it('pausa no cartão sem tirá-lo do lugar, e a chave volta se a API recusar', async () => {
    const p = await montar();
    await p.chave('Pulsos no Catuaí: ligado');
    expect(api.salvarAgendamento).toHaveBeenLastCalledWith(expect.objectContaining({ nome: 'Pulsos no Catuaí', ativo: false, intervaloMinutos: 20 }), 2);
    expect(p.cartoes()).toEqual(['Pulsos no Catuaí', 'Horta cedo e tarde']);
    expect(p.texto('app-cartao-de-agendamento.pausado')).toContain('Pausado');
    expect(p.resumo()).toBe('Próxima rega em 7 h 48');

    api.salvarAgendamento.mockRejectedValueOnce(new HttpErrorResponse({ status: 0 }));
    const chave = await p.chave('Horta cedo e tarde: ligado');
    expect(chave.checked).toBe(true);
    expect(recado()?.erro).toBe(true);
  });

  it('agenda completando a frase, e a página vai para o dia da primeira rega', async () => {
    const p = await montar();
    await p.toca('Agendar');
    expect(p.texto('.frase', p.aberto()!)).toBe('Regar o quê? quando? por quanto tempo?');
    await p.toca('Continuar');
    expect(p.texto('[role=alert]', p.aberto()!)).toBe('Escolha pelo menos um solo ou setor.');

    await p.toca('Encosta');
    await p.toca('Continuar');
    await p.escreve('Horário 1', '06:00');
    await p.toca('Seg a sex');
    await p.toca('segunda');
    await p.toca('terça');
    expect(p.texto('.frase', p.aberto()!)).toBe('Regar Encosta qua, qui e sex às 06:00 por quanto tempo?');
    expect(p.texto('.conta', p.aberto()!)).toBe('1 rega por dia. A primeira é quarta às 06:00.');

    await p.toca('Continuar');
    await p.toca('10 s');
    expect(p.texto('.conta', p.aberto()!)).toContain('Cerca de 10 L por rega');
    await p.toca('Agendar rega');
    expect(api.salvarAgendamento).toHaveBeenLastCalledWith({
      nome: 'Encosta, de manhã', ativo: true, tipo: 'Horarios', horarios: ['06:00'], intervaloMinutos: null, janelaInicio: null, janelaFim: null,
      dias: [3, 4, 5], duracaoSegundos: 10, pularSeNaoPrecisar: true, soloIds: [], setorIds: [2],
    }, undefined);
    expect(p.aberto()).toBeNull();
    expect(p.escolhido()).toBe('qua, 6');
    expect(p.cartoes()).toContain('Encosta, de manhã');
    expect(recado()?.texto).toBe('Rega agendada. A próxima é quarta às 06:00.');
  });

  it('de tempo em tempo, num período, sem regar sempre', async () => {
    const p = await montar();
    await p.toca('Agendar');
    await p.toca('Pomar');
    await p.toca('Continuar');
    await p.toca('De tempo em tempo');
    await p.escreve('Intervalo em minutos', '3');
    await p.toca('Continuar');
    expect(p.texto('[role=alert]', p.aberto()!)).toBe('O intervalo vai de 5 minutos a 24 horas.');
    await p.escreve('Intervalo em minutos', '90');
    await p.toca('Só num período');
    await p.escreve('Começo', '08:00');
    await p.escreve('Fim', '12:00');
    expect(p.texto('.conta', p.aberto()!)).toContain('3 regas por dia');
    await p.toca('Continuar');
    p.aberto()!.querySelectorAll<HTMLInputElement>('input[name=pular]')[1].click();
    await p.pronto();
    await p.toca('Agendar rega');
    expect(api.salvarAgendamento).toHaveBeenLastCalledWith(expect.objectContaining({
      nome: 'Pomar, a cada 90 min', tipo: 'Intervalo', horarios: [], intervaloMinutos: 90, janelaInicio: '08:00', janelaFim: '12:00', soloIds: [5], pularSeNaoPrecisar: false,
    }), undefined);
  });

  it('tirar um solo de um setor inteiro deixa os outros dele', async () => {
    const p = await montar();
    await p.toca('Agendar');
    await p.toca('Horta');
    expect(p.texto('.frase', p.aberto()!)).toContain('Regar Horta ');
    await p.toca('Cenoura');
    expect(p.texto('.frase', p.aberto()!)).toContain('Regar Alface ');
    expect(p.aberto()!.textContent).toContain('Ervas fica de fora: sem irrigador.');
  });

  it('mostra um agendamento, edita, e o erro da API abre a parte da frase que precisa mudar', async () => {
    const p = await montar();
    await p.toca('Pulsos no Catuaí');
    expect(p.texto('.frase', p.aberto()!)).toBe('Regar Catuaí seg, qua e sex, a cada 20 min por 20 s.');
    expect(p.texto('dl', p.aberto()!)).toContain('hoje às 10:00');
    expect(p.texto('dl', p.aberto()!)).toContain('Cerca de 20 L por rega');

    await p.toca('Editar');
    expect(p.texto('[aria-current=step]', p.aberto()!)).toBe('seg, qua e sex, a cada 20 min');
    api.salvarAgendamento.mockRejectedValueOnce(recusa({ alvos: ['Algum solo ou setor escolhido não existe mais.'] }));
    await p.toca('Salvar');
    expect(p.texto('[role=alert]', p.aberto()!)).toBe('Algum solo ou setor escolhido não existe mais.');
    expect(p.texto('[aria-current=step]', p.aberto()!)).toBe('Catuaí');
    await p.toca('Salvar');
    expect(p.aberto()).toBeNull();
    expect(api.salvarAgendamento).toHaveBeenLastCalledWith(expect.objectContaining({ nome: 'Pulsos no Catuaí', horarios: [] }), 2);
    expect(p.escolhido()).toBe('Hoje');
  });

  it('digitar a hora não redesenha o campo: o seletor do celular continua aberto', async () => {
    const p = await montar();
    await p.toca('Agendar');
    await p.toca('Pomar');
    await p.toca('Continuar');
    const campo = await p.escreve('Horário 1', '');
    campo.value = '05:15';
    campo.dispatchEvent(new Event('input', { bubbles: true }));
    await p.pronto();
    expect(campo.isConnected).toBe(true);
    expect(p.texto('.frase', p.aberto()!)).toContain('todo dia às 05:15');
  });

  it('faz agora só o que está ligado, e excluir pede confirmação', async () => {
    const p = await montar();
    await p.toca('Pomar aos domingos');
    expect((p.acha('Fazer agora', p.aberto()!) as HTMLButtonElement).disabled).toBe(true);
    await p.toca('Fechar');
    await p.toca('Horta cedo e tarde');
    await p.toca('Fazer agora');
    expect(api.executarAgendamento).toHaveBeenCalledWith(1);
    expect(p.aberto()).toBeNull();

    await p.toca('Horta cedo e tarde');
    await p.toca('Excluir agendamento');
    expect(api.excluirAgendamento).not.toHaveBeenCalled();
    await p.toca('Voltar');
    await p.toca('Excluir agendamento');
    await p.toca('Excluir');
    expect(api.excluirAgendamento).toHaveBeenCalledWith(1);
    expect(p.cartoes()).toEqual(['Pulsos no Catuaí']);
  });

  it('sem nenhum agendamento, diz como começar', async () => {
    agendamentos.set([]);
    const p = await montar();
    expect(p.resumo()).toBe('Nenhuma rega marcada');
    expect(p.texto('.sem-nada')).toContain('Nenhum agendamento ainda');
  });
});
