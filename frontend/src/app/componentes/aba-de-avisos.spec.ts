import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { Pendencia } from '../dados/pendencias';
import { AbaDeAvisos, quantosCabem } from './aba-de-avisos';

const avisos = (...curtos: string[]) => curtos.map((curto, i) => ({ chave: `${i}`, tom: 'atencao', curto })) as unknown as Pendencia[];

describe('quantosCabem', () => {
  it('se todos cabem, não guarda lugar para a conta', () => {
    expect(quantosCabem([80, 100, 60], 240, 44)).toBe(3);
    expect(quantosCabem([80], 200, 44)).toBe(1);
  });

  it('se sobra algum, ficam só os inteiros que cabem ao lado da conta', () => {
    expect(quantosCabem([80, 100, 60], 230, 44)).toBe(2);
    // O segundo caberia sozinho, mas não junto com a conta
    expect(quantosCabem([80, 100, 60], 200, 44)).toBe(1);
  });

  it('o primeiro sempre fica, mesmo sem caber inteiro', () => {
    expect(quantosCabem([300, 100], 200, 44)).toBe(1);
    expect(quantosCabem([300], 200, 44)).toBe(1);
  });
});

describe('AbaDeAvisos', () => {
  async function montar(lista: Pendencia[]) {
    const f = TestBed.createComponent(AbaDeAvisos);
    f.componentRef.setInput('avisos', lista);
    await f.whenStable();
    const el = f.nativeElement as HTMLElement;
    return Object.assign(el, { trocar: async (nova: Pendencia[]) => { f.componentRef.setInput('avisos', nova); await f.whenStable(); } });
  }

  it('escreve os motivos em sequência, e o leitor de tela ouve todos', async () => {
    const el = await montar(avisos('Solo seco', 'Sem resposta', 'pH alto'));
    expect(el.querySelector('.motivos')!.textContent!.trim()).toBe('Solo seco, sem resposta, pH alto');
    expect(el.querySelector('.sr-only')!.textContent).toBe('Precisa de você: Solo seco, sem resposta, pH alto. ');
    expect(el.querySelector('.conta')).toBeNull();
  });

  it('ao fechar, guarda os últimos motivos; ao abrir de novo, mostra os novos', async () => {
    const el = await montar([]);
    expect(el.classList.contains('aberta')).toBe(false);
    await el.trocar(avisos('Solo seco'));
    expect(el.classList.contains('aberta')).toBe(true);
    await el.trocar([]);
    expect(el.classList.contains('aberta')).toBe(false);
    expect(el.querySelector('.motivos')!.textContent!.trim()).toBe('Solo seco');
    await el.trocar(avisos('Sem resposta'));
    expect(el.querySelector('.motivos')!.textContent!.trim()).toBe('Sem resposta');
  });

  it('quem fica continua o mesmo elemento, e a vírgula sai quando ele vira o primeiro', async () => {
    const el = await montar(avisos('Solo seco', 'Sem resposta'));
    const segundo = el.querySelectorAll('.motivo')[1];
    await el.trocar(avisos('Sem resposta'));
    expect(el.querySelector('.motivo')).toBe(segundo);
    expect(segundo.textContent).toBe('Sem resposta');
  });

  it('dois sensores parados são um motivo só', async () => {
    const el = await montar(avisos('Sensor parado', 'Sensor parado', 'Limite do dia'));
    expect(el.querySelector('.motivos')!.textContent!.trim()).toBe('Sensor parado, limite do dia');
  });
});
