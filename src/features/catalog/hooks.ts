/**
 * React-хуки слоя каталога (этап 3).
 *
 * Тонкая обёртка над React-независимым кэшем ([`store.ts`](store.ts)): подписка
 * на общее состояние, запуск чтений по требованию, перечитывание устаревших
 * выборок и защита от повторного submit. Правила ключей и инвалидации живут
 * в чистом модуле и покрыты Node-тестами — здесь только жизненный цикл React.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useStore } from 'zustand';

import type {
  CatalogFilters,
  CategoryOperationResult,
  CreateProductInput,
  ProductView,
  UpdateProductInput,
} from '@/data/repositories/products';

import { useCatalogStore } from './CompositionProvider';
import {
  CATALOG_CATEGORIES_KEY,
  CATALOG_CATEGORY_ROWS_KEY,
  catalogListKey,
  catalogProductKey,
} from './keys';
import type { CategoryRow } from './service';
import type { CatalogStoreState } from './store';

/** Метаданные ключа запроса, приведённые к флагам экрана. */
export interface QueryInfo {
  isLoading: boolean;
  isStale: boolean;
  isError: boolean;
  error: unknown;
}

/** Приводит метаданные ключа к флагам интерфейса. */
function queryInfo(state: CatalogStoreState, key: string): QueryInfo {
  const meta = state.queries[key];
  return {
    isLoading: meta?.status === 'loading',
    isStale: meta?.stale === true,
    isError: meta?.status === 'error',
    error: meta?.error,
  };
}

/**
 * Список каталога по фильтрам.
 *
 * Репозиторий фильтрует и сортирует сам, поэтому в ключ входит весь набор
 * условий, а строки берутся из готовой выборки по этому ключу. После мутации
 * (`create`/`update`/`archive`/`restore`) стор помечает выборку устаревшей —
 * хук перечитывает её, не теряя уже показанные строки.
 */
export function useCatalogProducts(filters: CatalogFilters) {
  const api = useCatalogStore();
  const state = useStore(api, (current) => current);
  const key = catalogListKey(filters);
  const rows = state.lists[key];
  const info = queryInfo(state, key);

  const load = useCallback(
    (force: boolean) => api.loadList(filters, { force }),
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

/** Свободные категории изделий: варианты фильтра и подсказки формы. */
export function useCatalogCategories() {
  const api = useCatalogStore();
  const state = useStore(api, (current) => current);
  const info = queryInfo(state, CATALOG_CATEGORIES_KEY);

  useEffect(() => {
    void api.loadCategories();
  }, [api]);

  // Категории могли измениться после сохранения изделия: перечитываем.
  useEffect(() => {
    if (info.isStale) void api.loadCategories({ force: true });
  }, [api, info.isStale]);

  return { categories: state.categories, ...info };
}

/**
 * Строки управления категориями: имя + число изделий (правка №5 EDIT-10).
 *
 * Чтение идёт по ключу `catalog|category-rows`; после операций над категорией
 * выборка помечается устаревшей и перечитывается — как у категорий-подсказок.
 */
export function useCatalogCategoryRows() {
  const api = useCatalogStore();
  const state = useStore(api, (current) => current);
  const info = queryInfo(state, CATALOG_CATEGORY_ROWS_KEY);

  useEffect(() => {
    void api.loadCategoryRows();
  }, [api]);

  // После мутации строки устарели: перечитываем, сохраняя прежние значения.
  useEffect(() => {
    if (info.isStale) void api.loadCategoryRows({ force: true });
  }, [api, info.isStale]);

  const reload = useCallback(() => api.loadCategoryRows({ force: true }), [api]);

  const settled = state.queries[CATALOG_CATEGORY_ROWS_KEY]?.status === 'ready';

  return {
    rows: state.categoryRows as CategoryRow[],
    /** Чтение завершилось: можно отличать «нет данных» от «ещё грузим». */
    settled,
    ...info,
    reload,
  };
}

/**
 * Изделие для формы редактирования.
 *
 * Отсутствие изделия — производное значение кэша, а не состояние экрана:
 * статус ключа отличает «ещё не читали» от «прочитали и записи нет».
 */
export function useCatalogProduct(id: string | null) {
  const api = useCatalogStore();
  const state = useStore(api, (current) => current);
  const validId = id === null || id === '' ? null : id;

  useEffect(() => {
    if (validId === null) return;
    void api.loadProduct(validId);
  }, [api, validId]);

  const reload = useCallback(async () => {
    if (validId === null) return;
    await api.loadProduct(validId, { force: true });
  }, [api, validId]);

  const info =
    validId === null
      ? { isLoading: false, isStale: false, isError: false, error: undefined }
      : queryInfo(state, catalogProductKey(validId));
  const status = validId === null ? undefined : state.queries[catalogProductKey(validId)]?.status;

  return {
    product: validId === null ? undefined : state.products[validId],
    /** Чтение завершилось: можно различать «нет данных» и «ещё грузим». */
    settled: validId !== null && status !== undefined && status !== 'loading',
    ...info,
    reload,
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

/** Сохранение изделия: создание при `id === null`, иначе обновление. */
export function useSaveProduct() {
  const api = useCatalogStore();

  const run = useCallback(
    async (
      id: string | null,
      create: CreateProductInput,
      update: UpdateProductInput,
    ): Promise<ProductView> =>
      id === null ? api.createProduct(create) : api.updateProduct(id, update),
    [api],
  );

  return useMutation(run);
}

/** Архивирование изделия: мягкое удаление с обновлением списка. */
export function useArchiveProduct() {
  const api = useCatalogStore();
  const run = useCallback((id: string) => api.archiveProduct(id), [api]);
  return useMutation(run);
}

/** Восстановление изделия из архива. */
export function useRestoreProduct() {
  const api = useCatalogStore();
  const run = useCallback((id: string) => api.restoreProduct(id), [api]);
  return useMutation(run);
}

/**
 * Операции над категориями для экрана управления (правка №5 EDIT-10, вариант A).
 *
 * Каждая операция защищена от повторного submit ([`useMutation`](hooks.ts)) и
 * после успеха помечает выборки каталога устаревшими — подсказки формы, фильтр
 * и строки управления перечитываются. В варианте A `create` — идемпотентный
 * no-op (§6): категория производна от изделий.
 */
export function useCategoryMutations() {
  const api = useCatalogStore();

  const renameRun = useCallback(
    (from: string, to: string): Promise<CategoryOperationResult> => api.renameCategory(from, to),
    [api],
  );
  const deleteRun = useCallback(
    (
      name: string,
      options?: { onNonEmpty?: 'clear' | 'block' },
    ): Promise<CategoryOperationResult> => api.deleteCategory(name, options),
    [api],
  );
  const createRun = useCallback(
    (name: string): Promise<CategoryOperationResult> => api.createCategory(name),
    [api],
  );

  const rename = useMutation(renameRun);
  const remove = useMutation(deleteRun);
  const create = useMutation(createRun);

  return {
    /** Переименование категории (слияние при совпадении имён). */
    rename: rename.submit,
    /** Удаление категории (изделия → «без категории» по умолчанию). */
    remove: remove.submit,
    /** Создание «впрок»: в варианте A — no-op. */
    create: create.submit,
    /** Идёт ли запись: для блокировки кнопок. */
    busy: rename.busy || remove.busy || create.busy,
  };
}
