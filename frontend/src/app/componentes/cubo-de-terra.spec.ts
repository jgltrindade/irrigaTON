import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { CuboDeTerra } from './cubo-de-terra';

describe('os sensores em cima do cubo', () => {
  it('a estaca de umidade tem uma gota, a de pH tem o nome, e só a sem sinal perde a cor', async () => {
    const f = TestBed.createComponent(CuboDeTerra);
    f.componentRef.setInput('detalhado', true);
    f.componentRef.setInput('sensores', ['Umidade', 'Ph']);
    f.componentRef.setInput('semSinal', [false, true]);
    await f.whenStable();

    const [umidade, ph] = (f.nativeElement as HTMLElement).querySelectorAll('.sensor');
    expect(umidade.querySelector('.gota-do-sensor')).not.toBeNull();
    expect(umidade.textContent).not.toContain('pH');
    expect(umidade.classList.contains('sem-sinal')).toBe(false);
    expect(ph.querySelector('.gota-do-sensor')).toBeNull();
    expect(ph.textContent).toContain('pH');
    expect(ph.classList.contains('sem-sinal')).toBe(true);
  });
});
