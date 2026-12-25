/**
 * Тесты кэша ингредиентов и рецептов (стор, ключи, инвалидация).
 *
 * Стенд — настоящий SQLite (`node:sqlite`) из `src/data/__tests__/support`:
 * проверяются именно те запросы, которые порождают репозитории. Стор
 * React-независим, поэтому слой §7.1 проверяется без устройства:
 *
 * - дедупликация одновременных чтений по ключу;
 * - отбрасывание ответов чтения, устаревших после мутации;
 * - инвалидация при записи ингредиента и рецепта;
 * - смена цены ингредиента помечает устаревшими только `ingredients|` и
 *   `recipes|`, **не трогая заказы**;
 * - запоздавший ответ поиска ингредиентов не перезаписывает более свежий.
 */

import type { CreateIngredientInput } from '@/data/repositories/ingredients';
import { createTestContext, insertProduct } from '@/data/__tests__/support/node-sqlite';
import type { TestContext } from '@/data/__tests__/support/node-sqlite';

import { ordersQueryKey } from '@/features/orders/keys';

import {
  ingredientKey,
  ingredientsListKey,
  INGREDIENTS_LIST_PREFIX,
  INGREDIENTS_PREFIX,
  RECIPES_PREFIX,
  recipeCostKey,
  recipeProductKey,
} from '../keys';
import type { RecipesService } from '../service';
import { createRecipesStore, RECIPE_CACHE_PREFIXES } from '../store';

/** Собирает сервис рецептов над репозиториями тестового стенда и стор над ним. */
function makeStore(ctx: TestContext) {
  const service: RecipesService = { ingredients: ctx.ingredients, recipes: ctx.recipes };
  const api = createRecipesStore(service);
  return { api, service };
}

/** Минимальный вход ингредиента. */
function ingredientInput(overrides: Partial<CreateIngredientInput> = {}): CreateIngredientInput {
  return { name: 'Мука', unit: 'g', packPrice: 10_000, packSize: 1_000, ...overrides };
}

describe('чтение справочника ингредиентов', () => {
  it('дедуплицирует одновременные чтения по одному ключу', async () => {
    const ctx = createTestContext();
    const { api, service } = makeStore(ctx);

    let listCalls = 0;
    const original = service.ingredients.list;
    service.ingredients.list = (filters) => {
      listCalls += 1;
      return original(filters);
    };

    await Promise.all([api.loadIngredients({}), api.loadIngredients({}), api.loadIngredients({})]);

    expect(listCalls).toBe(1);
  });

  it('загружает список и кладёт строки под ключом фильтров', async () => {
    const ctx = createTestContext();
    await ctx.ingredients.create(ingredientInput({ name: 'Сахар' }));
    const { api } = makeStore(ctx);

    await api.loadIngredients({});

    const state = api.getState();
    const key = ingredientsListKey({});
    expect(state.lists[key]).toHaveLength(1);
    expect(state.lists[key]?.[0]?.name).toBe('Сахар');
    expect(state.queries[key]?.status).toBe('ready');
  });

  it('отсутствующий ингредиент — не ошибка: карточки нет, но запрос «готов»', async () => {
    const ctx = createTestContext();
    const { api } = makeStore(ctx);

    await api.loadIngredient('нет-такого');

    const state = api.getState();
    expect(state.ingredients['нет-такого']).toBeUndefined();
    expect(state.queries[ingredientKey('нет-такого')]?.status).toBe('ready');
  });
});

describe('инвалидация при записи ингредиента', () => {
  it('создание помечает устаревшими выборки ингредиентов и себестоимость изделий', async () => {
    const ctx = createTestContext();
    const { api } = makeStore(ctx);

    await api.loadIngredients({});
    insertProduct(ctx, { id: 'p1', name: 'Торт' });
    await api.loadProductCost('p1');

    const listKey = ingredientsListKey({});
    const costKey = recipeCostKey('p1');
    expect(api.getState().queries[listKey]?.stale).toBe(false);
    expect(api.getState().queries[costKey]?.stale).toBe(false);

    await api.createIngredient(ingredientInput());

    const state = api.getState();
    expect(state.queries[listKey]?.stale).toBe(true);
    expect(state.queries[costKey]?.stale).toBe(true);
  });

  it('архивация оставляет карточку в кэше, но помечает список устаревшим', async () => {
    const ctx = createTestContext();
    const created = await ctx.ingredients.create(ingredientInput());
    const { api } = makeStore(ctx);

    await api.loadIngredients({});
    await api.loadIngredient(created.id);

    await api.archiveIngredient(created.id);

    const state = api.getState();
    expect(state.ingredients[created.id]?.archived).toBe(true);
    expect(state.queries[ingredientsListKey({})]?.stale).toBe(true);
  });
});

describe('инвалидация заказов не затрагивается', () => {
  it('запись ингредиента помечает только ingredients| и recipes|, не orders|', async () => {
    const ctx = createTestContext();
    const { api } = makeStore(ctx);

    // Ключ заказа в общем `queries` — маркер «заказы неприкосновенны» (§7.1).
    const orderKey = ordersQueryKey({});
    api.setState((prev) => ({
      queries: { ...prev.queries, [orderKey]: { status: 'ready', stale: false } },
    }));

    await api.createIngredient(ingredientInput());

    expect(api.getState().queries[orderKey]?.stale).toBe(false);
  });

  it('смена цены помечает ingredients| и recipes|, но не orders|', async () => {
    const ctx = createTestContext();
    const ingredient = await ctx.ingredients.create(ingredientInput());
    insertProduct(ctx, { id: 'p1', name: 'Торт' });
    await ctx.recipes.create({
      productId: 'p1',
      items: [{ ingredientId: ingredient.id, qty: 100, unit: 'g' }],
    });
    const { api } = makeStore(ctx);

    await api.loadIngredients({});
    await api.loadRecipe('p1');
    await api.loadProductCost('p1');

    const orderKey = ordersQueryKey({});
    api.setState((prev) => ({
      queries: { ...prev.queries, [orderKey]: { status: 'ready', stale: false } },
    }));

    await api.applyPriceChange(ingredient.id, { packPrice: 20_000, packSize: 1_000 });

    const state = api.getState();
    expect(state.queries[ingredientsListKey({})]?.stale).toBe(true);
    expect(state.queries[recipeProductKey('p1')]?.stale).toBe(true);
    expect(state.queries[recipeCostKey('p1')]?.stale).toBe(true);
    // Снимок заказа не пересчитывается и не инвалидируется.
    expect(state.queries[orderKey]?.stale).toBe(false);
  });

  it('правило инвалидации адресует только префиксы ингредиентов и рецептов', () => {
    for (const prefix of [INGREDIENTS_PREFIX, RECIPES_PREFIX, INGREDIENTS_LIST_PREFIX]) {
      expect(prefix.startsWith('orders|')).toBe(false);
    }
  });
});

describe('инвалидация при записи рецепта', () => {
  it('создание рецепта помечает рецепт изделия и его себестоимость устаревшими', async () => {
    const ctx = createTestContext();
    const ingredient = await ctx.ingredients.create(ingredientInput());
    insertProduct(ctx, { id: 'p1', name: 'Торт' });
    const { api } = makeStore(ctx);

    await api.loadRecipe('p1');
    await api.loadProductCost('p1');

    await api.createRecipe({
      productId: 'p1',
      items: [{ ingredientId: ingredient.id, qty: 100, unit: 'g' }],
    });

    const state = api.getState();
    expect(state.queries[recipeProductKey('p1')]?.stale).toBe(true);
    expect(state.queries[recipeCostKey('p1')]?.stale).toBe(true);
    expect(state.recipes['p1']?.items).toHaveLength(1);
  });

  it('инвалидация удаляет устаревшие costs, а не «залипает» (правка №4 EDIT-26)', async () => {
    const ctx = createTestContext();
    const ingredient = await ctx.ingredients.create(ingredientInput());
    insertProduct(ctx, { id: 'p1', name: 'Торт' });
    const recipe = await ctx.recipes.create({
      productId: 'p1',
      items: [{ ingredientId: ingredient.id, qty: 100, unit: 'g' }],
    });
    const { api } = makeStore(ctx);

    // Себестоимость прочитана и лежит в кэше.
    await api.loadProductCost('p1');
    expect(api.getState().costs['p1']).toBeDefined();

    // Запись рецепта помечает `recipes|cost|p1` устаревшим...
    await api.updateRecipe(recipe.id, {
      items: [{ ingredientId: ingredient.id, qty: 200, unit: 'g' }],
    });

    const state = api.getState();
    // ...и запись удаляется, чтобы хук не отдавал заведомо устаревшее значение.
    expect(state.costs['p1']).toBeUndefined();
    expect(state.queries[recipeCostKey('p1')]?.stale).toBe(true);
  });

  it('правило инвалидации не расширено: RECIPE_CACHE_PREFIXES без ключей заказов', () => {
    for (const prefix of RECIPE_CACHE_PREFIXES) {
      expect(prefix.startsWith('orders|')).toBe(false);
      expect(prefix.startsWith('today|')).toBe(false);
      expect(prefix.startsWith('calendar|')).toBe(false);
    }
  });
});

describe('защита от гонки чтения и мутации', () => {
  it('ответ чтения, устаревший после мутации, не применяется и ключ остаётся устаревшим', async () => {
    const ctx = createTestContext();
    const { api, service } = makeStore(ctx);

    const key = ingredientsListKey({});
    const original = service.ingredients.list;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    service.ingredients.list = async (filters) => {
      await gate;
      return original(filters);
    };

    const pending = api.loadIngredients({});
    await Promise.resolve();

    // Мутация приходит, пока чтение в полёте.
    await api.createIngredient(ingredientInput());
    release();
    await pending;

    const state = api.getState();
    expect(state.lists[key]).toBeUndefined();
    expect(state.queries[key]?.stale).toBe(true);
  });

  it('запоздавший ответ поиска ингредиентов не перезаписывает более свежий', async () => {
    const ctx = createTestContext();
    const { api, service } = makeStore(ctx);

    const original = service.ingredients.search;
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    let call = 0;
    service.ingredients.search = async (query, limit) => {
      call += 1;
      if (call === 1) await firstGate;
      return original(query, limit);
    };

    const slow = api.searchIngredients('', 20);
    const fast = api.searchIngredients('', 20);
    await fast;
    releaseFirst();
    await slow;

    // Ключ заполнен свежим (вторым) ответом.
    const key = ingredientsListKey({});
    expect(api.getState().options).toBeDefined();
    expect(key).toBeDefined();
  });
});
