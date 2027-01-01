import { Location } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import { NavigationError, PreloadAllModules, Router, withNavigationErrorHandler, withPreloading } from '@angular/router';
import { FazendaStore } from './dados/fazenda.store';

/** Abre um endereço do painel como se ele fosse digitado no navegador. */
@Injectable({ providedIn: 'root' })
export class PaginaDaRede {
  private readonly location = inject(Location);

  /** Rejeita se o servidor não responde: aí a página aberta fica como está, em vez de dar lugar à tela de erro do navegador. */
  async abrir(url: string): Promise<void> {
    const endereco = this.location.prepareExternalUrl(url);
    // 'reload' troca também a cópia que o navegador guardou, que poderia ser a da versão antiga
    await fetch(endereco, { cache: 'reload' });
    window.location.assign(endereco);
  }
}

/**
 * Uma seção não abriu. Quase sempre é porque saiu uma versão nova com a página aberta, e o arquivo da antiga não está
 * mais no servidor: carregar o endereço de novo traz a nova. Se esta página acabou de abrir e já falhou, recarregar
 * daria no mesmo, sem fim.
 */
function aoFalhar(falha: NavigationError) {
  const recado = inject(FazendaStore).recado;
  const avisar = () => recado.set({ texto: 'Não deu para abrir a página. Confira a conexão e tente de novo.', erro: true });
  if (!inject(Router).navigated) return avisar();
  inject(PaginaDaRede).abrir(falha.url).catch(avisar);
}

/** As seções são baixadas logo depois da primeira tela, e não no toque: a troca não depende da rede nem da versão no ar. */
export const trocaDeSecao = [withPreloading(PreloadAllModules), withNavigationErrorHandler(aoFalhar)];
