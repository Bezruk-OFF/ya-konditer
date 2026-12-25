/**
 * Кэш ингредиентов и рецептов: Zustand-store поверх репозиториев (этап 4).
 *
 * Повторяет приём каталога и заказов ([`catalog/store.ts`](../catalog/store.ts)):
 * стор не зависит от React, ключи — детерминированные строки, чтения
 * дедуплицируются по ключу, мутации помечают затронутые выборки устаревшими,
 * а `dataRevision` защищает от гонки чтения и записи.
 *
 * **Заказы не инвалидируются — принципиально.** Снимки заказов
 * (`orders.cost_snapshot`, `order_items.unit_cost`) фиксируются при оформлении
 * и не зависят от текущего рецепта или цены ингредиента (§7.1, §6). Поэтому
 * инвалидация этого стора адресует только префиксы `ingredients|…` и
 * `recipes|…` — ключи заказов (`orders|…`, `today|…`, `calendar|…`) лежат в
 * другом сторе и сюда не попадают. При смене цены ингредиента
 * (`applyPriceChange`) помечаются только `ingredients|…` и `recipes|…`.
 *
 * Себестоимость и рекомендуемая цена не считаются повторно: они приходят
 * готовыми из репозиториев ([`recipes.costOf`](../../data/repositories/recipes.ts),
 * [`recipes.costForProduct`](../../data/repositories/recipes.ts)) и показываются
 * через [`MoneyText`](../../ui/MoneyText.tsx).
 */

import { createStore } from 'zustand/vanilla';
import type { StoreApi } from 'zustand/vanilla';

import type {
  ApplyPriceResult,
  CreateIngredientInput,
  IngredientFilters,
  IngredientOption,
  IngredientView,
  PriceChangeInput,
  PriceImpact,
  UpdateIngredientInput,
} from '@/data/repositories/ingredients';
import type {
  CreateRecipeInput,
  ProductCostInfo,
  RecipeView,
  UpdateRecipeInput,
} from '@/data/repositories/recipes';

import {
  DEFAULT_INGREDIENT_OPTION_LIMIT,
  INGREDIENTS_PREFIX,
  ingredientKey,
  ingredientsListKey,
  ingredientsOptionKey,
  RECIPES_COST_PREFIX,
  RECIPES_PREFIX,
  RECIPES_PRODUCT_PREFIX,
  recipeCostKey,
  recipeProductKey,
} from './keys';
import type { RecipesService } from './service';

/** Состояние ключа запроса. */
export type QueryStatus = 'loading' | 'ready' | 'error';

/** Метаданные ключа запроса: состояние, устаревание и причина ошибки. */
export interface QueryMeta {
  status: QueryStatus;
  /** Данные устарели после мутации и требуют перечитывания. */
  stale: boolean;
  error?: unknown;
}

/**
 * Префиксы, по которым инвалидируется кэш рецептов и ингредиентов.
 *
 * Список намеренно не содержит ключей заказов: снимки заказов неприкосновенны
 * (§7.1). Вынесено в константу, чтобы тест мог зафиксировать правило.
 */
export const RECIPE_CACHE_PREFIXES = [INGREDIENTS_PREFIX, RECIPES_PREFIX] as const;

/** Состояние кэша рецептов и ингредиентов. */
export interface RecipesStoreState {
  /** Выборки списка ингредиентов по ключу фильтров. */
  lists: Record<string, IngredientView[]>;
  /** Прочитанные карточки ингредиентов по идентификатору. */
  ingredients: Record<string, IngredientView>;
  /** Варианты быстрого поиска ингредиентов по ключу поиска. */
  options: Record<string, IngredientOption[]>;
  /** Рецепты изделий по идентификатору изделия. */
  recipes: Record<string, RecipeView>;
  /** Авто-себестоимость изделий по идентификатору изделия. */
  costs: Record<string, ProductCostInfo>;
  /** Состояние ключей запросов. */
  queries: Record<string, QueryMeta>;
  /** Растёт на каждой мутации: маркер актуальной ревизии данных. */
  dataRevision: number;
}

/** Действия кэша рецептов и ингредиентов. */
export interface RecipesStoreActions {
  loadIngredients(filters?: IngredientFilters, options?: { force?: boolean }): Promise<void>;
  loadIngredient(id: string, options?: { force?: boolean }): Promise<void>;
  searchIngredients(query: string, limit?: number): Promise<void>;
  loadRecipe(productId: string, options?: { force?: boolean }): Promise<void>;
  loadProductCost(productId: string, options?: { force?: boolean }): Promise<void>;

  createIngredient(input: CreateIngredientInput): Promise<IngredientView>;
  updateIngredient(id: string, input: UpdateIngredientInput): Promise<IngredientView>;
  archiveIngredient(id: string): Promise<void>;
  restoreIngredient(id: string): Promise<IngredientView>;
  /** Последствия смены цены без записи: диалог подтверждения. */
  priceImpact(id: string, next: PriceChangeInput): Promise<PriceImpact>;
  /** Применяет смену цены и пересчитывает снимки строк рецептов. */
  applyPriceChange(id: string, next: PriceChangeInput): Promise<ApplyPriceResult>;

  createRecipe(input: CreateRecipeInput): Promise<RecipeView>;
  updateRecipe(id: string, input: UpdateRecipeInput): Promise<RecipeView>;

  /** Помечает устаревшими выборки с указанными префиксами (по умолчанию все). */
  invalidate(prefixes?: readonly string[]): void;
}

/** Полный API кэша рецептов и ингредиентов. */
export type RecipesStoreApi = StoreApi<RecipesStoreState> & RecipesStoreActions;

/** Помечает устаревшими все ключи с указанными префиксами. */
function invalidateByPrefixes(
  queries: Record<string, QueryMeta>,
  prefixes: readonly string[],
): Record<string, QueryMeta> {
  const next = { ...queries };
  for (const key of Object.keys(next)) {
    if (prefixes.some((prefix) => key.startsWith(prefix))) {
      const meta = next[key];
      if (meta !== undefined) next[key] = { ...meta, stale: true };
    }
  }
  return next;
}

/** Создаёт кэш рецептов и ингредиентов над сервисом. */
export function createRecipesStore(service: RecipesService): RecipesStoreApi {
  const store = createStore<RecipesStoreState>(() => ({
    lists: {},
    ingredients: {},
    options: {},
    recipes: {},
    costs: {},
    queries: {},
    dataRevision: 0,
  }));

  const state = (): RecipesStoreState => store.getState();

  const setQuery = (key: string, meta: QueryMeta): void => {
    store.setState((prev) => ({ queries: { ...prev.queries, [key]: meta } }));
  };

  /** Нужно ли пропустить чтение: свежие данные и отсутствие `force`. */
  const skip = (key: string, hasData: boolean, force: boolean): boolean => {
    const meta = state().queries[key];
    if (meta?.status === 'loading' && !force) return true;
    if (hasData && meta?.status === 'ready' && meta.stale !== true && !force) return true;
    return false;
  };

  /**
   * Общая обёртка чтения: снимок ревизии до запроса, запись результата после.
   *
   * Если ревизия изменилась, ответ не применяется: мутация уже случилась, и
   * показанные данные были бы старше правки. Ключ помечается устаревшим, чтобы
   * активный экран перечитал выборку.
   */
  async function run<T>(
    key: string,
    revisionAtStart: number,
    read: () => Promise<T>,
    apply: (value: T) => void,
  ): Promise<void> {
    try {
      const value = await read();
      if (state().dataRevision !== revisionAtStart) {
        setQuery(key, { status: 'ready', stale: true });
        return;
      }
      apply(value);
      setQuery(key, { status: 'ready', stale: false });
    } catch (error) {
      setQuery(key, { status: 'error', stale: true, error });
    }
  }

  const api = store as unknown as RecipesStoreApi;

  api.loadIngredients = async (filters = {}, options = {}) => {
    const key = ingredientsListKey(filters);
    const hasData = state().lists[key] !== undefined;
    if (skip(key, hasData, options.force === true)) return;

    setQuery(key, { status: 'loading', stale: false });
    await run(
      key,
      state().dataRevision,
      () => service.ingredients.list(filters),
      (rows) => store.setState((prev) => ({ lists: { ...prev.lists, [key]: rows } })),
    );
  };

  /**
   * Читает ингредиент по идентификатору.
   *
   * Отсутствие ингредиента — не ошибка: форма покажет «Ингредиент не найден».
   * Ключ переходит в `ready` без записи, и экран отличает этот случай от
   * «ещё не читали» по статусу ключа.
   */
  api.loadIngredient = async (id, options = {}) => {
    const key = ingredientKey(id);
    const hasData = state().ingredients[id] !== undefined;
    if (skip(key, hasData, options.force === true)) return;

    setQuery(key, { status: 'loading', stale: false });
    await run(
      key,
      state().dataRevision,
      () => service.ingredients.getById(id),
      (ingredient) => {
        if (ingredient !== null) {
          store.setState((prev) => ({
            ingredients: { ...prev.ingredients, [id]: ingredient },
          }));
        }
      },
    );
  };

  // Последовательность быстрых поисков ингредиентов: запоздавший ответ более
  // раннего запроса не должен перезаписать более свежий.
  let optionSearchSeq = 0;

  api.searchIngredients = async (query, limit = DEFAULT_INGREDIENT_OPTION_LIMIT) => {
    const key = ingredientsOptionKey(query, limit);
    optionSearchSeq += 1;
    const seq = optionSearchSeq;
    const revision = state().dataRevision;

    const options = await service.ingredients.search(query, limit);

    // Ответ устарел после мутации либо его вытеснил более свежий поиск.
    if (seq !== optionSearchSeq || state().dataRevision !== revision) {
      setQuery(key, { status: 'ready', stale: true });
      return;
    }

    store.setState((prev) => ({
      options: { ...prev.options, [key]: options },
      queries: { ...prev.queries, [key]: { status: 'ready', stale: false } },
    }));
  };

  /**
   * Читает рецепт изделия.
   *
   * Отсутствие активного рецепта — не ошибка: редактор предложит создать его,
   * а мастер заказа перейдёт к ручному `unit_cost` (§5.3).
   */
  api.loadRecipe = async (productId, options = {}) => {
    const key = recipeProductKey(productId);
    const hasData = state().recipes[productId] !== undefined;
    if (skip(key, hasData, options.force === true)) return;

    setQuery(key, { status: 'loading', stale: false });
    await run(
      key,
      state().dataRevision,
      () => service.recipes.getByProduct(productId),
      (recipe) => {
        if (recipe !== null) {
          store.setState((prev) => ({ recipes: { ...prev.recipes, [productId]: recipe } }));
        }
      },
    );
  };

  /** Читает авто-себестоимость изделия; `null` (без рецепта) — не ошибка. */
  api.loadProductCost = async (productId, options = {}) => {
    const key = recipeCostKey(productId);
    const hasData = state().costs[productId] !== undefined;
    if (skip(key, hasData, options.force === true)) return;

    setQuery(key, { status: 'loading', stale: false });
    await run(
      key,
      state().dataRevision,
      () => service.recipes.costForProduct(productId),
      (cost) => {
        if (cost !== null) {
          store.setState((prev) => ({ costs: { ...prev.costs, [productId]: cost } }));
        }
      },
    );
  };

  /**
   * Помечает устаревшими выборки с указанными префиксами и повышает ревизию.
   *
   * По умолчанию — весь кэш рецептов и ингредиентов (`ingredients|…`,
   * `recipes|…`). Ключи заказов сюда не входят: их снимки неприкосновенны
   * (§7.1).
   *
   * Устаревшие записи авто-себестоимости (`recipes|cost|<pid>`) **удаляются**,
   * а не только помечаются `stale`: раз данные помечены устаревшими, отдавать
   * их как «готовые» нельзя — [`useProductCost()`](hooks.ts:195) дождётся
   * фонового перечитывания, а не покажет «залипшее» старое значение (правка
   * №4 EDIT-26, §3.3). Ключи заказов не адресуются — инвариант сохраняется.
   */
  api.invalidate = (prefixes = RECIPE_CACHE_PREFIXES) => {
    store.setState((prev) => {
      const nextQueries = invalidateByPrefixes(prev.queries, prefixes);

      // Удаляем устаревшие записи себестоимости по затронутым ключам `recipes|cost|`.
      let nextCosts = prev.costs;
      for (const key of Object.keys(prev.queries)) {
        if (!key.startsWith(RECIPES_COST_PREFIX)) continue;
        if (!prefixes.some((prefix) => key.startsWith(prefix))) continue;
        const productId = key.slice(RECIPES_COST_PREFIX.length);
        if (nextCosts[productId] === undefined) continue;
        if (nextCosts === prev.costs) nextCosts = { ...prev.costs };
        delete nextCosts[productId];
      }

      return {
        queries: nextQueries,
        costs: nextCosts,
        dataRevision: prev.dataRevision + 1,
      };
    });
  };

  /** Запись ингредиента: справочник и себестоимость изделий устаревают. */
  const invalidateIngredientWrite = (): void => {
    api.invalidate([INGREDIENTS_PREFIX, RECIPES_COST_PREFIX]);
  };

  /** Запись рецепта: рецепт изделия и его себестоимость устаревают. */
  const invalidateRecipeWrite = (): void => {
    api.invalidate([RECIPES_PRODUCT_PREFIX, RECIPES_COST_PREFIX]);
  };

  api.createIngredient = async (input) => {
    const ingredient = await service.ingredients.create(input);
    invalidateIngredientWrite();
    store.setState((prev) => ({
      ingredients: { ...prev.ingredients, [ingredient.id]: ingredient },
    }));
    return ingredient;
  };

  api.updateIngredient = async (id, input) => {
    const ingredient = await service.ingredients.update(id, input);
    invalidateIngredientWrite();
    store.setState((prev) => ({
      ingredients: { ...prev.ingredients, [id]: ingredient },
    }));
    return ingredient;
  };

  api.archiveIngredient = async (id) => {
    await service.ingredients.archive(id);
    invalidateIngredientWrite();
    // Ингредиент остаётся в кэше карточек: архивный предмет всё ещё открывается
    // формой для восстановления. Список перечитается по устаревшему ключу.
    store.setState((prev) => {
      const existing = prev.ingredients[id];
      if (existing === undefined) return {};
      return { ingredients: { ...prev.ingredients, [id]: { ...existing, archived: true } } };
    });
  };

  api.restoreIngredient = async (id) => {
    const ingredient = await service.ingredients.restore(id);
    invalidateIngredientWrite();
    store.setState((prev) => ({
      ingredients: { ...prev.ingredients, [id]: ingredient },
    }));
    return ingredient;
  };

  /** Показ последствий смены цены — только чтение, кэш не трогает. */
  api.priceImpact = (id, next) => service.ingredients.priceImpact(id, next);

  /**
   * Применяет смену цены. Снимки строк рецептов обновляются в одной транзакции
   * репозиторием, поэтому устаревают и справочник ингредиентов, и **все**
   * рецепты с их себестоимостью. Заказы не инвалидируются: их снимки
   * неприкосновенны (§7.1).
   */
  api.applyPriceChange = async (id, next) => {
    const result = await service.ingredients.applyPriceChange(id, next);
    // `ingredients|` и `recipes|` — и выборки, и себестоимость затронутых изделий.
    api.invalidate([INGREDIENTS_PREFIX, RECIPES_PREFIX]);
    store.setState((prev) => ({
      ingredients: { ...prev.ingredients, [id]: result.ingredient },
    }));
    return result;
  };

  api.createRecipe = async (input) => {
    const recipe = await service.recipes.create(input);
    invalidateRecipeWrite();
    store.setState((prev) => ({
      recipes: { ...prev.recipes, [recipe.productId]: recipe },
    }));
    return recipe;
  };

  api.updateRecipe = async (id, input) => {
    const recipe = await service.recipes.update(id, input);
    invalidateRecipeWrite();
    store.setState((prev) => ({
      recipes: { ...prev.recipes, [recipe.productId]: recipe },
    }));
    return recipe;
  };

  return api;
}
