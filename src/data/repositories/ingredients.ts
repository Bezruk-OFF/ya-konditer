/**
 * Репозиторий ингредиентов: справочник с фасовкой и ценой за базовую единицу
 * (§5.1 `plans/STAGE-4-RECIPES.md`).
 *
 * Контракт:
 *
 * - [`ingredients.search(query, limit): Promise<IngredientOption[]>`](ingredients.ts);
 * - [`ingredients.list(filters): Promise<IngredientView[]>`](ingredients.ts);
 * - [`ingredients.getById(id): Promise<IngredientView | null>`](ingredients.ts);
 * - [`ingredients.create(input): Promise<IngredientView>`](ingredients.ts);
 * - [`ingredients.update(id, input): Promise<IngredientView>`](ingredients.ts);
 * - [`ingredients.archive(id)/restore(id)`](ingredients.ts) — мягкое удаление;
 * - [`ingredients.priceImpact(id, next): Promise<PriceImpact>`](ingredients.ts) —
 *   показ последствий смены цены ДО записи;
 * - [`ingredients.applyPriceChange(id, next): Promise<ApplyPriceResult>`](ingredients.ts) —
 *   единственная запись, меняющая ингредиент и пересобирающая пару снимков
 *   `pack_price_snapshot`/`pack_size_snapshot` строк активных рецептов **одной
 *   транзакцией** (правка №1 EDIT-6).
 *
 * `base_unit_price` вычисляет репозиторий, а не форма: цена за базовую единицу
 * — производное от `pack_price`/`pack_size`, и доверять готовому числу из формы
 * нельзя (§5.1 инварианты). С правкой №1 EDIT-6 эта величина справочная
 * (display-only): себестоимость считается по паре «цена/размер упаковки».
 * Снимки оформленных заказов эта запись НЕ трогает: `orders.cost_snapshot`
 * и `order_items.unit_cost` неприкосновенны (§6, §7).
 */

import { and, asc, eq, inArray, isNotNull, isNull } from 'drizzle-orm';
import { ZodError } from 'zod';

import { baseUnitPriceKopecks } from '@/domain/units';
import type { Unit } from '@/domain/units';

import type { SettingsRepository } from '../settings';
import { ingredients, products, recipeItems, recipes } from '../schema';
import { computeRecipeCost, readCostOptions } from './costing';
import type { CostItemInput, CostOptions } from './costing';
import { notFoundError, validationError } from './types';
import type { RepositoryDeps, SqlExecutor } from './types';
import { createIngredientSchema, priceChangeSchema, updateIngredientSchema } from './validation';

/** Ошибка сбоя хранилища: ввод не теряется, повтор — вручную. */
function storageError(message: string, error: unknown): Error {
  return new Error(`${message}: ${error instanceof Error ? error.message : String(error)}`);
}

/** Ингредиент в объёме быстрого выбора (редактор рецепта, мастер заказа). */
export interface IngredientOption {
  id: string;
  name: string;
  /** Базовая единица измерения. */
  unit: Unit;
  /** Копейки за базовую единицу (справочно: показ и сортировка). */
  baseUnitPrice: number;
  /** Копейки за упаковку: источник для расчёта себестоимости строки. */
  packPrice: number;
  /** Размер упаковки в базовой единице: знаменатель расчёта строки. */
  packSize: number;
}

/** Ингредиент в объёме справочника. */
export interface IngredientView {
  id: string;
  name: string;
  unit: Unit;
  /** Копейки за фасовку. */
  packPrice: number;
  /** Размер фасовки в базовой единице (`> 0`). */
  packSize: number;
  /** Копейки за базовую единицу (производное). */
  baseUnitPrice: number;
  supplier: string | null;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Что показывать в списке ингредиентов. */
export type IngredientStatus = 'active' | 'archived' | 'all';

/** Порядок ингредиентов в списке. */
export type IngredientSort = 'name_asc' | 'price_asc' | 'price_desc';

/** Фильтры списка ингредиентов. */
export interface IngredientFilters {
  /** Поисковая строка: название или поставщик. */
  query?: string;
  status?: IngredientStatus;
  sort?: IngredientSort;
}

/** Вход создания ингредиента. `baseUnitPrice` не принимается — его считает репозиторий. */
export interface CreateIngredientInput {
  name: string;
  unit: Unit;
  packPrice?: number;
  packSize?: number;
  supplier?: string | null;
}

/** Вход обновления ингредиента. Отсутствующий ключ означает «не менять». */
export interface UpdateIngredientInput {
  name?: string;
  unit?: Unit;
  packPrice?: number;
  packSize?: number;
  supplier?: string | null;
}

/** Новые цена и фасовка для пересчёта цены за базовую единицу. */
export interface PriceChangeInput {
  packPrice: number;
  packSize: number;
}

/** Последствие смены цены по одному активному рецепту. */
export interface RecipeCostChange {
  recipeId: string;
  productId: string;
  productName: string;
  /** Себестоимость единицы изделия до изменения. */
  oldUnitCost: number;
  /** Себестоимость единицы изделия после изменения. */
  newUnitCost: number;
}

/** Последствия смены цены ингредиента: сам ингредиент и затронутые рецепты. */
export interface PriceImpact {
  ingredient: IngredientView;
  recipes: RecipeCostChange[];
}

/** Результат применения смены цены: ингредиент и пересчитанные рецепты. */
export interface ApplyPriceResult {
  ingredient: IngredientView;
  affected: RecipeCostChange[];
}

/** Публичный контракт репозитория ингредиентов. */
export interface IngredientsRepository {
  search(query: string, limit: number): Promise<IngredientOption[]>;
  list(filters?: IngredientFilters): Promise<IngredientView[]>;
  getById(id: string): Promise<IngredientView | null>;
  create(input: CreateIngredientInput): Promise<IngredientView>;
  update(id: string, input: UpdateIngredientInput): Promise<IngredientView>;
  archive(id: string): Promise<void>;
  restore(id: string): Promise<IngredientView>;
  /** Последствия изменения цены/фасовки: затронутые активные рецепты. */
  priceImpact(id: string, next: PriceChangeInput): Promise<PriceImpact>;
  /** Применяет изменение цены и пересобирает снимки строк рецептов. */
  applyPriceChange(id: string, next: PriceChangeInput): Promise<ApplyPriceResult>;
}

/** Преобразует ошибку Zod в ошибку репозитория с кодом `validation`. */
function parseOrThrow<T>(parse: () => T, message: string): T {
  try {
    return parse();
  } catch (error) {
    if (error instanceof ZodError) {
      throw validationError(message, error.issues);
    }
    throw error;
  }
}

/** Минимальная форма строки ингредиента для модели справочника. */
interface IngredientRow {
  id: string;
  name: string;
  unit: Unit;
  packPrice: number;
  packSize: number;
  baseUnitPrice: number;
  supplier: string | null;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
}

/** Приводит строку таблицы к модели справочника. */
function toView(row: IngredientRow): IngredientView {
  return {
    id: row.id,
    name: row.name,
    unit: row.unit,
    packPrice: row.packPrice,
    packSize: row.packSize,
    baseUnitPrice: row.baseUnitPrice,
    supplier: row.supplier,
    archived: row.archivedAt !== null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** Сравнение по названию, затем по ID — стабильный порядок. */
function sortIngredients(rows: readonly IngredientRow[], sort: IngredientSort): IngredientRow[] {
  const byId = (left: IngredientRow, right: IngredientRow): number =>
    left.id < right.id ? -1 : left.id > right.id ? 1 : 0;

  const sorted = [...rows];
  switch (sort) {
    case 'price_asc':
      sorted.sort((left, right) => left.baseUnitPrice - right.baseUnitPrice || byId(left, right));
      break;
    case 'price_desc':
      sorted.sort((left, right) => right.baseUnitPrice - left.baseUnitPrice || byId(left, right));
      break;
    case 'name_asc':
    default:
      sorted.sort((left, right) => left.name.localeCompare(right.name) || byId(left, right));
  }

  return sorted;
}

/**
 * Создаёт репозиторий ингредиентов.
 *
 * `deps` (`createId`, `now`) внедряются ради управляемости в тестах. `settings`
 * нужен расчёту себестоимости при показе последствий смены цены: ставка труда
 * и упаковка по умолчанию — часть формулы, без них `unitCost` был бы неполным.
 */
export function createIngredientsRepository(
  db: SqlExecutor,
  deps: RepositoryDeps,
  options: { settings: SettingsRepository },
): IngredientsRepository {
  /** Читает ингредиент по ID независимо от архивности. */
  function readRow(id: string): IngredientRow | null {
    const row = db.select().from(ingredients).where(eq(ingredients.id, id)).get();
    return row === undefined ? null : row;
  }

  /** Требует существования ингредиента и возвращает его модель. */
  function requireIngredient(id: string): IngredientView {
    const row = readRow(id);
    if (row === null) throw notFoundError('Ингредиент не найден');
    return toView(row);
  }

  /**
   * Собирает затронутые активные рецепты и считает себестоимость единицы
   * до и после смены цены. Пара `next` («цена упаковки + размер упаковки»)
   * подставляется вместо снимка только для изменяемого ингредиента; остальные
   * строки берут свой снимок (правка №1 EDIT-6).
   */
  async function collectImpact(
    ingredientId: string,
    next: { packPrice: number; packSize: number },
    costOptions: CostOptions,
  ): Promise<RecipeCostChange[]> {
    // Рецепты, где есть строки этого ингредиента и рецепт активен.
    const headerRows = db
      .select({
        recipeId: recipes.id,
        productId: recipes.productId,
        productName: products.name,
      })
      .from(recipeItems)
      .innerJoin(recipes, eq(recipeItems.recipeId, recipes.id))
      .innerJoin(products, eq(recipes.productId, products.id))
      .where(and(eq(recipeItems.ingredientId, ingredientId), isNull(recipes.archivedAt)))
      .all();

    // Один рецепт считается один раз, даже если ингредиент встречается дважды.
    const uniqueRecipeIds = new Map<string, { productId: string; productName: string }>();
    for (const row of headerRows) {
      if (!uniqueRecipeIds.has(row.recipeId)) {
        uniqueRecipeIds.set(row.recipeId, {
          productId: row.productId,
          productName: row.productName,
        });
      }
    }

    const result: RecipeCostChange[] = [];

    for (const [recipeId, meta] of uniqueRecipeIds) {
      const header = db
        .select({
          yieldQty: recipes.yieldQty,
          laborMinutes: recipes.laborMinutes,
        })
        .from(recipes)
        .where(eq(recipes.id, recipeId))
        .get();
      if (header === undefined) continue;

      const itemRows = db
        .select({
          ingredientId: recipeItems.ingredientId,
          qty: recipeItems.qty,
          unit: recipeItems.unit,
          wastePct: recipeItems.wastePct,
          packPriceSnapshot: recipeItems.packPriceSnapshot,
          packSizeSnapshot: recipeItems.packSizeSnapshot,
        })
        .from(recipeItems)
        .where(eq(recipeItems.recipeId, recipeId))
        .all();

      const oldItems: CostItemInput[] = itemRows.map((row) => ({
        qty: row.qty,
        unit: row.unit,
        wastePct: row.wastePct,
        packPrice: row.packPriceSnapshot,
        packSize: row.packSizeSnapshot,
      }));
      const newItems: CostItemInput[] = itemRows.map((row) => ({
        qty: row.qty,
        unit: row.unit,
        wastePct: row.wastePct,
        packPrice: row.ingredientId === ingredientId ? next.packPrice : row.packPriceSnapshot,
        packSize: row.ingredientId === ingredientId ? next.packSize : row.packSizeSnapshot,
      }));

      const recipeInput = {
        laborMinutes: header.laborMinutes,
        yieldQty: header.yieldQty,
      };

      result.push({
        recipeId,
        productId: meta.productId,
        productName: meta.productName,
        oldUnitCost: computeRecipeCost(recipeInput, oldItems, costOptions).unitCost,
        newUnitCost: computeRecipeCost(recipeInput, newItems, costOptions).unitCost,
      });
    }

    return result;
  }

  return {
    async search(query, limit) {
      const trimmed = (query ?? '').trim();
      const max = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : undefined;

      const rows = db
        .select({
          id: ingredients.id,
          name: ingredients.name,
          unit: ingredients.unit,
          baseUnitPrice: ingredients.baseUnitPrice,
          packPrice: ingredients.packPrice,
          packSize: ingredients.packSize,
        })
        .from(ingredients)
        .where(isNull(ingredients.archivedAt))
        .orderBy(asc(ingredients.name), asc(ingredients.id))
        .all();

      // Регистронезависимый поиск по кириллице — в адаптере: SQLite `LIKE`
      // регистр кириллицы не приводит.
      const normalized = trimmed.toLowerCase();
      const matches =
        normalized === ''
          ? rows
          : rows.filter((row) => row.name.toLowerCase().includes(normalized));

      return (max === undefined ? matches : matches.slice(0, max)).map((row) => ({
        id: row.id,
        name: row.name,
        unit: row.unit,
        baseUnitPrice: row.baseUnitPrice,
        packPrice: row.packPrice,
        packSize: row.packSize,
      }));
    },

    async list(filters = {}) {
      const status = filters.status ?? 'active';
      const conditions = [];

      if (status === 'active') conditions.push(isNull(ingredients.archivedAt));
      else if (status === 'archived') conditions.push(isNotNull(ingredients.archivedAt));

      const rows = db
        .select()
        .from(ingredients)
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .all();

      const normalized = (filters.query ?? '').trim().toLowerCase();
      const matched =
        normalized === ''
          ? rows
          : rows.filter(
              (row) =>
                row.name.toLowerCase().includes(normalized) ||
                (row.supplier ?? '').toLowerCase().includes(normalized),
            );

      return sortIngredients(matched, filters.sort ?? 'name_asc').map(toView);
    },

    async getById(id) {
      const row = readRow(id);
      return row === null ? null : toView(row);
    },

    async create(input) {
      const parsed = parseOrThrow(
        () => createIngredientSchema.parse(input),
        'Некорректные данные ингредиента',
      );

      const id = deps.createId();
      const timestamp = deps.now();

      db.insert(ingredients)
        .values({
          id,
          name: parsed.name,
          unit: parsed.unit,
          packPrice: parsed.packPrice,
          packSize: parsed.packSize,
          // Цена за базовую единицу считается репозиторием, не формой.
          baseUnitPrice: baseUnitPriceKopecks(parsed.packPrice, parsed.packSize),
          supplier: parsed.supplier ?? null,
          createdAt: timestamp,
          updatedAt: timestamp,
          archivedAt: null,
        })
        .run();

      return requireIngredient(id);
    },

    async update(id, input) {
      const parsed = parseOrThrow(
        () => updateIngredientSchema.parse(input ?? {}),
        'Некорректные данные ингредиента',
      );
      const current = readRow(id);
      if (current === null) throw notFoundError('Ингредиент не найден');

      // Цена за базовую единицу пересчитывается из эффективных фасовки и цены.
      const nextPackPrice = parsed.packPrice ?? current.packPrice;
      const nextPackSize = parsed.packSize ?? current.packSize;

      const timestamp = deps.now();
      db.update(ingredients)
        .set({
          updatedAt: timestamp,
          ...(input.name !== undefined ? { name: parsed.name as string } : {}),
          ...(input.unit !== undefined ? { unit: parsed.unit as Unit } : {}),
          ...(input.packPrice !== undefined || input.packSize !== undefined
            ? {
                packPrice: nextPackPrice,
                packSize: nextPackSize,
                baseUnitPrice: baseUnitPriceKopecks(nextPackPrice, nextPackSize),
              }
            : {}),
          ...(input.supplier !== undefined ? { supplier: parsed.supplier ?? null } : {}),
        })
        .where(eq(ingredients.id, id))
        .run();

      return requireIngredient(id);
    },

    async archive(id) {
      // Требуем неархивную запись: повторное архивирование — сигнал устаревших
      // данных на экране, а не молчаливая запись.
      const existing = db
        .select({ id: ingredients.id })
        .from(ingredients)
        .where(and(eq(ingredients.id, id), isNull(ingredients.archivedAt)))
        .get();
      if (existing === undefined) throw notFoundError('Ингредиент не найден');

      const timestamp = deps.now();
      db.update(ingredients)
        .set({ archivedAt: timestamp, updatedAt: timestamp })
        .where(eq(ingredients.id, id))
        .run();
    },

    async restore(id) {
      requireIngredient(id);
      const timestamp = deps.now();
      db.update(ingredients)
        .set({ archivedAt: null, updatedAt: timestamp })
        .where(eq(ingredients.id, id))
        .run();
      return requireIngredient(id);
    },

    async priceImpact(id, next) {
      const parsed = parseOrThrow(
        () => priceChangeSchema.parse(next),
        'Некорректные данные цены ингредиента',
      );
      const view = requireIngredient(id);
      const costOptions = await readCostOptions(options.settings);

      return {
        ingredient: view,
        recipes: await collectImpact(
          id,
          { packPrice: parsed.packPrice, packSize: parsed.packSize },
          costOptions,
        ),
      };
    },

    async applyPriceChange(id, next) {
      const parsed = parseOrThrow(
        () => priceChangeSchema.parse(next),
        'Некорректные данные цены ингредиента',
      );

      const current = readRow(id);
      if (current === null) throw notFoundError('Ингредиент не найден');

      // `base_unit_price` остаётся справочным и пересчитывается; себестоимость
      // считается по паре, поэтому impact строится на паре (§3.3).
      const newBaseUnitPrice = baseUnitPriceKopecks(parsed.packPrice, parsed.packSize);
      const costOptions = await readCostOptions(options.settings);

      // Список затронутых активных рецептов считается ДО записи: после
      // обновления снимков «старую» себестоимость уже не восстановить.
      const affectedRecipeIds = db
        .select({ recipeId: recipes.id })
        .from(recipeItems)
        .innerJoin(recipes, eq(recipeItems.recipeId, recipes.id))
        .where(and(eq(recipeItems.ingredientId, id), isNull(recipes.archivedAt)))
        .all()
        .map((row) => row.recipeId);
      const uniqueRecipeIds = [...new Set(affectedRecipeIds)];

      const affected = await collectImpact(
        id,
        { packPrice: parsed.packPrice, packSize: parsed.packSize },
        costOptions,
      );

      const timestamp = deps.now();

      // Ингредиент и снимки строк всех затронутых рецептов — одной транзакцией:
      // частичный пересчёт смешал бы старую и новую цену в одной себестоимости.
      try {
        db.transaction((tx) => {
          tx.update(ingredients)
            .set({
              packPrice: parsed.packPrice,
              packSize: parsed.packSize,
              baseUnitPrice: newBaseUnitPrice,
              updatedAt: timestamp,
            })
            .where(eq(ingredients.id, id))
            .run();

          if (uniqueRecipeIds.length > 0) {
            tx.update(recipeItems)
              .set({
                packPriceSnapshot: parsed.packPrice,
                packSizeSnapshot: parsed.packSize,
              })
              .where(
                and(
                  eq(recipeItems.ingredientId, id),
                  inArray(recipeItems.recipeId, uniqueRecipeIds),
                ),
              )
              .run();
          }
        });
      } catch (error) {
        throw storageError('Не удалось применить изменение цены ингредиента', error);
      }

      return { ingredient: requireIngredient(id), affected };
    },
  };
}
