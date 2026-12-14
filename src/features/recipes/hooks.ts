/**
 * React-хуки слоя ингредиентов и рецептов (этап 4).
 *
 * Тонкая обёртка над React-независимым кэшем ([`store.ts`](store.ts)): подписка
 * на общее состояние, запуск чтений по требованию, перечитывание устаревших
 * выборок и защита от повторного submit. Правила ключей и инвалидации живут
 * в чистом модуле и покрыты Node-тестами — здесь только жизненный цикл React.
 *
 * Инвалидация после мутаций никогда не адресует заказы: снимки заказов
 * неприкосновенны (§7.1), поэтому здешние хуки безопасно вызывать из редактора
 * рецепта, справочника ингредиентов и диалога смены цены.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useStore } from 'zustand';

import type {
  CreateIngredientInput,
  IngredientFilters,
  IngredientView,
  UpdateIngredientInput,
} from '@/data/repositories/ingredients';
import type { CreateRecipeInput, RecipeView, UpdateRecipeInput } from '@/data/repositories/recipes';

import { useRecipesStore } from './CompositionProvider';
import {
  DEFAULT_INGREDIENT_OPTION_LIMIT,
  ingredientKey,
  ingredientsListKey,
  ingredientsOptionKey,
  recipeCostKey,
  recipeProductKey,
} from './keys';
import type { RecipesStoreState } from './store';

/** Метаданные ключа запроса, приведённые к флагам экрана. */
export interface QueryInfo {
  isLoading: boolean;
  isStale: boolean;
  isError: boolean;
  error: unknown;
}

/** Приводит метаданные ключа к флагам интерфейса. */
function queryInfo(state: RecipesStoreState, key: string): QueryInfo {
  const meta = state.queries[key];
  return {
    isLoading: meta?.status === 'loading',
    isStale: meta?.stale === true,
    isError: meta?.status === 'error',
    error: meta?.error,
  };
}

/**
 * Список ингредиентов по фильтрам.
 *
 * Репозиторий фильтрует и сортирует сам, поэтому в ключ входит весь набор
 * условий, а строки берутся из готовой выборки по этому ключу. После мутации
 * (`create`/`update`/`archive`/`restore`/`applyPriceChange`) стор помечает
 * выборку устаревшей — хук перечитывает её, не теряя уже показанные строки.
 */
export function useIngredientList(filters: IngredientFilters) {
  const api = useRecipesStore();
  const state = useStore(api, (current) => current);
  const key = ingredientsListKey(filters);
  const rows = state.lists[key];
  const info = queryInfo(state, key);

  const load = useCallback(
    (force: boolean) => api.loadIngredients(filters, { force }),
    // Фильтры читаются по ключу: новый объект с теми же значениями
    // не должен вызывать повторный запрос.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [api, key],
  );

  useEffect(() => {
    void load(false);
  }, [load]);

  // После мутации выборка устарела: перечитываем, сохраняя прежние строки.
  useEffect(() => {
    if (info.isStale) void load(true);
  }, [info.isStale, load]);

  const reload = useCallback(() => load(true), [load]);

  return {
    rows: rows ?? [],
    /** Чтение завершилось: можно отличать «нет данных» от «ещё грузим». */
    settled: rows !== undefined && !info.isLoading,
    ...info,
    reload,
  };
}

/** Варианты быстрого поиска ингредиентов для редактора рецепта. */
export function useIngredientOptions(query: string, limit = DEFAULT_INGREDIENT_OPTION_LIMIT) {
  const api = useRecipesStore();
  const state = useStore(api, (current) => current);
  const key = ingredientsOptionKey(query, limit);

  useEffect(() => {
    void api.searchIngredients(query, limit);
  }, [api, query, limit]);

  const reload = useCallback(() => api.searchIngredients(query, limit), [api, query, limit]);

  const info = queryInfo(state, key);

  return { options: state.options[key] ?? [], ...info, reload };
}

/**
 * Ингредиент для карточки и формы редактирования.
 *
 * Отсутствие ингредиента — производное значение кэша, а не состояние экрана:
 * статус ключа отличает «ещё не читали» от «прочитали и записи нет».
 */
export function useIngredient(id: string | null) {
  const api = useRecipesStore();
  const state = useStore(api, (current) => current);
  const validId = id === null || id === '' ? null : id;

  useEffect(() => {
    if (validId === null) return;
    void api.loadIngredient(validId);
  }, [api, validId]);

  const reload = useCallback(async () => {
    if (validId === null) return;
    await api.loadIngredient(validId, { force: true });
  }, [api, validId]);

  const info =
    validId === null
      ? { isLoading: false, isStale: false, isError: false, error: undefined }
      : queryInfo(state, ingredientKey(validId));
  const status = validId === null ? undefined : state.queries[ingredientKey(validId)]?.status;

  return {
    ingredient: validId === null ? undefined : state.ingredients[validId],
    /** Чтение завершилось: можно различать «нет данных» и «ещё грузим». */
    settled: validId !== null && status !== undefined && status !== 'loading',
    ...info,
    reload,
  };
}

/**
 * Рецепт изделия для редактора.
 *
 * Отсутствие активного рецепта — не ошибка: редактор предложит создать, а мастер
 * заказа перейдёт к ручному `unit_cost` (§5.3). Устаревание после записи рецепта
 * или смены цены ингредиента перечитывает выборку автоматически.
 */
export function useRecipe(productId: string | null) {
  const api = useRecipesStore();
  const state = useStore(api, (current) => current);
  const validId = productId === null || productId === '' ? null : productId;

  useEffect(() => {
    if (validId === null) return;
    void api.loadRecipe(validId);
  }, [api, validId]);

  // После записи рецепта или смены цены ингредиента выборка устарела.
  const info =
    validId === null
      ? { isLoading: false, isStale: false, isError: false, error: undefined }
      : queryInfo(state, recipeProductKey(validId));

  useEffect(() => {
    if (validId !== null && info.isStale) void api.loadRecipe(validId, { force: true });
  }, [api, validId, info.isStale]);

  const reload = useCallback(async () => {
    if (validId === null) return;
    await api.loadRecipe(validId, { force: true });
  }, [api, validId]);

  const status = validId === null ? undefined : state.queries[recipeProductKey(validId)]?.status;

  return {
    recipe: validId === null ? undefined : state.recipes[validId],
    /** Чтение завершилось: можно различать «нет данных» и «ещё грузим». */
    settled: validId !== null && status !== undefined && status !== 'loading',
    ...info,
    reload,
  };
}

/** Авто-себестоимость изделия для мастера заказа. */
export function useProductCost(productId: string | null) {
  const api = useRecipesStore();
  const state = useStore(api, (current) => current);
  const validId = productId === null || productId === '' ? null : productId;

  useEffect(() => {
    if (validId === null) return;
    void api.loadProductCost(validId);
  }, [api, validId]);

  const info =
    validId === null
      ? { isLoading: false, isStale: false, isError: false, error: undefined }
      : queryInfo(state, recipeCostKey(validId));

  useEffect(() => {
    if (validId !== null && info.isStale) void api.loadProductCost(validId, { force: true });
  }, [api, validId, info.isStale]);

  return {
    /** `undefined` — изделие без активного рецепта (§5.3). */
    cost: validId === null ? undefined : state.costs[validId],
    ...info,
  };
}

/** Защита от повторного submit: одна запись в полёте на обработчик. */
function useMutation<Args extends unknown[], Result>(
  run: (...args: Args) => Promise<Result>,
): { submit: (...args: Args) => Promise<Result | undefined>; busy: boolean } {
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);

  const submit = useCallback(
    async (...args: Args): Promise<Result | undefined> => {
      if (inFlight.current) return undefined;
      inFlight.current = true;
      setBusy(true);
      try {
        return await run(...args);
      } finally {
        inFlight.current = false;
        setBusy(false);
      }
    },
    [run],
  );

  return { submit, busy };
}

/** Сохранение ингредиента: создание при `id === null`, иначе обновление. */
export function useSaveIngredient() {
  const api = useRecipesStore();

  const run = useCallback(
    async (
      id: string | null,
      create: CreateIngredientInput,
      update: UpdateIngredientInput,
    ): Promise<IngredientView> =>
      id === null ? api.createIngredient(create) : api.updateIngredient(id, update),
    [api],
  );

  return useMutation(run);
}

/** Архивирование ингредиента: мягкое удаление с обновлением списка. */
export function useArchiveIngredient() {
  const api = useRecipesStore();
  const run = useCallback((id: string) => api.archiveIngredient(id), [api]);
  return useMutation(run);
}

/** Восстановление ингредиента из архива. */
export function useRestoreIngredient() {
  const api = useRecipesStore();
  const run = useCallback((id: string) => api.restoreIngredient(id), [api]);
  return useMutation(run);
}

/**
 * Смена цены ингредиента с пересчётом рецептов.
 *
 * `impact` — только чтение: экран показывает последствия и запрашивает
 * подтверждение, прежде чем вызвать `submit`. Заказы при записи не меняются —
 * их снимки неприкосновенны (§7.1).
 */
export function useApplyPriceChange() {
  const api = useRecipesStore();

  const run = useCallback(
    (id: string, next: { packPrice: number; packSize: number }) => api.applyPriceChange(id, next),
    [api],
  );

  return useMutation(run);
}

/** Сохранение рецепта: создание при `id === null`, иначе обновление. */
export function useSaveRecipe() {
  const api = useRecipesStore();

  const run = useCallback(
    async (
      id: string | null,
      create: CreateRecipeInput,
      update: UpdateRecipeInput,
    ): Promise<RecipeView> =>
      id === null ? api.createRecipe(create) : api.updateRecipe(id, update),
    [api],
  );

  return useMutation(run);
}

/** Инвалидация кэша рецептов — например, после изменения настроек стоимости. */
export function useInvalidateRecipes() {
  const api = useRecipesStore();
  return useCallback(() => api.invalidate(), [api]);
}
