import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiService } from '../dados/api.service';
import { FazendaStore } from '../dados/fazenda.store';
import { Irrigador, PedidoDeSolo, Sensor, Setor, Solo } from '../dados/modelos';
import { PaginaCadastro } from './pagina-cadastro';

const solo = (id: number, nome: string, setorId: number | null, mais: Partial<Solo> = {}) =>
  ({ id, nome, setorId, cultura: null, limitesDeUmidade: null, faixaDePh: null, limiteDiarioMinutos: null, consideraChuva: true, ...mais }) as Solo;
const sensor = (id: string, nome: string, soloId: number | null, mais: Partial<Sensor> = {}) =>
  ({ tipo: 'Sensor', mede: 'Umidade', id, nome, soloId, online: true, ultimaLeituraEm: new Date().toISOString(), ultimaUmidade: 31, ultimoPh: null, ...mais }) as Sensor;
const irrigador = (id: string, nome: string, soloId: number | null, mais: Partial<Irrigador> = {}) =>
  ({ tipo: 'Irrigador', id, nome, soloId, online: true, ligado: false, regaAutomatica: true, vazaoLitrosPorMinuto: 20, ...mais }) as Irrigador;

const TOMATE = { nome: 'Tomate', umidade: { minima: 35, critica: 20, maxima: 70 }, ph: { minimo: 5.5, maximo: 6.8 } };

describe('PaginaCadastro', () => {
  const setores = signal<Setor[]>([]);
  const solos = signal<Solo[]>([]);
  const irrigadores = signal<Irrigador[]>([]);
  const sensores = signal<Sensor[]>([]);
  const trocar = <T extends { id: string }>(l: T[], x: T) => [...l.filter((y) => y.id !== x.id), x];
  const store = {
    setores, solos, irrigadores, sensores, carregado: signal(true), validadeMs: signal(120_000),
    nomeDoSolo: computed(() => new Map(solos().map((s) => [s.id, s.nome]))),
    nomeDoSetor: computed(() => new Map(setores().map((s) => [s.id, s.nome]))),
    irrigadorPorSolo: computed(() => new Map(irrigadores().filter((i) => i.soloId !== null).map((i) => [i.soloId!, i]))),
    sensoresPorSolo: computed(() => new Map(solos().map((s) => [s.id, sensores().filter((x) => x.soloId === s.id)]))),
    limitesPadrao: signal({ umidade: { minima: 30, critica: 15, maxima: null }, ph: { minimo: 5.5, maximo: 7 } }),
    regras: signal({ limiteDiarioMinutos: 120 }), configuracao: signal({ culturas: [TOMATE] }),
    recarregarCadastro: vi.fn(),
    atualizarLocal: (a: Irrigador | Sensor) => (a.tipo === 'Sensor' ? sensores.update((l) => trocar(l, a)) : irrigadores.update((l) => trocar(l, a))),
  };
  const api = {
    criarSetor: vi.fn(async (nome: string) => { setores.update((l) => [...l, { id: 9, nome } as Setor]); return { id: 9, nome }; }),
    renomearSetor: vi.fn(), excluirSetor: vi.fn(async (_: number) => undefined),
    salvarSolo: vi.fn(async (p: PedidoDeSolo, id?: number) => {
      const s = solo(id ?? 50, p.nome, p.setorId);
      solos.update((l) => [...l.filter((x) => x.id !== s.id), s]);
      return s;
    }),
    excluirSolo: vi.fn(async (id: number) => solos.update((l) => l.filter((s) => s.id !== id))),
    cadastrarIrrigador: vi.fn(), cadastrarSensor: vi.fn(async (p: { id: string; nome: string; soloId: number | null }) => sensor(p.id, p.nome, p.soloId, { online: false, ultimaLeituraEm: null, ultimaUmidade: null })),
    atualizarIrrigador: vi.fn(async (i: Irrigador, m: Partial<Irrigador>) => ({ ...i, ...m })),
    atualizarSensor: vi.fn(async (s: Sensor, m: Partial<Sensor>) => ({ ...s, ...m })),
    removerIrrigador: vi.fn(async (id: string) => irrigadores.update((l) => l.filter((i) => i.id !== id))), removerSensor: vi.fn(),
  };

  async function montar(soloDoEndereco?: number) {
    const f = TestBed.createComponent(PaginaCadastro);
    const el = f.nativeElement as HTMLElement;
    const dialogo = el.querySelector('dialog') ?? (f.detectChanges(), el.querySelector('dialog')!);
    // O jsdom não abre um dialog como modal
    dialogo.showModal = () => dialogo.setAttribute('open', '');
    dialogo.close = () => { dialogo.removeAttribute('open'); dialogo.dispatchEvent(new Event('close')); };
    if (soloDoEndereco) f.componentRef.setInput('solo', soloDoEndereco);
    await f.whenStable();
    const pronto = async () => { await new Promise((r) => setTimeout(r)); await f.whenStable(); };
    const toca = async (sel: string, texto = '', raiz: ParentNode = el) => {
      const alvo = [...raiz.querySelectorAll<HTMLElement>(sel)].find((x) => x.textContent!.includes(texto));
      if (!alvo) throw new Error(`não achei ${sel} ${texto}`);
      alvo.click();
      await pronto();
    };
    const escreve = async (sel: string, valor: string) => {
      const campo = el.querySelector<HTMLInputElement>(sel)!;
      campo.value = valor;
      campo.dispatchEvent(new Event(campo.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
      await pronto();
    };
    const escolhe = async (sel: string, opcao: string) => {
      const campo = el.querySelector<HTMLSelectElement>(sel)!;
      campo.selectedIndex = [...campo.options].findIndex((o) => o.textContent!.includes(opcao));
      campo.dispatchEvent(new Event('change', { bubbles: true }));
      await pronto();
    };
    const lista = () => [...el.querySelectorAll('.lista li strong')].map((x) => x.textContent);
    const titulo = () => (dialogo.open ? dialogo.querySelector('h2')!.textContent!.trim() : null);
    const recado = () => [...el.querySelectorAll('app-recado')].map((r) => r.textContent).join('').trim();
    return { el, dialogo, toca, escreve, escolhe, pronto, lista, titulo, recado };
  }

  beforeEach(() => {
    vi.clearAllMocks();
    Element.prototype.scrollIntoView = vi.fn();
    setores.set([{ id: 1, nome: 'Horta' }, { id: 2, nome: 'Estufa' }] as Setor[]);
    solos.set([solo(1, 'Alface', 1), solo(2, 'Feijão', 1), solo(3, 'Tomate', 2), solo(4, 'Limão', null)]);
    irrigadores.set([irrigador('g1', 'Gotejo da alface', 1), irrigador('g2', 'Gotejo do feijão', 2, { online: false }), irrigador('g9', 'Gotejo novo', null)]);
    sensores.set([sensor('u1', 'Sensor da alface', 1), sensor('p3', 'pH do tomate', 3, { mede: 'Ph', ultimaUmidade: null, ultimoPh: 6.1 })]);
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: FazendaStore, useValue: store }, { provide: ApiService, useValue: api }],
    });
  });

  it('começa com os setores fechados e abre um por vez', async () => {
    const { el, toca, lista } = await montar();
    expect([...el.querySelectorAll('.setor .cabeca strong')].map((x) => x.textContent)).toEqual(['Horta', 'Estufa', 'Sem setor']);
    expect(el.querySelector('.setor')!.textContent).toContain('1 offline');
    expect(lista()).toEqual([]);
    await toca('.cabeca', 'Horta');
    expect(lista()).toEqual(['Alface', 'Feijão']);
    await toca('.cabeca', 'Estufa');
    expect(lista()).toEqual(['Tomate']);
    await toca('.cabeca', 'Estufa');
    expect(lista()).toEqual([]);
  });

  it('mostra um setor só pela cápsula, e volta a todos se ele for excluído', async () => {
    const { el, toca, lista } = await montar();
    await toca('.capsulas button', 'Horta');
    expect(lista()).toEqual(['Alface', 'Feijão']);
    expect(el.querySelector('.setor')).toBeNull();
    setores.update((l) => l.filter((s) => s.id !== 1));
    solos.update((l) => l.map((s) => (s.setorId === 1 ? { ...s, setorId: null } : s)));
    await toca('.abas button', 'Solos'); // dá tempo de a lista mudar
    await toca('.cabeca', 'Sem setor');
    expect(lista()).toEqual(['Alface', 'Feijão', 'Limão']);
  });

  it('a correção do pH, em beta, só liga com corretor no cano e sensor de pH no solo', async () => {
    const { dialogo, toca, escreve, escolhe, pronto } = await montar(3);
    await toca('button', 'Editar solo', dialogo);
    const chave = () => dialogo.querySelector<HTMLInputElement>('[name=corrige-ph]')!;
    const grupo = () => chave().closest('fieldset')!;
    // Um solo que só mede não corrige nada
    expect(chave()).toBeNull();

    // O tomate já tem sensor de pH; falta um irrigador com corretor
    await escolhe('[name=solo-irrigador]', 'Gotejo novo');
    expect(grupo().querySelector('.selo-beta')!.textContent).toBe('Beta');
    expect([chave().disabled, chave().checked]).toEqual([true, false]);
    expect(grupo().textContent).toContain('não tem corretor de pH no cano');
    irrigadores.update((l) => l.map((i) => (i.id === 'g9' ? { ...i, corretorDePh: 'Ambos' as const } : i)));
    await pronto();
    expect(chave().disabled).toBe(false);

    chave().click();
    await pronto();
    expect(grupo().textContent).toContain('Corrige abaixo de 5,2 ou acima de 7,3');
    await escreve('[name=correcao-maximo]', '0');
    expect(grupo().textContent).toContain('As correções vão de 1 a 24 por dia.');
    await escreve('[name=correcao-maximo]', '2');
    await toca('button[type=submit]', '', dialogo);
    expect(api.salvarSolo).toHaveBeenCalledWith(expect.objectContaining({ irrigadorId: 'g9', correcaoDePh: { tolerancia: 0.3, maximoPorDia: 2 } }), 3);
  });

  it('o solo que perde o corretor grava a correção desligada, como a tela mostra', async () => {
    solos.update((l) => l.map((s) => (s.id === 3 ? { ...s, correcaoDePh: { tolerancia: 0.5, maximoPorDia: 4 } } : s)));
    irrigadores.update((l) => [...l, irrigador('g3', 'Gotejo do tomate', 3, { corretorDePh: 'Ambos' })]);
    const { dialogo, toca, escreve, escolhe } = await montar(3);
    await toca('button', 'Editar solo', dialogo);
    const chave = () => dialogo.querySelector<HTMLInputElement>('[name=corrige-ph]')!;
    expect(chave().checked).toBe(true);

    // Nem um número errado, que some da tela junto com a correção, impede de salvar
    await escreve('[name=correcao-maximo]', '0');
    await escolhe('[name=solo-irrigador]', 'Gotejo novo');
    expect([chave().disabled, chave().checked]).toEqual([true, false]);
    await toca('button[type=submit]', '', dialogo);
    expect(api.salvarSolo).toHaveBeenCalledWith(expect.objectContaining({ irrigadorId: 'g9', correcaoDePh: null }), 3);
  });

  it('o cadastro do irrigador diz se há corretor de pH no cano', async () => {
    const { dialogo, toca, escolhe } = await montar();
    await toca('.abas button', 'Aparelhos');
    await toca('.lista li button', 'Gotejo novo');
    const corretor = dialogo.querySelector<HTMLSelectElement>('[name=corretor]')!;
    expect(corretor.closest('label')!.querySelector('.selo-beta')!.textContent).toBe('Beta');
    expect([...corretor.options].map((o) => o.textContent)).toEqual(['Não tem', 'Só baixa o pH (ácido)', 'Só sobe o pH (alcalino)', 'Baixa e sobe']);
    await escolhe('[name=corretor]', 'Só baixa');
    await toca('button[type=submit]', '', dialogo);
    expect(api.atualizarIrrigador).toHaveBeenCalledWith(expect.objectContaining({ id: 'g9' }), expect.objectContaining({ corretorDePh: 'Baixar' }));
  });

  it('com um setor só, mostra os solos direto, sem cápsulas', async () => {
    solos.set([solo(1, 'Alface', 1)]);
    setores.set([{ id: 1, nome: 'Horta' }] as Setor[]);
    const { el, lista } = await montar();
    expect(lista()).toEqual(['Alface']);
    expect(el.querySelector('.capsulas')).toBeNull();
  });

  it('busca solos e leva aos aparelhos achados, sem o filtro antigo', async () => {
    const { toca, escreve, lista, el } = await montar();
    await toca('.abas button', 'Aparelhos');
    await toca('.capsulas button', 'Offline');
    expect(lista()).toEqual(['Gotejo do feijão']);
    await toca('.abas button', 'Solos');
    await escreve('.busca input', 'alface');
    expect(lista()).toEqual(['Alface']);
    await toca('.lista .botao-texto', 'Ver também 2 aparelhos');
    expect(lista()).toEqual(['Gotejo da alface', 'Sensor da alface']);
    await escreve('.busca input', 'zzz');
    expect(el.querySelector('.lista')!.textContent).toContain('Nada com “zzz”');
  });

  it('nos aparelhos, põe na frente quem está offline ou sem solo', async () => {
    const { el, toca } = await montar();
    await toca('.abas button', 'Aparelhos');
    const secoes = [...el.querySelectorAll('.lista section')].map((s) => [s.querySelector('h2')!.textContent, [...s.querySelectorAll('li strong')].map((x) => x.textContent)]);
    expect(secoes).toEqual([
      ['Precisam de você', ['Gotejo do feijão', 'Gotejo novo']],
      ['Funcionando', ['Gotejo da alface', 'pH do tomate', 'Sensor da alface']],
    ]);
  });

  it('?solo=3 abre o painel do solo, com o setor dele aberto', async () => {
    const { titulo, lista } = await montar(3);
    expect(titulo()).toBe('Tomate');
    expect(lista()).toEqual(['Tomate']);
  });

  it('um toque dentro do painel chega aos campos, e um toque fora fecha', async () => {
    const { dialogo, toca, titulo, recado } = await montar(1);
    const chave = dialogo.querySelector<HTMLInputElement>('.chave input')!;
    chave.click();
    await toca('h3');
    expect(api.atualizarIrrigador).toHaveBeenCalledWith(expect.objectContaining({ id: 'g1' }), { regaAutomatica: false });
    expect(chave.checked).toBe(false);
    expect(recado()).toBe('Regra automática desligada para Alface.');
    dialogo.click();
    expect(titulo()).toBeNull();
  });

  it('se a API recusa a regra, a chave volta e o erro aparece', async () => {
    api.atualizarIrrigador.mockRejectedValueOnce(new Error('fora do ar'));
    const { dialogo, toca, recado } = await montar(1);
    const chave = dialogo.querySelector<HTMLInputElement>('.chave input')!;
    chave.click();
    await toca('h3');
    expect(chave.checked).toBe(true);
    expect(recado()).toBe('Algo deu errado ao falar com a API.');
    dialogo.click();
    await toca('.abas button', 'Solos');
    expect(recado()).toBe('');
  });

  it('associa um aparelho livre e volta para o solo', async () => {
    const { dialogo, toca, titulo } = await montar(3);
    await toca('button', 'Associar aparelho', dialogo);
    expect(titulo()).toBe('Associar aparelho');
    await toca('button', 'Gotejo novo', dialogo);
    expect(api.atualizarIrrigador).toHaveBeenCalledWith(expect.objectContaining({ id: 'g9' }), { soloId: 3 });
    expect(titulo()).toBe('Tomate');
    expect(dialogo.textContent).toContain('Gotejo novo');
  });

  it('um solo que já tem irrigador não oferece outro', async () => {
    const { dialogo, toca } = await montar(1);
    await toca('button', 'Associar aparelho', dialogo);
    expect(dialogo.textContent).toContain('Ele já tem irrigador');
    expect(dialogo.textContent).not.toContain('Gotejo novo');
    expect(dialogo.textContent).toContain('pH do tomate');
  });

  it('edita um solo: a cultura preenche os limites, e um limite errado impede salvar', async () => {
    const { dialogo, toca, escreve, titulo } = await montar(1);
    await toca('button', 'Editar solo', dialogo);
    const cultura = dialogo.querySelector<HTMLSelectElement>('[name=solo-cultura]')!;
    await escreve('[name=solo-cultura]', [...cultura.options].find((o) => o.text === 'Tomate')!.value);
    const minima = () => dialogo.querySelector<HTMLInputElement>('[name=umidade-minima]')!.value;
    expect(minima()).toBe('35');
    const salvar = dialogo.querySelector<HTMLButtonElement>('[type=submit]')!;
    await escreve('[name=umidade-critica]', '80');
    expect(salvar.disabled).toBe(true);
    await escreve('[name=umidade-critica]', '20');
    await toca('[type=submit]', '', dialogo);
    expect(api.salvarSolo).toHaveBeenCalledWith(
      { nome: 'Alface', setorId: 1, irrigadorId: 'g1', sensorIds: ['u1'], cultura: 'Tomate', limitesDeUmidade: TOMATE.umidade, faixaDePh: TOMATE.ph, limiteDiarioMinutos: null, consideraChuva: true, correcaoDePh: null }, 1);
    expect(titulo()).toBe('Alface');
  });

  it('deixa um solo com irrigador não esperar a chuva', async () => {
    const { dialogo, toca, escreve } = await montar(1);
    await toca('button', 'Editar solo', dialogo);
    const chave = () => dialogo.querySelector<HTMLInputElement>('[name=considera-chuva]');
    expect(chave()!.checked).toBe(true);
    await toca('[name=considera-chuva]', '', dialogo);
    expect(dialogo.textContent).toContain('A rega não espera a chuva');
    // Sem irrigador não há rega para adiar
    await escreve('[name=solo-irrigador]', dialogo.querySelector<HTMLOptionElement>('[name=solo-irrigador] option')!.value);
    expect(chave()).toBeNull();
    await toca('[type=submit]', '', dialogo);
    expect(api.salvarSolo.mock.calls[0][0]).toMatchObject({ nome: 'Alface', consideraChuva: false });
  });

  it('cria um solo no setor e já mostra ele, na página e no painel', async () => {
    const { dialogo, toca, escreve, titulo, lista } = await montar();
    await toca('.cabeca', 'Estufa');
    await toca('.pe button', 'Novo solo aqui');
    await escreve('[name=solo-nome]', 'Pepino');
    await toca('[type=submit]', '', dialogo);
    expect(api.salvarSolo.mock.calls[0][0]).toMatchObject({ nome: 'Pepino', setorId: 2, irrigadorId: null, consideraChuva: true });
    expect(titulo()).toBe('Pepino');
    expect(lista()).toEqual(['Pepino', 'Tomate']);
  });

  it('um setor novo aparece mesmo com outro escolhido nas cápsulas', async () => {
    const { el, dialogo, toca, escreve, titulo, recado } = await montar();
    await toca('.capsulas button', 'Horta');
    await toca('.novo');
    await toca('button', 'Um grupo de solos', dialogo);
    await escreve('[name=nome-setor]', 'Pomar');
    await toca('[type=submit]', '', dialogo);
    expect(titulo()).toBeNull();
    expect(recado()).toBe('Setor Pomar criado.');
    expect(el.querySelector('.setor.aberto strong')!.textContent).toBe('Pomar');
  });

  it('cadastra um sensor a partir do solo e volta para ele', async () => {
    const { dialogo, toca, escreve, titulo } = await montar(4);
    await toca('button', 'Associar aparelho', dialogo);
    await toca('button', 'Cadastrar aparelho novo', dialogo);
    await toca('button', 'Sensor de umidade', dialogo);
    await escreve('[name=aparelho-id]', 'umidade-limao');
    await toca('[type=submit]', '', dialogo);
    expect(api.cadastrarSensor).toHaveBeenCalledWith({ id: 'umidade-limao', nome: '', soloId: 4, mede: 'Umidade' });
    expect(titulo()).toBe('Limão');
    expect(dialogo.textContent).toContain('umidade-limao');
  });

  it('pergunta antes de remover, e o Cancelar não remove', async () => {
    const { dialogo, toca, titulo } = await montar(2);
    await toca('button', 'Gotejo do feijão', dialogo);
    await toca('button', 'Remover irrigador', dialogo);
    expect(titulo()).toBe('Remover Gotejo do feijão?');
    expect(dialogo.textContent).toContain('Feijão fica sem irrigador');
    await toca('button', 'Cancelar', dialogo);
    expect(api.removerIrrigador).not.toHaveBeenCalled();
    await toca('button', 'Remover irrigador', dialogo);
    await toca('.cheio', '', dialogo);
    expect(api.removerIrrigador).toHaveBeenCalledWith('g2');
    expect(titulo()).toBe('Feijão');
  });

  it('fecha se o solo aberto some, removido em outra aba', async () => {
    const { toca, titulo } = await montar(3);
    solos.update((l) => l.filter((s) => s.id !== 3));
    await toca('.abas button', 'Solos');
    expect(titulo()).toBeNull();
  });

  it('dá um solo a quem está solto, direto da lista', async () => {
    const { dialogo, toca, escreve, titulo } = await montar();
    await toca('.soltos', '1 aparelho sem solo');
    const opcoes = [...dialogo.querySelectorAll<HTMLOptionElement>('li option')];
    expect(opcoes.find((o) => o.value === '1')!.disabled).toBe(true);
    await escreve('li select', '4');
    expect(api.atualizarIrrigador).toHaveBeenCalledWith(expect.objectContaining({ id: 'g9' }), { soloId: 4 });
    expect(titulo()).toBeNull();
  });

  it('sem nada cadastrado, explica o que é um solo e oferece o primeiro', async () => {
    setores.set([]); solos.set([]); irrigadores.set([]); sensores.set([]);
    const { dialogo, toca, titulo, el } = await montar();
    expect(el.textContent).toContain('Um solo é um pedaço da fazenda');
    await toca('button', 'Criar o primeiro solo');
    expect(titulo()).toBe('Novo solo');
    expect(dialogo.querySelector('[name=solo-nome]')).not.toBeNull();
  });
});
