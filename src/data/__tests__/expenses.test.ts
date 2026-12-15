/**
 * Интеграционные тесты репозитория расходов (этап 5, §5.1, §8).
 *
 * Проверяется то, что видит финансовая картина приложения:
 *
 * - CRUD: создание, чтение, обновление и **физическое** удаление расхода;
 * - фильтр по периоду, заказу и категории;
 * - `sumByCategory` — сумма категорий равна сумме расходов, пустые — нули;
 * - `total` включает и общие, и заказные расходы одной суммой;
 * - строка с `orderId` — затрата заказа, без `orderId` — общий расход;
 * - `ON DELETE SET NULL` при удалении заказа обнуляет `order_id`, не теряя строку;
 * - невалидная категория/сумма/несуществующий заказ — `validation`;
 * - `OrderDetail.expenses` читается вместе с карточкой, суммы заказа не меняются.
 *
 * Стенд — настоящий SQLite (`node:sqlite`) через бандл миграций; `expenses.
 * updated_at` приходит из миграции `0005`.
 */

import { createTestContext, insertClient } from './support/node-sqlite';
import type { TestContext } from './support/node-sqlite';
import { EXPENSE_CATEGORIES } from '@/data/schema';

/** Готовит заказ клиента и возвращает его ID. */
async function setupOrder(ctx: TestContext): Promise<string> {
  const clientId = insertClient(ctx, { id: 'c1', name: 'Мария' });
  const order = await ctx.orders.create({
    clientId,
    items: [{ name: 'Торт', qty: 1, unit: 'pcs', unitPrice: 300_000 }],
    dueDate: '2026-12-20',
    fulfillment: 'pickup',
  });
  return order.id;
}

describe('расходы: CRUD', () => {
  it('создаёт, читает, обновляет и физически удаляет расход', async () => {
    const ctx = createTestContext();
    ctx.setNow('2026-12-05T10:00:00.000Z');

    const created = await ctx.expenses.create({
      date: '2026-12-05',
      category: 'ingredients',
      amount: 120_000,
      note: '  Мука и масло  ',
    });

    expect(created.category).toBe('ingredients');
    expect(created.amount).toBe(120_000);
    // Заметка обрезана; пустая стала бы `null`.
    expect(created.note).toBe('Мука и масло');
    expect(created.orderId).toBeNull();
    expect(created.createdAt).toBe('2026-12-05T10:00:00.000Z');
    expect(created.updatedAt).toBe('2026-12-05T10:00:00.000Z');

    const read = await ctx.expenses.getById(created.id);
    expect(read).toEqual(created);

    ctx.setNow('2026-12-06T09:00:00.000Z');
    const updated = await ctx.expenses.update(created.id, { amount: 150_000, note: '  ' });

    expect(updated.amount).toBe(150_000);
    // Пустая после обрезки заметка — отсутствие значения.
    expect(updated.note).toBeNull();
    // Момент правки обновился, момент создания — нет.
    expect(updated.updatedAt).toBe('2026-12-06T09:00:00.000Z');
    expect(updated.createdAt).toBe('2026-12-05T10:00:00.000Z');

    // Физическое удаление: строка исчезает, `getById` отдаёт `null`.
    await ctx.expenses.remove(created.id);
    expect(await ctx.expenses.getById(created.id)).toBeNull();
    expect(await ctx.expenses.list()).toEqual([]);

    ctx.close();
  });

  it('пустое текстовое поле заметки сохраняется как NULL', async () => {
    const ctx = createTestContext();

    const created = await ctx.expenses.create({
      date: '2026-12-05',
      category: 'other',
      amount: 0,
      note: '',
    });

    expect(created.note).toBeNull();
    ctx.close();
  });
});

describe('расходы: фильтры', () => {
  it('фильтрует по периоду, заказу и категории', async () => {
    const ctx = createTestContext();
    const orderId = await setupOrder(ctx);

    await ctx.expenses.create({
      date: '2026-12-01',
      category: 'rent',
      amount: 100_000,
    });
    await ctx.expenses.create({
      date: '2026-12-05',
      category: 'packaging',
      amount: 20_000,
      orderId,
    });
    await ctx.expenses.create({
      date: '2026-12-10',
      category: 'packaging',
      amount: 30_000,
      orderId,
    });

    // Период включительный с обеих границ.
    const inPeriod = await ctx.expenses.list({ from: '2026-12-05', to: '2026-12-10' });
    expect(inPeriod.map((row) => row.amount).sort((a, b) => a - b)).toEqual([20_000, 30_000]);

    // Только затраты заказа.
    const forOrder = await ctx.expenses.list({ orderId });
    expect(forOrder).toHaveLength(2);
    expect(forOrder.every((row) => row.orderId === orderId)).toBe(true);

    // Только категория.
    const packaging = await ctx.expenses.list({ category: 'packaging' });
    expect(packaging).toHaveLength(2);

    // Комбинация фильтров.
    const combined = await ctx.expenses.list({
      from: '2026-12-06',
      to: '2026-12-31',
      category: 'packaging',
    });
    expect(combined.map((row) => row.amount)).toEqual([30_000]);

    ctx.close();
  });

  it('сортирует строки по дате, затем по ID', async () => {
    const ctx = createTestContext();

    await ctx.expenses.create({ date: '2026-12-10', category: 'other', amount: 1 });
    await ctx.expenses.create({ date: '2026-12-01', category: 'other', amount: 2 });
    await ctx.expenses.create({ date: '2026-12-05', category: 'other', amount: 3 });

    const rows = await ctx.expenses.list();
    expect(rows.map((row) => row.date)).toEqual(['2026-12-01', '2026-12-05', '2026-12-10']);

    ctx.close();
  });
});

describe('расходы: агрегаты', () => {
  it('sumByCategory: сумма категорий равна сумме расходов, пустые — нули', async () => {
    const ctx = createTestContext();

    await ctx.expenses.create({ date: '2026-12-03', category: 'ingredients', amount: 120_000 });
    await ctx.expenses.create({ date: '2026-12-04', category: 'ingredients', amount: 30_000 });
    await ctx.expenses.create({ date: '2026-12-05', category: 'ads', amount: 50_000 });
    // Вне периода — не должна попасть ни в одну категорию.
    await ctx.expenses.create({ date: '2026-11-30', category: 'rent', amount: 999_000 });

    const byCategory = await ctx.expenses.sumByCategory({ from: '2026-12-01', to: '2026-12-31' });

    // Все категории присутствуют, пустые — ровно ноль.
    expect(Object.keys(byCategory).sort()).toEqual([...EXPENSE_CATEGORIES].sort());
    expect(byCategory.ingredients).toBe(150_000);
    expect(byCategory.ads).toBe(50_000);
    expect(byCategory.rent).toBe(0);
    expect(byCategory.packaging).toBe(0);

    const sum = EXPENSE_CATEGORIES.reduce((total, category) => total + byCategory[category], 0);
    const total = await ctx.expenses.total({ from: '2026-12-01', to: '2026-12-31' });
    expect(sum).toBe(total);
    expect(total).toBe(200_000);

    ctx.close();
  });

  it('total включает и общие, и заказные расходы', async () => {
    const ctx = createTestContext();
    const orderId = await setupOrder(ctx);

    await ctx.expenses.create({
      date: '2026-12-05',
      category: 'packaging',
      amount: 25_000,
      orderId,
    });
    await ctx.expenses.create({ date: '2026-12-06', category: 'rent', amount: 100_000 });

    const total = await ctx.expenses.total({ from: '2026-12-01', to: '2026-12-31' });
    expect(total).toBe(125_000);

    // Пустой период — ноль, без деления на ноль.
    expect(await ctx.expenses.total({ from: '2027-01-01', to: '2027-01-31' })).toBe(0);

    ctx.close();
  });

  it('listForOrder отдаёт только строки заказа; общий расход в него не попадает', async () => {
    const ctx = createTestContext();
    const orderId = await setupOrder(ctx);

    await ctx.expenses.create({
      date: '2026-12-05',
      category: 'packaging',
      amount: 25_000,
      orderId,
    });
    await ctx.expenses.create({ date: '2026-12-06', category: 'rent', amount: 100_000 });

    const forOrder = await ctx.expenses.listForOrder(orderId);
    expect(forOrder).toHaveLength(1);
    expect(forOrder[0]?.amount).toBe(25_000);
    expect(forOrder[0]?.orderId).toBe(orderId);

    ctx.close();
  });
});

describe('расходы: связь с заказом', () => {
  it('удаление заказа обнуляет order_id, не теряя строку из общих расходов', async () => {
    const ctx = createTestContext();
    const orderId = await setupOrder(ctx);

    const created = await ctx.expenses.create({
      date: '2026-12-05',
      category: 'packaging',
      amount: 25_000,
      orderId,
    });
    expect(created.orderId).toBe(orderId);

    // Удаляем заказ напрямую: `ON DELETE SET NULL` обнуляет ссылку у расхода.
    ctx.raw.prepare('DELETE FROM orders WHERE id = ?').run(orderId);

    const after = await ctx.expenses.getById(created.id);
    // Строка не потеряна: стала общим расходом периода.
    expect(after).not.toBeNull();
    expect(after?.orderId).toBeNull();
    expect(after?.amount).toBe(25_000);

    // И входит в общий итог периода.
    expect(await ctx.expenses.total({ from: '2026-12-01', to: '2026-12-31' })).toBe(25_000);

    ctx.close();
  });

  it('существующий заказ сохраняется как ссылка, пустая строка — общий расход', async () => {
    const ctx = createTestContext();
    const orderId = await setupOrder(ctx);

    const forOrder = await ctx.expenses.create({
      date: '2026-12-05',
      category: 'packaging',
      amount: 25_000,
      orderId,
    });
    const general = await ctx.expenses.create({
      date: '2026-12-05',
      category: 'rent',
      amount: 100_000,
      orderId: '   ',
    });

    expect(forOrder.orderId).toBe(orderId);
    expect(general.orderId).toBeNull();

    ctx.close();
  });
});

describe('расходы: валидация', () => {
  it('отклоняет неизвестную категорию', async () => {
    const ctx = createTestContext();

    await expect(
      ctx.expenses.create({
        date: '2026-12-05',
        category: 'nonsense' as never,
        amount: 100,
      }),
    ).rejects.toMatchObject({ code: 'validation' });

    ctx.close();
  });

  it('отклоняет отрицательную и дробную сумму', async () => {
    const ctx = createTestContext();

    await expect(
      ctx.expenses.create({ date: '2026-12-05', category: 'other', amount: -1 }),
    ).rejects.toMatchObject({ code: 'validation' });

    await expect(
      ctx.expenses.create({ date: '2026-12-05', category: 'other', amount: 10.5 }),
    ).rejects.toMatchObject({ code: 'validation' });

    ctx.close();
  });

  it('отклоняет несуществующий заказ, ссылка на который списывается', async () => {
    const ctx = createTestContext();

    await expect(
      ctx.expenses.create({
        date: '2026-12-05',
        category: 'packaging',
        amount: 100,
        orderId: 'missing-order',
      }),
    ).rejects.toMatchObject({ code: 'validation' });

    ctx.close();
  });

  it('обновление несуществующего расхода — not_found', async () => {
    const ctx = createTestContext();

    await expect(ctx.expenses.update('missing', { amount: 100 })).rejects.toMatchObject({
      code: 'not_found',
    });
    await expect(ctx.expenses.remove('missing')).rejects.toMatchObject({ code: 'not_found' });

    ctx.close();
  });
});

describe('расходы: интеграция с карточкой заказа', () => {
  it('OrderDetail.expenses читается вместе с карточкой, суммы заказа не меняются', async () => {
    const ctx = createTestContext();
    const orderId = await setupOrder(ctx);

    const before = await ctx.orders.getById(orderId);
    expect(before).not.toBeNull();
    expect(before?.expenses).toEqual([]);

    await ctx.expenses.create({
      date: '2026-12-05',
      category: 'packaging',
      amount: 25_000,
      orderId,
    });
    await ctx.expenses.create({
      date: '2026-12-06',
      category: 'other',
      amount: 10_000,
      orderId,
    });

    const after = await ctx.orders.getById(orderId);
    expect(after?.expenses).toHaveLength(2);
    expect(after?.expenses.map((row) => row.amount)).toEqual([25_000, 10_000]);
    expect(after?.expenses.every((row) => row.orderId === orderId)).toBe(true);

    // Итог, себестоимость и снимок заказа — с затратами не меняются.
    expect(after?.totalAmount).toBe(before?.totalAmount);
    expect(after?.itemsAmount).toBe(before?.itemsAmount);
    expect(after?.costSnapshot).toBe(before?.costSnapshot);

    ctx.close();
  });
});
