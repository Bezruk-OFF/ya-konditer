import type { ProductView } from '@/data/repositories/products';

import {
  draftFromProduct,
  emptyProductDraft,
  evaluateProductDraft,
  isSameProductDraft,
  parseProductDraft,
  serializeProductDraft,
  toCreateInput,
  toUpdateInput,
} from '../productDraft';

function product(overrides: Partial<ProductView> = {}): ProductView {
  return {
    id: 'p1',
    name: 'Медовик',
    category: 'Торты',
    photoUri: 'file:///photo.jpg',
    basePrice: 250000,
    description: 'Медовые коржи',
    archived: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('черновик изделия', () => {
  it('собирается из изделия и показывает цену без символа рубля', () => {
    const draft = draftFromProduct(product());
    expect(draft.name).toBe('Медовик');
    expect(draft.category).toBe('Торты');
    expect(draft.price).toBe('2\u00A0500');
    expect(draft.description).toBe('Медовые коржи');
    expect(draft.photoUri).toBe('file:///photo.jpg');
  });

  it('показывает нулевую цену пустым полем', () => {
    expect(draftFromProduct(product({ basePrice: 0 })).price).toBe('');
  });

  it('переживает сериализацию и разбор', () => {
    const draft = { ...emptyProductDraft(), name: 'Наполеон', price: '1 200,50' };
    expect(parseProductDraft(serializeProductDraft(draft))).toEqual(draft);
  });

  it('не роняет форму на битом черновике и заполняет пропуски', () => {
    expect(parseProductDraft('{ broken')).toBeNull();
    expect(parseProductDraft('{"name":"Торт"}')).toEqual({
      name: 'Торт',
      category: '',
      price: '',
      description: '',
      photoUri: '',
    });
  });
});

describe('проверка черновика изделия', () => {
  it('требует название', () => {
    const evaluation = evaluateProductDraft(emptyProductDraft());
    expect(evaluation.valid).toBe(false);
    expect(evaluation.issues[0]?.field).toBe('name');
  });

  it('принимает пустую цену как ноль копеек', () => {
    const evaluation = evaluateProductDraft({ ...emptyProductDraft(), name: 'Торт' });
    expect(evaluation.valid).toBe(true);
    expect(evaluation.basePrice).toBe(0);
  });

  it('разбирает цену доменным правилом: запятая и пробелы', () => {
    const evaluation = evaluateProductDraft({
      ...emptyProductDraft(),
      name: 'Торт',
      price: '1 250,50',
    });
    expect(evaluation.basePrice).toBe(125050);
    expect(evaluation.valid).toBe(true);
  });

  it('сообщает об ошибке вместо мусора в цене', () => {
    const evaluation = evaluateProductDraft({ ...emptyProductDraft(), name: 'Торт', price: 'abc' });
    expect(evaluation.valid).toBe(false);
    expect(evaluation.issues[0]?.field).toBe('price');
  });

  it('не принимает отрицательную цену', () => {
    const evaluation = evaluateProductDraft({ ...emptyProductDraft(), name: 'Торт', price: '-10' });
    expect(evaluation.valid).toBe(false);
    expect(evaluation.issues[0]?.field).toBe('price');
  });
});

describe('вход репозитория из черновика', () => {
  it('нормализует пустые необязательные поля в null', () => {
    const input = toCreateInput({ ...emptyProductDraft(), name: '  Торт  ' });
    expect(input).toEqual({
      name: 'Торт',
      basePrice: 0,
      category: null,
      photoUri: null,
      description: null,
    });
  });

  it('передаёт все поля при обновлении', () => {
    const input = toUpdateInput({
      name: 'Торт',
      category: 'Торты',
      price: '500',
      description: 'Вкусный',
      photoUri: 'https://example.com/a.jpg',
    });
    expect(input).toEqual({
      name: 'Торт',
      basePrice: 50000,
      category: 'Торты',
      photoUri: 'https://example.com/a.jpg',
      description: 'Вкусный',
    });
  });
});

describe('сравнение черновика с изделием', () => {
  it('считает черновик из изделия неизменённым', () => {
    expect(isSameProductDraft(draftFromProduct(product()), product())).toBe(true);
  });

  it('замечает правку названия', () => {
    expect(isSameProductDraft({ ...draftFromProduct(product()), name: 'Другой' }, product())).toBe(
      false,
    );
  });
});
