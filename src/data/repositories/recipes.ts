/**
 * Репозиторий рецептов изделий: чтение, запись и расчёт себестоимости
 * (§5.2 `plans/STAGE-4-RECIPES.md`).
 *
 * Контракт:
 *
 * - [`recipes.getById(id): Promise<RecipeView | null>`](recipes.ts);
 * - [`recipes.getByProduct(productId): Promise<RecipeView | null>`](recipes.ts);
 * - [`recipes.create(input): Promise<RecipeView>`](recipes.ts);
 * - [`recipes.update(id, input): Promise<RecipeView>`](recipes.ts);
 * - [`recipes.archive(id): Promise<void>`](recipes.ts) — мягкое удаление;
 * - [`recipes.costOf(input): Promise<RecipeCost>`](recipes.ts) — превью без записи;
 * - [`recipes.costForProduct(productId): Promise<ProductCostInfo | null>`](recipes.ts) —
 *   авто-себестоимость единицы изделия для мастера заказа.
 *
 * Инварианты (§5.2):
 *
 * - `items` — минимум одна строка; `qty > 0`; единица строки совместима
 *   по измерению с базовой единицей ингредиента (иначе `validation`);
 * - `wastePct` в `0..100`; `yieldQty > 0`; `laborMinutes ≥ 0`;
 *   `packagingCost ≥ 0` или отсутствует;
 * - активный рецепт у изделия один (частичный уникальный индекс; повторное
 *   создание — `conflict`);
 * - `priceSnapshot` строки = текущий `base_unit_price` ингредиента на момент
 *   записи;
 * - `lineCost` и `cost` считаются доменом [`cost.ts`](../../domain/cost.ts:1);
 *   вход не принимает готовые суммы.
 *
 * Записи `create`/`update` выполняются одной транзакцией с заранее известными
 * ключами. Себестоимость хранимого рецепта считается по `price_snapshot` строк:
 * снимок держится в актуальном состоянии осознанным `applyPriceChange`
 * ингредиента, а не фоновым пересчётом.
 */

import { and, asc, eq, isNull } from 'drizzle-orm';
import { ZodError } from 'zod';

import { recommendedPriceForMargin } from '@/domain/cost';
import type { RecipeCost } from '@/domain/cost';
import { areUnitsCompatible } from '@/domain/units';
import type { Unit } from '@/domain/units';

import type { SettingsRepository } from '../settings';
import { ingredients, products, recipeItems, recipes } from '../schema';
import { computeLineCost, computeRecipeCost, readCostOptions } from './costing';
import type { CostItemInput } from './costing';
import { conflictError, notFoundError, validationError } from './types';
import type { RepositoryDeps, SqlExecutor } from './types';
import { createRecipeSchema, recipeCostSchema, updateRecipeSchema } from './validation';

/** Строка рецепта на входе создания и обновления. */
export interface RecipeItemInput {
  ingredientId: string;
  /** Количество; `> 0`. */
  qty: number;
  unit: Unit;
  /** Отход, `0..100`. */
  wastePct?: number;
}

/** Строка рецепта в модели чтения с готовой стоимостью строки. */
export interface RecipeItemView {
  id: string;
  ingredientId: string;
  ingredientName: string;
  /** Базовая единица ингредиента. */
  ingredientUnit: Unit;
  qty: number;
  unit: Unit;
  wastePct: number;
  /** Снимок цены за базовую единицу на момент записи строки. */
  priceSnapshot: number;
  position: number;
  /** Стоимость строки: `ingredientLineCost()` без учёта деления на выход. */
  lineCost: number;
}

/** Разложение себестоимости рецепта; `unitCost` — на одну единицу изделия. */
export type { RecipeCost };

/** Рецепт в модели чтения. */
export interface RecipeView {
  id: string;
  productId: string;
  productName: string;
  name: string | null;
  yieldQty: number;
  yieldUnit: Unit;
  laborMinutes: number;
  /** Копейки упаковки на батч; `null` — берётся настройка по умолчанию. */
  packagingCost: number | null;
  note: string | null;
  archived: boolean;
  items: RecipeItemView[];
  /** Себестоимость по снимкам строк рецепта. */
  cost: RecipeCost;
}

/** Вход создания рецепта. */
export interface CreateRecipeInput {
  productId: string;
  name?: string | null;
  yieldQty?: number;
  yieldUnit?: Unit;
  laborMinutes?: number;
  packagingCost?: number | null;
  note?: string | null;
  items: RecipeItemInput[];
}

/** Вход обновления рецепта: всё, кроме `productId`; `items` заменяет строки целиком. */
export interface UpdateRecipeInput {
  name?: string | null;
  yieldQty?: number;
  yieldUnit?: Unit;
  laborMinutes?: number;
  packagingCost?: number | null;
  note?: string | null;
  items?: RecipeItemInput[];
}

/** Вход предпросмотра себестоимости без записи. */
export interface RecipeCostInput {
  yieldQty: number;
  laborMinutes?: number;
  packagingCost?: number | null;
  items: RecipeItemInput[];
}

/** Авто-себестоимость изделия для позиции заказа. */
export interface ProductCostInfo {
  productId: string;
  /** Себестоимость одной единицы изделия. */
  unitCost: number;
  ingredientsCost: number;
  packagingCost: number;
  laborCost: number;
  /** Рекомендуемая цена единицы по целевой марже. */
  recommendedPrice: number;
}

/** Публичный контракт репозитория рецептов. */
export interface RecipesRepository {
  getById(id: string): Promise<RecipeView | null>;
  getByProduct(productId: string): Promise<RecipeView | null>;
  create(input: CreateRecipeInput): Promise<RecipeView>;
  update(id: string, input: UpdateRecipeInput): Promise<RecipeView>;
  archive(id: string): Promise<void>;
  /** Расчёт себестоимости без записи: превью в редакторе. */
  costOf(input: RecipeCostInput): Promise<RecipeCost>;
  /** Единицы изделия: авто-себестоимость для позиции заказа. */
  costForProduct(productId: string): Promise<ProductCostInfo | null>;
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

/** Подготовленная к вставке строка рецепта со снимком цены. */
interface PreparedItem {
  ingredientId: string;
  qty: number;
  unit: Unit;
  wastePct: number;
  priceSnapshot: number;
  position: number;
}

/**
 * Создаёт репозиторий рецептов.
 *
 * `deps` (`createId`, `now`) внедряются ради управляемости в тестах. `settings`
 * нужен расчёту себестоимости: ставка труда и упаковка по умолчанию — часть
 * формулы (§3.1), а не подставляемые снаружи константы.
 */
export function createRecipesRepository(
  db: SqlExecutor,
  deps: RepositoryDeps,
  options: { settings: SettingsRepository },
): RecipesRepository {
  /** Проверяет изделие и возвращает его название. */
  function requireProduct(productId: string): string {
    const product = db
      .select({ id: products.id, name: products.name, archivedAt: products.archivedAt })
      .from(products)
      .where(eq(products.id, productId))
      .get();

    if (product === undefined) throw notFoundError('Изделие не найдено');
    if (product.archivedAt !== null) throw validationError('Изделие в архиве');
    return product.name;
  }

  /**
   * Проверяет строки и подставляет снимки цен из текущих ингредиентов.
   *
   * Единица строки обязана совпадать по измерению с базовой единицей
   * ингредиента: `kg` к `ml` — ошибка валидации, а не «похожее» число.
   */
  function prepareItems(items: readonly RecipeItemInput[]): PreparedItem[] {
    return items.map((item, index) => {
      const ingredient = db
        .select({
          id: ingredients.id,
          unit: ingredients.unit,
          baseUnitPrice: ingredients.baseUnitPrice,
          archivedAt: ingredients.archivedAt,
        })
        .from(ingredients)
        .where(eq(ingredients.id, item.ingredientId))
        .get();

      if (ingredient === undefined) {
        throw notFoundError(`Ингредиент не найден: ${item.ingredientId}`);
      }
      if (ingredient.archivedAt !== null) {
        throw validationError('Ингредиент в архиве');
      }
      if (!areUnitsCompatible(item.unit, ingredient.unit)) {
        throw validationError(
          `Единица строки (${item.unit}) несовместима с базовой единицей ингредиента (${ingredient.unit})`,
          { path: ['items', index, 'unit'] },
        );
      }

      return {
        ingredientId: item.ingredientId,
        qty: item.qty,
        unit: item.unit,
        wastePct: item.wastePct ?? 0,
        // Снимок цены — текущий `base_unit_price` на момент записи.
        priceSnapshot: ingredient.baseUnitPrice,
        position: index,
      };
    });
  }

  /** Собирает модель рецепта из его строк. */
  async function buildView(header: {
    id: string;
    productId: string;
    productName: string;
    name: string | null;
    yieldQty: number;
    yieldUnit: Unit;
    laborMinutes: number;
    packagingCost: number | null;
    note: string | null;
    archivedAt: string | null;
  }): Promise<RecipeView> {
    const itemRows = db
      .select({
        id: recipeItems.id,
        ingredientId: recipeItems.ingredientId,
        ingredientName: ingredients.name,
        ingredientUnit: ingredients.unit,
        qty: recipeItems.qty,
        unit: recipeItems.unit,
        wastePct: recipeItems.wastePct,
        priceSnapshot: recipeItems.priceSnapshot,
        position: recipeItems.position,
      })
      .from(recipeItems)
      .innerJoin(ingredients, eq(recipeItems.ingredientId, ingredients.id))
      .where(eq(recipeItems.recipeId, header.id))
      .orderBy(asc(recipeItems.position), asc(recipeItems.id))
      .all();

    const costOptions = await readCostOptions(options.settings);

    const items: RecipeItemView[] = itemRows.map((row) => ({
      id: row.id,
      ingredientId: row.ingredientId,
      ingredientName: row.ingredientName,
      ingredientUnit: row.ingredientUnit,
      qty: row.qty,
      unit: row.unit,
      wastePct: row.wastePct,
      priceSnapshot: row.priceSnapshot,
      position: row.position,
      lineCost: computeLineCost({
        qty: row.qty,
        unit: row.unit,
        wastePct: row.wastePct,
        baseUnitPrice: row.priceSnapshot,
      }),
    }));

    const costItems: CostItemInput[] = itemRows.map((row) => ({
      qty: row.qty,
      unit: row.unit,
      wastePct: row.wastePct,
      baseUnitPrice: row.priceSnapshot,
    }));

    const cost = computeRecipeCost(
      {
        packagingCost: header.packagingCost,
        laborMinutes: header.laborMinutes,
        yieldQty: header.yieldQty,
      },
      costItems,
      costOptions,
    );

    return {
      id: header.id,
      productId: header.productId,
      productName: header.productName,
      name: header.name,
      yieldQty: header.yieldQty,
      yieldUnit: header.yieldUnit,
      laborMinutes: header.laborMinutes,
      packagingCost: header.packagingCost,
      note: header.note,
      archived: header.archivedAt !== null,
      items,
      cost,
    };
  }

  /** Читает рецепт по ID (включая архивный) вместе с изделием. */
  async function readRecipeById(id: string): Promise<RecipeView | null> {
    const row = db
      .select({
        id: recipes.id,
        productId: recipes.productId,
        productName: products.name,
        name: recipes.name,
        yieldQty: recipes.yieldQty,
        yieldUnit: recipes.yieldUnit,
        laborMinutes: recipes.laborMinutes,
        packagingCost: recipes.packagingCost,
        note: recipes.note,
        archivedAt: recipes.archivedAt,
      })
      .from(recipes)
      .innerJoin(products, eq(recipes.productId, products.id))
      .where(eq(recipes.id, id))
      .get();

    if (row === undefined) return null;
    return buildView(row);
  }

  return {
    async getById(id) {
      return readRecipeById(id);
    },

    async getByProduct(productId) {
      const row = db
        .select({
          id: recipes.id,
          productId: recipes.productId,
          productName: products.name,
          name: recipes.name,
          yieldQty: recipes.yieldQty,
          yieldUnit: recipes.yieldUnit,
          laborMinutes: recipes.laborMinutes,
          packagingCost: recipes.packagingCost,
          note: recipes.note,
          archivedAt: recipes.archivedAt,
        })
        .from(recipes)
        .innerJoin(products, eq(recipes.productId, products.id))
        .where(and(eq(recipes.productId, productId), isNull(recipes.archivedAt)))
        .get();

      if (row === undefined) return null;
      return buildView(row);
    },

    async create(input) {
      const parsed = parseOrThrow(
        () => createRecipeSchema.parse(input),
        'Некорректные данные рецепта',
      );

      requireProduct(parsed.productId);

      // У изделия не больше одного активного рецепта (частичный уникальный
      // индекс). Проверяем заранее, чтобы отдать `conflict`, а не ошибку SQL.
      const existing = db
        .select({ id: recipes.id })
        .from(recipes)
        .where(and(eq(recipes.productId, parsed.productId), isNull(recipes.archivedAt)))
        .get();
      if (existing !== undefined) {
        throw conflictError('У изделия уже есть активный рецепт');
      }

      const prepared = prepareItems(parsed.items);
      const recipeId = deps.createId();
      const timestamp = deps.now();

      // Рецепт и строки — одной транзакцией с известными заранее ключами.
      db.transaction((tx) => {
        tx.insert(recipes)
          .values({
            id: recipeId,
            productId: parsed.productId,
            name: parsed.name ?? null,
            yieldQty: parsed.yieldQty,
            yieldUnit: parsed.yieldUnit,
            laborMinutes: parsed.laborMinutes,
            packagingCost: parsed.packagingCost ?? null,
            note: parsed.note ?? null,
            createdAt: timestamp,
            updatedAt: timestamp,
            archivedAt: null,
          })
          .run();

        for (const item of prepared) {
          tx.insert(recipeItems)
            .values({
              id: deps.createId(),
              recipeId,
              ingredientId: item.ingredientId,
              qty: item.qty,
              unit: item.unit,
              wastePct: item.wastePct,
              priceSnapshot: item.priceSnapshot,
              position: item.position,
              createdAt: timestamp,
            })
            .run();
        }
      });

      const created = await readRecipeById(recipeId);
      if (created === null) throw notFoundError('Рецепт не найден после создания');
      return created;
    },

    async update(id, input) {
      const parsed = parseOrThrow(
        () => updateRecipeSchema.parse(input ?? {}),
        'Некорректные данные рецепта',
      );

      const existing = db.select({ id: recipes.id }).from(recipes).where(eq(recipes.id, id)).get();
      if (existing === undefined) throw notFoundError('Рецепт не найден');

      // Строки готовятся до транзакции: проверка ссылок и снимок цены —
      // часть валидации, а не «наполовину применённая» запись.
      const prepared = parsed.items === undefined ? undefined : prepareItems(parsed.items);
      const timestamp = deps.now();

      db.transaction((tx) => {
        tx.update(recipes)
          .set({
            updatedAt: timestamp,
            ...(input.name !== undefined ? { name: parsed.name ?? null } : {}),
            ...(input.yieldQty !== undefined ? { yieldQty: parsed.yieldQty as number } : {}),
            ...(input.yieldUnit !== undefined ? { yieldUnit: parsed.yieldUnit as Unit } : {}),
            ...(input.laborMinutes !== undefined
              ? { laborMinutes: parsed.laborMinutes as number }
              : {}),
            ...(input.packagingCost !== undefined
              ? { packagingCost: parsed.packagingCost ?? null }
              : {}),
            ...(input.note !== undefined ? { note: parsed.note ?? null } : {}),
          })
          .where(eq(recipes.id, id))
          .run();

        // `items` заменяет набор строк целиком: старые удаляются, новые
        // вставляются — в одной транзакции, иначе рецепт остался бы без строк.
        if (prepared !== undefined) {
          tx.delete(recipeItems).where(eq(recipeItems.recipeId, id)).run();

          for (const item of prepared) {
            tx.insert(recipeItems)
              .values({
                id: deps.createId(),
                recipeId: id,
                ingredientId: item.ingredientId,
                qty: item.qty,
                unit: item.unit,
                wastePct: item.wastePct,
                priceSnapshot: item.priceSnapshot,
                position: item.position,
                createdAt: timestamp,
              })
              .run();
          }
        }
      });

      const updated = await readRecipeById(id);
      if (updated === null) throw notFoundError('Рецепт не найден после обновления');
      return updated;
    },

    async archive(id) {
      // Требуем активную запись: повторная архивация — сигнал устаревших данных.
      const existing = db
        .select({ id: recipes.id })
        .from(recipes)
        .where(and(eq(recipes.id, id), isNull(recipes.archivedAt)))
        .get();
      if (existing === undefined) throw notFoundError('Рецепт не найден');

      const timestamp = deps.now();
      db.update(recipes)
        .set({ archivedAt: timestamp, updatedAt: timestamp })
        .where(eq(recipes.id, id))
        .run();
    },

    async costOf(input) {
      const parsed = parseOrThrow(
        () => recipeCostSchema.parse(input),
        'Некорректные данные расчёта рецепта',
      );

      // Превью считает по ТЕКУЩИМ ценам ингредиентов: редактор показывает
      // себестоимость «как сейчас», а не снимок ещё не сохранённого рецепта.
      const costItems: CostItemInput[] = parsed.items.map((item) => {
        const ingredient = db
          .select({
            unit: ingredients.unit,
            baseUnitPrice: ingredients.baseUnitPrice,
            archivedAt: ingredients.archivedAt,
          })
          .from(ingredients)
          .where(eq(ingredients.id, item.ingredientId))
          .get();

        if (ingredient === undefined) {
          throw notFoundError(`Ингредиент не найден: ${item.ingredientId}`);
        }
        if (!areUnitsCompatible(item.unit, ingredient.unit)) {
          throw validationError(
            `Единица строки (${item.unit}) несовместима с базовой единицей ингредиента (${ingredient.unit})`,
          );
        }

        return {
          qty: item.qty,
          unit: item.unit,
          wastePct: item.wastePct ?? 0,
          baseUnitPrice: ingredient.baseUnitPrice,
        };
      });

      const costOptions = await readCostOptions(options.settings);

      return computeRecipeCost(
        {
          packagingCost: parsed.packagingCost ?? null,
          laborMinutes: parsed.laborMinutes,
          yieldQty: parsed.yieldQty,
        },
        costItems,
        costOptions,
      );
    },

    async costForProduct(productId) {
      const row = db
        .select({
          id: recipes.id,
          yieldQty: recipes.yieldQty,
          laborMinutes: recipes.laborMinutes,
          packagingCost: recipes.packagingCost,
        })
        .from(recipes)
        .where(and(eq(recipes.productId, productId), isNull(recipes.archivedAt)))
        .get();

      // Изделие без активного рецепта: авто-себестоимость не предлагается,
      // позиция ведёт себя как в мини-этапе 3.2 — ручной `unit_cost` (§5.3).
      if (row === undefined) return null;

      const itemRows = db
        .select({
          qty: recipeItems.qty,
          unit: recipeItems.unit,
          wastePct: recipeItems.wastePct,
          priceSnapshot: recipeItems.priceSnapshot,
        })
        .from(recipeItems)
        .where(eq(recipeItems.recipeId, row.id))
        .all();

      const costOptions = await readCostOptions(options.settings);
      const settings = await options.settings.getAll();

      const cost = computeRecipeCost(
        {
          packagingCost: row.packagingCost,
          laborMinutes: row.laborMinutes,
          yieldQty: row.yieldQty,
        },
        itemRows.map((item) => ({
          qty: item.qty,
          unit: item.unit,
          wastePct: item.wastePct,
          baseUnitPrice: item.priceSnapshot,
        })),
        costOptions,
      );

      return {
        productId,
        unitCost: cost.unitCost,
        ingredientsCost: cost.ingredientsCost,
        packagingCost: cost.packagingCost,
        laborCost: cost.laborCost,
        // Целевая маржа — настройка 0..99, поэтому цена всегда определена.
        recommendedPrice:
          recommendedPriceForMargin(cost.unitCost, settings.target_margin_percent) ?? 0,
      };
    },
  };
}
