import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AcessoService, interceptadorDoAcesso } from './acesso';
import { ApiService } from './api.service';

describe('AcessoService', () => {
  let acesso: AcessoService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withInterceptors([interceptadorDoAcesso])), provideHttpClientTesting()],
    });
    acesso = TestBed.inject(AcessoService);
    http = TestBed.inject(HttpTestingController);
  });

  const recusar = (url: string, status: number) => http.expectOne(url).flush(null, { status, statusText: 'erro' });

  it('ao abrir, quem tem sessão vai direto para o painel', async () => {
    const pronto = acesso.verificar();
    expect(acesso.estado()).toBe('verificando');
    http.expectOne('/api/acesso').flush({ usuario: 'fazenda' });
    await pronto;
    expect(acesso.estado()).toBe('dentro');
  });

  it('ao abrir sem sessão, mostra a entrada sem dizer que a sessão terminou', async () => {
    const pronto = acesso.verificar();
    recusar('/api/acesso', 401);
    await pronto;
    expect(acesso.estado()).toBe('fora');
    expect(acesso.expirou()).toBe(false);
  });

  it('com a API fora do ar, abre o painel, que avisa e tenta de novo', async () => {
    const pronto = acesso.verificar();
    recusar('/api/acesso', 502);
    await pronto;
    expect(acesso.estado()).toBe('dentro');
  });

  it('senha errada não entra; a certa entra', async () => {
    acesso.estado.set('fora');
    const errada = acesso.entrar('fazenda', 'chute');
    recusar('/api/entrar', 401);
    await expect(errada).rejects.toBeTruthy();
    expect(acesso.estado()).toBe('fora');
    expect(acesso.expirou()).toBe(false);

    const certa = acesso.entrar('fazenda', 'boa');
    http.expectOne('/api/entrar').flush({ usuario: 'fazenda' });
    await certa;
    expect(acesso.estado()).toBe('dentro');
  });

  it('um pedido recusado no meio do uso volta para a entrada e explica por quê', async () => {
    acesso.estado.set('dentro');
    const pedido = TestBed.inject(ApiService).agendamentos();
    recusar('/api/agendamentos', 401);
    await expect(pedido).rejects.toBeTruthy();
    expect(acesso.estado()).toBe('fora');
    expect(acesso.expirou()).toBe(true);
  });
});
