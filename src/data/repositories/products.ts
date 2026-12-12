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
 */

import { and, asc, eq, isNotNull, isNull } from 'drizzle-orm';
import { ZodError } from 'zod';

import { products } from '../schema';
import { notFoundError, validationError } from './types';
import type { RepositoryDeps, SqlExecutor } from './types';
import { createProductSchema, updateProductSchema } from './validation';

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
      const rows = db
        .select({ category: products.category })
        .from(products)
        .where(options.includeArchived === true ? undefined : isNull(products.archivedAt))
        .all();

      const unique = new Set<string>();
      for (const row of rows) {
        const category = row.category?.trim();
        if (category !== undefined && category !== '') unique.add(category);
      }

      return [...unique].sort((left, right) => left.localeCompare(right));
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
