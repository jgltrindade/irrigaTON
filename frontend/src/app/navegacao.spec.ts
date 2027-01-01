import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, RouterPreloader, provideRouter } from '@angular/router';
import { FazendaStore } from './dados/fazenda.store';
import { PaginaDaRede, trocaDeSecao } from './navegacao';

@Component({ template: '' })
class Pagina {}

/** O que o navegador diz quando o arquivo da seção não está mais no servidor. */
const SUMIU = () => Promise.reject(new TypeError('Failed to fetch dynamically imported module'));

function montar({ cadastro = SUMIU as () => Promise<typeof Pagina>, naRede = true } = {}) {
  const recado = signal<{ texto: string; erro: boolean } | null>(null);
  const abertas: string[] = [];
  TestBed.configureTestingModule({
    providers: [
      provideRouter([{ path: '', component: Pagina }, { path: 'cadastro', loadComponent: cadastro }], ...trocaDeSecao),
      { provide: FazendaStore, useValue: { recado } },
      { provide: PaginaDaRede, useValue: { abrir: (url: string) => (abertas.push(url), naRede ? Promise.resolve() : Promise.reject(new TypeError('sem rede'))) } },
    ],
  });
  const ir = async (url: string) => {
    await TestBed.inject(Router).navigateByUrl(url).catch(() => {});
    await new Promise((r) => setTimeout(r));
  };
  return { ir, recado, abertas };
}

describe('troca de seção', () => {
  it('abre a seção pela rede quando saiu uma versão nova e o arquivo antigo sumiu', async () => {
    const { ir, recado, abertas } = montar();
    await ir('/');
    await ir('/cadastro?solo=2');
    expect(abertas).toEqual(['/cadastro?solo=2']);
    expect(recado()).toBeNull();
  });

  it('sem conexão, fica onde está e avisa', async () => {
    const { ir, recado } = montar({ naRede: false });
    await ir('/');
    await ir('/cadastro');
    expect(TestBed.inject(Router).url).toBe('/');
    expect(recado()).toEqual({ texto: 'Não deu para abrir a página. Confira a conexão e tente de novo.', erro: true });
  });

  it('não recarrega sem parar se a página acabou de abrir e falhou de novo', async () => {
    const { ir, recado, abertas } = montar();
    await ir('/cadastro');
    expect(abertas).toEqual([]);
    expect(recado()?.erro).toBe(true);
  });

  it('baixa as outras seções antes do toque', async () => {
    let baixou = 0;
    const { ir } = montar({ cadastro: () => (baixou++, Promise.resolve(Pagina)) });
    await ir('/');
    await new Promise<void>((pronto) => TestBed.inject(RouterPreloader).preload().subscribe({ complete: pronto }));
    expect(baixou).toBe(1);
  });
});
