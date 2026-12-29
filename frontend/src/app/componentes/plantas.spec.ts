import appsettings from '../../../../backend/IrrigaTon.Api/appsettings.json';
import { desenhoDaPlanta, plantaDaCultura } from './plantas';

describe('plantaDaCultura', () => {
  it('toda cultura pronta da API tem o seu desenho', () => {
    const nomes = (appsettings as { Culturas: { Nome: string }[] }).Culturas.map((c) => c.Nome);
    const plantas = nomes.map(plantaDaCultura);
    expect(plantas).not.toContain('muda');
    expect(plantas).not.toContain(null);
    expect(new Set(plantas).size).toBe(nomes.length);
  });

  it('ignora acento, maiúscula e a variedade', () => {
    expect(plantaDaCultura('feijao carioca')).toBe('feijao');
    expect(plantaDaCultura('TOMATE cereja')).toBe('tomate');
    expect(plantaDaCultura('Café')).toBe('cafe');
  });

  it('uma cultura sem desenho vira uma muda, e um solo sem cultura fica sem planta', () => {
    expect(plantaDaCultura('Quiabo')).toBe('muda');
    expect(plantaDaCultura(null)).toBeNull();
    expect(plantaDaCultura('  ')).toBeNull();
  });

  it('os caminhos não têm número quebrado', () => {
    for (const nome of ['alface', 'batata', 'cafe', 'cenoura', 'feijao', 'milho', 'morango', 'pimentao', 'tomate', 'muda'] as const) {
      const { tracos, escala } = desenhoDaPlanta(nome);
      expect(escala).toBeGreaterThan(0);
      expect(tracos.map((t) => t.d).join('')).not.toMatch(/NaN|undefined|e-/);
    }
  });
});
