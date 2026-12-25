/**
 * Тесты кэша каталога после правки №5 EDIT-10 (управление категориями).
 *
 * Стенд — настоящий SQLite (`node:sqlite`) из `src/data/__tests__/support`:
 * проверяются именно те запросы, которые порождают репозитории. Стор
 * React-независим, поэтому слой проверяется без устройства:
 *
 * - строки управления категориями читаются по ключу `catalog|category-rows`;
 * - после переименования/удаления каталог инвалидируется: строки и список
 *   помечены `stale`, `dataRevision` растёт, а подсказки формы перечитываются;
 * - ошибка записи не меняет кэш и не повышает ревизию.
 */

import { createTestContext, insertProduct } from '@/data/__tests__/support/node-sqlite';
import type { TestContext } from '@/data/__tests__/support/node-sqlite';

import { CATALOG_CATEGORIES_KEY, CATALOG_CATEGORY_ROWS_KEY, catalogListKey } from '../keys';
import { createCatalogService } from '../service';
import { createCatalogStore } from '../store';

/** Собирает сервис каталога над репозиторием стенда и стор над ним. */
function makeStore(ctx: TestContext) {
  const service = createCatalogService({ products: ctx.products });
  const api = createCatalogStore(service);
  return { api, service };
}

describe('строки управления категориями', () => {
  it('читает категории с числом изделий по нормализованному совпадению', async () => {
    const ctx = createTestContext();
    insertProduct(ctx, { id: 'p1', name: 'A', category: 'Торты' });
    insertProduct(ctx, { id: 'p2', name: 'B', category: 'торты' });
    insertProduct(ctx, { id: 'p3', name: 'C', category: 'Пирожные' });
    const { api } = makeStore(ctx);

    await api.loadCategoryRows();

    const state = api.getState();
    expect(state.queries[CATALOG_CATEGORY_ROWS_KEY]?.status).toBe('ready');
    // «Торты» и «торты» слиты в одну строку с двумя изделиями.
    const byName = new Map(state.categoryRows.map((row) => [row.name.toLowerCase(), row.count]));
    expect(byName.get('торты')).toBe(2);
    expect(byName.get('пирожные')).toBe(1);

    ctx.close();
  });
});

describe('инвалидация после операций над категорией', () => {
  it('переименование помечает строки и подсказки устаревшими и повышает ревизию', async () => {
    const ctx = createTestContext();
    insertProduct(ctx, { id: 'p1', name: 'A', category: 'Торты' });
    const { api } = makeStore(ctx);

    await api.loadCategories();
    await api.loadCategoryRows();
    const revisionBefore = api.getState().dataRevision;

    const result = await api.renameCategory('торты', 'Десерты');
    expect(result).toEqual({ name: 'Десерты', affected: 1 });

    const state = api.getState();
    expect(state.dataRevision).toBe(revisionBefore + 1);
    expect(state.queries[CATALOG_CATEGORIES_KEY]?.stale).toBe(true);
    expect(state.queries[CATALOG_CATEGORY_ROWS_KEY]?.stale).toBe(true);

    // Перечитывание отдаёт обновлённое имя.
    await api.loadCategories({ force: true });
    expect(api.getState().categories).toEqual(['Десерты']);

    ctx.close();
  });

  it('удаление помечает выборки устаревшими, изделия сохраняются', async () => {
    const ctx = createTestContext();
    insertProduct(ctx, { id: 'p1', name: 'A', category: 'Торты' });
    insertProduct(ctx, { id: 'p2', name: 'B', category: 'Торты' });
    const { api } = makeStore(ctx);

    await api.loadCategoryRows();

    const result = await api.deleteCategory('Торты');
    expect(result.affected).toBe(2);
    expect(api.getState().queries[CATALOG_CATEGORY_ROWS_KEY]?.stale).toBe(true);

    await api.loadCategoryRows({ force: true });
    expect(api.getState().categoryRows).toEqual([]);

    // Изделия не удалены — снята только категория.
    const remaining = await ctx.products.list({ status: 'all' });
    expect(remaining.map((row) => row.id).sort()).toEqual(['p1', 'p2']);
    expect(remaining.every((row) => row.category === null)).toBe(true);

    ctx.close();
  });

  it('ошибка записи не меняет кэш и ревизию', async () => {
    const ctx = createTestContext();
    insertProduct(ctx, { id: 'p1', name: 'A', category: 'Торты' });
    const { api } = makeStore(ctx);

    await api.loadCategoryRows();
    const revisionBefore = api.getState().dataRevision;
    const rowsBefore = api.getState().categoryRows;

    await expect(api.deleteCategory('Торты', { onNonEmpty: 'block' })).rejects.toMatchObject({
      code: 'conflict',
    });

    const state = api.getState();
    expect(state.dataRevision).toBe(revisionBefore);
    expect(state.categoryRows).toBe(rowsBefore);

    ctx.close();
  });

  it('createCategory в варианте A не создаёт категорию, но инвалидирует', async () => {
    const ctx = createTestContext();
    insertProduct(ctx, { id: 'p1', name: 'A', category: 'Торты' });
    const { api } = makeStore(ctx);

    await api.loadCategoryRows();
    const revisionBefore = api.getState().dataRevision;

    const result = await api.createCategory('Новая');
    expect(result).toEqual({ name: 'Новая', affected: 0 });
    // Список производен от изделий: категория не появилась.
    expect(api.getState().dataRevision).toBe(revisionBefore + 1);

    await api.loadCategoryRows({ force: true });
    expect(api.getState().categoryRows.map((row) => row.name)).toEqual(['Торты']);

    ctx.close();
  });
});

describe('инвалидация после внешней записи в справочник изделий (правка №3 EDIT-25)', () => {
  it('изделие, созданное в обход каталога, видно в «Действующих» после invalidate', async () => {
    const ctx = createTestContext();
    insertProduct(ctx, { id: 'p1', name: 'Наполеон' });
    const { api } = makeStore(ctx);
    const key = catalogListKey({ status: 'active' });

    // Каталог прочитал активный список: изделие из мастера ещё не создано.
    await api.loadList({ status: 'active' });
    expect(api.getState().lists[key]?.map((row) => row.id)).toEqual(['p1']);

    // Быстрое создание изделия идёт вне каталога — прямо через репозиторий.
    const option = await ctx.products.create({ name: 'Эклер', basePrice: 15_000 });

    // Пока каталог не инвалидирован, выборка считается свежей: чтение пропускается.
    await api.loadList({ status: 'active' });
    expect(api.getState().lists[key]?.map((row) => row.id)).toEqual(['p1']);

    // Мост инвалидации (или штатная мутация) помечает выборку устаревшей.
    api.invalidate();
    expect(api.getState().queries[key]?.stale).toBe(true);

    // Перечитывание отдаёт свежий список — изделие «всплывает» в «Действующих».
    await api.loadList({ status: 'active' });
    expect(
      api
        .getState()
        .lists[key]?.map((row) => row.id)
        .sort(),
    ).toEqual([option.id, 'p1'].sort());

    ctx.close();
  });
});
