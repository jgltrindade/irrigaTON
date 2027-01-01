import { TestBed } from '@angular/core/testing';
import { expect, it } from 'vitest';
import { Comando } from '../dados/modelos';
import { TabelaDeComandos } from './tabela-de-comandos';

const comando = (mais: Partial<Comando>): Comando => ({
  id: 'c1', irrigadorId: 'g1', acao: 'Ligar', duracaoSegundos: 30, origem: 'Regra', criadoEm: '2026-12-19T12:00:00Z', estado: 'Confirmado',
  tentativas: 1, ultimoEnvioEm: '2026-12-19T12:00:00Z', respondidoEm: '2026-12-19T12:00:00.400Z', erro: null, ...mais,
});

it('só diz que corrigiu o pH quando o aparelho confirma a correção', async () => {
  const f = TestBed.createComponent(TabelaDeComandos);
  const linha = async (mais: Partial<Comando>) => {
    f.componentRef.setInput('comandos', [comando(mais)]);
    await f.whenStable();
    return (f.nativeElement as HTMLElement).querySelector('tbody tr')!.textContent!.replace(/\s+/g, ' ');
  };

  expect(await linha({})).not.toContain('pH');
  const feita = await linha({ correcaoDePh: 'Baixar', correcaoConfirmada: true });
  expect(feita).toContain('Ligar por 30 s, baixando o pH');
  expect(feita).toContain('e confirmou a correção.');
  // Um aparelho sem corretor rega só com água e não fala da correção
  const sem = await linha({ correcaoDePh: 'Subir', correcaoConfirmada: false });
  expect(sem).toContain('mas não confirmou a correção.');
  expect(sem).not.toContain('e confirmou');
});
