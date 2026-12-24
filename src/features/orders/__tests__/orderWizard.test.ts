import { createTestContext } from '@/data/__tests__/support/node-sqlite';
import type { ClientAddressView } from '@/data/repositories/addresses';
import { computeOrderTotals } from '@/data/repositories/shared';
import type { OrderDetail } from '@/data/repositories/shared';
import { RepositoryError } from '@/data/repositories/types';
import { createOrderSchema } from '@/data/repositories/validation';
import { calculateOrderBalance } from '@/domain/balance';
import {
  addressSnapshotText,
  changeDraftClient,
  changeDraftFulfillment,
  editDraftAddressText,
  evaluateOrderDraft,
  initialWizardStep,
  newOrderDraft,
  newWizardItem,
  nextWizardStep,
  nonNegativeDraftMoney,
  orderDraftFromDetail,
  orderWizardError,
  previousWizardStep,
  selectDraftAddress,
  updateInputFromEvaluation,
  type OrderDraft,
} from '../orderWizard';
import { orderMarginOf } from '../orderCard';

/** Адрес книги для проверок снимка. */
function address(overrides: Partial<ClientAddressView> = {}): ClientAddressView {
  return {
    id: 'addr-1',
    clientId: 'demo-client',
    label: 'home',
    isDefault: true,
    address: 'ул. Ленина, 1',
    entrance: null,
    floor: null,
    intercom: null,
    comment: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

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

/** Агрегат порога процентов по умолчанию (прежнее поведение — 50 %). */
const percentThreshold = (percent: number) => ({
  mode: 'percent' as const,
  percent,
  amount: 0,
});
const evaluate = (input: OrderDraft, percent = 50) =>
  evaluateOrderDraft(input, DAY, percentThreshold(percent));
const fields = (input: OrderDraft) => evaluate(input).issues.map((issue) => issue.field);

describe('черновик мастера заказа', () => {
  it('принимает только существующую дату из календаря и не запрещает прошлые сроки', () => {
    expect(newOrderDraft('2024-02-29', NOW).dueDate).toBe('2024-02-29');
    for (const routeDate of [undefined, '2026-02-29', ['2026-02-28'], ' 2026-12-06 ', 'abc']) {
      expect(newOrderDraft(routeDate, NOW).dueDate).toBe(DAY);
    }
    // Предзаполненный клиент (заказ из карточки клиента) попадает в черновик,
    // а мастер сразу открывается на шаге изделий (дефект H).
    expect(newOrderDraft(DAY, NOW, CLIENT).client).toEqual(CLIENT);
    expect(initialWizardStep(CLIENT)).toBe(1);
    expect(initialWizardStep(null)).toBe(0);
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
      {
        name: 'Торт с вишней',
        productId: PRODUCT.id,
        qty: 1,
        unit: 'pcs',
        unitPrice: 220_000,
        unitCost: 0,
      },
    ]);
    expect(newWizardItem()).toEqual({
      name: '',
      productId: null,
      qty: '1',
      unit: 'pcs',
      unitPrice: '',
      unitCost: '',
    });
    // Дефолт каталожной позиции тоже без себестоимости: её даст этап 4.
    expect(newWizardItem(PRODUCT).unitCost).toBe('');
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

  it('разбирает ручную себестоимость и не включает её в суммы заказа', () => {
    const value = draft({
      items: [
        { ...newWizardItem(), name: 'Торт', qty: '2', unitPrice: '1000', unitCost: '300,50' },
      ],
    });
    const result = evaluate(value);

    expect(result.input?.items).toEqual([
      {
        productId: null,
        name: 'Торт',
        qty: 2,
        unit: 'pcs',
        unitPrice: 100_000,
        unitCost: 30_050,
      },
    ]);
    // Себестоимость — только снимок и маржа: ни сумму позиций, ни итог не меняет.
    expect(result.itemsAmount).toBe(200_000);
    expect(result.totalAmount).toBe(200_000);
  });

  it('пустое поле себестоимости даёт 0, а минус и переполнение отклоняются', () => {
    const empty = evaluate(
      draft({ items: [{ ...newWizardItem(), name: 'Торт', unitPrice: '1000' }] }),
    );
    expect(empty.input?.items[0]?.unitCost).toBe(0);

    for (const unitCost of ['-1', '-0,001', '9'.repeat(308), '99999999999999999']) {
      expect(
        fields(
          draft({ items: [{ ...newWizardItem(), name: 'Торт', unitPrice: '1000', unitCost }] }),
        ),
      ).toEqual(['items.0.unitCost']);
    }
  });

  it('пересчитывает позиции, скидку и доставку тем же расчётом, что репозиторий', () => {
    const delivery = {
      addressId: null,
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
      addressId: null,
      addressText: 'Центр, 10',
      cost: 30_010,
      windowFrom: '09:00',
      windowTo: '11:00',
    });
    expect(createOrderSchema.safeParse(result.input).success).toBe(true);
    expect(fields({ ...value, discount: '3000,03' })).toContain('discount');
    expect(evaluate({ ...value, discount: '3000,03' }).totalAmount).toBeNull();
  });

  it('подсказывает предоплату по режиму: процент сохраняет прежний результат, сумма — фиксированные копейки', () => {
    const value = draft({
      discount: '100,05',
      fulfillment: 'delivery',
      delivery: {
        addressId: null,
        addressText: 'Центр, 10',
        cost: '300,10',
        windowFrom: '09:00',
        windowTo: '11:00',
      },
    });
    const amount = draft({ items: [{ ...newWizardItem(), name: 'Торт', unitPrice: '1000' }] });

    // Режим percent воспроизводит прежний результат (160 004 = 50 % от 320 007).
    expect(evaluateOrderDraft(value, DAY, percentThreshold(50)).suggestedPrepayment).toBe(160_004);

    // Режим amount возвращает фиксированные копейки как заданы.
    expect(
      evaluateOrderDraft(amount, DAY, { mode: 'amount', percent: 0, amount: 200_000 })
        .suggestedPrepayment,
    ).toBe(200_000);

    // Значение 0 в активном режиме выключает подсказку; при неполном черновике — null.
    expect(
      evaluateOrderDraft(amount, DAY, { mode: 'amount', percent: 0, amount: 0 })
        .suggestedPrepayment,
    ).toBeNull();
    expect(
      evaluateOrderDraft({ ...amount, items: [] }, DAY, percentThreshold(50)).suggestedPrepayment,
    ).toBeNull();
  });

  it('проверяет обе границы окна и очищает адрес/окно при смене клиента, всю доставку при самовывозе', () => {
    const value = draft({
      fulfillment: 'delivery',
      delivery: {
        addressId: null,
        addressText: 'Центр',
        cost: '200',
        windowFrom: '10:00',
        windowTo: '',
      },
    });
    expect(fields(value)).toEqual(['delivery.windowTo']);
    expect(fields({ ...value, delivery: { ...value.delivery, windowTo: '09:00' } })).toEqual([
      'delivery.windowTo',
    ]);
    expect(fields({ ...value, delivery: { ...value.delivery, windowTo: '11:00' } })).toEqual([]);
    expect(changeDraftClient(value, { ...CLIENT }).delivery).toEqual(value.delivery);
    const another = changeDraftClient(value, { ...CLIENT, id: 'other' });
    expect(another.delivery).toEqual({
      addressId: null,
      addressText: '',
      windowFrom: '',
      windowTo: '',
      cost: '200',
    });
    expect(fields(another)).toEqual(['delivery.addressText']);
    const pickup = changeDraftFulfillment(value, 'pickup');
    expect(pickup.delivery).toEqual({
      addressId: null,
      addressText: '',
      windowFrom: '',
      windowTo: '',
      cost: '',
    });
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

  it('фиксирует адрес книги снимком и отвязывает заказ при ручной правке текста', () => {
    const value = draft({ fulfillment: 'delivery' });
    const full = address({
      entrance: '2',
      floor: '5',
      intercom: '12',
      comment: 'позвонить за 10 минут',
    });

    // Снимок текста: адрес и детали — одной строкой по-человечески.
    expect(addressSnapshotText(full)).toBe(
      'ул. Ленина, 1, подъезд 2, этаж 5, код 12, позвонить за 10 минут',
    );
    expect(addressSnapshotText(address())).toBe('ул. Ленина, 1');

    const selected = selectDraftAddress(value, full);
    expect(selected.delivery.addressId).toBe('addr-1');
    expect(selected.delivery.addressText).toBe(addressSnapshotText(full));
    expect(evaluate(selected).input?.delivery).toEqual({
      addressId: 'addr-1',
      addressText: addressSnapshotText(full),
      windowFrom: undefined,
      windowTo: undefined,
      cost: 0,
    });
    expect(createOrderSchema.safeParse(evaluate(selected).input).success).toBe(true);

    // Правка текста отвязывает заказ от записи в книге: снимок остаётся текстом.
    const edited = editDraftAddressText(selected, 'другой адрес');
    expect(edited.delivery.addressId).toBeNull();
    expect(edited.delivery.addressText).toBe('другой адрес');

    // Смена адреса на null («ввести вручную») очищает и ссылку, и текст,
    // но не трогает окно доставки и стоимость — это отдельные поля формы.
    const cleared = selectDraftAddress(selected, null);
    expect(cleared.delivery.addressId).toBeNull();
    expect(cleared.delivery.addressText).toBe('');
    expect(cleared.delivery.cost).toBe(selected.delivery.cost);

    // Смена клиента снимает ссылку: адрес другого клиента не «переезжает».
    expect(changeDraftClient(selected, { ...CLIENT, id: 'other' }).delivery.addressId).toBeNull();
  });

  it('сохраняет необязательный повод свободным текстом и не создаёт пустой', () => {
    expect(evaluate(draft()).input?.reason).toBeUndefined();
    expect(evaluate(draft({ reason: '   ' })).input?.reason).toBeUndefined();
    expect(evaluate(draft({ reason: ' День рождения ' })).input?.reason).toBe('День рождения');
    expect(
      createOrderSchema.safeParse(evaluate(draft({ reason: 'Новый год' })).input).success,
    ).toBe(true);
  });
});

describe('черновик редактирования из карточки (правка №1)', () => {
  /** Карточка заказа в объёме, нужном `orderDraftFromDetail`. */
  function detail(overrides: Partial<OrderDetail> = {}): OrderDetail {
    return {
      id: 'order-1',
      status: 'in_progress',
      clientId: 'demo-client',
      client: {
        id: 'demo-client',
        name: 'Мария',
        phone: '+7 913 000-00-00',
        messenger: null,
        customerType: 'individual',
        note: null,
        tags: [],
        phones: [],
        socials: [],
        archived: false,
      },
      dueDate: '2026-12-20',
      dueTime: '14:00',
      fulfillment: 'delivery',
      delivery: {
        addressId: 'addr-1',
        addressText: 'ул. Ленина, 1',
        windowFrom: '17:00',
        windowTo: '18:00',
        cost: 30_000,
      },
      discount: 10_000,
      itemsAmount: 200_000,
      totalAmount: 220_000,
      costSnapshot: 60_000,
      customerType: 'individual',
      reason: 'День рождения',
      note: 'Со свечами',
      reminderEnabled: true,
      reminderDaysBefore: 1,
      reminderTime: null,
      notificationIds: [],
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
      completedAt: null,
      items: [
        {
          id: 'i1',
          productId: 'p1',
          name: 'Наполеон',
          qty: 2,
          unit: 'pcs',
          unitPrice: 100_000,
          unitCost: 30_000,
          position: 0,
          lineTotal: 200_000,
        },
      ],
      payments: [],
      expenses: [],
      ...overrides,
    };
  }

  it('переносит состав, срок, доставку и скидку деньгами без символа', () => {
    const draft = orderDraftFromDetail(detail());

    expect(draft.client).toEqual({ id: 'demo-client', name: 'Мария', phone: '+7 913 000-00-00' });
    // Деньги переносятся тем же форматом, что и в поле мастера: без символа,
    // но с разделителем разрядов (`formatKopecks` c `withSymbol: false`).
    expect(draft.items[0]).toEqual({
      productId: 'p1',
      name: 'Наполеон',
      qty: '2',
      unit: 'pcs',
      unitPrice: '1\u00A0000',
      unitCost: '300',
    });
    expect(draft.dueDate).toBe('2026-12-20');
    expect(draft.dueTime).toBe('14:00');
    expect(draft.fulfillment).toBe('delivery');
    expect(draft.delivery).toEqual({
      addressId: 'addr-1',
      addressText: 'ул. Ленина, 1',
      windowFrom: '17:00',
      windowTo: '18:00',
      cost: '300',
    });
    expect(draft.discount).toBe('100');
    expect(draft.reason).toBe('День рождения');
    expect(draft.note).toBe('Со свечами');
    // Платежи редактированием не трогаются — блок пустой.
    expect(draft.prepayment.amount).toBe('');
  });

  it('пустые повод/заметка → пустые строки; нулевая скидка и доставка — пустые', () => {
    const draft = orderDraftFromDetail(
      detail({
        reason: null,
        note: null,
        discount: 0,
        fulfillment: 'pickup',
        delivery: { addressId: null, addressText: null, windowFrom: null, windowTo: null, cost: 0 },
      }),
    );
    expect(draft.reason).toBe('');
    expect(draft.note).toBe('');
    expect(draft.discount).toBe('');
    expect(draft.delivery.cost).toBe('');
  });

  it('кругооборот orderDraftFromDetail → evaluateOrderDraft сохраняет сумму и состав', () => {
    const source = detail();
    const evaluation = evaluate(orderDraftFromDetail(source));

    expect(evaluation.input?.items).toEqual([
      {
        productId: 'p1',
        name: 'Наполеон',
        qty: 2,
        unit: 'pcs',
        unitPrice: 100_000,
        unitCost: 30_000,
      },
    ]);
    expect(evaluation.itemsAmount).toBe(200_000);
    // 200 000 − 10 000 + 30 000 = 220 000 — та же сумма, что в карточке.
    expect(evaluation.totalAmount).toBe(source.totalAmount);
  });

  it('адаптер к UpdateOrderInput отбрасывает clientId и prepayment', () => {
    const evaluation = evaluate(orderDraftFromDetail(detail()));
    if (!evaluation.input) throw new Error('Черновик редактирования не собрался');

    const input = updateInputFromEvaluation(evaluation.input);
    expect(input).not.toHaveProperty('clientId');
    expect(input).not.toHaveProperty('prepayment');
    expect(input.items).toEqual(evaluation.input.items);
    expect(input.discount).toBe(10_000);
    expect(input.fulfillment).toBe('delivery');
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

  it('фиксирует адрес-снимок и повод заказа; правка книги и реестра их не переписывает', async () => {
    const ctx = createTestContext();
    try {
      const client = await ctx.clients.create({ name: 'Мария' });
      const saved = await ctx.addresses.create(client.id, {
        label: 'home',
        address: 'ул. Ленина, 1',
        entrance: '2',
      });
      const product = await ctx.products.create({ name: 'Торт', basePrice: 300_000 });

      const value = draft({
        client,
        items: [newWizardItem(product)],
        fulfillment: 'delivery',
        reason: ' День рождения ',
      });
      const selected = selectDraftAddress(value, saved);
      const evaluation = evaluate(selected);
      if (!evaluation.input) throw new Error('Валидный черновик доставки не собрался');

      const order = await ctx.orders.create(evaluation.input);
      // Снимок адреса и ссылка записаны вместе с заказом.
      expect(order.delivery.addressId).toBe(saved.id);
      expect(order.delivery.addressText).toBe('ул. Ленина, 1, подъезд 2');
      expect(order.reason).toBe('День рождения');

      // Правка адреса в книге НЕ переписывает уже созданный заказ (решение №9).
      await ctx.addresses.update(client.id, saved.id, { address: 'ул. Мира, 9' });
      const afterAddressEdit = await ctx.orders.getById(order.id);
      expect(afterAddressEdit?.delivery.addressText).toBe('ул. Ленина, 1, подъезд 2');

      // Удаление адреса из книги тоже не трогает снимок: ссылка обнуляется,
      // текст заказа остаётся прежним.
      await ctx.addresses.remove(client.id, saved.id);
      const afterAddressRemoval = await ctx.orders.getById(order.id);
      expect(afterAddressRemoval?.delivery.addressId).toBeNull();
      expect(afterAddressRemoval?.delivery.addressText).toBe('ул. Ленина, 1, подъезд 2');

      // Реестр поводов — только подсказки: очистка варианта заказ не меняет.
      const preset = await ctx.presets.saveReason('День рождения');
      await ctx.presets.removeReason(preset.id);
      expect((await ctx.orders.getById(order.id))?.reason).toBe('День рождения');
    } finally {
      ctx.close();
    }
  });

  it('отклоняет ссылку на адрес чужого клиента', async () => {
    const ctx = createTestContext();
    try {
      const maria = await ctx.clients.create({ name: 'Мария' });
      const anna = await ctx.clients.create({ name: 'Анна' });
      const foreign = await ctx.addresses.create(anna.id, { address: 'ул. Чужая, 1' });

      const evaluation = evaluate(
        selectDraftAddress(draft({ client: maria, fulfillment: 'delivery' }), foreign),
      );
      if (!evaluation.input) throw new Error('Валидный черновик доставки не собрался');

      await expect(ctx.orders.create(evaluation.input)).rejects.toMatchObject({
        code: 'not_found',
      });
    } finally {
      ctx.close();
    }
  });

  it('сквозной сценарий: оценка → создание заказа → маржа совпадает с ручной себестоимостью', async () => {
    const ctx = createTestContext();
    try {
      const client = await ctx.clients.create({ name: 'Мария' });
      const value = draft({
        client,
        items: [
          { ...newWizardItem(), name: 'Наполеон', qty: '1', unitPrice: '2500', unitCost: '900' },
          { ...newWizardItem(), name: 'Эклеры', qty: '6', unitPrice: '150', unitCost: '50' },
        ],
      });
      const evaluation = evaluate(value);
      if (!evaluation.input) throw new Error('Валидный черновик себестоимости не собрался');

      const order = await ctx.orders.create(evaluation.input);
      // Снимок = 1 × 90 000 + 6 × 5 000 = 120 000.
      expect(order.costSnapshot).toBe(120_000);

      const margin = orderMarginOf(order);
      expect(margin.usesSnapshot).toBe(true);
      expect(margin.cost).toBe(120_000);
      expect(margin.revenue).toBe(order.itemsAmount);
      expect(margin.margin).toBe(order.itemsAmount - 120_000);
    } finally {
      ctx.close();
    }
  });
});
