/**
 * Репозиторий каталога изделий: быстрый выбор для мастера заказа и полный
 * CRUD этапа 3 (§7 `plans/STAGE-3-CLIENTS.md`).
 *
 * Контракт быстрого выбора (совместимость с §2 `plans/STAGE-2-ORDERS.md`):
 *
 * - [`products.search(query, limit): Promise<ProductOption[]>`](products.ts)
 * - [`products.create(input): Promise<ProductOption>`](products.ts)
 *
 * Контракт полного каталога:
 *
 * - [`products.list(filters): Promise<ProductView[]>`](products.ts) — активные
 *   и архивированные, поиск, фильтр по категории, сортировка;
 * - [`products.getById(id): Promise<ProductView | null>`](products.ts);
 * - [`products.update(id, input): Promise<ProductView>`](products.ts);
 * - [`products.archive(id): Promise<void>`](products.ts) — мягкое удаление
 *   вместо физического: позиции старых заказов ссылаются на изделие
 *   (`onDelete: 'set null'`), но история каталога должна оставаться читаемой;
 * - [`products.restore(id): Promise<ProductView>`](products.ts) — возврат
 *   изделия из архива: ошибка архивации должна быть обратимой;
 * - [`products.listCategories(options): Promise<string[]>`](products.ts) —
 *   свободные категории активных изделий для фильтров и подсказок.
 *
 * Фото. Каталог хранит не содержимое файла, а его **путь/ссылку** в поле
 * `products.photo_uri` (§7, правило схемы): base64 раздувал бы базу, поэтому
 * репозиторий принимает и отдаёт строку-путь (в приложении это файл
 * в `documentDirectory`), а показ изображения — забота интерфейса.
 *
 * Категория — свободный текст (поле `products.category`), отдельной таблицы
 * категорий нет: кондитер пишет как ему удобно, а список категорий собирается
 * из уже сохранённых значений. Так этап 3 обходится без изменения схемы.
 *
 * Дедупликация и валидация живут в [`validation.ts`](validation.ts); пустые
 * категория/фото/описание нормализуются в `NULL`, чтобы в базе не появлялись
 * пустые строки вместо отсутствия значения.
 *
 * Пересмотрено правкой №5 EDIT-10 (вариант A) — управление категориями.
 * Модель данных не меняется (схема и миграции не тронуты, §3.1 спецификации):
 * добавлены операции над производным списком категорий — переименование
 * массовым `UPDATE` в транзакции ([`renameCategory()`](products.ts)), удаление с
 * обнулением категории у изделий ([`deleteCategory()`](products.ts), §5.1),
 * счётчик ([`countCategory()`](products.ts)) и идемпотентный no-op
 * ([`createCategory()`](products.ts), §6). Дедупликация
 * [`listCategories()`](products.ts) перешла на нормализованный ключ
 * ([`normalizeCategory()`](products.ts)) — «Торты» и «торты» теперь одна
 * категория (§7).
 */

import { and, asc, eq, isNotNull, isNull } from 'drizzle-orm';
import { ZodError } from 'zod';

import { products } from '../schema';
import { conflictError, notFoundError, validationError } from './types';
import type { RepositoryDeps, SqlExecutor } from './types';
import { createProductSchema, updateProductSchema } from './validation';

/**
 * Ключ нормализации категории: обрезка краёв, сворачивание пробелов (в том
 * числе неразрывных) и нижний регистр.
 *
 * Повторяет приём [`normalizePresetText()`](presets.ts) — категории каталога и
 * реестры подсказок используют один паттерн дедупликации (§7 правки №5
 * EDIT-10). «Торты», «торты» и « Торты » дают один ключ `торты`. Это
 * единственный источник правды нормализации: и дедупликация
 * [`listCategories()`](products.ts), и сопоставление в операциях идут по нему.
 */
export function normalizeCategory(text: string): string {
  return text.trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * Отображаемое имя категории: края обрезаны, пробелы свёрнуты, регистр
 * сохранён — «Домашние торты» остаётся читаемым, но «  Домашние   торты »
 * приводится к опрятному виду.
 */
export function displayCategoryName(text: string): string {
  return text.trim().replace(/\s+/g, ' ');
}

/** Категория валидна, если после нормализации содержит непробельный текст. */
export function isValidCategoryName(text: string): boolean {
  return normalizeCategory(text) !== '';
}

/**
 * Итог операции над категорией: сколько изделий затронуто.
 *
 * Возвращается [`renameCategory()`](products.ts) и [`deleteCategory()`](products.ts),
 * чтобы экран показал результат и обновил счётчики.
 */
export interface CategoryOperationResult {
  /** Каноническое (после нормализации) отображаемое имя категории. */
  name: string;
  /** Сколько изделий затронуто операцией. */
  affected: number;
}

/** Изделие в объёме быстрого выбора мастера заказа. */
export interface ProductOption {
  id: string;
  name: string;
  /** Копейки. Подсказка при создании позиции. */
  basePrice: number;
}

/** Вход быстрого создания изделия (совместим с §2 этапа 2). */
export interface CreateProductInput {
  name: string;
  basePrice?: number | null;
  /** Свободная категория каталога. */
  category?: string | null;
  /** Путь или ссылка на фото, не содержимое файла. */
  photoUri?: string | null;
  description?: string | null;
}

/** Вход обновления изделия. Отсутствующий ключ означает «не менять». */
export interface UpdateProductInput {
  name?: string;
  basePrice?: number;
  category?: string | null;
  photoUri?: string | null;
  description?: string | null;
}

/** Изделие в объёме полного каталога. */
export interface ProductView {
  id: string;
  name: string;
  category: string | null;
  /** Путь/ссылка на фото; содержимое файла хранится отдельно. */
  photoUri: string | null;
  /** Копейки. */
  basePrice: number;
  description: string | null;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Что показывать в списке каталога. */
export type CatalogStatus = 'active' | 'archived' | 'all';

/** Порядок изделий в списке каталога. */
export type CatalogSort = 'name_asc' | 'name_desc' | 'price_asc' | 'price_desc' | 'created_desc';

/** Фильтры списка каталога. */
export interface CatalogFilters {
  /** Поисковая строка: название, категория или описание. */
  query?: string;
  /** Точное значение категории; пустое — без фильтра. */
  category?: string;
  /** Набор строк: только активные (по умолчанию), только архивные, все. */
  status?: CatalogStatus;
  /** Порядок строк; по умолчанию по названию. */
  sort?: CatalogSort;
}

/** Публичный контракт репозитория изделий. */
export interface ProductsRepository {
  search(query: string, limit: number): Promise<ProductOption[]>;
  create(input: CreateProductInput): Promise<ProductOption>;

  list(filters?: CatalogFilters): Promise<ProductView[]>;
  getById(id: string): Promise<ProductView | null>;
  update(id: string, input: UpdateProductInput): Promise<ProductView>;
  /** Мягкое удаление: изделие уходит из выбора, позиции заказов не рвутся. */
  archive(id: string): Promise<void>;
  /** Возврат изделия из архива. */
  restore(id: string): Promise<ProductView>;
  /** Свободные категории сохранённых изделий в порядке названия. */
  listCategories(options?: { includeArchived?: boolean }): Promise<string[]>;

  /**
   * Переименование категории: массовый `UPDATE products.category` по
   * **нормализованному** совпадению, в транзакции.
   *
   * Переименование в уже существующее (по нормализации) имя — не ошибка, а
   * **слияние**: изделия обеих групп получают одно отображаемое имя (§4, §7).
   * Совпадение считается в адаптере через [`normalizeCategory()`](products.ts):
   * SQLite `LIKE` регистр кириллицы не приводит, поэтому сравнение идёт в JS.
   */
  renameCategory(from: string, to: string): Promise<CategoryOperationResult>;

  /**
   * Удаление категории по политике §5 правки №5: изделия при `onNonEmpty`
   * `'clear'` (по умолчанию) переводятся в «без категории» (`category = NULL`)
   * и **сохраняются**; при `'block'` непустая категория — ошибка `conflict`.
   * Возвращает число затронутых изделий.
   */
  deleteCategory(
    name: string,
    options?: { onNonEmpty?: 'clear' | 'block' },
  ): Promise<CategoryOperationResult>;

  /**
   * Создание категории «впрок» (вариант A): невозможно — категория производна от
   * изделий. Идемпотентный no-op: существующая (по нормализации) категория
   * возвращается с `affected = 0`, несуществующая — тоже `affected = 0` (§6).
   */
  createCategory(name: string): Promise<CategoryOperationResult>;

  /** Число изделий в категории по нормализованному совпадению. */
  countCategory(name: string, options?: { includeArchived?: boolean }): Promise<number>;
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

/** Приводит строку изделия к варианту выбора. */
function toOption(row: { id: string; name: string; basePrice: number }): ProductOption {
  return { id: row.id, name: row.name, basePrice: row.basePrice };
}

/** Минимальная форма строки изделия, нужная для модели каталога. */
interface ProductRow {
  id: string;
  name: string;
  category: string | null;
  photoUri: string | null;
  basePrice: number;
  description: string | null;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
}

/** Приводит строку таблицы к модели каталога. */
function toView(row: ProductRow): ProductView {
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    photoUri: row.photoUri,
    basePrice: row.basePrice,
    description: row.description,
    archived: row.archivedAt !== null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** Сравнение по ID — стабильный «второй ключ» сортировки. */
function byId(left: { id: string }, right: { id: string }): number {
  return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
}

/** Сортирует изделия заданным порядком; при равенстве — по ID (стабильно). */
function sortCatalog(rows: readonly ProductRow[], sort: CatalogSort): ProductRow[] {
  const sorted = [...rows];

  switch (sort) {
    case 'name_desc':
      sorted.sort((left, right) => right.name.localeCompare(left.name) || byId(left, right));
      break;
    case 'price_asc':
      sorted.sort((left, right) => left.basePrice - right.basePrice || byId(left, right));
      break;
    case 'price_desc':
      sorted.sort((left, right) => right.basePrice - left.basePrice || byId(left, right));
      break;
    case 'created_desc':
      sorted.sort(
        (left, right) =>
          (left.createdAt < right.createdAt ? 1 : left.createdAt > right.createdAt ? -1 : 0) ||
          byId(left, right),
      );
      break;
    case 'name_asc':
    default:
      sorted.sort((left, right) => left.name.localeCompare(right.name) || byId(left, right));
  }

  return sorted;
}

/**
 * Создаёт репозиторий изделий.
 *
 * `deps.createId`/`deps.now` внедряются ради управляемости в тестах.
 */
export function createProductsRepository(
  db: SqlExecutor,
  deps: RepositoryDeps,
): ProductsRepository {
  /** Читает изделие по ID независимо от архивности. */
  function readById(id: string): ProductView | null {
    const row = db.select().from(products).where(eq(products.id, id)).get();
    return row === undefined ? null : toView(row);
  }

  /** Требует существования изделия и возвращает его модель. */
  function requireProduct(id: string): ProductView {
    const view = readById(id);
    if (view === null) throw notFoundError('Изделие не найдено');
    return view;
  }

  return {
    async search(query, limit) {
      const trimmed = (query ?? '').trim();
      const max = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : undefined;

      // Только неархивные, в порядке названия и ID. Регистронезависимый поиск
      // по кириллице выполняем в адаптере: SQLite `LIKE` регистр кириллицы
      // не приводит.
      const rows = db
        .select({ id: products.id, name: products.name, basePrice: products.basePrice })
        .from(products)
        .where(isNull(products.archivedAt))
        .orderBy(asc(products.name), asc(products.id))
        .all();

      const normalized = trimmed.toLowerCase();
      const matches =
        normalized === ''
          ? rows
          : rows.filter((row) => row.name.toLowerCase().includes(normalized));

      return (max === undefined ? matches : matches.slice(0, max)).map(toOption);
    },

    async create(input) {
      const parsed = parseOrThrow(
        () => createProductSchema.parse(input),
        'Некорректные данные изделия',
      );

      const timestamp = deps.now();
      const id = deps.createId();

      db.insert(products)
        .values({
          id,
          name: parsed.name,
          category: parsed.category ?? null,
          photoUri: parsed.photoUri ?? null,
          // Необязательная цена по умолчанию 0 копеек.
          basePrice: parsed.basePrice ?? 0,
          description: parsed.description ?? null,
          createdAt: timestamp,
          updatedAt: timestamp,
          archivedAt: null,
        })
        .run();

      return { id, name: parsed.name, basePrice: parsed.basePrice ?? 0 };
    },

    async list(filters = {}) {
      const status = filters.status ?? 'active';
      const conditions = [];

      if (status === 'active') conditions.push(isNull(products.archivedAt));
      else if (status === 'archived') conditions.push(isNotNull(products.archivedAt));

      const category = filters.category?.trim();
      if (category !== undefined && category !== '') {
        conditions.push(eq(products.category, category));
      }

      const rows = db
        .select()
        .from(products)
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .all();

      // Поиск по названию/категории/описанию — в адаптере, без учёта регистра
      // кириллицы (SQLite `LIKE` её не приводит).
      const normalized = (filters.query ?? '').trim().toLowerCase();
      const matched =
        normalized === ''
          ? rows
          : rows.filter(
              (row) =>
                row.name.toLowerCase().includes(normalized) ||
                (row.category ?? '').toLowerCase().includes(normalized) ||
                (row.description ?? '').toLowerCase().includes(normalized),
            );

      return sortCatalog(matched, filters.sort ?? 'name_asc').map(toView);
    },

    async getById(id) {
      return readById(id);
    },

    async update(id, input) {
      const parsed = parseOrThrow(
        () => updateProductSchema.parse(input ?? {}),
        'Некорректные данные изделия',
      );
      requireProduct(id);

      const timestamp = deps.now();
      const patch = {
        updatedAt: timestamp,
        ...(input.name !== undefined ? { name: parsed.name as string } : {}),
        ...(input.basePrice !== undefined ? { basePrice: parsed.basePrice as number } : {}),
        ...(input.category !== undefined ? { category: parsed.category ?? null } : {}),
        ...(input.photoUri !== undefined ? { photoUri: parsed.photoUri ?? null } : {}),
        ...(input.description !== undefined ? { description: parsed.description ?? null } : {}),
      };

      db.update(products).set(patch).where(eq(products.id, id)).run();

      return requireProduct(id);
    },

    async archive(id) {
      // Требуем неархивную запись: повторное архивирование — не молчаливая
      // запись, а сигнал, что экран показывает устаревшие данные.
      const existing = db
        .select({ id: products.id })
        .from(products)
        .where(and(eq(products.id, id), isNull(products.archivedAt)))
        .get();
      if (existing === undefined) throw notFoundError('Изделие не найдено');

      const timestamp = deps.now();
      db.update(products)
        .set({ archivedAt: timestamp, updatedAt: timestamp })
        .where(eq(products.id, id))
        .run();
    },

    async restore(id) {
      requireProduct(id);
      const timestamp = deps.now();
      db.update(products)
        .set({ archivedAt: null, updatedAt: timestamp })
        .where(eq(products.id, id))
        .run();
      return requireProduct(id);
    },

    async listCategories(options = {}) {
      // Архивные изделия можно учесть по желанию вызывающего: категория
      // архивного изделия всё ещё нужна как подсказка формы (оно возвращаемо).
      const rows = db
        .select({ category: products.category })
        .from(products)
        .where(options.includeArchived === true ? undefined : isNull(products.archivedAt))
        .all();

      // Дедупликация по нормализованному ключу: «Торты» и «торты» — одна
      // категория (устраняет расхождение текущей реализации, §7). Показываем
      // отображаемое имя первого встреченного варианта.
      const byKey = new Map<string, string>();
      for (const row of rows) {
        const raw = row.category;
        if (raw === null) continue;
        const key = normalizeCategory(raw);
        if (key === '') continue;
        if (!byKey.has(key)) byKey.set(key, displayCategoryName(raw));
      }

      return [...byKey.values()].sort((left, right) => left.localeCompare(right));
    },

    async renameCategory(from, to) {
      const fromKey = normalizeCategory(from);
      if (fromKey === '') throw validationError('Некорректное имя категории');
      const target = displayCategoryName(to);
      if (target === '') throw validationError('Некорректное имя категории');

      // Транзакция: сбой на середине оставил бы «половину» изделий со старым
      // именем, а половину — с новым (§2, п. 6).
      return db.transaction((tx) => {
        // Совпадение — в адаптере: SQLite `LIKE`/`LOWER()` регистр кириллицы не
        // приводит, поэтому читаем кандидатов и фильтруем `normalizeCategory()`.
        const rows = tx
          .select({ id: products.id, category: products.category })
          .from(products)
          .all();
        const ids = rows
          .filter((row) => row.category !== null && normalizeCategory(row.category) === fromKey)
          .map((row) => row.id);

        if (ids.length === 0) {
          // Переименование в существующее имя (слияние) или отсутствующей
          // категории — идемпотентный no-op, а не ошибка (§4, §7).
          return { name: target, affected: 0 };
        }

        const timestamp = deps.now();
        for (const id of ids) {
          tx.update(products)
            .set({ category: target, updatedAt: timestamp })
            .where(eq(products.id, id))
            .run();
        }

        return { name: target, affected: ids.length };
      });
    },

    async deleteCategory(name, options = {}) {
      const key = normalizeCategory(name);
      if (key === '') throw validationError('Некорректное имя категории');
      const display = displayCategoryName(name);

      return db.transaction((tx) => {
        const rows = tx
          .select({ id: products.id, category: products.category })
          .from(products)
          .all();
        const ids = rows
          .filter((row) => row.category !== null && normalizeCategory(row.category) === key)
          .map((row) => row.id);

        if (ids.length === 0) return { name: display, affected: 0 };

        // Политика §5.2: запретить удаление непустой категории — конфликт.
        if (options.onNonEmpty === 'block') {
          throw conflictError('В категории есть изделия: сначала перенесите их');
        }

        // Политика §5.1 (по умолчанию): снять категорию у изделий, сами изделия
        // сохраняются в каталоге «без категории».
        const timestamp = deps.now();
        for (const id of ids) {
          tx.update(products)
            .set({ category: null, updatedAt: timestamp })
            .where(eq(products.id, id))
            .run();
        }

        return { name: display, affected: ids.length };
      });
    },

    async createCategory(name) {
      // Вариант A: категория производна от изделий, «создать впрок» нельзя.
      // Идемпотентный no-op: ничего не создаём и не меняем (§6).
      const target = displayCategoryName(name);
      if (target === '') throw validationError('Некорректное имя категории');
      return { name: target, affected: 0 };
    },

    async countCategory(name, options = {}) {
      const key = normalizeCategory(name);
      if (key === '') return 0;

      const rows = db
        .select({ category: products.category })
        .from(products)
        .where(options.includeArchived === true ? undefined : isNull(products.archivedAt))
        .all();

      return rows.filter((row) => row.category !== null && normalizeCategory(row.category) === key)
        .length;
    },
  };
}

/** Проверка существования неархивного изделия по ID. */
export function findActiveProduct(db: SqlExecutor, id: string): ProductOption | null {
  const row = db
    .select({ id: products.id, name: products.name, basePrice: products.basePrice })
    .from(products)
    .where(and(eq(products.id, id), isNull(products.archivedAt)))
    .get();

  return row === undefined ? null : toOption(row);
}
