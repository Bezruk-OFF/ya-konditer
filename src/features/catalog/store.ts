/**
 * Кэш каталога: Zustand-store поверх репозитория изделий (этап 3).
 *
 * Повторяет приём заказов и клиентов ([`clients/store.ts`](../clients/store.ts)):
 * стор не зависит от React, ключи — детерминированные строки, чтения
 * дедуплицируются по ключу, а мутации помечают затронутые выборки устаревшими.
 *
 * Отличие каталога: список целиком отдаёт репозиторий — он один знает про
 * архивную колонку, поиск по кириллице и порядок строк. Поэтому в кэше хранится
 * не «набор строк + фильтр в JS», а готовые **выборки по ключу фильтров**:
 * разные условия (статус, категория, поиск, порядок) живут рядом и не
 * перезаписывают друг друга.
 *
 * Деньги не считаются повторно: цена приходит из `products.list()` готовым
 * целым числом копеек и показывается через [`MoneyText`](../../ui/MoneyText.tsx).
 *
 * Защита от гонки устроена через `dataRevision`: чтение запоминает ревизию на
 * старте, и если мутация успела её увеличить, ответ не применяется — данные
 * уже устарели. Так выборка не «откатывается» к состоянию до мутации.
 */

import { createStore } from 'zustand/vanilla';
import type { StoreApi } from 'zustand/vanilla';

import type {
  CatalogFilters,
  CategoryOperationResult,
  CreateProductInput,
  ProductView,
  UpdateProductInput,
} from '@/data/repositories/products';

import {
  CATALOG_CATEGORIES_KEY,
  CATALOG_CATEGORY_ROWS_KEY,
  CATALOG_PREFIX,
  catalogListKey,
  catalogProductKey,
} from './keys';
import type { CatalogService, CategoryRow } from './service';

/** Состояние ключа запроса. */
export type QueryStatus = 'loading' | 'ready' | 'error';

/** Метаданные ключа запроса: состояние, устаревание и причина ошибки. */
export interface QueryMeta {
  status: QueryStatus;
  /** Данные устарели после мутации и требуют перечитывания. */
  stale: boolean;
  error?: unknown;
}

/** Состояние кэша каталога. */
export interface CatalogStoreState {
  /** Выборки списка по ключу фильтров. */
  lists: Record<string, ProductView[]>;
  /** Свободные категории изделий: варианты фильтра и подсказки формы. */
  categories: string[];
  /** Строки управления категориями: имя + число изделий (правка №5). */
  categoryRows: CategoryRow[];
  /** Прочитанные изделия по идентификатору: вход формы редактирования. */
  products: Record<string, ProductView>;
  /** Состояние ключей запросов. */
  queries: Record<string, QueryMeta>;
  /** Растёт на каждой мутации: маркер актуальной ревизии данных. */
  dataRevision: number;
}

/** Действия кэша каталога. */
export interface CatalogStoreActions {
  loadList(filters?: CatalogFilters, options?: { force?: boolean }): Promise<void>;
  loadCategories(options?: { force?: boolean }): Promise<void>;
  loadCategoryRows(options?: { force?: boolean }): Promise<void>;
  loadProduct(id: string, options?: { force?: boolean }): Promise<void>;

  createProduct(input: CreateProductInput): Promise<ProductView>;
  updateProduct(id: string, input: UpdateProductInput): Promise<ProductView>;
  archiveProduct(id: string): Promise<void>;
  restoreProduct(id: string): Promise<ProductView>;

  /** Переименование категории: слияние/идемпотентность при совпадении имён. */
  renameCategory(from: string, to: string): Promise<CategoryOperationResult>;
  /** Удаление категории по политике §5: изделия → «без категории» по умолчанию. */
  deleteCategory(
    name: string,
    options?: { onNonEmpty?: 'clear' | 'block' },
  ): Promise<CategoryOperationResult>;
  /** Создание категории «впрок»: в варианте A — идемпотентный no-op (§6). */
  createCategory(name: string): Promise<CategoryOperationResult>;

  /** Помечает все выборки каталога устаревшими: вызывается после мутации. */
  invalidate(): void;
}

/** Полный API кэша каталога. */
export type CatalogStoreApi = StoreApi<CatalogStoreState> & CatalogStoreActions;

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

/** Создаёт кэш каталога над сервисом. */
export function createCatalogStore(service: CatalogService): CatalogStoreApi {
  const store = createStore<CatalogStoreState>(() => ({
    lists: {},
    categories: [],
    categoryRows: [],
    products: {},
    queries: {},
    dataRevision: 0,
  }));

  const state = (): CatalogStoreState => store.getState();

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

  const api = store as unknown as CatalogStoreApi;

  api.loadList = async (filters = {}, options = {}) => {
    const key = catalogListKey(filters);
    const hasData = state().lists[key] !== undefined;
    if (skip(key, hasData, options.force === true)) return;

    setQuery(key, { status: 'loading', stale: false });
    await run(
      key,
      state().dataRevision,
      () => service.products.list(filters),
      (rows) => store.setState((prev) => ({ lists: { ...prev.lists, [key]: rows } })),
    );
  };

  api.loadCategories = async (options = {}) => {
    const hasData = state().categories.length > 0;
    if (skip(CATALOG_CATEGORIES_KEY, hasData, options.force === true)) return;

    setQuery(CATALOG_CATEGORIES_KEY, { status: 'loading', stale: false });
    await run(
      CATALOG_CATEGORIES_KEY,
      state().dataRevision,
      // Категории берём вместе с архивными: изделие из архива всё ещё можно
      // вернуть, и его категория должна оставаться подсказкой в форме.
      () => service.products.listCategories({ includeArchived: true }),
      (categories) => store.setState({ categories }),
    );
  };

  /**
   * Строки управления категориями: имя + число изделий.
   *
   * Отдельный ключ `catalog|category-rows` — под общим префиксом каталога,
   * поэтому [`invalidate()`](store.ts) помечает его устаревшим вместе с
   * остальными выборками.
   */
  api.loadCategoryRows = async (options = {}) => {
    const hasData = state().queries[CATALOG_CATEGORY_ROWS_KEY]?.status === 'ready';
    if (skip(CATALOG_CATEGORY_ROWS_KEY, hasData, options.force === true)) return;

    setQuery(CATALOG_CATEGORY_ROWS_KEY, { status: 'loading', stale: false });
    await run(
      CATALOG_CATEGORY_ROWS_KEY,
      state().dataRevision,
      () => service.categories.list(),
      (rows) => store.setState({ categoryRows: rows }),
    );
  };

  /**
   * Читает изделие по идентификатору.
   *
   * Отсутствие изделия — не ошибка: форма покажет «Изделие не найдено».
   * Ключ при этом переходит в `ready` без записи, и экран отличает этот случай
   * от «ещё не читали» по статусу ключа.
   */
  api.loadProduct = async (id, options = {}) => {
    const key = catalogProductKey(id);
    const hasData = state().products[id] !== undefined;
    if (skip(key, hasData, options.force === true)) return;

    setQuery(key, { status: 'loading', stale: false });
    await run(
      key,
      state().dataRevision,
      () => service.products.getById(id),
      (product) => {
        if (product !== null) {
          store.setState((prev) => ({ products: { ...prev.products, [id]: product } }));
        }
      },
    );
  };

  /**
   * Помечает устаревшими все выборки каталога и повышает ревизию.
   *
   * Одна точка на все мутации: список, категории и прочитанные изделия после
   * изменения обязаны перечитаться — цена, статус и архивность входят в строку.
   */
  api.invalidate = () => {
    store.setState((prev) => ({
      queries: invalidateByPrefixes(prev.queries, [CATALOG_PREFIX]),
      dataRevision: prev.dataRevision + 1,
    }));
  };

  api.createProduct = async (input) => {
    const option = await service.products.create(input);
    api.invalidate();
    // Репозиторий быстрого создания отдаёт вариант выбора; форме нужна полная
    // карточка, поэтому читаем её явным запросом по идентификатору.
    const product = await service.products.getById(option.id);
    if (product !== null) {
      store.setState((prev) => ({ products: { ...prev.products, [option.id]: product } }));
      return product;
    }
    return {
      id: option.id,
      name: option.name,
      category: null,
      photoUri: null,
      basePrice: option.basePrice,
      description: null,
      archived: false,
      createdAt: '',
      updatedAt: '',
    };
  };

  api.updateProduct = async (id, input) => {
    const product = await service.products.update(id, input);
    api.invalidate();
    store.setState((prev) => ({ products: { ...prev.products, [id]: product } }));
    return product;
  };

  api.archiveProduct = async (id) => {
    await service.products.archive(id);
    api.invalidate();
    // Изделие остаётся в кэше карточек: архивный предмет всё ещё открывается
    // формой для восстановления. Список перечитается по устаревшему ключу.
    store.setState((prev) => {
      const existing = prev.products[id];
      if (existing === undefined) return {};
      return { products: { ...prev.products, [id]: { ...existing, archived: true } } };
    });
  };

  api.restoreProduct = async (id) => {
    const product = await service.products.restore(id);
    api.invalidate();
    store.setState((prev) => ({ products: { ...prev.products, [id]: product } }));
    return product;
  };

  /**
   * Операции над категориями: после каждой мутации каталог инвалидируется.
   *
   * Имя категории входит в строку списка, значение фильтра и подсказки формы —
   * поэтому перечитываться должны все выборки каталога, включая строки
   * управления. Одна точка — [`invalidate()`](store.ts) (§2, п. 7).
   */
  api.renameCategory = async (from, to) => {
    const result = await service.categories.rename(from, to);
    api.invalidate();
    return result;
  };

  api.deleteCategory = async (name, options) => {
    const result = await service.categories.remove(name, options);
    api.invalidate();
    return result;
  };

  api.createCategory = async (name) => {
    const result = await service.categories.create(name);
    api.invalidate();
    return result;
  };

  return api;
}
