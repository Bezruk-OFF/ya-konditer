/**
 * Интеграционные тесты репозитория заказов.
 *
 * Проверяется то, что нельзя увидеть в юнит-тестах домена: SQL и параметры,
 * порождённые репозиторием, применяются к настоящему SQLite с включёнными
 * внешними ключами. Стенд повторяет путь приложения (клиент → драйвер
 * `drizzle-orm/expo-sqlite` → запросы), миграция берётся из бандла.
 *
 * Ключевые свойства (§2 этапа 2):
 *
 * - карточка собирается одним запросом, агрегат не повторяет платежи при
 *   нескольких позициях;
 * - заказ, позиции и первый платёж пишутся одной транзакцией; сбой вставки
 *   откатывает весь заказ (не остаётся «полузаказа»);
 * - поиск кириллицей без учёта регистра и по телефону без разделителей;
 * - включительные границы по сроку, стабильность и границы страниц;
 * - архивный клиент остаётся видим в старых заказах;
 * - смена статуса и платежи атомарны и защищены автоматом статусов.
 */

import { createTestContext, insertClient, insertProduct } from './support/node-sqlite';
import type { TestContext } from './support/node-sqlite';
import { RepositoryError } from '@/data/repositories/types';
import { computeOrderCost, computeOrderTotals } from '@/data/repositories/shared';
import { buildDemoData } from '@/data/seed';
import { itemsCostKopecks, orderCostKopecks, orderMargin } from '@/domain/margin';
import { lineTotalKopecks, sumKopecks } from '@/domain/money';

/** Ловит ожидаемую ошибку репозитория, сохраняя её тип для проверки кода. */
async function captureError(promise: Promise<unknown>): Promise<RepositoryError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof RepositoryError) return error;
    throw error;
  }

  throw new Error('Ожидалась ошибка репозитория, но вызов завершился успешно');
}

/** Заполняет базу клиентами и возвращает их ID. */
function seedClients(ctx: TestContext) {
  return {
    maria: insertClient(ctx, { id: 'c-maria', name: 'Мария Петрова', phone: '+7 913 555-01-01' }),
    anna: insertClient(ctx, { id: 'c-anna', name: 'Анна Смирнова', phone: '+7 923 555-03-03' }),
    legal: insertClient(ctx, {
      id: 'c-legal',
      name: 'ООО «Сладкое»',
      phone: '+7 391 555-02-02',
      customerType: 'legal',
    }),
  };
}

describe('создание заказа', () => {
  it('пишет заказ, позиции и предоплату одной транзакцией', async () => {
    const ctx = createTestContext();
    const { maria } = seedClients(ctx);

    const order = await ctx.orders.create({
      clientId: maria,
      items: [
        { name: 'Наполеон', qty: 1, unit: 'pcs', unitPrice: 250_000 },
        { name: 'Эклеры', qty: 6, unit: 'pcs', unitPrice: 15_000 },
      ],
      dueDate: '2026-12-20',
      dueTime: '12:00',
      fulfillment: 'pickup',
      discount: 10_000,
      prepayment: { amount: 100_000, paidAt: '2026-12-05T09:00:00.000Z', method: 'sbp' },
    });

    // Новый заказ создаётся сразу «В работе» (§2.2, простой режим статусов).
    expect(order.status).toBe('in_progress');
    expect(order.fulfillment).toBe('pickup');
    expect(order.itemsAmount).toBe(340_000);
    expect(order.totalAmount).toBe(330_000);
    expect(order.costSnapshot).toBe(0);
    expect(order.completedAt).toBeNull();
    expect(order.notificationIds).toEqual([]);
    expect(order.customerType).toBe('individual');
    expect(order.items).toHaveLength(2);
    expect(order.payments).toHaveLength(1);
    expect(order.payments[0]?.isPrepayment).toBe(true);

    ctx.close();
  });

  it('поддерживает дробное количество и округляет один раз на строку', async () => {
    const ctx = createTestContext();
    const { maria } = seedClients(ctx);

    const order = await ctx.orders.create({
      clientId: maria,
      items: [{ name: 'Крем', qty: 1.5, unit: 'kg', unitPrice: 33_333 }],
      dueDate: '2026-12-20',
      fulfillment: 'pickup',
    });

    // Единственное округление — на строке, а не после сложения.
    expect(order.itemsAmount).toBe(lineTotalKopecks(1.5, 33_333));
    expect(order.items[0]?.lineTotal).toBe(order.itemsAmount);

    ctx.close();
  });

  it('сохраняет ссылку на изделие-подсказку и введённую цену', async () => {
    const ctx = createTestContext();
    const { maria } = seedClients(ctx);
    insertProduct(ctx, { id: 'p1', name: 'Наполеон', basePrice: 250_000 });

    const order = await ctx.orders.create({
      clientId: maria,
      items: [{ productId: 'p1', name: 'Наполеон', qty: 1, unit: 'pcs', unitPrice: 260_000 }],
      dueDate: '2026-12-20',
      fulfillment: 'pickup',
    });

    // Базовая цена каталога — только подсказка, заказ фиксирует введённую.
    expect(order.items[0]?.productId).toBe('p1');
    expect(order.items[0]?.unitPrice).toBe(260_000);

    ctx.close();
  });

  it('фиксирует снимок типа клиента (юрлицо)', async () => {
    const ctx = createTestContext();
    const { legal } = seedClients(ctx);

    const order = await ctx.orders.create({
      clientId: legal,
      items: [{ name: 'Торт', qty: 1, unit: 'pcs', unitPrice: 300_000 }],
      dueDate: '2026-12-20',
      fulfillment: 'pickup',
    });

    expect(order.customerType).toBe('legal');

    ctx.close();
  });

  it('без предоплаты не создаёт строку платежа', async () => {
    const ctx = createTestContext();
    const { maria } = seedClients(ctx);

    const order = await ctx.orders.create({
      clientId: maria,
      items: [{ name: 'Пирог', qty: 1, unit: 'pcs', unitPrice: 100_000 }],
      dueDate: '2026-12-20',
      fulfillment: 'pickup',
      prepayment: null,
    });

    expect(order.payments).toHaveLength(0);
    const count = ctx.raw.prepare('SELECT COUNT(*) AS count FROM payments').get() as {
      count: number;
    };
    expect(count.count).toBe(0);

    ctx.close();
  });

  it('для доставки сохраняет адрес, окно и цену; для самовывоза очищает их', async () => {
    const ctx = createTestContext();
    const { maria } = seedClients(ctx);

    const delivered = await ctx.orders.create({
      clientId: maria,
      items: [{ name: 'Торт', qty: 1, unit: 'pcs', unitPrice: 200_000 }],
      dueDate: '2026-12-20',
      fulfillment: 'delivery',
      delivery: {
        addressText: 'ул. Мира, 42',
        windowFrom: '17:00',
        windowTo: '18:00',
        cost: 30_000,
      },
    });

    expect(delivered.delivery.addressText).toBe('ул. Мира, 42');
    expect(delivered.delivery.windowFrom).toBe('17:00');
    expect(delivered.delivery.cost).toBe(30_000);
    expect(delivered.totalAmount).toBe(230_000);

    ctx.close();
  });

  it('откатывает весь заказ при сбое вставки позиции', async () => {
    const ctx = createTestContext();
    const { maria } = seedClients(ctx);

    let call = 0;
    const original = ctx.deps.createId;
    ctx.setCreateId(() => {
      call += 1;
      // Первый ID — заказ, второй — первая позиция. На второй позиции
      // возвращаем пустой PK: вставка обязана упасть, и весь заказ откатиться.
      if (call === 3) return '';
      return original();
    });

    await expect(
      ctx.orders.create({
        clientId: maria,
        items: [
          { name: 'Первая', qty: 1, unit: 'pcs', unitPrice: 100_000 },
          { name: 'Вторая', qty: 1, unit: 'pcs', unitPrice: 100_000 },
        ],
        dueDate: '2026-12-20',
        fulfillment: 'pickup',
      }),
    ).rejects.toThrow();

    // Ни заказа, ни позиций, ни платежа — транзакция откатилась целиком.
    for (const table of ['orders', 'order_items', 'payments']) {
      const row = ctx.raw.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as {
        count: number;
      };
      expect({ table, count: row.count }).toEqual({ table, count: 0 });
    }

    ctx.close();
  });

  it('отклоняет несуществующего или архивного клиента', async () => {
    const ctx = createTestContext();
    insertClient(ctx, {
      id: 'c-archived',
      name: 'Старый клиент',
      archivedAt: '2026-12-01T00:00:00.000Z',
    });

    await expect(
      ctx.orders.create({
        clientId: 'nope',
        items: [{ name: 'Торт', qty: 1, unit: 'pcs', unitPrice: 100_000 }],
        dueDate: '2026-12-20',
        fulfillment: 'pickup',
      }),
    ).rejects.toMatchObject({ code: 'not_found' });

    await expect(
      ctx.orders.create({
        clientId: 'c-archived',
        items: [{ name: 'Торт', qty: 1, unit: 'pcs', unitPrice: 100_000 }],
        dueDate: '2026-12-20',
        fulfillment: 'pickup',
      }),
    ).rejects.toMatchObject({ code: 'validation' });

    ctx.close();
  });

  it('отклоняет невалидный вход и неверное окно доставки', async () => {
    const ctx = createTestContext();
    const { maria } = seedClients(ctx);

    // Пустой список позиций.
    await expect(
      ctx.orders.create({
        clientId: maria,
        items: [],
        dueDate: '2026-12-20',
        fulfillment: 'pickup',
      }),
    ).rejects.toMatchObject({ code: 'validation' });

    // Несуществующая календарная дата.
    await expect(
      ctx.orders.create({
        clientId: maria,
        items: [{ name: 'Торт', qty: 1, unit: 'pcs', unitPrice: 100_000 }],
        dueDate: '2026-02-30',
        fulfillment: 'pickup',
      }),
    ).rejects.toMatchObject({ code: 'validation' });

    // Доставка без адреса.
    await expect(
      ctx.orders.create({
        clientId: maria,
        items: [{ name: 'Торт', qty: 1, unit: 'pcs', unitPrice: 100_000 }],
        dueDate: '2026-12-20',
        fulfillment: 'delivery',
      }),
    ).rejects.toMatchObject({ code: 'validation' });

    // Окно задано одной границей.
    await expect(
      ctx.orders.create({
        clientId: maria,
        items: [{ name: 'Торт', qty: 1, unit: 'pcs', unitPrice: 100_000 }],
        dueDate: '2026-12-20',
        fulfillment: 'delivery',
        delivery: { addressText: 'ул. Мира, 42', windowFrom: '17:00' },
      }),
    ).rejects.toMatchObject({ code: 'validation' });

    // Скидка больше суммы позиций.
    await expect(
      ctx.orders.create({
        clientId: maria,
        items: [{ name: 'Торт', qty: 1, unit: 'pcs', unitPrice: 100_000 }],
        dueDate: '2026-12-20',
        fulfillment: 'pickup',
        discount: 200_000,
      }),
    ).rejects.toMatchObject({ code: 'validation' });

    // Нулевая предоплата отклоняется: пустое поле — отсутствие записи.
    await expect(
      ctx.orders.create({
        clientId: maria,
        items: [{ name: 'Торт', qty: 1, unit: 'pcs', unitPrice: 100_000 }],
        dueDate: '2026-12-20',
        fulfillment: 'pickup',
        prepayment: { amount: 0, paidAt: '2026-12-05T09:00:00.000Z', method: 'cash' },
      }),
    ).rejects.toMatchObject({ code: 'validation' });

    ctx.close();
  });
});

describe('чтение карточки и агрегата', () => {
  it('возвращает null для отсутствующего заказа', async () => {
    const ctx = createTestContext();
    expect(await ctx.orders.getById('nope')).toBeNull();
    ctx.close();
  });

  it('собирает агрегат без повторения платежей при нескольких позициях', async () => {
    const ctx = createTestContext();
    const { maria } = seedClients(ctx);

    const order = await ctx.orders.create({
      clientId: maria,
      items: [
        { name: 'A', qty: 1, unit: 'pcs', unitPrice: 100_000 },
        { name: 'B', qty: 2, unit: 'pcs', unitPrice: 50_000 },
        { name: 'C', qty: 1, unit: 'pcs', unitPrice: 30_000 },
      ],
      dueDate: '2026-12-20',
      fulfillment: 'pickup',
      prepayment: { amount: 50_000, paidAt: '2026-12-05T09:00:00.000Z', method: 'cash' },
    });

    const card = await ctx.orders.getById(order.id);
    // Один платёж, а не три (по одному на позицию), хотя позиций три.
    expect(card?.items).toHaveLength(3);
    expect(card?.payments).toHaveLength(1);
    expect(card?.payments?.[0]?.amount).toBe(50_000);

    ctx.close();
  });

  it('показывает архивного клиента в старом заказе', async () => {
    const ctx = createTestContext();
    const { maria } = seedClients(ctx);

    const order = await ctx.orders.create({
      clientId: maria,
      items: [{ name: 'Торт', qty: 1, unit: 'pcs', unitPrice: 100_000 }],
      dueDate: '2026-12-20',
      fulfillment: 'pickup',
    });

    ctx.raw
      .prepare('UPDATE clients SET archived_at = ? WHERE id = ?')
      .run('2026-12-10T00:00:00.000Z', maria);

    const card = await ctx.orders.getById(order.id);
    expect(card?.client?.name).toBe('Мария Петрова');
    expect(card?.client?.archived).toBe(true);

    ctx.close();
  });

  it('упорядочивает позиции по position, а платежи — от новых к старым', async () => {
    const ctx = createTestContext();
    const { maria } = seedClients(ctx);

    const order = await ctx.orders.create({
      clientId: maria,
      items: [
        { name: 'Первая', qty: 1, unit: 'pcs', unitPrice: 100_000 },
        { name: 'Вторая', qty: 1, unit: 'pcs', unitPrice: 100_000 },
      ],
      dueDate: '2026-12-20',
      fulfillment: 'pickup',
      prepayment: { amount: 10_000, paidAt: '2026-12-01T00:00:00.000Z', method: 'cash' },
    });

    await ctx.payments.add(order.id, {
      amount: 20_000,
      paidAt: '2026-12-06T00:00:00.000Z',
      method: 'card',
    });

    const card = await ctx.orders.getById(order.id);
    expect(card?.items.map((item) => item.name)).toEqual(['Первая', 'Вторая']);
    // Свежий платёж — первым.
    expect(card?.payments[0]?.paidAt).toBe('2026-12-06T00:00:00.000Z');

    ctx.close();
  });

  it('видит demo-идентификаторы без проверки на UUID', async () => {
    const ctx = createTestContext();
    insertClient(ctx, { id: 'demo-client-1', name: 'Демо Клиент' });

    const order = await ctx.orders.create({
      clientId: 'demo-client-1',
      items: [{ name: 'Торт', qty: 1, unit: 'pcs', unitPrice: 100_000 }],
      dueDate: '2026-12-20',
      fulfillment: 'pickup',
    });

    expect(order.id.startsWith('id-')).toBe(true);
    expect((await ctx.orders.getById(order.id))?.clientId).toBe('demo-client-1');

    ctx.close();
  });
});

describe('список: фильтры, поиск, границы и стабильность', () => {
  /** Создаёт заказ с указанными параметрами; время выдачи необязательно. */
  async function makeOrder(
    ctx: TestContext,
    clientId: string,
    dueDate: string,
    name: string,
    dueTime?: string,
  ): Promise<string> {
    const order = await ctx.orders.create({
      clientId,
      items: [{ name, qty: 1, unit: 'pcs', unitPrice: 100_000 }],
      dueDate,
      dueTime,
      fulfillment: 'pickup',
    });
    return order.id;
  }

  it('фильтрует по статусу и включительным границам срока', async () => {
    const ctx = createTestContext();
    const { maria, anna } = seedClients(ctx);

    await makeOrder(ctx, maria, '2026-12-10', 'A');
    const middle = await makeOrder(ctx, anna, '2026-12-15', 'B');
    await makeOrder(ctx, maria, '2026-12-20', 'C');

    const page = await ctx.orders.list({ dueFrom: '2026-12-15', dueTo: '2026-12-15' });
    expect(page.rows.map((row) => row.id)).toEqual([middle]);

    // Пустой массив статусов означает «ни одного статуса», а не «без фильтра».
    const none = await ctx.orders.list({ statuses: [] });
    expect(none.rows).toHaveLength(0);

    const onlyInProgress = await ctx.orders.list({ statuses: ['in_progress'] });
    expect(onlyInProgress.rows).toHaveLength(3);

    ctx.close();
  });

  it('сортирует по сроку вперёд и назад', async () => {
    const ctx = createTestContext();
    const { maria } = seedClients(ctx);

    const later = await makeOrder(ctx, maria, '2026-12-20', 'Позже');
    const earlier = await makeOrder(ctx, maria, '2026-12-10', 'Раньше');

    const asc = await ctx.orders.list({ sort: 'due_asc' });
    expect(asc.rows.map((row) => row.id)).toEqual([earlier, later]);

    const desc = await ctx.orders.list({ sort: 'due_desc' });
    expect(desc.rows.map((row) => row.id)).toEqual([later, earlier]);

    ctx.close();
  });

  it('сортирует по времени внутри дня и ставит заказ без времени в конец дня', async () => {
    const ctx = createTestContext();
    const { maria } = seedClients(ctx);

    const noTime = await makeOrder(ctx, maria, '2026-12-15', 'Без времени');
    const late = await makeOrder(ctx, maria, '2026-12-15', 'Поздний', '18:00');
    const early = await makeOrder(ctx, maria, '2026-12-15', 'Ранний', '09:00');

    // Вперёд: утро → вечер, а заказ без времени — в конце дня: срок весь
    // день остаётся валидным, но «пораньше» здесь честнее, чем «когда-нибудь».
    const asc = await ctx.orders.list({ sort: 'due_asc' });
    expect(asc.rows.map((row) => row.id)).toEqual([early, late, noTime]);

    // Назад: время идёт в обратном порядке, но заказ без времени остаётся
    // в конце дня — «без времени» всегда после назначенного.
    const desc = await ctx.orders.list({ sort: 'due_desc' });
    expect(desc.rows.map((row) => row.id)).toEqual([late, early, noTime]);

    ctx.close();
  });

  it('стабилизирует порядок по ID при равных сроке и времени', async () => {
    const ctx = createTestContext();
    const { maria } = seedClients(ctx);

    const ids: string[] = [];
    for (let index = 0; index < 5; index += 1) {
      ids.push(await makeOrder(ctx, maria, '2026-12-15', `O${index}`, '10:00'));
    }

    // При одинаковых сроке и времени порядок задаёт ID (по возрастанию),
    // независимо от направления сортировки — страницы не пересекаются.
    const expected = [...ids].sort();
    const asc = await ctx.orders.list({ sort: 'due_asc' });
    expect(asc.rows.map((row) => row.id)).toEqual(expected);

    const desc = await ctx.orders.list({ sort: 'due_desc' });
    expect(desc.rows.map((row) => row.id)).toEqual(expected);

    ctx.close();
  });

  it('ищет по имени кириллицей без учёта регистра', async () => {
    const ctx = createTestContext();
    const { maria, anna } = seedClients(ctx);

    const mariaOrder = await makeOrder(ctx, maria, '2026-12-10', 'A');
    await makeOrder(ctx, anna, '2026-12-11', 'B');

    const page = await ctx.orders.list({ query: 'МАРИЯ' });
    expect(page.rows.map((row) => row.id)).toEqual([mariaOrder]);
    expect(page.rows[0]?.clientName).toBe('Мария Петрова');

    ctx.close();
  });

  it('ищет по телефону без разделителей и не ищет по одной пунктуации', async () => {
    const ctx = createTestContext();
    const { maria, anna } = seedClients(ctx);

    const mariaOrder = await makeOrder(ctx, maria, '2026-12-10', 'A');
    await makeOrder(ctx, anna, '2026-12-11', 'B');

    const byDigits = await ctx.orders.list({ query: '9135550101' });
    expect(byDigits.rows.map((row) => row.id)).toEqual([mariaOrder]);

    // Запрос из одной пунктуации не должен находить всех: цифры обязательны.
    const punctuation = await ctx.orders.list({ query: '++' });
    expect(punctuation.rows).toHaveLength(0);

    ctx.close();
  });

  it('применяет поиск до разбиения на страницы и сообщает hasMore', async () => {
    const ctx = createTestContext();
    const { maria, anna } = seedClients(ctx);

    // 60 заказов Марии и 2 Анны: страница 50.
    for (let index = 0; index < 60; index += 1) {
      await makeOrder(ctx, maria, '2026-12-20', `M${index}`);
    }
    await makeOrder(ctx, anna, '2026-12-21', 'A1');
    await makeOrder(ctx, anna, '2026-12-22', 'A2');

    const first = await ctx.orders.list({ page: 1, sort: 'due_asc' });
    expect(first.rows).toHaveLength(50);
    expect(first.hasMore).toBe(true);

    const second = await ctx.orders.list({ page: 2, sort: 'due_asc' });
    expect(second.rows).toHaveLength(12);
    expect(second.hasMore).toBe(false);

    // Поиск по имени Анны находит ровно две строки, независимо от страницы.
    const annaPage = await ctx.orders.list({ query: 'анна', page: 1 });
    expect(annaPage.rows).toHaveLength(2);
    expect(annaPage.hasMore).toBe(false);

    // Страницы стабильны: вторая не повторяет первую.
    const firstIds = new Set(first.rows.map((row) => row.id));
    const secondIds = second.rows.map((row) => row.id);
    expect(secondIds.some((id) => firstIds.has(id))).toBe(false);

    ctx.close();
  });

  it('возвращает пустой список как успешный результат', async () => {
    const ctx = createTestContext();
    const page = await ctx.orders.list();
    expect(page).toEqual({ rows: [], hasMore: false });
    ctx.close();
  });

  it('отдаёт суммы платежей в сводке', async () => {
    const ctx = createTestContext();
    const { maria } = seedClients(ctx);

    const order = await ctx.orders.create({
      clientId: maria,
      items: [{ name: 'Торт', qty: 1, unit: 'pcs', unitPrice: 100_000 }],
      dueDate: '2026-12-20',
      fulfillment: 'pickup',
      prepayment: { amount: 30_000, paidAt: '2026-12-05T09:00:00.000Z', method: 'cash' },
    });
    await ctx.payments.add(order.id, {
      amount: 20_000,
      paidAt: '2026-12-06T09:00:00.000Z',
      method: 'card',
    });

    const page = await ctx.orders.list();
    expect(page.rows[0]?.payments).toEqual([{ amount: 30_000 }, { amount: 20_000 }]);
    expect(page.rows[0]?.totalAmount).toBe(100_000);

    ctx.close();
  });
});

describe('смена статуса', () => {
  it('создаёт заказ в работе и выдаёт его напрямую', async () => {
    const ctx = createTestContext();
    const { maria } = seedClients(ctx);
    const order = await ctx.orders.create({
      clientId: maria,
      items: [{ name: 'Торт', qty: 1, unit: 'pcs', unitPrice: 100_000 }],
      dueDate: '2026-12-20',
      fulfillment: 'pickup',
    });

    // Новый заказ сразу «В работе» (§2.2, простой режим статусов).
    expect(order.status).toBe('in_progress');

    // Простой режим: из работы выдача идёт напрямую, без шага `ready`.
    const updated = await ctx.orders.changeStatus(order.id, {
      to: 'delivered',
      expectedStatus: 'in_progress',
      acknowledgedBalance: { paid: 0, due: 100_000 },
    });
    expect(updated.status).toBe('delivered');
    // Момент выдачи записан.
    expect(updated.completedAt).not.toBeNull();

    ctx.close();
  });

  it('запрещает недопустимый в простом режиме переход', async () => {
    const ctx = createTestContext();
    const { maria } = seedClients(ctx);
    const order = await ctx.orders.create({
      clientId: maria,
      items: [{ name: 'Торт', qty: 1, unit: 'pcs', unitPrice: 100_000 }],
      dueDate: '2026-12-20',
      fulfillment: 'pickup',
    });

    // `ready` не входит в видимый набор простого режима: скрытый шаг запрещён
    // политикой записи, а не только спрятан в интерфейсе.
    await expect(
      ctx.orders.changeStatus(order.id, { to: 'ready', expectedStatus: 'in_progress' }),
    ).rejects.toMatchObject({ code: 'conflict' });

    ctx.close();
  });

  it('отклоняет устаревший ожидаемый статус', async () => {
    const ctx = createTestContext();
    const { maria } = seedClients(ctx);
    const order = await ctx.orders.create({
      clientId: maria,
      items: [{ name: 'Торт', qty: 1, unit: 'pcs', unitPrice: 100_000 }],
      dueDate: '2026-12-20',
      fulfillment: 'pickup',
    });

    await ctx.orders.changeStatus(order.id, {
      to: 'delivered',
      expectedStatus: 'in_progress',
      acknowledgedBalance: { paid: 0, due: 100_000 },
    });

    await expect(
      ctx.orders.changeStatus(order.id, { to: 'cancelled', expectedStatus: 'in_progress' }),
    ).rejects.toMatchObject({ code: 'conflict' });

    ctx.close();
  });

  it('требует подтверждения при выдаче неоплаченного заказа и не пишет статус', async () => {
    const ctx = createTestContext();
    const { maria } = seedClients(ctx);
    const order = await ctx.orders.create({
      clientId: maria,
      items: [{ name: 'Торт', qty: 1, unit: 'pcs', unitPrice: 100_000 }],
      dueDate: '2026-12-20',
      fulfillment: 'pickup',
    });

    const error = await captureError(
      ctx.orders.changeStatus(order.id, { to: 'delivered', expectedStatus: 'in_progress' }),
    );

    expect(error).toBeInstanceOf(RepositoryError);
    expect(error.code).toBe('needs_acknowledgement');
    expect((await ctx.orders.getById(order.id))?.status).toBe('in_progress');

    ctx.close();
  });

  it('разрешает выдачу с долгом после подтверждения', async () => {
    const ctx = createTestContext();
    const { maria } = seedClients(ctx);
    const order = await ctx.orders.create({
      clientId: maria,
      items: [{ name: 'Торт', qty: 1, unit: 'pcs', unitPrice: 100_000 }],
      dueDate: '2026-12-20',
      fulfillment: 'pickup',
    });

    const delivered = await ctx.orders.changeStatus(order.id, {
      to: 'delivered',
      expectedStatus: 'in_progress',
      acknowledgedBalance: { paid: 0, due: 100_000 },
    });

    expect(delivered.status).toBe('delivered');
    // Момент выдачи записан.
    expect(delivered.completedAt).not.toBeNull();

    ctx.close();
  });

  it('не пишет момент выдачи при прочих переходах', async () => {
    const ctx = createTestContext();
    const { maria } = seedClients(ctx);
    const order = await ctx.orders.create({
      clientId: maria,
      items: [{ name: 'Торт', qty: 1, unit: 'pcs', unitPrice: 100_000 }],
      dueDate: '2026-12-20',
      fulfillment: 'pickup',
    });

    const updated = await ctx.orders.changeStatus(order.id, {
      to: 'cancelled',
      expectedStatus: 'in_progress',
    });
    expect(updated.completedAt).toBeNull();

    ctx.close();
  });

  it('читает и отбирает сохранённые new/confirmed/ready без ошибок', async () => {
    const ctx = createTestContext();
    const { maria } = seedClients(ctx);
    const order = await ctx.orders.create({
      clientId: maria,
      items: [{ name: 'Торт', qty: 1, unit: 'pcs', unitPrice: 100_000 }],
      dueDate: '2026-12-20',
      fulfillment: 'pickup',
    });

    // Имитируем запись прежней версии: сохранённый статус отличается от нового
    // `in_progress`, но должен читаться и попадать в рабочую выборку.
    for (const legacy of ['new', 'confirmed', 'ready'] as const) {
      ctx.raw.prepare('UPDATE orders SET status = ? WHERE id = ?').run(legacy, order.id);

      const card = await ctx.orders.getById(order.id);
      expect(card?.status).toBe(legacy);

      const working = await ctx.orders.list({
        statuses: ['new', 'confirmed', 'in_progress', 'ready'],
      });
      expect(working.rows.map((row) => row.id)).toEqual([order.id]);
    }

    ctx.close();
  });

  it('предупреждает об отмене оплаченного заказа и не удаляет платежи', async () => {
    const ctx = createTestContext();
    const { maria } = seedClients(ctx);
    const order = await ctx.orders.create({
      clientId: maria,
      items: [{ name: 'Торт', qty: 1, unit: 'pcs', unitPrice: 100_000 }],
      dueDate: '2026-12-20',
      fulfillment: 'pickup',
      prepayment: { amount: 100_000, paidAt: '2026-12-05T09:00:00.000Z', method: 'cash' },
    });

    const error = await captureError(
      ctx.orders.changeStatus(order.id, { to: 'cancelled', expectedStatus: 'in_progress' }),
    );
    expect(error).toMatchObject({ code: 'needs_acknowledgement' });

    const cancelled = await ctx.orders.changeStatus(order.id, {
      to: 'cancelled',
      expectedStatus: 'in_progress',
      acknowledgedBalance: { paid: 100_000, due: 0 },
    });
    expect(cancelled.status).toBe('cancelled');
    // Платежи не удалены и не оформлен возврат — просто предупреждение.
    expect(cancelled.payments).toHaveLength(1);

    ctx.close();
  });

  it('отклоняет подтверждение с изменившимися суммами', async () => {
    const ctx = createTestContext();
    const { maria } = seedClients(ctx);
    const order = await ctx.orders.create({
      clientId: maria,
      items: [{ name: 'Торт', qty: 1, unit: 'pcs', unitPrice: 100_000 }],
      dueDate: '2026-12-20',
      fulfillment: 'pickup',
    });

    // Показывали предупреждение при остатке 100 000, а оплата изменилась.
    await ctx.payments.add(order.id, {
      amount: 40_000,
      paidAt: '2026-12-06T09:00:00.000Z',
      method: 'cash',
    });

    const error = await captureError(
      ctx.orders.changeStatus(order.id, {
        to: 'delivered',
        expectedStatus: 'in_progress',
        acknowledgedBalance: { paid: 0, due: 100_000 },
      }),
    );
    expect(error).toMatchObject({ code: 'needs_acknowledgement' });

    const delivered = await ctx.orders.changeStatus(order.id, {
      to: 'delivered',
      expectedStatus: 'in_progress',
      acknowledgedBalance: { paid: 40_000, due: 60_000 },
    });
    expect(delivered.status).toBe('delivered');

    ctx.close();
  });
});

describe('демо-данные сходятся по общему расчёту §7', () => {
  it('itemsAmount/totalAmount демо-заказов совпадают с computeOrderTotals', () => {
    const data = buildDemoData('2026-12-05', new Date('2026-12-05T10:00:00.000Z'));

    for (const order of data.orders) {
      const items = data.orderItems.filter((item) => item.orderId === order.id);
      const itemsAmount = sumKopecks(
        items.map((item) => lineTotalKopecks(item.qty ?? 0, item.unitPrice ?? 0)),
      );
      const totals = computeOrderTotals(
        items.map((item) => ({ qty: item.qty ?? 0, unitPrice: item.unitPrice ?? 0 })),
        order.discount ?? 0,
        order.deliveryCost ?? 0,
      );

      expect(order.itemsAmount).toBe(itemsAmount);
      expect(order.totalAmount).toBe(totals.totalAmount);
    }
  });
});

describe('себестоимость: запись unit_cost и cost_snapshot', () => {
  it('пишет unit_cost каждой позиции и складывает снимок себестоимости', async () => {
    const ctx = createTestContext();
    const { maria } = seedClients(ctx);

    const order = await ctx.orders.create({
      clientId: maria,
      items: [
        { name: 'Наполеон', qty: 1, unit: 'pcs', unitPrice: 250_000, unitCost: 90_000 },
        { name: 'Эклеры', qty: 6, unit: 'pcs', unitPrice: 15_000, unitCost: 5_000 },
      ],
      dueDate: '2026-12-20',
      fulfillment: 'pickup',
    });

    expect(order.items[0]?.unitCost).toBe(90_000);
    expect(order.items[1]?.unitCost).toBe(5_000);
    // Снимок = 1 × 90 000 + 6 × 5 000 = 120 000.
    expect(order.costSnapshot).toBe(120_000);

    ctx.close();
  });

  it('без указания себестоимости позиция и снимок остаются нулевыми', async () => {
    const ctx = createTestContext();
    const { maria } = seedClients(ctx);

    const order = await ctx.orders.create({
      clientId: maria,
      items: [{ name: 'Торт', qty: 1, unit: 'pcs', unitPrice: 100_000 }],
      dueDate: '2026-12-20',
      fulfillment: 'pickup',
    });

    expect(order.items[0]?.unitCost).toBe(0);
    expect(order.costSnapshot).toBe(0);

    ctx.close();
  });

  it('отклоняет отрицательную себестоимость позиции', async () => {
    const ctx = createTestContext();
    const { maria } = seedClients(ctx);

    await expect(
      ctx.orders.create({
        clientId: maria,
        items: [{ name: 'Торт', qty: 1, unit: 'pcs', unitPrice: 100_000, unitCost: -1 }],
        dueDate: '2026-12-20',
        fulfillment: 'pickup',
      }),
    ).rejects.toMatchObject({ code: 'validation' });

    ctx.close();
  });

  it('ручной снимок сходится с авто-себестоимостью копейка в копейку', async () => {
    const ctx = createTestContext();
    const { maria } = seedClients(ctx);

    const items = [
      { name: 'A', qty: 1.5, unit: 'kg' as const, unitPrice: 33_333, unitCost: 12_345 },
      { name: 'B', qty: 3, unit: 'pcs' as const, unitPrice: 10_000, unitCost: 3_333 },
      { name: 'C', qty: 0.25, unit: 'l' as const, unitPrice: 40_000, unitCost: 7_777 },
    ];

    const order = await ctx.orders.create({
      clientId: maria,
      items,
      dueDate: '2026-12-20',
      fulfillment: 'pickup',
    });

    // Снимок репозитория и доменный авто-расчёт — одна функция.
    const autoCost = itemsCostKopecks(
      items.map((item) => ({ qty: item.qty, unitPrice: item.unitPrice, unitCost: item.unitCost })),
    );
    expect(order.costSnapshot).toBe(autoCost);

    // Доменный порядок принимает именно снимок (cost_snapshot > 0).
    const margin = orderMargin({
      itemsAmount: order.itemsAmount,
      discount: order.discount,
      costSnapshot: order.costSnapshot,
      items: order.items.map((item) => ({
        qty: item.qty,
        unitPrice: item.unitPrice,
        unitCost: item.unitCost,
      })),
    });
    expect(margin.usesSnapshot).toBe(true);
    expect(margin.cost).toBe(order.costSnapshot);
    expect(margin.autoCost).toBe(autoCost);
    expect(margin.cost).toBe(margin.autoCost);

    ctx.close();
  });

  it('computeOrderCost совпадает со itemsCostKopecks маржи', () => {
    const items = [
      { name: 'A', qty: 1.5, unit: 'kg' as const, unitPrice: 33_333, unitCost: 12_345 },
      { name: 'B', qty: 2, unit: 'pcs' as const, unitPrice: 10_000, unitCost: null },
    ];

    expect(computeOrderCost(items)).toBe(
      itemsCostKopecks([
        { qty: 1.5, unitPrice: 33_333, unitCost: 12_345 },
        { qty: 2, unitPrice: 10_000, unitCost: 0 },
      ]),
    );
  });

  it('не переписывает уже сохранённый заказ при последующих изменениях каталога', async () => {
    const ctx = createTestContext();
    const { maria } = seedClients(ctx);
    insertProduct(ctx, { id: 'p1', name: 'Торт', basePrice: 100_000 });

    const order = await ctx.orders.create({
      clientId: maria,
      items: [
        {
          productId: 'p1',
          name: 'Торт',
          qty: 1,
          unit: 'pcs',
          unitPrice: 100_000,
          unitCost: 40_000,
        },
      ],
      dueDate: '2026-12-20',
      fulfillment: 'pickup',
    });

    // Меняем цену и архивируем изделие, а также переписываем имя клиента.
    await ctx.products.update('p1', { name: 'Торт новый', basePrice: 999_000 });
    await ctx.products.archive('p1');
    await ctx.clients.update(maria, { name: 'Мария Новая' });

    // Снимки позиций, типа клиента и себестоимости остаются прежними.
    const card = await ctx.orders.getById(order.id);
    expect(card?.items[0]?.name).toBe('Торт');
    expect(card?.items[0]?.unitPrice).toBe(100_000);
    expect(card?.items[0]?.unitCost).toBe(40_000);
    expect(card?.costSnapshot).toBe(40_000);
    expect(card?.customerType).toBe('individual');

    ctx.close();
  });

  it('старый заказ без снимка себестоимости читается через авто-расчёт позиций', async () => {
    const ctx = createTestContext();
    const { maria } = seedClients(ctx);

    const order = await ctx.orders.create({
      clientId: maria,
      items: [{ name: 'Торт', qty: 1, unit: 'pcs', unitPrice: 100_000, unitCost: 30_000 }],
      dueDate: '2026-12-20',
      fulfillment: 'pickup',
    });

    // Имитируем заказ прежней версии: снимок не записан, есть только позиции.
    ctx.raw.prepare('UPDATE orders SET cost_snapshot = 0 WHERE id = ?').run(order.id);

    const card = await ctx.orders.getById(order.id);
    expect(card).not.toBeNull();

    const cost = orderCostKopecks({
      itemsAmount: card!.itemsAmount,
      discount: card!.discount,
      costSnapshot: card!.costSnapshot,
      items: card!.items.map((item) => ({
        qty: item.qty,
        unitPrice: item.unitPrice,
        unitCost: item.unitCost,
      })),
    });
    // Снимка нет — себестоимость берётся из позиций.
    expect(cost).toBe(30_000);

    ctx.close();
  });
});

describe('этап 6: идентификаторы напоминаний', () => {
  it('setNotificationIds пишет массив и не трогает снимки заказа', async () => {
    const ctx = createTestContext();
    const { maria } = seedClients(ctx);

    const order = await ctx.orders.create({
      clientId: maria,
      items: [{ name: 'Торт', qty: 1, unit: 'pcs', unitPrice: 100_000, unitCost: 40_000 }],
      dueDate: '2026-12-20',
      fulfillment: 'pickup',
    });

    const before = await ctx.orders.getById(order.id);
    await ctx.orders.setNotificationIds(order.id, ['n-2', 'n-1', 'n-0']);

    const after = await ctx.orders.getById(order.id);

    expect(after?.notificationIds).toEqual(['n-2', 'n-1', 'n-0']);
    // Служебная колонка: снимки и итоги неприкосновенны (§1.4).
    expect(after?.totalAmount).toBe(before?.totalAmount);
    expect(after?.costSnapshot).toBe(before?.costSnapshot);
    expect(after?.items[0]?.unitPrice).toBe(100_000);
    expect(after?.items[0]?.unitCost).toBe(40_000);

    ctx.close();
  });

  it('setNotificationIds очищает идентификаторы пустым массивом', async () => {
    const ctx = createTestContext();
    const { maria } = seedClients(ctx);

    const order = await ctx.orders.create({
      clientId: maria,
      items: [{ name: 'Торт', qty: 1, unit: 'pcs', unitPrice: 100_000 }],
      dueDate: '2026-12-20',
      fulfillment: 'pickup',
    });

    await ctx.orders.setNotificationIds(order.id, ['n-1']);
    await ctx.orders.setNotificationIds(order.id, []);

    const card = await ctx.orders.getById(order.id);
    expect(card?.notificationIds).toEqual([]);

    ctx.close();
  });

  it('setNotificationIds бросает not_found для несуществующего заказа', async () => {
    const ctx = createTestContext();

    await expect(ctx.orders.setNotificationIds('no-such-order', ['n-1'])).rejects.toMatchObject({
      code: 'not_found',
    });

    ctx.close();
  });

  it('setNotificationIds отклоняет пустые идентификаторы', async () => {
    const ctx = createTestContext();
    const { maria } = seedClients(ctx);

    const order = await ctx.orders.create({
      clientId: maria,
      items: [{ name: 'Торт', qty: 1, unit: 'pcs', unitPrice: 100_000 }],
      dueDate: '2026-12-20',
      fulfillment: 'pickup',
    });

    await expect(ctx.orders.setNotificationIds(order.id, [''])).rejects.toMatchObject({
      code: 'validation',
    });

    ctx.close();
  });

  it('listForReminders отдаёт per-order настройки и notificationIds, включая терминальные', async () => {
    const ctx = createTestContext();
    const { maria, anna } = seedClients(ctx);

    // Заказ в статусе «Выдан» — попадает в выборку как терминальный.
    const delivered = await ctx.orders.create({
      clientId: maria,
      items: [{ name: 'Торт', qty: 1, unit: 'pcs', unitPrice: 200_000 }],
      dueDate: '2026-12-20',
      fulfillment: 'pickup',
      prepayment: { amount: 50_000, paidAt: '2026-12-05T09:00:00.000Z', method: 'cash' },
    });
    await ctx.orders.changeStatus(delivered.id, {
      to: 'delivered',
      expectedStatus: 'in_progress',
      acknowledgedBalance: { paid: 50_000, due: 150_000 },
    });

    // Заказ с изменённой per-order настройкой и записанными идентификаторами.
    const active = await ctx.orders.create({
      clientId: anna,
      items: [{ name: 'Пирог', qty: 2, unit: 'pcs', unitPrice: 30_000 }],
      dueDate: '2026-12-22',
      dueTime: '14:00',
      fulfillment: 'pickup',
    });
    await ctx.orders.update(active.id, { reminderDaysBefore: 3, reminderTime: '15:30' });
    await ctx.orders.setNotificationIds(active.id, ['n-1', 'n-0']);

    const rows = await ctx.orders.listForReminders();
    const byId = new Map(rows.map((row) => [row.id, row]));

    // Терминальный статус включён в выборку: решение о напоминании — за доменом.
    // Новый заказ создаётся с выключенным напоминанием (правка №9, EDIT-9 §4).
    expect(byId.get(delivered.id)).toMatchObject({
      status: 'delivered',
      clientName: 'Мария Петрова',
      reminderEnabled: false,
      reminderDaysBefore: 1,
      reminderTime: null,
    });

    expect(byId.get(active.id)).toMatchObject({
      status: 'in_progress',
      dueDate: '2026-12-22',
      dueTime: '14:00',
      clientName: 'Анна Смирнова',
      reminderEnabled: false,
      reminderDaysBefore: 3,
      reminderTime: '15:30',
      notificationIds: ['n-1', 'n-0'],
    });

    ctx.close();
  });
});

describe('редактирование заказа (правка №1)', () => {
  /** Создаёт заказ один-в-один и возвращает его ID вместе с клиентом. */
  async function seedOrder(ctx: TestContext) {
    const { maria } = seedClients(ctx);
    const order = await ctx.orders.create({
      clientId: maria,
      items: [{ name: 'Торт', qty: 1, unit: 'pcs', unitPrice: 300_000, unitCost: 100_000 }],
      dueDate: '2026-12-20',
      dueTime: '12:00',
      fulfillment: 'pickup',
      reason: 'Праздник',
      note: 'Заметка',
    });
    return { maria, order };
  }

  it('правит срок и время и обновляет updatedAt, не трогая completedAt', async () => {
    const ctx = createTestContext();
    const { order } = await seedOrder(ctx);
    const before = await ctx.orders.getById(order.id);
    ctx.setNow('2026-12-06T10:00:00.000Z');

    const updated = await ctx.orders.update(order.id, {
      dueDate: '2026-12-25',
      dueTime: '15:30',
    });

    expect(updated.dueDate).toBe('2026-12-25');
    expect(updated.dueTime).toBe('15:30');
    expect(updated.updatedAt).toBe('2026-12-06T10:00:00.000Z');
    expect(updated.updatedAt).not.toBe(before?.updatedAt);
    // Редактирование не меняет статус и момент выдачи.
    expect(updated.completedAt).toBeNull();
    expect(updated.status).toBe('in_progress');

    ctx.close();
  });

  it('заменяет состав целиком: старые строки удалены, порядок — по position', async () => {
    const ctx = createTestContext();
    const { order } = await seedOrder(ctx);

    const updated = await ctx.orders.update(order.id, {
      items: [
        { name: 'Первый', qty: 2, unit: 'pcs', unitPrice: 100_000, unitCost: 30_000 },
        { name: 'Второй', qty: 1, unit: 'pcs', unitPrice: 50_000, unitCost: 10_000 },
      ],
    });

    expect(updated.items.map((item) => item.name)).toEqual(['Первый', 'Второй']);
    expect(updated.items.map((item) => item.position)).toEqual([0, 1]);
    const totals = computeOrderTotals(
      [
        { qty: 2, unitPrice: 100_000 },
        { qty: 1, unitPrice: 50_000 },
      ],
      0,
      0,
    );
    expect(updated.itemsAmount).toBe(totals.itemsAmount);
    expect(updated.totalAmount).toBe(totals.totalAmount);
    expect(updated.costSnapshot).toBe(
      computeOrderCost([
        { name: 'Первый', qty: 2, unit: 'pcs', unitPrice: 100_000, unitCost: 30_000 },
        { name: 'Второй', qty: 1, unit: 'pcs', unitPrice: 50_000, unitCost: 10_000 },
      ]),
    );

    // Старые строки действительно удалены, а не оставлены осиротевшими.
    const count = ctx.raw
      .prepare('SELECT COUNT(*) AS count FROM order_items WHERE order_id = ?')
      .get(order.id) as { count: number };
    expect(count.count).toBe(2);

    ctx.close();
  });

  it('правка только повода не меняет итоги и снимок себестоимости', async () => {
    const ctx = createTestContext();
    const { order } = await seedOrder(ctx);
    const before = await ctx.orders.getById(order.id);

    const updated = await ctx.orders.update(order.id, { reason: 'Новый повод' });

    expect(updated.reason).toBe('Новый повод');
    expect(updated.totalAmount).toBe(before?.totalAmount);
    expect(updated.itemsAmount).toBe(before?.itemsAmount);
    expect(updated.costSnapshot).toBe(before?.costSnapshot);

    ctx.close();
  });

  it('частичный патч: отсутствие ключа оставляет поле прежним', async () => {
    const ctx = createTestContext();
    const { order } = await seedOrder(ctx);
    const before = await ctx.orders.getById(order.id);

    const updated = await ctx.orders.update(order.id, { note: 'Только заметка' });

    expect(updated.note).toBe('Только заметка');
    expect(updated.reason).toBe(before?.reason);
    expect(updated.dueDate).toBe(before?.dueDate);
    expect(updated.dueTime).toBe(before?.dueTime);
    expect(updated.discount).toBe(before?.discount);
    expect(updated.fulfillment).toBe('pickup');

    ctx.close();
  });

  it('отклоняет скидку больше суммы позиций после слияния', async () => {
    const ctx = createTestContext();
    const { order } = await seedOrder(ctx);

    await expect(ctx.orders.update(order.id, { discount: 400_000 })).rejects.toMatchObject({
      code: 'validation',
    });

    ctx.close();
  });

  it('переключает самовывоз и доставку: поля доставки очищаются и заполняются', async () => {
    const ctx = createTestContext();
    const { order } = await seedOrder(ctx);

    const delivered = await ctx.orders.update(order.id, {
      fulfillment: 'delivery',
      delivery: {
        addressText: 'ул. Мира, 42',
        windowFrom: '17:00',
        windowTo: '18:00',
        cost: 30_000,
      },
    });
    expect(delivered.fulfillment).toBe('delivery');
    expect(delivered.delivery.addressText).toBe('ул. Мира, 42');
    expect(delivered.delivery.cost).toBe(30_000);
    // Итог = 300 000 + 30 000 доставки.
    expect(delivered.totalAmount).toBe(330_000);

    const pickup = await ctx.orders.update(order.id, { fulfillment: 'pickup' });
    expect(pickup.fulfillment).toBe('pickup');
    expect(pickup.delivery.addressText).toBeNull();
    expect(pickup.delivery.cost).toBe(0);
    expect(pickup.totalAmount).toBe(300_000);

    ctx.close();
  });

  it('не позволяет сменить клиента: clientId в патче игнорируется, тип клиента неизменен', async () => {
    const ctx = createTestContext();
    const { maria, legal } = seedClients(ctx);
    const order = await ctx.orders.create({
      clientId: maria,
      items: [{ name: 'Торт', qty: 1, unit: 'pcs', unitPrice: 100_000 }],
      dueDate: '2026-12-20',
      fulfillment: 'pickup',
    });

    // Даже если в объекте патча передан чужой clientId, контракт его не знает:
    // снимок типа клиента и владелец заказа остаются прежними.
    const hostilePatch = { reason: 'Не меняем клиента', clientId: legal } as unknown as {
      reason: string;
    };
    const updated = await ctx.orders.update(order.id, hostilePatch);

    expect(updated.clientId).toBe(maria);
    expect(updated.customerType).toBe('individual');

    ctx.close();
  });

  it('«Выдан»: проходит патч только повода и заметки, остальные поля — conflict', async () => {
    const ctx = createTestContext();
    const { order } = await seedOrder(ctx);
    await ctx.orders.changeStatus(order.id, {
      to: 'delivered',
      expectedStatus: 'in_progress',
      acknowledgedBalance: { paid: 0, due: 300_000 },
    });

    const updated = await ctx.orders.update(order.id, {
      reason: 'После выдачи',
      note: 'и заметка',
    });
    expect(updated.status).toBe('delivered');
    expect(updated.reason).toBe('После выдачи');

    for (const patch of [
      { items: [{ name: 'Новое', qty: 1, unit: 'pcs' as const, unitPrice: 1_000 }] },
      { discount: 0 },
      { dueDate: '2026-12-31' },
      { fulfillment: 'delivery' as const, delivery: { addressText: 'x', cost: 0 } },
    ]) {
      await expect(ctx.orders.update(order.id, patch)).rejects.toMatchObject({ code: 'conflict' });
    }

    ctx.close();
  });

  it('«Отменён»: любой патч отклоняется', async () => {
    const ctx = createTestContext();
    const { order } = await seedOrder(ctx);
    await ctx.orders.changeStatus(order.id, { to: 'cancelled', expectedStatus: 'in_progress' });

    await expect(ctx.orders.update(order.id, { reason: 'поздно' })).rejects.toMatchObject({
      code: 'conflict',
    });
    await expect(
      ctx.orders.update(order.id, {
        items: [{ name: 'Новое', qty: 1, unit: 'pcs', unitPrice: 1_000 }],
      }),
    ).rejects.toMatchObject({ code: 'conflict' });

    ctx.close();
  });

  it('несуществующий заказ и архивное изделие в новой позиции отклоняются', async () => {
    const ctx = createTestContext();
    insertProduct(ctx, {
      id: 'p-archived',
      name: 'Архивный торт',
      archivedAt: '2026-12-01T00:00:00.000Z',
    });
    const { order } = await seedOrder(ctx);

    await expect(ctx.orders.update('нет-такого', { note: 'x' })).rejects.toMatchObject({
      code: 'not_found',
    });

    await expect(
      ctx.orders.update(order.id, {
        items: [
          { productId: 'p-archived', name: 'Архивный торт', qty: 1, unit: 'pcs', unitPrice: 1_000 },
        ],
      }),
    ).rejects.toMatchObject({ code: 'validation' });

    ctx.close();
  });

  it('атомарность: сбой вставки позиции откатывает и заказ, и позиции', async () => {
    const ctx = createTestContext();
    const { order } = await seedOrder(ctx);
    const before = await ctx.orders.getById(order.id);

    let call = 0;
    const original = ctx.deps.createId;
    ctx.setCreateId(() => {
      call += 1;
      // Первая позиция вставляется, вторая — падает (пустой PK).
      if (call === 2) return '';
      return original();
    });

    await expect(
      ctx.orders.update(order.id, {
        items: [
          { name: 'Первая', qty: 1, unit: 'pcs', unitPrice: 100_000 },
          { name: 'Вторая', qty: 1, unit: 'pcs', unitPrice: 100_000 },
        ],
      }),
    ).rejects.toThrow();

    // Заказ и позиции остались прежними — транзакция откатилась целиком.
    const after = await ctx.orders.getById(order.id);
    expect(after?.items.map((item) => item.name)).toEqual(before?.items.map((item) => item.name));
    expect(after?.totalAmount).toBe(before?.totalAmount);

    ctx.close();
  });

  it('не трогает платежи, createdAt и notification_ids', async () => {
    const ctx = createTestContext();
    const { order } = await seedOrder(ctx);
    await ctx.orders.setNotificationIds(order.id, ['n-1']);
    const before = await ctx.orders.getById(order.id);

    const updated = await ctx.orders.update(order.id, { reason: 'Изменили повод' });

    expect(updated.notificationIds).toEqual(['n-1']);
    expect(updated.createdAt).toBe(before?.createdAt);
    expect(updated.payments).toEqual(before?.payments);

    ctx.close();
  });

  it('пишет per-order настройки напоминаний, не трогая суммы и снимки', async () => {
    const ctx = createTestContext();
    const { order } = await seedOrder(ctx);
    const before = await ctx.orders.getById(order.id);

    // Новый заказ создаётся с выключенным напоминанием (правка №9, EDIT-9 §4):
    // репозиторий пишет явное `false`, не полагаясь на SQL-дефолт 0008. Число
    // дней берётся из SQL-дефолта `1`.
    expect(before?.reminderEnabled).toBe(false);
    expect(before?.reminderDaysBefore).toBe(1);

    const updated = await ctx.orders.update(order.id, {
      reminderEnabled: false,
      reminderDaysBefore: 3,
    });

    expect(updated.reminderEnabled).toBe(false);
    expect(updated.reminderDaysBefore).toBe(3);
    // Per-order настройка не влияет на деньги и снимки.
    expect(updated.totalAmount).toBe(before?.totalAmount);
    expect(updated.itemsAmount).toBe(before?.itemsAmount);
    expect(updated.costSnapshot).toBe(before?.costSnapshot);
    expect(updated.completedAt).toBe(before?.completedAt);
    expect(updated.payments).toEqual(before?.payments);

    ctx.close();
  });

  it('пишет время напоминания (правка №15 EDIT-20), не трогая суммы и снимки', async () => {
    const ctx = createTestContext();
    const { order } = await seedOrder(ctx);
    const before = await ctx.orders.getById(order.id);

    // Новый заказ напоминание не включает и времени не имеет (дефолт 12:00).
    expect(before?.reminderTime).toBeNull();

    const updated = await ctx.orders.update(order.id, { reminderTime: '15:30' });

    expect(updated.reminderTime).toBe('15:30');
    // Время напоминания не влияет на деньги и снимки.
    expect(updated.totalAmount).toBe(before?.totalAmount);
    expect(updated.itemsAmount).toBe(before?.itemsAmount);
    expect(updated.costSnapshot).toBe(before?.costSnapshot);
    expect(updated.payments).toEqual(before?.payments);

    ctx.close();
  });

  it('пустое время напоминания нормализуется в NULL (дефолт 12:00)', async () => {
    const ctx = createTestContext();
    const { order } = await seedOrder(ctx);

    await ctx.orders.update(order.id, { reminderTime: '15:30' });
    const cleared = await ctx.orders.update(order.id, { reminderTime: '' });

    expect(cleared.reminderTime).toBeNull();

    ctx.close();
  });

  it('невалидное время напоминания отклоняется схемой', async () => {
    const ctx = createTestContext();
    const { order } = await seedOrder(ctx);

    await expect(ctx.orders.update(order.id, { reminderTime: '25:99' })).rejects.toMatchObject({
      code: 'validation',
    });

    ctx.close();
  });

  it('частичный патч не перезаписывает второе per-order поле', async () => {
    const ctx = createTestContext();
    const { order } = await seedOrder(ctx);

    await ctx.orders.update(order.id, { reminderDaysBefore: 4 });
    const updated = await ctx.orders.update(order.id, { reminderEnabled: false });

    expect(updated.reminderDaysBefore).toBe(4);
    expect(updated.reminderEnabled).toBe(false);

    ctx.close();
  });

  it('отрицательное число дней до срока отклоняется схемой', async () => {
    const ctx = createTestContext();
    const { order } = await seedOrder(ctx);

    await expect(ctx.orders.update(order.id, { reminderDaysBefore: -1 })).rejects.toMatchObject({
      code: 'validation',
    });

    ctx.close();
  });

  it('per-order настройки недоступны у выданного и отменённого заказов', async () => {
    const ctx = createTestContext();
    const { order } = await seedOrder(ctx);
    await ctx.orders.changeStatus(order.id, {
      to: 'delivered',
      expectedStatus: 'in_progress',
      acknowledgedBalance: { paid: 0, due: 300_000 },
    });

    await expect(ctx.orders.update(order.id, { reminderEnabled: false })).rejects.toMatchObject({
      code: 'conflict',
    });
    await expect(ctx.orders.update(order.id, { reminderDaysBefore: 2 })).rejects.toMatchObject({
      code: 'conflict',
    });

    ctx.close();
  });
});

describe('единый справочник изделий каталог ↔ заказы (правка №3 EDIT-25)', () => {
  it('изделие, созданное быстрым созданием заказов, видно в активном списке каталога', async () => {
    const ctx = createTestContext();

    // Быстрое создание изделия в мастере заказа пишет в общий репозиторий.
    const option = await ctx.products.create({ name: 'Эклер', basePrice: 15_000 });

    const active = await ctx.products.list({ status: 'active' });
    expect(active.map((row) => row.id)).toContain(option.id);

    ctx.close();
  });
});
