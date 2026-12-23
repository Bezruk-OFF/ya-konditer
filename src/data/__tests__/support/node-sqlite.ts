/**
 * Тестовый стенд: настоящий SQLite (`node:sqlite`) под драйвером Drizzle.
 *
 * Зачем стенд. Репозитории порождают SQL и параметры через Drizzle — именно их
 * и нужно проверить, а не независимую копию запросов. Поэтому мы повторяем
 * путь приложения один в один:
 *
 *   `expo-sqlite` клиент → драйвер `drizzle-orm/expo-sqlite` → запросы репозитория.
 *
 * Единственная подмена — сам нативный клиент: в Node нет `expo-sqlite`, поэтому
 * его роль играет тонкая заглушка над `node:sqlite` (тот же движок SQLite, что
 * и на устройстве). Заглушка реализует синхронный интерфейс, который ожидает
 * драйвер Drizzle: `prepareSync(sql)` → `executeSync(params)` c `getAllSync()` /
 * `getFirstSync()` и `executeForRawResultSync(params)`.
 *
 * Миграция берётся из того же бандла, что видит приложение: тест падает, если
 * ключ миграции неверен, — а не молча проверяет устаревшую схему.
 *
 * Внедряемые зависимости управляемы: `createId` отдаёт последовательные ID,
 * `now` — фиксированное время. По приёмке этапа 2 «время и ID в тестах
 * управляемы»; по этой же причине фабрики репозиториев принимают их параметром
 * (в приложении это `createId()` на `expo-crypto` и системные часы, недоступные
 * в Node).
 */

import { DatabaseSync } from 'node:sqlite';

import { drizzle } from 'drizzle-orm/expo-sqlite/driver';
import type { SQLiteDatabase } from 'expo-sqlite';

import migrationsBundle from '@/data/migrations/bundle.generated';
import * as schema from '@/data/schema';
import type { AppDatabase } from '@/data/DatabaseProvider';
import { createAddressesRepository } from '@/data/repositories/addresses';
import type { AddressesRepository } from '@/data/repositories/addresses';
import { createCalendarHolidaysRepository } from '@/data/repositories/calendarHolidays';
import type { CalendarHolidaysRepository } from '@/data/repositories/calendarHolidays';
import { createClientsRepository } from '@/data/repositories/clients';
import type { ClientsRepository } from '@/data/repositories/clients';
import { createExpensesRepository } from '@/data/repositories/expenses';
import type { ExpensesRepository } from '@/data/repositories/expenses';
import { createIngredientsRepository } from '@/data/repositories/ingredients';
import type { IngredientsRepository } from '@/data/repositories/ingredients';
import { createOrdersRepository } from '@/data/repositories/orders';
import type { OrdersRepository } from '@/data/repositories/orders';
import { createPaymentsRepository } from '@/data/repositories/payments';
import type { PaymentsRepository } from '@/data/repositories/payments';
import { createProductsRepository } from '@/data/repositories/products';
import type { ProductsRepository } from '@/data/repositories/products';
import { createPresetsRepository } from '@/data/repositories/presets';
import type { PresetsRepository } from '@/data/repositories/presets';
import { createProfileRepository } from '@/data/repositories/profile';
import type { ProfileRepository } from '@/data/repositories/profile';
import { createRecipesRepository } from '@/data/repositories/recipes';
import type { RecipesRepository } from '@/data/repositories/recipes';
import { createSettingsRepository } from '@/data/settings';
import type { SettingsRepository } from '@/data/settings';
import type { RepositoryDeps } from '@/data/repositories/types';

/** Ключ, по которому мигратор Drizzle ищет SQL в бандле. */
function migrationKeyOf(entry: { idx: number }): string {
  return `m${entry.idx.toString().padStart(4, '0')}`;
}

/** Приводит параметры к типам, которые принимает `node:sqlite`. */
function toBindParams(params: readonly unknown[]): unknown[] {
  return params.map((value) => {
    if (value === undefined || value === null) return null;
    if (typeof value === 'boolean') return value ? 1 : 0;
    if (typeof value === 'bigint') return Number(value);
    return value;
  });
}

/** Готовит запрос над `node:sqlite`, возвращая массив строк там, где нужно. */
function prepareStatement(raw: DatabaseSync, sql: string) {
  const statement = raw.prepare(sql);
  statement.setReturnArrays(true);

  // Запрос читает данные, если это SELECT/WITH/PRAGMA; иначе это мутация.
  const isQuery = /^\s*(select|with|pragma)/i.test(sql);

  const executeSync = (params: readonly unknown[] = []) => {
    const bind = toBindParams(params) as never[];

    if (isQuery) {
      return {
        getAllSync: () => statement.all(...bind),
        getFirstSync: () => {
          const rows = statement.all(...bind);
          return rows.length > 0 ? rows[0] : null;
        },
      };
    }

    return statement.run(...bind);
  };

  return {
    executeSync,
    executeForRawResultSync: (params: readonly unknown[] = []) => {
      const bind = toBindParams(params) as never[];
      return { getAllSync: () => statement.all(...bind) };
    },
  };
}

/** Клиент в форме, которую ожидает драйвер `drizzle-orm/expo-sqlite`. */
function createClientStub(raw: DatabaseSync): SQLiteDatabase {
  return {
    prepareSync: (sql: string) => prepareStatement(raw, sql),
  } as unknown as SQLiteDatabase;
}

/** Применяет миграции из бандла в порядке журнала. */
function applyMigrations(raw: DatabaseSync): void {
  for (const entry of migrationsBundle.journal.entries) {
    const sql = migrationsBundle.migrations[migrationKeyOf(entry)];
    if (sql === undefined) throw new Error(`Бандл не содержит ${migrationKeyOf(entry)}`);

    for (const statement of sql.split('--> statement-breakpoint')) {
      raw.exec(statement);
    }
  }
}

/** Набор репозиториев, работающих над одной тестовой базой. */
export interface TestContext {
  raw: DatabaseSync;
  db: AppDatabase;
  orders: OrdersRepository;
  clients: ClientsRepository;
  addresses: AddressesRepository;
  /** Справочник выходных дней календаря (правка №2 EDIT-7). */
  calendarHolidays: CalendarHolidaysRepository;
  presets: PresetsRepository;
  payments: PaymentsRepository;
  products: ProductsRepository;
  /** Расходы: общие за период и затраты заказа (этап 5). */
  expenses: ExpensesRepository;
  /** Справочник ингредиентов (этап 4). */
  ingredients: IngredientsRepository;
  /** Рецепты изделий и расчёт себестоимости (этап 4). */
  recipes: RecipesRepository;
  settings: SettingsRepository;
  profile: ProfileRepository;
  deps: RepositoryDeps;
  /** Следующий идентификатор, который выдаст `createId`. */
  nextId: () => string;
  /** Переопределяет генератор ID — используется для имитации сбоя вставки. */
  setCreateId: (fn: () => string) => void;
  /** Устанавливает фиксированное время, возвращаемое `now`. */
  setNow: (iso: string) => void;
  close: () => void;
}

/** Параметры создания тестового контекста. */
export interface TestContextOptions {
  /** Префикс генерируемых ID — чтобы тест видел, какой ключ куда попал. */
  idPrefix?: string;
  /**
   * Путь к файлу базы вместо `:memory:`.
   *
   * Нужен, чтобы проверить сохранность данных при пересоздании соединения:
   * база в памяти закрывается вместе с соединением. Если путь не задан или
   * начинается с `:` (например, `:memory:`), база создаётся в памяти.
   */
  filename?: string;
  /**
   * Не применять миграции. Для файловой базы при повторном открытии миграции
   * уже применены — повторный прогон был бы не тем сценарием, что на устройстве.
   */
  skipMigrations?: boolean;
}

/**
 * Создаёт тестовую базу с применённой миграцией и включёнными внешними ключами.
 *
 * `idPrefix` позволяет задать читаемый префикс генерируемых ID, чтобы тест
 * видел, какой именно ключ куда попал. `filename` открывает файловую базу
 * вместо базы в памяти — это нужно тесту сохранности профиля при пересоздании
 * соединения.
 */
export function createTestContext(options: string | TestContextOptions = {}): TestContext {
  const resolved: TestContextOptions =
    typeof options === 'string' ? { idPrefix: options } : options;
  const idPrefix = resolved.idPrefix ?? 'id';
  const filename = resolved.filename ?? ':memory:';

  const raw = new DatabaseSync(filename);
  raw.exec('PRAGMA foreign_keys = ON;');
  if (resolved.skipMigrations !== true) {
    applyMigrations(raw);
  }

  const db = drizzle(createClientStub(raw), { schema }) as unknown as AppDatabase;

  let counter = 0;
  let currentNow = '2026-12-05T10:00:00.000Z';
  let createId = (): string => `${idPrefix}-${(counter += 1)}`;

  const deps: RepositoryDeps = {
    createId: () => createId(),
    now: () => currentNow,
  };

  const settings = createSettingsRepository(db, { now: () => currentNow });

  return {
    raw,
    db,
    orders: createOrdersRepository(db, deps),
    clients: createClientsRepository(db, deps),
    addresses: createAddressesRepository(db, deps),
    calendarHolidays: createCalendarHolidaysRepository(db, deps),
    presets: createPresetsRepository(db, deps),
    payments: createPaymentsRepository(db, deps),
    products: createProductsRepository(db, deps),
    expenses: createExpensesRepository(db, deps),
    ingredients: createIngredientsRepository(db, deps, { settings }),
    recipes: createRecipesRepository(db, deps, { settings }),
    settings,
    profile: createProfileRepository(db, { now: () => currentNow }),
    deps,
    nextId: () => createId(),
    setCreateId: (fn: () => string) => {
      createId = fn;
    },
    setNow: (iso: string) => {
      currentNow = iso;
    },
    close: () => raw.close(),
  };
}

/** Вставляет клиента напрямую в базу и возвращает его ID. */
export function insertClient(
  ctx: TestContext,
  values: {
    id: string;
    name: string;
    phone?: string | null;
    customerType?: 'individual' | 'legal';
    archivedAt?: string | null;
  },
): string {
  ctx.db
    .insert(schema.clients)
    .values({
      id: values.id,
      name: values.name,
      phone: values.phone ?? null,
      customerType: values.customerType ?? 'individual',
      tags: [],
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
      archivedAt: values.archivedAt ?? null,
    })
    .run();

  return values.id;
}

/** Вставляет изделие напрямую в базу и возвращает его ID. */
export function insertProduct(
  ctx: TestContext,
  values: {
    id: string;
    name: string;
    basePrice?: number;
    category?: string | null;
    photoUri?: string | null;
    description?: string | null;
    archivedAt?: string | null;
    createdAt?: string;
  },
): string {
  ctx.db
    .insert(schema.products)
    .values({
      id: values.id,
      name: values.name,
      basePrice: values.basePrice ?? 0,
      category: values.category ?? null,
      photoUri: values.photoUri ?? null,
      description: values.description ?? null,
      createdAt: values.createdAt ?? '2026-12-01T00:00:00.000Z',
      updatedAt: values.createdAt ?? '2026-12-01T00:00:00.000Z',
      archivedAt: values.archivedAt ?? null,
    })
    .run();

  return values.id;
}
