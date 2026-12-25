/**
 * Интеграционные тесты репозиториев ингредиентов и рецептов (этап 4, §8).
 *
 * Стенд — тот же `node:sqlite` под драйвером Drizzle, что и у этапов 2–3:
 * проверяются реальные запросы репозиториев на бандле миграций, включая
 * ключ `m0004`. Ключевые инварианты §5:
 *
 * - `base_unit_price` считается репозиторием из фасовки и цены;
 * - рецепт со строками пишется одной транзакцией, снимок цены — текущая цена;
 * - у изделия не больше одного активного рецепта (`conflict`);
 * - несовместимая единица строки — `validation`;
 * - `applyPriceChange` обновляет снимки строк активных рецептов и НЕ трогает
 *   снимки оформленных заказов;
 * - `costForProduct` даёт авто-себестоимость и `null` без активного рецепта.
 */

import { unitCostForUnit } from '@/domain/cost';

import { createTestContext, insertClient, insertProduct } from './support/node-sqlite';
import type { TestContext } from './support/node-sqlite';

/** Создаёт ингредиент с заданной фасовкой и ценой. */
async function seedIngredient(
  ctx: TestContext,
  input: {
    name: string;
    unit: 'g' | 'kg' | 'ml' | 'l' | 'pcs';
    packPrice: number;
    packSize: number;
  },
): Promise<string> {
  const ingredient = await ctx.ingredients.create(input);
  return ingredient.id;
}

describe('репозиторий ингредиентов', () => {
  it('вычисляет base_unit_price из фасовки и цены', async () => {
    const ctx = createTestContext();

    const ingredient = await ctx.ingredients.create({
      name: 'Мука',
      unit: 'g',
      packPrice: 100_00,
      packSize: 1000,
    });

    // 100 ₽ за 1000 г → 10 копеек за грамм.
    expect(ingredient.baseUnitPrice).toBe(10);

    ctx.close();
  });

  it('читает созданный ингредиент по ID и возвращает null для отсутствующего', async () => {
    const ctx = createTestContext();
    const ingredient = await ctx.ingredients.create({
      name: 'Соль',
      unit: 'g',
      packPrice: 30_00,
      packSize: 1000,
      supplier: 'Оптовик',
    });

    const read = await ctx.ingredients.getById(ingredient.id);
    expect(read).toMatchObject({
      id: ingredient.id,
      name: 'Соль',
      unit: 'g',
      packPrice: 30_00,
      packSize: 1000,
      baseUnitPrice: 3,
      supplier: 'Оптовик',
      archived: false,
    });
    expect(await ctx.ingredients.getById('нет-такого')).toBeNull();

    ctx.close();
  });

  it('пересчитывает base_unit_price при обновлении цены и фасовки', async () => {
    const ctx = createTestContext();
    const ingredient = await ctx.ingredients.create({
      name: 'Мука',
      unit: 'g',
      packPrice: 100_00,
      packSize: 1000,
    });

    // Меняем только цену: фасовка остаётся прежней, цена за грамм растёт.
    const byPrice = await ctx.ingredients.update(ingredient.id, { packPrice: 200_00 });
    expect(byPrice.baseUnitPrice).toBe(20);

    // Меняем только фасовку: цена фасовки прежняя, цена за грамм падает.
    const bySize = await ctx.ingredients.update(ingredient.id, { packSize: 2000 });
    expect(bySize.baseUnitPrice).toBe(10);
    expect(bySize.packPrice).toBe(200_00);

    ctx.close();
  });

  it('не принимает готовый base_unit_price из формы — считает сам', async () => {
    const ctx = createTestContext();
    const input = {
      name: 'Мука',
      unit: 'g' as const,
      packPrice: 100_00,
      packSize: 1000,
      // Поле игнорируется: цена за базовую единицу — производное от фасовки,
      // а не достоверное значение из формы (§5.1).
      baseUnitPrice: 999,
    };
    const ingredient = await ctx.ingredients.create(input);

    expect(ingredient.baseUnitPrice).toBe(10);

    ctx.close();
  });

  it('ищет по названию без учёта регистра кириллицы и по поставщику', async () => {
    const ctx = createTestContext();
    await ctx.ingredients.create({ name: 'Мука', unit: 'g', packPrice: 100_00, packSize: 1000 });
    await ctx.ingredients.create({
      name: 'Сахар',
      unit: 'g',
      packPrice: 50_00,
      packSize: 500,
      supplier: 'Сладкий дом',
    });

    const byName = await ctx.ingredients.search('мук', 10);
    expect(byName.map((row) => row.name)).toEqual(['Мука']);

    const listBySupplier = await ctx.ingredients.list({ query: 'сладкий' });
    expect(listBySupplier.map((row) => row.name)).toEqual(['Сахар']);

    ctx.close();
  });

  it('сортирует список по названию и цене, скрывая архивные', async () => {
    const ctx = createTestContext();
    await ctx.ingredients.create({ name: 'Ж', unit: 'g', packPrice: 10_00, packSize: 100 });
    await ctx.ingredients.create({ name: 'А', unit: 'g', packPrice: 90_00, packSize: 100 });
    const archived = await ctx.ingredients.create({
      name: 'Архив',
      unit: 'g',
      packPrice: 1_00,
      packSize: 100,
    });
    await ctx.ingredients.archive(archived.id);

    const byName = await ctx.ingredients.list({ sort: 'name_asc' });
    expect(byName.map((row) => row.name)).toEqual(['А', 'Ж']);

    const byPriceAsc = await ctx.ingredients.list({ sort: 'price_asc' });
    expect(byPriceAsc.map((row) => row.name)).toEqual(['Ж', 'А']);

    const byPriceDesc = await ctx.ingredients.list({ sort: 'price_desc' });
    expect(byPriceDesc.map((row) => row.name)).toEqual(['А', 'Ж']);

    const archivedOnly = await ctx.ingredients.list({ status: 'archived' });
    expect(archivedOnly.map((row) => row.name)).toEqual(['Архив']);

    const all = await ctx.ingredients.list({ status: 'all' });
    expect(all.map((row) => row.name)).toEqual(['А', 'Архив', 'Ж']);

    ctx.close();
  });

  it('архивирует и восстанавливает ингредиент, не удаляя строку', async () => {
    const ctx = createTestContext();
    const ingredient = await ctx.ingredients.create({
      name: 'Сахар',
      unit: 'g',
      packPrice: 50_00,
      packSize: 500,
    });

    await ctx.ingredients.archive(ingredient.id);
    expect((await ctx.ingredients.getById(ingredient.id))?.archived).toBe(true);

    // Строка не удалена: архив — это пометка, а не потеря данных.
    const count = ctx.raw.prepare('SELECT COUNT(*) AS count FROM ingredients').get() as {
      count: number;
    };
    expect(count.count).toBe(1);

    const restored = await ctx.ingredients.restore(ingredient.id);
    expect(restored.archived).toBe(false);

    ctx.close();
  });

  it('отклоняет пустое имя, нулевую фасовку и отрицательную цену', async () => {
    const ctx = createTestContext();

    await expect(
      ctx.ingredients.create({ name: '   ', unit: 'g', packPrice: 100, packSize: 10 }),
    ).rejects.toMatchObject({ code: 'validation' });

    await expect(
      ctx.ingredients.create({ name: 'Мука', unit: 'g', packPrice: 100, packSize: 0 }),
    ).rejects.toMatchObject({ code: 'validation' });

    await expect(
      ctx.ingredients.create({ name: 'Мука', unit: 'g', packPrice: -1, packSize: 10 }),
    ).rejects.toMatchObject({ code: 'validation' });

    ctx.close();
  });

  it('нормализует пустого поставщика в NULL', async () => {
    const ctx = createTestContext();
    const ingredient = await ctx.ingredients.create({
      name: 'Мука',
      unit: 'g',
      packPrice: 100_00,
      packSize: 1000,
      supplier: '   ',
    });

    expect(ingredient.supplier).toBeNull();

    ctx.close();
  });
});

describe('репозиторий рецептов', () => {
  it('создаёт рецепт со строками в одной транзакции и считает себестоимость', async () => {
    const ctx = createTestContext();
    insertProduct(ctx, { id: 'p1', name: 'Наполеон' });
    const flour = await seedIngredient(ctx, {
      name: 'Мука',
      unit: 'g',
      packPrice: 100_00,
      packSize: 1000,
    });

    const recipe = await ctx.recipes.create({
      productId: 'p1',
      yieldQty: 10,
      yieldUnit: 'pcs',
      laborMinutes: 0,
      items: [{ ingredientId: flour, qty: 200, unit: 'g', wastePct: 0 }],
    });

    // Снимок строки — пара «цена/размер упаковки» (100 ₽ за 1000 г).
    // 200 г × 10000 коп / 1000 = 2000 коп батч; / 10 = 200 коп на единицу.
    expect(recipe.items).toHaveLength(1);
    expect(recipe.items[0]?.packPriceSnapshot).toBe(100_00);
    expect(recipe.items[0]?.packSizeSnapshot).toBe(1000);
    expect(recipe.items[0]?.lineCost).toBe(2000);
    expect(recipe.cost.unitCost).toBe(200);

    // Рецепт и строки записаны: транзакция закоммичена.
    const counts = ctx.raw.prepare('SELECT COUNT(*) AS count FROM recipe_items').get() as {
      count: number;
    };
    expect(counts.count).toBe(1);

    ctx.close();
  });

  it('откатывает рецепт целиком при сбое вставки строки', async () => {
    const ctx = createTestContext();
    insertProduct(ctx, { id: 'p1', name: 'Торт' });
    const flour = await seedIngredient(ctx, {
      name: 'Мука',
      unit: 'g',
      packPrice: 100_00,
      packSize: 1000,
    });

    // Порядок ключей: 1 — рецепт, 2 — первая строка, 3 — вторая строка.
    // На второй строке возвращаем пустой PK: вставка обязана упасть,
    // и весь рецепт откатиться.
    let call = 0;
    const original = ctx.deps.createId;
    ctx.setCreateId(() => {
      call += 1;
      return call === 3 ? '' : original();
    });

    await expect(
      ctx.recipes.create({
        productId: 'p1',
        items: [
          { ingredientId: flour, qty: 100, unit: 'g' },
          { ingredientId: flour, qty: 100, unit: 'g' },
        ],
      }),
    ).rejects.toThrow();

    // Ни рецепта, ни строк — «полурецепта» не осталось.
    for (const tableName of ['recipes', 'recipe_items']) {
      const row = ctx.raw.prepare(`SELECT COUNT(*) AS count FROM ${tableName}`).get() as {
        count: number;
      };
      expect({ tableName, count: row.count }).toEqual({ tableName, count: 0 });
    }

    ctx.close();
  });

  it('обновляет рецепт, заменяя строки целиком', async () => {
    const ctx = createTestContext();
    insertProduct(ctx, { id: 'p1', name: 'Торт' });
    const flour = await seedIngredient(ctx, {
      name: 'Мука',
      unit: 'g',
      packPrice: 100_00,
      packSize: 1000,
    });
    const sugar = await seedIngredient(ctx, {
      name: 'Сахар',
      unit: 'g',
      packPrice: 50_00,
      packSize: 500,
    });

    const created = await ctx.recipes.create({
      productId: 'p1',
      yieldQty: 1,
      items: [{ ingredientId: flour, qty: 100, unit: 'g' }],
    });

    const updated = await ctx.recipes.update(created.id, {
      yieldQty: 2,
      items: [{ ingredientId: sugar, qty: 50, unit: 'g' }],
    });

    expect(updated.yieldQty).toBe(2);
    expect(updated.items).toHaveLength(1);
    expect(updated.items[0]?.ingredientId).toBe(sugar);
    // Старые строки удалены — в базе ровно одна строка.
    const counts = ctx.raw
      .prepare('SELECT COUNT(*) AS count FROM recipe_items WHERE recipe_id = ?')
      .get(created.id) as { count: number };
    expect(counts.count).toBe(1);

    ctx.close();
  });

  it('отказывает второму активному рецепту изделия, но архив не мешает новому', async () => {
    const ctx = createTestContext();
    insertProduct(ctx, { id: 'p1', name: 'Торт' });
    const flour = await seedIngredient(ctx, {
      name: 'Мука',
      unit: 'g',
      packPrice: 100_00,
      packSize: 1000,
    });

    const first = await ctx.recipes.create({
      productId: 'p1',
      items: [{ ingredientId: flour, qty: 100, unit: 'g' }],
    });

    await expect(
      ctx.recipes.create({
        productId: 'p1',
        items: [{ ingredientId: flour, qty: 100, unit: 'g' }],
      }),
    ).rejects.toMatchObject({ code: 'conflict' });

    // После архивации изделие снова свободно для нового активного рецепта.
    await ctx.recipes.archive(first.id);
    const second = await ctx.recipes.create({
      productId: 'p1',
      items: [{ ingredientId: flour, qty: 100, unit: 'g' }],
    });
    expect(second.id).not.toBe(first.id);

    ctx.close();
  });

  it('отклоняет несовместимую единицу строки (validation)', async () => {
    const ctx = createTestContext();
    insertProduct(ctx, { id: 'p1', name: 'Торт' });
    // Ингредиент по массе, строка — по объёму: несовместимо.
    const flour = await seedIngredient(ctx, {
      name: 'Мука',
      unit: 'g',
      packPrice: 100_00,
      packSize: 1000,
    });

    await expect(
      ctx.recipes.create({
        productId: 'p1',
        items: [{ ingredientId: flour, qty: 100, unit: 'ml' }],
      }),
    ).rejects.toMatchObject({ code: 'validation' });

    ctx.close();
  });

  it('отклоняет пустой набор строк и отрицательный отход', async () => {
    const ctx = createTestContext();
    insertProduct(ctx, { id: 'p1', name: 'Торт' });
    const flour = await seedIngredient(ctx, {
      name: 'Мука',
      unit: 'g',
      packPrice: 100_00,
      packSize: 1000,
    });

    await expect(ctx.recipes.create({ productId: 'p1', items: [] })).rejects.toMatchObject({
      code: 'validation',
    });

    await expect(
      ctx.recipes.create({
        productId: 'p1',
        items: [{ ingredientId: flour, qty: 100, unit: 'g', wastePct: 150 }],
      }),
    ).rejects.toMatchObject({ code: 'validation' });

    ctx.close();
  });

  it('запрещает физически удалить ингредиент со строками рецепта (RESTRICT)', async () => {
    const ctx = createTestContext();
    insertProduct(ctx, { id: 'p1', name: 'Торт' });
    const flour = await seedIngredient(ctx, {
      name: 'Мука',
      unit: 'g',
      packPrice: 100_00,
      packSize: 1000,
    });
    await ctx.recipes.create({
      productId: 'p1',
      items: [{ ingredientId: flour, qty: 100, unit: 'g' }],
    });

    expect(() => ctx.raw.prepare('DELETE FROM ingredients WHERE id = ?').run(flour)).toThrow(
      /FOREIGN KEY/i,
    );

    ctx.close();
  });

  it('удаляет строки рецепта вместе с изделием (cascade)', async () => {
    const ctx = createTestContext();
    insertProduct(ctx, { id: 'p1', name: 'Торт' });
    const flour = await seedIngredient(ctx, {
      name: 'Мука',
      unit: 'g',
      packPrice: 100_00,
      packSize: 1000,
    });
    await ctx.recipes.create({
      productId: 'p1',
      items: [{ ingredientId: flour, qty: 100, unit: 'g' }],
    });

    ctx.raw.prepare('DELETE FROM products WHERE id = ?').run('p1');

    const recipeCount = ctx.raw.prepare('SELECT COUNT(*) AS count FROM recipes').get() as {
      count: number;
    };
    const itemCount = ctx.raw.prepare('SELECT COUNT(*) AS count FROM recipe_items').get() as {
      count: number;
    };
    expect(recipeCount.count).toBe(0);
    expect(itemCount.count).toBe(0);

    ctx.close();
  });
});

describe('costOf: превью себестоимости без записи', () => {
  it('считает по текущим ценам ингредиентов и не пишет рецепт', async () => {
    const ctx = createTestContext();
    const flour = await seedIngredient(ctx, {
      name: 'Мука',
      unit: 'g',
      packPrice: 100_00,
      packSize: 1000,
    });

    const cost = await ctx.recipes.costOf({
      yieldQty: 10,
      laborMinutes: 0,
      items: [{ ingredientId: flour, qty: 200, unit: 'g' }],
    });

    // 200 г × 10 коп = 2000 коп батч; / 10 = 200 коп на единицу.
    expect(cost.unitCost).toBe(200);
    // Превью ничего не записало.
    const count = ctx.raw.prepare('SELECT COUNT(*) AS count FROM recipes').get() as {
      count: number;
    };
    expect(count.count).toBe(0);

    ctx.close();
  });

  it('учитывает отход и труд; упаковка в себестоимость не входит', async () => {
    const ctx = createTestContext();
    const flour = await seedIngredient(ctx, {
      name: 'Мука',
      unit: 'g',
      packPrice: 100_00,
      packSize: 1000,
    });

    const cost = await ctx.recipes.costOf({
      yieldQty: 1,
      laborMinutes: 30,
      items: [{ ingredientId: flour, qty: 200, unit: 'g', wastePct: 50 }],
    });

    // Ингредиенты с отходом 50 %: 200 × 10 × 1.5 = 3000.
    expect(cost.ingredientsCost).toBe(3000);
    // Труд по нулевой ставке (дефолт настройки).
    expect(cost.laborCost).toBe(0);
    expect(cost.batchCost).toBe(3000);
    expect(cost.unitCost).toBe(3000);
    // Упаковка вынесена в затраты заказа (фаза 5.0).
    expect(cost).not.toHaveProperty('packagingCost');

    ctx.close();
  });
});

describe('applyPriceChange', () => {
  it('обновляет снимки активных рецептов и не трогает снимки заказов', async () => {
    const ctx = createTestContext();
    const clientId = insertClient(ctx, { id: 'c1', name: 'Мария' });
    insertProduct(ctx, { id: 'p1', name: 'Наполеон' });
    const flour = await seedIngredient(ctx, {
      name: 'Мука',
      unit: 'g',
      packPrice: 100_00,
      packSize: 1000,
    });

    // Заказ оформлен ДО изменения цены: снимок должен остаться прежним.
    const order = await ctx.orders.create({
      clientId,
      items: [{ name: 'Наполеон', qty: 1, unit: 'pcs', unitPrice: 500_00, unitCost: 200 }],
      dueDate: '2026-12-20',
      fulfillment: 'pickup',
    });

    await ctx.recipes.create({
      productId: 'p1',
      yieldQty: 10,
      items: [{ ingredientId: flour, qty: 200, unit: 'g' }],
    });

    const impact = await ctx.ingredients.priceImpact(flour, { packPrice: 200_00, packSize: 1000 });
    expect(impact.recipes).toHaveLength(1);
    expect(impact.recipes[0]?.oldUnitCost).toBe(200);
    expect(impact.recipes[0]?.newUnitCost).toBe(400);

    await ctx.ingredients.applyPriceChange(flour, { packPrice: 200_00, packSize: 1000 });

    // Строка рецепта обновила снимок пары, себестоимость выросла.
    const recipe = await ctx.recipes.getByProduct('p1');
    expect(recipe?.items[0]?.packPriceSnapshot).toBe(200_00);
    expect(recipe?.items[0]?.packSizeSnapshot).toBe(1000);
    expect(recipe?.cost.unitCost).toBe(400);

    // Снимок заказа неприкосновенен.
    const detail = await ctx.orders.getById(order.id);
    expect(detail?.costSnapshot).toBe(200);
    expect(detail?.items[0]?.unitCost).toBe(200);

    ctx.close();
  });

  /**
   * КРИТИЧЕСКИЙ ИНВАРИАНТ §6/§7. Снимки оформленных заказов — неприкосновенны:
   * `orders.cost_snapshot`, `order_items.unit_cost` и `order_items.unit_price`
   * фиксируются при оформлении и не меняются автоматическим пересчётом рецептов.
   * Изменение цены ингредиента переписывает только `recipe_items.price_snapshot`
   * активных рецептов и НИКОГДА — историю продаж.
   */
  it('не переписывает ни один из снимков оформленного заказа после пересчёта', async () => {
    const ctx = createTestContext();
    const clientId = insertClient(ctx, { id: 'c1', name: 'Мария' });
    insertProduct(ctx, { id: 'p1', name: 'Наполеон' });
    const flour = await seedIngredient(ctx, {
      name: 'Мука',
      unit: 'g',
      packPrice: 100_00,
      packSize: 1000,
    });

    // Заказ из двух позиций с себестоимостью на момент оформления.
    const order = await ctx.orders.create({
      clientId,
      items: [
        { name: 'Наполеон', qty: 2, unit: 'pcs', unitPrice: 500_00, unitCost: 200 },
        { name: 'Эклеры', qty: 6, unit: 'pcs', unitPrice: 15_000, unitCost: 5_000 },
      ],
      dueDate: '2026-12-20',
      fulfillment: 'pickup',
    });

    await ctx.recipes.create({
      productId: 'p1',
      yieldQty: 10,
      items: [{ ingredientId: flour, qty: 200, unit: 'g' }],
    });

    // Запоминаем снимки заказа ДО изменения цены.
    const before = await ctx.orders.getById(order.id);
    const beforeSnapshot = before?.costSnapshot;
    const beforeCosts = before?.items.map((item) => item.unitCost);
    const beforePrices = before?.items.map((item) => item.unitPrice);

    // Поднимаем цену вдвое и применяем пересчёт рецепта.
    await ctx.ingredients.applyPriceChange(flour, { packPrice: 200_00, packSize: 1000 });

    // Рецепт пересчитан...
    expect((await ctx.recipes.getByProduct('p1'))?.cost.unitCost).toBe(400);

    // ...а снимки заказа остались ровно прежними — и сумма, и себестоимость,
    // и цена каждой позиции.
    const after = await ctx.orders.getById(order.id);
    expect(after?.costSnapshot).toBe(beforeSnapshot);
    expect(after?.items.map((item) => item.unitCost)).toEqual(beforeCosts);
    expect(after?.items.map((item) => item.unitPrice)).toEqual(beforePrices);

    // Снимок себестоимости не изменился и в самой таблице orders.
    const rawSnapshot = ctx.raw
      .prepare('SELECT cost_snapshot FROM orders WHERE id = ?')
      .get(order.id) as { cost_snapshot: number };
    expect(rawSnapshot.cost_snapshot).toBe(beforeSnapshot);
    // 2 × 200 + 6 × 5000 = 30 400.
    expect(rawSnapshot.cost_snapshot).toBe(30_400);

    ctx.close();
  });

  it('пересчитывает снимки ВСЕХ активных рецептов одной транзакцией', async () => {
    const ctx = createTestContext();
    insertProduct(ctx, { id: 'p1', name: 'Торт A' });
    insertProduct(ctx, { id: 'p2', name: 'Торт B' });
    const flour = await seedIngredient(ctx, {
      name: 'Мука',
      unit: 'g',
      packPrice: 100_00,
      packSize: 1000,
    });

    await ctx.recipes.create({
      productId: 'p1',
      yieldQty: 1,
      items: [{ ingredientId: flour, qty: 100, unit: 'g' }],
    });
    await ctx.recipes.create({
      productId: 'p2',
      yieldQty: 1,
      items: [{ ingredientId: flour, qty: 300, unit: 'g' }],
    });

    const impact = await ctx.ingredients.priceImpact(flour, { packPrice: 200_00, packSize: 1000 });
    // `priceImpact` до записи показывает ОБА рецепта.
    // Цена выросла с 10 до 20 коп/г: 100 г → 2000, 300 г → 6000.
    expect(impact.recipes.map((row) => row.productId).sort()).toEqual(['p1', 'p2']);
    expect(impact.recipes.map((row) => row.newUnitCost).sort((a, b) => a - b)).toEqual([
      2000, 6000,
    ]);

    const result = await ctx.ingredients.applyPriceChange(flour, {
      packPrice: 200_00,
      packSize: 1000,
    });
    expect(result.affected.map((row) => row.productId).sort()).toEqual(['p1', 'p2']);

    // Снимки обеих строк обновлены — пересчёт не частичный.
    const rows = ctx.raw
      .prepare('SELECT pack_price_snapshot FROM recipe_items ORDER BY pack_price_snapshot')
      .all() as { pack_price_snapshot: number }[];
    expect(rows.map((row) => row.pack_price_snapshot)).toEqual([200_00, 200_00]);
    // Себестоимости выросли кратно.
    expect((await ctx.recipes.getByProduct('p1'))?.cost.unitCost).toBe(2000);
    expect((await ctx.recipes.getByProduct('p2'))?.cost.unitCost).toBe(6000);

    ctx.close();
  });

  it('не трогает снимки архивных рецептов и рецептов без этого ингредиента', async () => {
    const ctx = createTestContext();
    insertProduct(ctx, { id: 'p1', name: 'Активный' });
    insertProduct(ctx, { id: 'p2', name: 'Архивный' });
    insertProduct(ctx, { id: 'p3', name: 'Без муки' });
    const flour = await seedIngredient(ctx, {
      name: 'Мука',
      unit: 'g',
      packPrice: 100_00,
      packSize: 1000,
    });
    const sugar = await seedIngredient(ctx, {
      name: 'Сахар',
      unit: 'g',
      packPrice: 50_00,
      packSize: 500,
    });

    // Активный рецепт набор: 10 г × 10 коп = 100 коп.
    await ctx.recipes.create({
      productId: 'p1',
      yieldQty: 1,
      items: [{ ingredientId: flour, qty: 100, unit: 'g' }],
    });
    // Архивный рецепт набор: тот же ингредиент, но снимок должен остаться.
    const archived = await ctx.recipes.create({
      productId: 'p2',
      yieldQty: 1,
      items: [{ ingredientId: flour, qty: 100, unit: 'g' }],
    });
    await ctx.recipes.archive(archived.id);
    // Рецепт без муки: снимок вообще не должен измениться.
    await ctx.recipes.create({
      productId: 'p3',
      yieldQty: 1,
      items: [{ ingredientId: sugar, qty: 100, unit: 'g' }],
    });

    const impact = await ctx.ingredients.priceImpact(flour, { packPrice: 200_00, packSize: 1000 });
    // Затронут только активный рецепт.
    expect(impact.recipes.map((row) => row.recipeId)).toEqual([expect.any(String)]);
    expect(impact.recipes.map((row) => row.productId)).toEqual(['p1']);

    await ctx.ingredients.applyPriceChange(flour, { packPrice: 200_00, packSize: 1000 });

    // Архивный рецепт сохранил старый снимок пары и старую себестоимость.
    const archivedView = await ctx.recipes.getById(archived.id);
    expect(archivedView?.items[0]?.packPriceSnapshot).toBe(100_00);
    expect(archivedView?.cost.unitCost).toBe(1000);

    // Рецепт без муки не изменился вовсе: снимок сахара (50 ₽ за 500 г).
    const otherRecipe = await ctx.recipes.getByProduct('p3');
    expect(otherRecipe?.items[0]?.packPriceSnapshot).toBe(50_00);
    expect(otherRecipe?.cost.unitCost).toBe(1000);

    ctx.close();
  });

  it('обновляет фасовку и цену ингредиента и его производную цену', async () => {
    const ctx = createTestContext();
    const flour = await seedIngredient(ctx, {
      name: 'Мука',
      unit: 'g',
      packPrice: 100_00,
      packSize: 1000,
    });

    const result = await ctx.ingredients.applyPriceChange(flour, {
      packPrice: 90_00,
      packSize: 2000,
    });

    // 90 ₽ за 2000 г → 4,5 коп → округление до 5.
    expect(result.ingredient.packPrice).toBe(90_00);
    expect(result.ingredient.packSize).toBe(2000);
    expect(result.ingredient.baseUnitPrice).toBe(5);

    ctx.close();
  });

  it('отклоняет некорректную цену изменения', async () => {
    const ctx = createTestContext();
    const flour = await seedIngredient(ctx, {
      name: 'Мука',
      unit: 'g',
      packPrice: 100_00,
      packSize: 1000,
    });

    await expect(
      ctx.ingredients.applyPriceChange(flour, { packPrice: 100, packSize: 0 }),
    ).rejects.toMatchObject({ code: 'validation' });

    await expect(
      ctx.ingredients.applyPriceChange('нет-такого', { packPrice: 100, packSize: 10 }),
    ).rejects.toMatchObject({ code: 'not_found' });

    ctx.close();
  });
});

describe('costForProduct', () => {
  it('возвращает null для изделия без активного рецепта', async () => {
    const ctx = createTestContext();
    insertProduct(ctx, { id: 'p1', name: 'Без рецепта' });

    expect(await ctx.recipes.costForProduct('p1')).toBeNull();

    ctx.close();
  });

  it('возвращает авто-себестоимость и рекомендуемую цену по целевой марже', async () => {
    const ctx = createTestContext();
    insertProduct(ctx, { id: 'p1', name: 'Торт' });
    const flour = await seedIngredient(ctx, {
      name: 'Мука',
      unit: 'g',
      packPrice: 100_00,
      packSize: 1000,
    });
    await ctx.recipes.create({
      productId: 'p1',
      yieldQty: 1,
      items: [{ ingredientId: flour, qty: 100, unit: 'g' }],
    });

    const info = await ctx.recipes.costForProduct('p1');
    // 100 г × 10 коп = 1000 коп; при целевой марже 30 % цена ≈ 1429 коп.
    expect(info?.unitCost).toBe(1000);
    expect(info?.recommendedPrice).toBe(1429);

    ctx.close();
  });

  it('отдаёт батч и выход «как есть» для пересчёта к единице позиции', async () => {
    const ctx = createTestContext();
    insertProduct(ctx, { id: 'p1', name: 'Торт' });
    const flour = await seedIngredient(ctx, {
      name: 'Мука',
      unit: 'g',
      packPrice: 252_00,
      packSize: 1000,
    });
    await ctx.recipes.create({
      productId: 'p1',
      yieldQty: 1000,
      yieldUnit: 'g',
      items: [{ ingredientId: flour, qty: 1000, unit: 'g' }],
    });

    const info = await ctx.recipes.costForProduct('p1');
    expect(info).not.toBeNull();
    // Батч и выход передаются «как есть»; репозиторий единицу позиции не знает.
    expect(info?.batchCost).toBe(25200);
    expect(info?.yieldQty).toBe(1000);
    expect(info?.yieldUnit).toBe('g');
    expect(info?.unitCost).toBe(25);

    // Пересчёт к единице позиции — доменной функцией из «сырых» полей (§7).
    expect(unitCostForUnit(info!.batchCost, info!.yieldQty, info!.yieldUnit, 'kg')).toBe(25200);
    expect(unitCostForUnit(info!.batchCost, info!.yieldQty, info!.yieldUnit, 'g')).toBe(25);
    expect(unitCostForUnit(info!.batchCost, info!.yieldQty, info!.yieldUnit, 'pcs')).toBeNull();

    ctx.close();
  });

  it('разлагает себестоимость на ингредиенты и труд без упаковки', async () => {
    const ctx = createTestContext();
    insertProduct(ctx, { id: 'p1', name: 'Торт' });
    const flour = await seedIngredient(ctx, {
      name: 'Мука',
      unit: 'g',
      packPrice: 100_00,
      packSize: 1000,
    });
    await ctx.settings.set('labor_rate_per_hour', 60_000);
    await ctx.recipes.create({
      productId: 'p1',
      yieldQty: 2,
      laborMinutes: 30,
      items: [{ ingredientId: flour, qty: 200, unit: 'g' }],
    });

    const info = await ctx.recipes.costForProduct('p1');
    // Батч: ингредиенты 2000 + труд 30000 = 32000; / 2 = 16000. Упаковки нет.
    expect(info?.ingredientsCost).toBe(2000);
    expect(info?.laborCost).toBe(30_000);
    expect(info?.unitCost).toBe(16_000);
    expect(info).not.toHaveProperty('packagingCost');

    ctx.close();
  });

  it('не предлагает авто-себестоимость для архивного рецепта', async () => {
    const ctx = createTestContext();
    insertProduct(ctx, { id: 'p1', name: 'Торт' });
    const flour = await seedIngredient(ctx, {
      name: 'Мука',
      unit: 'g',
      packPrice: 100_00,
      packSize: 1000,
    });
    const recipe = await ctx.recipes.create({
      productId: 'p1',
      yieldQty: 1,
      items: [{ ingredientId: flour, qty: 100, unit: 'g' }],
    });
    await ctx.recipes.archive(recipe.id);

    expect(await ctx.recipes.costForProduct('p1')).toBeNull();

    ctx.close();
  });

  it('авто-себестоимость сходится со снимком заказа копейка в копейку', async () => {
    const ctx = createTestContext();
    const clientId = insertClient(ctx, { id: 'c1', name: 'Мария' });
    insertProduct(ctx, { id: 'p1', name: 'Торт' });
    const flour = await seedIngredient(ctx, {
      name: 'Мука',
      unit: 'g',
      packPrice: 100_00,
      packSize: 1000,
    });
    await ctx.recipes.create({
      productId: 'p1',
      yieldQty: 4,
      items: [{ ingredientId: flour, qty: 300, unit: 'g', wastePct: 20 }],
    });

    // Мастер берёт авто-себестоимость и подставляет её в позицию как `unitCost`.
    const auto = await ctx.recipes.costForProduct('p1');
    expect(auto).not.toBeNull();

    const order = await ctx.orders.create({
      clientId,
      items: [
        {
          productId: 'p1',
          name: 'Торт',
          qty: 3,
          unit: 'pcs',
          unitPrice: 900_00,
          unitCost: auto!.unitCost,
        },
      ],
      dueDate: '2026-12-20',
      fulfillment: 'pickup',
    });

    // Снимок заказа = qty × unitCost — то же число, что дал рецепт, без «двух
    // разных себестоимостей» (§9 плана).
    expect(order.costSnapshot).toBe(3 * auto!.unitCost);

    ctx.close();
  });
});

describe('priceImpact: только чтение', () => {
  it('не изменяет ни ингредиент, ни рецепты до применения', async () => {
    const ctx = createTestContext();
    insertProduct(ctx, { id: 'p1', name: 'Торт' });
    const flour = await seedIngredient(ctx, {
      name: 'Мука',
      unit: 'g',
      packPrice: 100_00,
      packSize: 1000,
    });
    await ctx.recipes.create({
      productId: 'p1',
      yieldQty: 1,
      items: [{ ingredientId: flour, qty: 100, unit: 'g' }],
    });

    await ctx.ingredients.priceImpact(flour, { packPrice: 200_00, packSize: 1000 });

    // Цена ингредиента и снимок строки не изменились: `priceImpact` — чтение.
    expect((await ctx.ingredients.getById(flour))?.baseUnitPrice).toBe(10);
    expect((await ctx.recipes.getByProduct('p1'))?.items[0]?.packPriceSnapshot).toBe(100_00);

    ctx.close();
  });

  it('не находит затронутых рецептов, когда ингредиент нигде не используется', async () => {
    const ctx = createTestContext();
    const flour = await seedIngredient(ctx, {
      name: 'Мука',
      unit: 'g',
      packPrice: 100_00,
      packSize: 1000,
    });

    const impact = await ctx.ingredients.priceImpact(flour, { packPrice: 200_00, packSize: 1000 });
    expect(impact.recipes).toEqual([]);

    ctx.close();
  });
});

/**
 * Фаза 5.0 ([`plans/STAGE-5-FINANCE.md`]) — упаковка вынесена из рецепта
 * и себестоимости изделия. Колонка `recipes.packaging_cost` остаётся в схеме
 * legacy-архивом: активный код её не читает и не пишет.
 */
describe('фаза 5.0: упаковка не участвует в себестоимости рецепта', () => {
  it('legacy-значение packaging_cost не влияет на себестоимость и не показывается', async () => {
    const ctx = createTestContext();
    insertProduct(ctx, { id: 'p1', name: 'Торт' });
    const flour = await seedIngredient(ctx, {
      name: 'Мука',
      unit: 'g',
      packPrice: 100_00,
      packSize: 1000,
    });

    const recipe = await ctx.recipes.create({
      productId: 'p1',
      yieldQty: 1,
      items: [{ ingredientId: flour, qty: 100, unit: 'g' }],
    });

    // Прямая запись в legacy-колонку — имитация архивного значения из прошлого.
    ctx.raw.prepare('UPDATE recipes SET packaging_cost = ? WHERE id = ?').run(9999, recipe.id);

    const view = await ctx.recipes.getByProduct('p1');
    // Себестоимость по-прежнему только ингредиенты (100 г × 10 коп = 1000).
    expect(view?.cost.unitCost).toBe(1000);
    expect(view?.cost.batchCost).toBe(1000);
    // И в модели чтения полей упаковки нет.
    expect(view).not.toHaveProperty('packagingCost');

    const info = await ctx.recipes.costForProduct('p1');
    expect(info?.unitCost).toBe(1000);
    expect(info).not.toHaveProperty('packagingCost');

    ctx.close();
  });

  it('репозиторий не пишет packaging_cost при create/update', async () => {
    const ctx = createTestContext();
    insertProduct(ctx, { id: 'p1', name: 'Торт' });
    const flour = await seedIngredient(ctx, {
      name: 'Мука',
      unit: 'g',
      packPrice: 100_00,
      packSize: 1000,
    });

    const recipe = await ctx.recipes.create({
      productId: 'p1',
      yieldQty: 2,
      items: [{ ingredientId: flour, qty: 200, unit: 'g' }],
    });

    // Активный код оставляет legacy-колонку пустой (`NULL`).
    const created = ctx.raw
      .prepare('SELECT packaging_cost FROM recipes WHERE id = ?')
      .get(recipe.id) as { packaging_cost: number | null };
    expect(created.packaging_cost).toBeNull();

    await ctx.recipes.update(recipe.id, { yieldQty: 4 });
    const afterUpdate = ctx.raw
      .prepare('SELECT packaging_cost FROM recipes WHERE id = ?')
      .get(recipe.id) as { packaging_cost: number | null };
    expect(afterUpdate.packaging_cost).toBeNull();

    ctx.close();
  });
});

/**
 * Снимок заказа строится из `order_items.unit_cost` (авто-себестоимость
 * без упаковки) и не зависит от рецепта после оформления.
 */
describe('снимок заказа не включает упаковку и неизменен', () => {
  it('снимок = сумма qty × unitCost по позициям', async () => {
    const ctx = createTestContext();
    const clientId = insertClient(ctx, { id: 'c1', name: 'Мария' });

    const order = await ctx.orders.create({
      clientId,
      items: [
        { name: 'Торт', qty: 2, unit: 'pcs', unitPrice: 500_00, unitCost: 1000 },
        { name: 'Эклер', qty: 6, unit: 'pcs', unitPrice: 15_000, unitCost: 500 },
      ],
      dueDate: '2026-12-20',
      fulfillment: 'pickup',
    });

    // 2 × 1000 + 6 × 500 = 5000.
    expect(order.costSnapshot).toBe(5000);
    const detail = await ctx.orders.getById(order.id);
    expect(detail?.costSnapshot).toBe(5000);
    expect(detail?.items.map((item) => item.unitCost)).toEqual([1000, 500]);

    ctx.close();
  });
});
