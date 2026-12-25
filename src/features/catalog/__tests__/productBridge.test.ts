/**
 * Тесты моста инвалидации каталога (правка №3 EDIT-25).
 *
 * Стенд — настоящий SQLite (`node:sqlite`) из `src/data/__tests__/support`:
 * каталог и заказы собираются над **одним** репозиторием изделий, как в
 * приложении. Сценарий кондитера: создал торт в мастере заказа (через стор
 * заказов) → выборка каталога «Действующие» стала устаревшей и при
 * перечитывании показывает созданное изделие.
 */

import { createTestContext } from '@/data/__tests__/support/node-sqlite';
import type { TestContext } from '@/data/__tests__/support/node-sqlite';

import { createCatalogService } from '../service';
import { catalogListKey } from '../keys';
import { subscribeCatalogInvalidation } from '../productBridge';
import { createCatalogStore } from '../store';
import { createOrderReminderService } from '@/features/orders/notificationService';
import { createOrdersStore } from '@/features/orders/store';
import type { OrdersService } from '@/features/orders/service';

/** Собирает стор заказов над репозиториями стенда (как в тестах заказов). */
function makeOrdersStore(ctx: TestContext) {
  const service = {
    db: ctx.db,
    deps: ctx.deps,
    orders: ctx.orders,
    clients: ctx.clients,
    payments: ctx.payments,
    products: ctx.products,
    expenses: ctx.expenses,
    ingredients: ctx.ingredients,
    recipes: ctx.recipes,
    settings: ctx.settings,
    profile: ctx.profile,
    calendarHolidays: ctx.calendarHolidays,
  } as OrdersService;
  service.reminders = createOrderReminderService(service);

  return createOrdersStore(service);
}

describe('мост инвалидации каталога ↔ заказы (правка №3 EDIT-25)', () => {
  it('создание изделия в мастере помечает выборку каталога устаревшей и она перечитывается', async () => {
    const ctx = createTestContext();
    const orders = makeOrdersStore(ctx);
    const catalog = createCatalogStore(createCatalogService({ products: ctx.products }));
    const key = catalogListKey({ status: 'active' });

    // Метки на каждую инвалидацию моста.
    let invalidations = 0;
    const originalInvalidate = catalog.invalidate;
    catalog.invalidate = () => {
      invalidations += 1;
      originalInvalidate();
    };

    const unsubscribe = subscribeCatalogInvalidation({ orders, catalog });

    // Каталог прочитал активную выборку: изделий ещё нет.
    await catalog.loadList({ status: 'active' });
    expect(catalog.getState().lists[key]).toEqual([]);

    // Быстрое создание изделия в мастере заказа идёт через стор заказов.
    const option = await orders.createProduct({ name: 'Эклер', basePrice: 15_000 });

    // Мост пометил выборку устаревшей и повысил ревизию, запросов не породив.
    expect(invalidations).toBe(1);
    expect(catalog.getState().queries[key]?.stale).toBe(true);

    // Повторное чтение отдаёт созданное изделие в «Действующих».
    await catalog.loadList({ status: 'active' });
    expect(catalog.getState().lists[key]?.map((row) => row.id)).toEqual([option.id]);
    expect(catalog.getState().queries[key]?.stale).toBe(false);

    // Отписка снимает реакцию: следующее изменение справочника каталог не трогает.
    const revisionBefore = catalog.getState().dataRevision;
    unsubscribe();
    await orders.createProduct({ name: 'Тарт', basePrice: 20_000 });

    expect(invalidations).toBe(1);
    expect(catalog.getState().dataRevision).toBe(revisionBefore);

    ctx.close();
  });

  it('мост не реагирует на изменения стора заказов, не затрагивающие справочник изделий', async () => {
    const ctx = createTestContext();
    const orders = makeOrdersStore(ctx);
    const catalog = createCatalogStore(createCatalogService({ products: ctx.products }));

    let invalidations = 0;
    const originalInvalidate = catalog.invalidate;
    catalog.invalidate = () => {
      invalidations += 1;
      originalInvalidate();
    };

    const unsubscribe = subscribeCatalogInvalidation({ orders, catalog });

    // Быстрое создание клиента меняет другой раздел стора заказов.
    await orders.createClient({ name: 'Новый клиент' });

    expect(invalidations).toBe(0);

    unsubscribe();
    ctx.close();
  });
});
