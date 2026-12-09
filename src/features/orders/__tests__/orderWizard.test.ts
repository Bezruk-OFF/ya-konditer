import { createTestContext } from '@/data/__tests__/support/node-sqlite';
import { computeOrderTotals } from '@/data/repositories/shared';
import { RepositoryError } from '@/data/repositories/types';
import { createOrderSchema } from '@/data/repositories/validation';
import { calculateOrderBalance } from '@/domain/balance';
import {
  changeDraftClient,
  changeDraftFulfillment,
  evaluateOrderDraft,
  newOrderDraft,
  newWizardItem,
  nextWizardStep,
  nonNegativeDraftMoney,
  orderWizardError,
  previousWizardStep,
  type OrderDraft,
} from '../orderWizard';

const DAY = '2026-12-06';
const NOW = new Date(2026, 11, 6, 17, 5);
const CLIENT = { id: 'demo-client', name: 'Мария', phone: null };
const PRODUCT = { id: 'demo-product', name: 'Торт', basePrice: 210_000 };

function draft(overrides: Partial<OrderDraft> = {}): OrderDraft {
  return {
    ...newOrderDraft(DAY, NOW),
    client: CLIENT,
    items: [{ ...newWizardItem(), name: ' Торт ', qty: '1,5', unit: 'kg', unitPrice: '2000,01' }],
    ...overrides,
  };
}

const evaluate = (input: OrderDraft, threshold = 50) => evaluateOrderDraft(input, DAY, threshold);
const fields = (input: OrderDraft) => evaluate(input).issues.map((issue) => issue.field);

describe('черновик мастера заказа', () => {
  it('принимает только существующую дату из календаря и не запрещает прошлые сроки', () => {
    expect(newOrderDraft('2024-02-29', NOW).dueDate).toBe('2024-02-29');
    for (const routeDate of [undefined, '2026-02-29', ['2026-02-28'], ' 2026-12-06 ', 'abc']) {
      expect(newOrderDraft(routeDate, NOW).dueDate).toBe(DAY);
    }
    expect(evaluate(draft({ dueDate: '2005-01-01' })).input?.dueDate).toBe('2005-01-01');
    expect(fields(draft({ dueDate: '2026-02-30', dueTime: '24:00' }))).toEqual([
      'dueDate',
      'dueTime',
    ]);
  });

  it('останавливается только на ошибках текущего шага, финальная проверка охватывает все шаги', () => {
    const blank = newOrderDraft(undefined, NOW);
    expect(evaluate(blank).input).toBeNull();
    expect(fields(blank)).toEqual(['client', 'items']);
    expect(nextWizardStep(0, evaluate(blank).issues)).toBe(0);
    expect(nextWizardStep(0, evaluate({ ...blank, client: CLIENT }).issues)).toBe(1);
    expect(nextWizardStep(1, evaluate({ ...blank, client: CLIENT }).issues)).toBe(1);
    const invalidDelivery = { ...draft(), fulfillment: 'delivery' as const };
    expect(nextWizardStep(1, evaluate(invalidDelivery).issues)).toBe(2);
    expect(evaluate(invalidDelivery).input).toBeNull();
    expect([previousWizardStep(0), previousWizardStep(1), previousWizardStep(2)]).toEqual([
      null,
      0,
      1,
    ]);
  });

  it('предлагает базовую цену каталога, но сохраняет изменённый снимок', () => {
    const catalogItem = newWizardItem(PRODUCT);
    expect(nonNegativeDraftMoney(catalogItem.unitPrice)).toBe(PRODUCT.basePrice);
    expect(
      evaluate(draft({ items: [{ ...catalogItem, name: 'Торт с вишней', unitPrice: '2200' }] }))
        .input?.items,
    ).toEqual([
      { name: 'Торт с вишней', productId: PRODUCT.id, qty: 1, unit: 'pcs', unitPrice: 220_000 },
    ]);
    expect(newWizardItem()).toEqual({
      name: '',
      productId: null,
      qty: '1',
      unit: 'pcs',
      unitPrice: '',
    });
  });

  it('отклоняет пустые названия, невалидные количества, отрицательные и слишком большие суммы', () => {
    for (const qty of ['', '-1', '0', 'NaN', '2e3', '1,2.3']) {
      expect(fields(draft({ items: [{ ...newWizardItem(), qty, unitPrice: '-0,001' }] }))).toEqual([
        'items.0.name',
        'items.0.qty',
        'items.0.unitPrice',
      ]);
    }
    for (const amount of ['-1', 'руб. -0,001', '9'.repeat(308), '99999999999999999', 'не цена']) {
      expect(nonNegativeDraftMoney(amount)).toBeNull();
    }
    expect(nonNegativeDraftMoney('0,001 ₽')).toBe(0);
    expect(nonNegativeDraftMoney('1 205,50 ₽')).toBe(120_550);
    expect(
      fields(draft({ items: [{ ...newWizardItem(PRODUCT), qty: '9999999999999999' }] })),
    ).toContain('items.0.unitPrice');
  });

  it('пересчитывает позиции, скидку и доставку тем же расчётом, что репозиторий', () => {
    const delivery = {
      addressText: ' Центр, 10 ',
      cost: '300,10',
      windowFrom: '09:00',
      windowTo: '11:00',
    };
    const value = draft({ discount: '100,05', fulfillment: 'delivery', delivery });
    const result = evaluate(value);
    expect(result.lineTotals).toEqual([300_002]);
    expect(result.totalAmount).toBe(320_007);
    expect(result.totalAmount).toBe(
      computeOrderTotals(result.input?.items ?? [], 10_005, 30_010).totalAmount,
    );
    expect(result.suggestedPrepayment).toBe(160_004);
    expect(evaluate(value, 0).suggestedPrepayment).toBeNull();
    expect(result.input?.delivery).toEqual({
      addressText: 'Центр, 10',
      cost: 30_010,
      windowFrom: '09:00',
      windowTo: '11:00',
    });
    expect(createOrderSchema.safeParse(result.input).success).toBe(true);
    expect(fields({ ...value, discount: '3000,03' })).toContain('discount');
    expect(evaluate({ ...value, discount: '3000,03' }).totalAmount).toBeNull();
  });

  it('проверяет обе границы окна и очищает адрес/окно при смене клиента, всю доставку при самовывозе', () => {
    const value = draft({
      fulfillment: 'delivery',
      delivery: { addressText: 'Центр', cost: '200', windowFrom: '10:00', windowTo: '' },
    });
    expect(fields(value)).toEqual(['delivery.windowTo']);
    expect(fields({ ...value, delivery: { ...value.delivery, windowTo: '09:00' } })).toEqual([
      'delivery.windowTo',
    ]);
    expect(fields({ ...value, delivery: { ...value.delivery, windowTo: '11:00' } })).toEqual([]);
    expect(changeDraftClient(value, { ...CLIENT }).delivery).toEqual(value.delivery);
    const another = changeDraftClient(value, { ...CLIENT, id: 'other' });
    expect(another.delivery).toEqual({
      addressText: '',
      windowFrom: '',
      windowTo: '',
      cost: '200',
    });
    expect(fields(another)).toEqual(['delivery.addressText']);
    const pickup = changeDraftFulfillment(value, 'pickup');
    expect(pickup.delivery).toEqual({ addressText: '', windowFrom: '', windowTo: '', cost: '' });
    expect(evaluate(pickup).input?.delivery).toBeUndefined();
  });

  it('не автозаполняет предоплату, проверяет факт оплаты и показывает переплату отдельно', () => {
    const value = draft();
    expect(value.prepayment).toEqual({
      amount: '',
      date: DAY,
      time: '17:05',
      method: 'cash',
      note: '',
    });
    expect(evaluate(value).input?.prepayment).toBeUndefined();
    expect(evaluate(value).balance?.paid).toBe(0);
    const paid = {
      ...value,
      prepayment: {
        ...value.prepayment,
        amount: '3200,02',
        method: 'sbp' as const,
        note: ' Перевод ',
      },
    };
    expect(evaluate(paid).input?.prepayment).toEqual({
      amount: 320_002,
      paidAt: NOW.toISOString(),
      method: 'sbp',
      note: 'Перевод',
    });
    expect(evaluate(paid).balance).toMatchObject({ due: 0, overpaid: 20_000 });
    const invalid = {
      ...paid,
      prepayment: { ...paid.prepayment, amount: '0', time: '17:99', date: '2026-11-31' },
    };
    expect(fields(invalid)).toEqual(['prepayment.amount', 'prepayment.date', 'prepayment.time']);
    expect(evaluate(invalid).input).toBeNull();
  });

  it('сохраняет ввод при ошибке; отображает смысл кода и не раскрывает детали сбоя SQLite', () => {
    const value = draft();
    const before = structuredClone(value);
    expect(orderWizardError(new RepositoryError('storage', 'SQL internal'), 'заказ')).not.toContain(
      'SQL internal',
    );
    expect(orderWizardError(new RepositoryError('validation', 'Клиент в архиве'), 'заказ')).toBe(
      'Клиент в архиве',
    );
    expect(orderWizardError(new RepositoryError('conflict', 'conflict'), 'заказ')).toContain(
      'Данные изменились',
    );
    expect(
      orderWizardError(new RepositoryError('not_found', 'Клиент не найден'), 'заказ'),
    ).toContain('Клиент не найден');
    expect(
      orderWizardError(new RepositoryError('needs_acknowledgement', 'ack'), 'заказ'),
    ).toContain('подтверждение');
    expect(evaluate(value).input).not.toBeNull();
    expect(value).toEqual(before);
  });
});

describe('вход мастера на границе SQLite', () => {
  it('быстрые записи можно найти до оформления заказа, а факт оплаты создаётся только при указанной сумме', async () => {
    const ctx = createTestContext();
    try {
      const client = await ctx.clients.create({ name: ' Мария ' });
      const product = await ctx.products.create({ name: ' Медовик ', basePrice: 300_000 });
      expect(await ctx.clients.search('мария', 20)).toEqual([client]);
      expect(await ctx.products.search('медовик', 20)).toEqual([product]);
      expect((await ctx.orders.list({})).rows).toHaveLength(0);
      const value = draft({ client, items: [newWizardItem(product)] });
      const pickup = evaluate(value);
      if (!pickup.input) throw new Error('Валидный черновик самовывоза не собрался');
      const unpaid = await ctx.orders.create(pickup.input);
      // Новый заказ создаётся сразу «В работе» (§2.2, простой режим статусов).
      expect(unpaid.status).toBe('in_progress');
      expect(unpaid.payments).toEqual([]);
      expect(unpaid.items[0]?.productId).toBe(product.id);
      const delivery = evaluate({
        ...value,
        fulfillment: 'delivery',
        delivery: { ...value.delivery, addressText: 'Центр', cost: '300' },
        discount: '300',
        prepayment: { ...value.prepayment, amount: '1000' },
      });
      if (!delivery.input) throw new Error('Валидный черновик доставки не собрался');
      const paid = await ctx.orders.create(delivery.input);
      expect(paid.payments).toHaveLength(1);
      expect(paid.payments[0]).toMatchObject({ amount: 100_000, isPrepayment: true });
      expect(paid.totalAmount).toBe(delivery.totalAmount);
      expect(calculateOrderBalance(paid, DAY).due).toBe(200_000);
    } finally {
      ctx.close();
    }
  });
});
