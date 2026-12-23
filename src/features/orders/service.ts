/**
 * Точка композиции заказов: единое место, где БД превращается в репозитории
 * и общий сервис приложения.
 *
 * Зачем отдельный модуль. Схема каталогов (PLAN.md §129) требует держать
 * не-маршрутный код вне `src/app/`, а репозитории — получать `RepositoryDeps`
 * (`createId`, `now`) в одном месте. Здесь эти зависимости и подаются:
 * `createId()` из [`src/lib/ids.ts`](../../lib/ids.ts:24) и системные часы
 * `() => new Date().toISOString()`.
 *
 * В тестах вместо реального сервиса собирается такой же, но с внедрёнными
 * `deps` — «время и ID в тестах управляемы» (приёмка этапа 2). Стенд
 * `node-sqlite.ts` делает это для репозиториев; UI-хуки принимают готовый
 * `OrdersService`, поэтому их тоже можно проверять без устройства.
 */

import { createId } from '@/lib/ids';

import type { AppDatabase } from '@/data/DatabaseProvider';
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
import { createProfileRepository } from '@/data/repositories/profile';
import type { ProfileRepository } from '@/data/repositories/profile';
import { createRecipesRepository } from '@/data/repositories/recipes';
import type { RecipesRepository } from '@/data/repositories/recipes';
import type { RepositoryDeps } from '@/data/repositories/types';
import { createSettingsRepository } from '@/data/settings';
import type { SettingsRepository } from '@/data/settings';

import { createOrderReminderService } from './notificationService';
import type { OrderReminderService } from './notificationService';

/** Набор репозиториев и зависимостей, с которым работают стор и хуки. */
export interface OrdersService {
  db: AppDatabase;
  deps: RepositoryDeps;
  orders: OrdersRepository;
  clients: ClientsRepository;
  payments: PaymentsRepository;
  products: ProductsRepository;
  /** Справочник выходных дней календаря (правка №2 EDIT-7, блок D). */
  calendarHolidays: CalendarHolidaysRepository;
  /** Расходы: общие за период и затраты заказа (этап 5). */
  expenses: ExpensesRepository;
  /** Справочник ингредиентов (этап 4). */
  ingredients: IngredientsRepository;
  /** Рецепты изделий и расчёт себестоимости (этап 4). */
  recipes: RecipesRepository;
  settings: SettingsRepository;
  profile: ProfileRepository;
  /** Сервис напоминаний о сроках заказов (этап 6, §8.2). */
  reminders: OrderReminderService;
}

/** Зависимости, переопределяемые в тестах (детерминированные ID и время). */
export interface CreateOrdersServiceOptions {
  deps?: RepositoryDeps;
}

/**
 * Создаёт сервис над экземпляром базы.
 *
 * Дефолтные `deps` — рабочая точка приложения: `createId` на `expo-crypto`
 * и системные часы. `expo-crypto` не работает в Node, поэтому тесты всегда
 * передают свои `deps` и не задевают реальный генератор.
 */
export function createOrdersService(
  db: AppDatabase,
  options: CreateOrdersServiceOptions = {},
): OrdersService {
  const deps: RepositoryDeps = options.deps ?? {
    createId,
    now: () => new Date().toISOString(),
  };

  // Настройки создаются первыми: расчёт себестоимости (этап 4) берёт из них
  // ставку труда, упаковку по умолчанию и целевую маржу — единый источник,
  // а не второй экземпляр репозитория настроек.
  const settings = createSettingsRepository(db, { now: deps.now });

  // Собираем базовый сервис, затем достраиваем подсистему напоминаний: она
  // зависит от `orders` и `settings`, уже присутствующих в объекте. Это не
  // создаёт второй кэш и не трогает существующие репозитории (§8.2).
  const service = {
    db,
    deps,
    orders: createOrdersRepository(db, deps),
    clients: createClientsRepository(db, deps),
    payments: createPaymentsRepository(db, deps),
    products: createProductsRepository(db, deps),
    calendarHolidays: createCalendarHolidaysRepository(db, deps),
    expenses: createExpensesRepository(db, deps),
    ingredients: createIngredientsRepository(db, deps, { settings }),
    recipes: createRecipesRepository(db, deps, { settings }),
    settings,
    // Профиль делит те же часы, что и остальные репозитории: временные
    // метки управляемы в тестах. Кэша заказов он не заводит.
    profile: createProfileRepository(db, { now: deps.now }),
  } as OrdersService;

  // Напоминания собираются после репозиториев: их источник — сам сервис
  // (репозиторий заказов и настройки), поэтому поле дописывается здесь.
  service.reminders = createOrderReminderService(service);

  return service;
}
