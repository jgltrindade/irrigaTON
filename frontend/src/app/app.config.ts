import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter, withComponentInputBinding, withInMemoryScrolling } from '@angular/router';
import { rotas } from './app.routes';
import { ambiente } from './ambiente';
import { interceptadorDoAcesso } from './dados/acesso';
import { trocaDeSecao } from './navegacao';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideHttpClient(withFetch(), withInterceptors([interceptadorDoAcesso, ...ambiente.interceptores])),
    // Uma tela nova abre no topo; voltar devolve a rolagem de antes
    provideRouter(rotas, withComponentInputBinding(), withInMemoryScrolling({ scrollPositionRestoration: 'enabled' }), ...trocaDeSecao),
  ],
};
