/**
 * Репозиторий расходов: общие расходы периода и затраты конкретного заказа
 * (§5.1 `plans/STAGE-5-FINANCE.md`).
 *
 * Контракт:
 *
 * - [`expenses.list(filters?): Promise<ExpenseView[]>`](expenses.ts) — строки
 *   за период и/или по заказу;
 * - [`expenses.listForOrder(orderId): Promise<ExpenseView[]>`](expenses.ts) —
 *   затраты конкретного заказа;
 * - [`expenses.getById(id): Promise<ExpenseView | null>`](expenses.ts);
 * - [`expenses.create(input): Promise<ExpenseView>`](expenses.ts);
 * - [`expenses.update(id, input): Promise<ExpenseView>`](expenses.ts);
 * - [`expenses.remove(id): Promise<void>`](expenses.ts) — физическое удаление;
 * - [`expenses.sumByCategory(filters): Promise<Record<ExpenseCategory, Kopecks>>`](expenses.ts);
 * - [`expenses.total(filters): Promise<Kopecks>`](expenses.ts).
 *
 * Одна таблица `expenses` обслуживает и общие расходы периода (без заказа),
 * и индивидуальные затраты заказа (со ссылкой `order_id`). Различие — только
 * в заполненности ссылки: «полная себестоимость заказа» и «расходы периода»
 * считаются одной суммой, без второй формулы.
 *
 * `remove` удаляет строку физически: у расхода нет входящих ссылок, а
 * «удалённый расход» в отчёте — источник расхождений, которые пользователь
 * не сможет объяснить. Мягкое удаление здесь не подходит (решение №5.1).
 */

import { and, asc, eq, gte, lte, sql } from 'drizzle-orm';
import { ZodError } from 'zod';

import type { Kopecks } from '@/domain/money';
import type { DateOnly } from '@/lib/dates';

import { EXPENSE_CATEGORIES, expenses, orders } from '../schema';
import type { ExpenseCategory } from '../schema';
import { notFoundError, validationError } from './types';
import type { RepositoryDeps, SqlExecutor } from './types';
import { createExpenseSchema, updateExpenseSchema } from './validation';

/** Расход в модели чтения. */
export interface ExpenseView {
  id: string;
  date: DateOnly;
  category: ExpenseCategory;
  amount: Kopecks;
  note: string | null;
  /** Заказ, на который списан расход; `null` — общий расход периода. */
  orderId: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Фильтры списка расходов. Отсутствующий ключ — без ограничения. */
export interface ExpenseFilters {
  /** Включительная нижняя граница даты расхода. */
  from?: DateOnly;
  /** Включительная верхняя граница даты расхода. */
  to?: DateOnly;
  /** Только затраты этого заказа. */
  orderId?: string;
  /** Только расходы этой категории. */
  category?: ExpenseCategory;
}

/** Период для агрегатов сводки. */
export interface ExpensePeriodFilters {
  /** Включительная нижняя граница даты расхода. */
  from: DateOnly;
  /** Включительная верхняя граница даты расхода. */
  to: DateOnly;
}

/** Вход создания расхода. */
export interface CreateExpenseInput {
  date: DateOnly;
  category: ExpenseCategory;
  amount: Kopecks;
  note?: string | null;
  /** Заказ-получатель затраты; пустая строка/`undefined` — общий расход. */
  orderId?: string | null;
}

/** Вход обновления расхода: отсутствующий ключ означает «не менять». */
export interface UpdateExpenseInput {
  date?: DateOnly;
  category?: ExpenseCategory;
  amount?: Kopecks;
  note?: string | null;
  orderId?: string | null;
}

/** Публичный контракт репозитория расходов. */
export interface ExpensesRepository {
  list(filters?: ExpenseFilters): Promise<ExpenseView[]>;
  listForOrder(orderId: string): Promise<ExpenseView[]>;
  getById(id: string): Promise<ExpenseView | null>;
  create(input: CreateExpenseInput): Promise<ExpenseView>;
  update(id: string, input: UpdateExpenseInput): Promise<ExpenseView>;
  remove(id: string): Promise<void>;
  /** Суммы по всем категориям за период; пустые категории — нули. */
  sumByCategory(filters: ExpensePeriodFilters): Promise<Record<ExpenseCategory, Kopecks>>;
  /** Итог расходов за период: общие и заказные одной суммой. */
  total(filters: ExpensePeriodFilters): Promise<Kopecks>;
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

/** Условия выборки по периоду, необязательному заказу и категории. */
function buildConditions(filters: ExpenseFilters) {
  const conditions = [];

  if (filters.from !== undefined) conditions.push(gte(expenses.date, filters.from));
  if (filters.to !== undefined) conditions.push(lte(expenses.date, filters.to));
  if (filters.orderId !== undefined) conditions.push(eq(expenses.orderId, filters.orderId));
  if (filters.category !== undefined) conditions.push(eq(expenses.category, filters.category));

  return conditions;
}

/**
 * Создаёт репозиторий расходов.
 *
 * `deps` (`createId`, `now`) внедряются ради управляемости в тестах: время
 * и ID не берутся из системных источников, недоступных в Node.
 */
export function createExpensesRepository(
  db: SqlExecutor,
  deps: RepositoryDeps,
): ExpensesRepository {
  /** Проверяет существование заказа, на который списывается расход. */
  function requireOrder(orderId: string): void {
    const order = db.select({ id: orders.id }).from(orders).where(eq(orders.id, orderId)).get();
    if (order === undefined) throw validationError('Заказ не найден');
  }

  function readById(id: string): ExpenseView | null {
    const row = db.select().from(expenses).where(eq(expenses.id, id)).get();
    if (row === undefined) return null;

    return {
      id: row.id,
      date: row.date,
      category: row.category,
      amount: row.amount,
      note: row.note,
      orderId: row.orderId,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  return {
    async list(filters = {}) {
      const conditions = buildConditions(filters);
      const rows = db
        .select()
        .from(expenses)
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(asc(expenses.date), asc(expenses.id))
        .all();

      return rows.map((row) => ({
        id: row.id,
        date: row.date,
        category: row.category,
        amount: row.amount,
        note: row.note,
        orderId: row.orderId,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      }));
    },

    async listForOrder(orderId) {
      const rows = db
        .select()
        .from(expenses)
        .where(eq(expenses.orderId, orderId))
        .orderBy(asc(expenses.date), asc(expenses.id))
        .all();

      return rows.map((row) => ({
        id: row.id,
        date: row.date,
        category: row.category,
        amount: row.amount,
        note: row.note,
        orderId: row.orderId,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      }));
    },

    async getById(id) {
      return readById(id);
    },

    async create(input) {
      const parsed = parseOrThrow(
        () => createExpenseSchema.parse(input),
        'Некорректные данные расхода',
      );

      // Существование заказа — часть валидации: ссылка на несуществующий
      // заказ превратила бы затрату в никому не видимую строку.
      if (parsed.orderId !== null && parsed.orderId !== undefined) {
        requireOrder(parsed.orderId);
      }

      const id = deps.createId();
      const timestamp = deps.now();

      db.insert(expenses)
        .values({
          id,
          date: parsed.date,
          category: parsed.category,
          amount: parsed.amount,
          note: parsed.note ?? null,
          orderId: parsed.orderId ?? null,
          createdAt: timestamp,
          updatedAt: timestamp,
        })
        .run();

      const created = readById(id);
      if (created === null) throw notFoundError('Расход не найден после создания');
      return created;
    },

    async update(id, input) {
      const parsed = parseOrThrow(
        () => updateExpenseSchema.parse(input ?? {}),
        'Некорректные данные расхода',
      );

      const existing = db
        .select({ id: expenses.id })
        .from(expenses)
        .where(eq(expenses.id, id))
        .get();
      if (existing === undefined) throw notFoundError('Расход не найден');

      if (parsed.orderId !== undefined && parsed.orderId !== null) {
        requireOrder(parsed.orderId);
      }

      const timestamp = deps.now();

      db.update(expenses)
        .set({
          updatedAt: timestamp,
          ...(input.date !== undefined ? { date: parsed.date as DateOnly } : {}),
          ...(input.category !== undefined ? { category: parsed.category as ExpenseCategory } : {}),
          ...(input.amount !== undefined ? { amount: parsed.amount as Kopecks } : {}),
          ...(input.note !== undefined ? { note: parsed.note ?? null } : {}),
          ...(input.orderId !== undefined ? { orderId: parsed.orderId ?? null } : {}),
        })
        .where(eq(expenses.id, id))
        .run();

      const updated = readById(id);
      if (updated === null) throw notFoundError('Расход не найден после обновления');
      return updated;
    },

    async remove(id) {
      // Физическое удаление: у расхода нет входящих ссылок.
      const existing = db
        .select({ id: expenses.id })
        .from(expenses)
        .where(eq(expenses.id, id))
        .get();
      if (existing === undefined) throw notFoundError('Расход не найден');

      db.delete(expenses).where(eq(expenses.id, id)).run();
    },

    async sumByCategory(filters) {
      const rows = db
        .select({
          category: expenses.category,
          total: sql<number>`coalesce(sum(${expenses.amount}), 0)`,
        })
        .from(expenses)
        .where(and(gte(expenses.date, filters.from), lte(expenses.date, filters.to)))
        .groupBy(expenses.category)
        .all();

      // Все категории присутствуют в результате: сводке нужна полная картина
      // «где ноль», а не только ненулевые строки.
      const result = Object.fromEntries(
        EXPENSE_CATEGORIES.map((category) => [category, 0]),
      ) as Record<ExpenseCategory, Kopecks>;

      for (const row of rows) {
        result[row.category] = row.total;
      }

      return result;
    },

    async total(filters) {
      const row = db
        .select({ total: sql<number>`coalesce(sum(${expenses.amount}), 0)` })
        .from(expenses)
        .where(and(gte(expenses.date, filters.from), lte(expenses.date, filters.to)))
        .get();

      // Заказные и общие расходы входят одной суммой: различие только
      // в ссылке `order_id`, а не в природе денег.
      return row?.total ?? 0;
    },
  };
}
