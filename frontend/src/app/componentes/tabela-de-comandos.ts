import { Component, input } from '@angular/core';
import { formatarHora, tempoDeResposta } from '../dados/formatos';
import { Comando, EstadoDoComando } from '../dados/modelos';
import { IconeDeEstado, Tom } from './icone-de-estado';

const ESTADOS: Record<EstadoDoComando, { texto: string; tom: Tom }> = {
  Pendente: { texto: 'Na fila', tom: 'andamento' },
  Enviado: { texto: 'Esperando o aparelho', tom: 'andamento' },
  Confirmado: { texto: 'Confirmado', tom: 'bom' },
  Recusado: { texto: 'Recusado', tom: 'critico' },
  SemResposta: { texto: 'Sem resposta', tom: 'atencao' },
};

/** Cada comando enviado ao irrigador, com o caminho até a confirmação do aparelho. */
@Component({
  selector: 'app-tabela-de-comandos',
  imports: [IconeDeEstado],
  template: `
    <div class="rolagem">
      <table>
        <thead>
          <tr>
            <th scope="col">Hora</th>
            <th scope="col">Pedido</th>
            <th scope="col">Quem pediu</th>
            <th scope="col">Situação</th>
          </tr>
        </thead>
        <tbody>
          @for (c of comandos(); track c.id) {
            <tr>
              <td>{{ hora(c.criadoEm) }}</td>
              <td>{{ c.acao === 'Ligar' ? 'Ligar por ' + c.duracaoSegundos + ' s' + (c.correcaoDePh ? c.correcaoDePh === 'Subir' ? ', subindo o\u00a0pH' : ', baixando o\u00a0pH' : '') : 'Desligar' }}</td>
              <td>{{ ORIGENS[c.origem] }}</td>
              <td>
                <span [class]="'estado estado-' + estado(c).tom">
                  <app-icone-de-estado [tom]="estado(c).tom" />
                  {{ estado(c).texto }}
                </span>
                <span class="detalhe">{{ detalhe(c) }}</span>
              </td>
            </tr>
          } @empty {
            <tr><td colspan="4" class="vazio">Nenhum comando ainda. Quando a regra ou um agendamento decidir regar, ou você ligar o irrigador, ele aparece aqui.</td></tr>
          }
        </tbody>
      </table>
    </div>
  `,
  styles: `
    :host { display: block; container-type: inline-size; }
    .rolagem { overflow-x: auto; }
    table { border-collapse: collapse; width: 100%; font-size: 0.9375rem; }
    th { white-space: nowrap; text-align: left; font-weight: 600; color: var(--tinta-suave); font-size: 0.8125rem; padding: 0 1rem 0.5rem 0; }
    td { padding: 0.6rem 1rem 0.6rem 0; border-top: 1px solid var(--linha); white-space: nowrap; vertical-align: top; }
    th:last-child, td:last-child { padding-right: 0; }
    td:last-child { white-space: normal; width: 100%; }
    .detalhe { display: block; margin-top: 0.3rem; color: var(--tinta-suave); font-size: 0.875rem; }
    .vazio { color: var(--tinta-suave); white-space: normal; }
    /* Em tela estreita, cada comando vira um bloco: hora, pedido e quem numa linha, situação embaixo */
    @container (max-width: 480px) {
      table, tbody { display: block; }
      thead { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
      tr { display: grid; grid-template-columns: auto auto 1fr; gap: 0 0.75rem; padding: 0.7rem 0; border-top: 1px solid var(--linha); }
      td { padding: 0; border-top: 0; }
      td:nth-child(2) { white-space: normal; }
      td:last-child { grid-column: 1 / -1; margin-top: 0.45rem; }
    }
  `,
})
export class TabelaDeComandos {
  readonly comandos = input.required<readonly Comando[]>();

  protected readonly ORIGENS = { Regra: 'A regra', Manual: 'Você', Agendamento: 'Agendamento' } as const;
  protected readonly hora = formatarHora;
  protected estado = (c: Comando) => ESTADOS[c.estado];

  protected detalhe(c: Comando): string {
    const envios = c.tentativas > 1 ? ` depois de ${c.tentativas} envios` : '';
    switch (c.estado) {
      case 'Confirmado': {
        const tempo = tempoDeResposta(c.ultimoEnvioEm, c.respondidoEm);
        const correcao = !c.correcaoDePh ? '' : c.correcaoConfirmada ? ' e confirmou a correção' : ', mas não confirmou a correção';
        return tempo ? `O aparelho respondeu em ${tempo}${envios}${correcao}.` : `O aparelho confirmou${correcao}.`;
      }
      case 'Recusado':
        return `O aparelho recusou: ${c.erro ?? 'sem motivo'}.`;
      case 'SemResposta':
        return `${c.erro ? c.erro.charAt(0).toUpperCase() + c.erro.slice(1) : 'Sem resposta'}.`;
      case 'Enviado':
        return c.tentativas > 1 ? `Reenviado, tentativa ${c.tentativas}.` : 'Publicado no broker.';
      default:
        return 'Aguardando o envio.';
    }
  }
}
