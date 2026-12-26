/**
 * Финансы: период, выручка, расходы, налог и чистая прибыль (§3, §7
 * `plans/STAGE-5-FINANCE.md`, решения №21–№29).
 *
 * Модуль чистый: ни React, ни базы данных. Он опирается на уже проверенные
 * доменные модули — [`money.ts`](money.ts:1) (копейки и округление),
 * [`tax.ts`](tax.ts:1) (налог НПД и чистая прибыль) и [`dates.ts`](../lib/dates.ts:1)
 * (календарные границы). Здесь **не создаётся вторая формула** налога или
 * прибыли: и то, и другое считается существующими `calculateTax()` и
 * `calculateNetProfit()` (§3.4). Это принципиально: расхождение двух формул
 * одной и той же цифры — самый дорогой класс ошибок в приложении.
 *
 * Разделение выручки (§3.3, §7 [плана](plans/PLAN.md)). Изделия и доставка —
 * РАЗНЫЕ числа: маржинальность относится только к изделиям, а доставка — чужая
 * выручка. Поэтому `summarizeRevenue()` возвращает `itemsRevenue` и
 * `deliveryRevenue` отдельно, а не одну сумму.
 *
 * Инвариант «нет двойного вычета» (§3.5, решения №21, №29). Упаковка выведена
 * из `unit_cost`/`cost_snapshot` (фаза 5.0), поэтому в чистой прибыли она
 * вычитается РОВНО ОДИН РАЗ — через расходы. Себестоимость изделий в прибыль
 * приходит уже без упаковки, а упаковка — строкой `expenses`. Двойного
 * вычитания нет; это покрыто тестом.
 *
 * Деньги — только целые копейки (`integer`). Округление выполняется один раз
 * в конце расчёта, как в [`money.ts`](money.ts:1).
 */

import { isValidKopecks, roundKopecks, sumKopecks, lineTotalKopecks } from './money';
import type { Kopecks } from './money';
import {
  addMonthsToDateOnly,
  endOfMonthDateOnly,
  isDateOnly,
  startOfMonthDateOnly,
  weekRangeDateOnly,
} from '@/lib/dates';
import type { DateOnly } from '@/lib/dates';
import { calculateNetProfit, calculateTax } from './tax';
import type {
  ProfitBreakdown,
  TaxBreakdown,
  TaxCustomerType,
  TaxSettings,
  TaxableIncome,
} from './tax';
import type { OrderStatus } from './orderStatus';
import { convertQuantity, displayUnit } from './units';
import type { Unit } from './units';

// ─────────────────────────────────────────────────────────────────────────────
// Перечисления домена
//
// Домен не должен зависеть от схемы БД, поэтому категории расходов и базы
// выручки объявлены здесь. Согласованность значений со схемой проверяется
// тестом (по образцу `tax.ts`): если наборы разойдутся — упадёт тест,
// а не пользователь получит неверную картину.
// ─────────────────────────────────────────────────────────────────────────────

/** Категории расходов. Дублируют `EXPENSE_CATEGORIES` схемы намеренно. */
export const EXPENSE_CATEGORIES = [
  'ingredients',
  'packaging',
  'delivery',
  'rent',
  'ads',
  'equipment',
  'taxes',
  'other',
] as const;

/** Категория расхода. */
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

/** Базы для расчёта выручки периода. Дублируют `REVENUE_BASES` схемы. */
export const REVENUE_BASES = ['due_date', 'payment_date'] as const;

/** База выручки: по сроку выдачи заказа или по датам платежей. */
export type RevenueBasis = (typeof REVENUE_BASES)[number];

/** Ограничение топов по умолчанию. */
const DEFAULT_TOP_LIMIT = 5;

// ─────────────────────────────────────────────────────────────────────────────
// Период
// ─────────────────────────────────────────────────────────────────────────────

/** Вид периода раздела «Финансы». */
export type FinancePeriodKind = 'day' | 'week' | 'month' | 'year' | 'custom';

/** Календарные границы периода `YYYY-MM-DD`, включительно с обеих сторон. */
export interface FinancePeriod {
  from: DateOnly;
  to: DateOnly;
}

/**
 * Вход нормализации периода.
 *
 * Для `day`/`week`/`month`/`year` достаточно `anchor` (день внутри периода);
 * для `custom` задаются границы `from`/`to`. Отсутствующий `anchor` берётся
 * равным переданной «сегодня».
 */
export interface FinancePeriodInput {
  kind: FinancePeriodKind;
  /** Опора для day/week/month/year; по умолчанию — параметр `today`. */
  anchor?: DateOnly;
  /** Нижняя граница для `custom`. */
  from?: DateOnly;
  /** Верхняя граница для `custom`. */
  to?: DateOnly;
}

/**
 * Приводит выбранный период к календарным границам.
 *
 * - `day` — сам день; `week` — с понедельника по воскресенье (русская неделя);
 *   `month`/`year` — полный календарный диапазон;
 * - `custom` — заданные границы, при необходимости переставленные так, чтобы
 *   `from ≤ to` (инвариант модуля);
 * - некорректная или отсутствующая дата сворачивается к «сегодня», а не
 *   выбрасывает исключение: экран не должен падать из-за пустого поля.
 */
export function normalizePeriod(input: FinancePeriodInput, today: DateOnly): FinancePeriod {
  const fallback = isDateOnly(today) ? today : toSafeToday();
  const anchor = isDateOnly(input.anchor) ? (input.anchor as DateOnly) : fallback;

  switch (input.kind) {
    case 'day':
      return { from: anchor, to: anchor };
    case 'week':
      return weekRangeDateOnly(anchor);
    case 'month':
      return { from: startOfMonthDateOnly(anchor), to: endOfMonthDateOnly(anchor) };
    case 'year':
      return yearRangeDateOnly(anchor);
    case 'custom': {
      const from = isDateOnly(input.from) ? (input.from as DateOnly) : fallback;
      const to = isDateOnly(input.to) ? (input.to as DateOnly) : from;
      // Инвариант `from ≤ to`: обратный порядок не должен ломать фильтры.
      return from <= to ? { from, to } : { from: to, to: from };
    }
    default:
      return { from: anchor, to: anchor };
  }
}

/** Календарный год выбранной даты: с 1 января по 31 декабря. */
function yearRangeDateOnly(value: DateOnly): FinancePeriod {
  const year = value.slice(0, 4);
  return { from: `${year}-01-01`, to: `${year}-12-31` };
}

/** Последнее средство: если «сегодня» некорректно, берём текущий год. */
function toSafeToday(): DateOnly {
  const now = new Date();
  const year = now.getFullYear();
  return `${year}-01-01`;
}

/** Входит ли календарная дата в период (границы включительны). */
export function isWithinPeriod(date: DateOnly, period: FinancePeriod): boolean {
  if (!isDateOnly(date)) return false;
  return date >= period.from && date <= period.to;
}

// ─────────────────────────────────────────────────────────────────────────────
// Входные сущности
// ─────────────────────────────────────────────────────────────────────────────

/** Позиция заказа в объёме, нужном топикам. */
export interface FinanceOrderItem {
  /** Изделие каталога; `null`, если изделие удалено из каталога. */
  productId: string | null;
  /** Снимок названия изделия. */
  name: string;
  /** Количество: целое для штук, дробное для веса. */
  qty: number;
  /** Копейки за единицу. */
  unitPrice: Kopecks;
  /** НОВОЕ (EDIT-31): единица позиции — снимок `order_items.unit`. */
  unit: Unit;
}

/**
 * Заказ в объёме, нужном финансам.
 *
 * Отдельный минимум полей вместо полного `Order`: видно, какие данные
 * действительно влияют на расчёт, и модуль не зависит от схемы БД.
 */
export interface FinanceOrder {
  id: string;
  /** Клиент заказа; ключ топа клиентов. */
  clientId: string;
  /** Снимок имени клиента: подпись строки топа. */
  clientName: string;
  /** Копейки: снимок стоимости изделий без скидки и доставки. */
  itemsAmount: Kopecks;
  /** Копейки: скидка. */
  discount: Kopecks;
  /** Копейки: стоимость доставки. */
  deliveryCost: Kopecks;
  /** Срок выдачи, `YYYY-MM-DD`. */
  dueDate: DateOnly;
  /**
   * Календарная дата последней полученной оплаты; `null` — ещё не оплачен.
   * Нужна ряду выручки по базе `payment_date`.
   */
  paidOn: DateOnly | null;
  /** Снимок типа клиента: налог считается по состоянию на момент оформления. */
  customerType: TaxCustomerType;
  /** Статус заказа: отменённые исключаются из фактических финансов. */
  status: OrderStatus;
  /** Позиции заказа: нужны топам изделий. */
  items: readonly FinanceOrderItem[];
}

/** Платёж в объёме, нужном выручке и налогу. */
export interface RevenuePayment {
  /** Заказ, к которому относится платёж. */
  orderId: string;
  /** Копейки, положительное число. */
  amount: Kopecks;
  /** Календарная дата получения денег, `YYYY-MM-DD`. */
  paidAt: DateOnly;
}

/** Расход в объёме, нужном сводке. */
export interface ExpenseLike {
  category: ExpenseCategory;
  /** Копейки. */
  amount: Kopecks;
  /**
   * НОВОЕ (EDIT-13, аддитивно): заказ, на который списан расход.
   * Отсутствует/`null` (или пустая строка) — общий расход периода.
   *
   * Признак нужен, чтобы разложить расходы на «Затраты заказов» и «Общие
   * расходы», не создавая вторую сумму: разбиение идёт по ТОЙ ЖЕ коллекции,
   * что и [`totalExpenses`](finance.ts:410), поэтому `orderLinked + general`
   * совпадает с `expenses.total` по построению.
   */
  orderId?: string | null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Правило фактических финансов
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Участвует ли заказ в фактических финансовых расчётах.
 *
 * Отменённый заказ не приносит выручки, не несёт себестоимости и не образует
 * налоговой базы — он исключается из ВСЕХ фактических расчётов раздела
 * «Финансы». Условие строго `status !== 'cancelled'`, а НЕ
 * [`isActiveStatus()`](orderStatus.ts:138): последний исключил бы ещё и
 * `delivered`, а выданный заказ в фактических финансах участвует — полученные
 * деньги и понесённая себестоимость реальны.
 *
 * Предикат — единственная точка правила: его применяют и доменные функции,
 * и сервис ([`selectPeriodOrders()`](../features/finance/service.ts:129)),
 * поэтому «второй семантики» исключения не возникает.
 */
export function isFinanceCountedOrder(order: Pick<FinanceOrder, 'status'>): boolean {
  return order.status !== 'cancelled';
}

// ─────────────────────────────────────────────────────────────────────────────
// Выручка
// ─────────────────────────────────────────────────────────────────────────────

/** Итог расчёта выручки периода. Изделия и доставка разделены. */
export interface RevenueSummary {
  /** Выручка изделий: сумма `items_amount − discount` (не отрицательная). */
  itemsRevenue: Kopecks;
  /** Выручка доставки: сумма `delivery_cost`. */
  deliveryRevenue: Kopecks;
  /** Итог: `itemsRevenue + deliveryRevenue`. */
  total: Kopecks;
  /** Получено денег за период. */
  paid: Kopecks;
  /** Остаток к получению: `total − paid`, не отрицательный. */
  due: Kopecks;
  /** Число заказов периода. */
  ordersCount: number;
}

/**
 * Выручка изделий по заказу: `items_amount − discount`, не ниже нуля.
 * Скидка не может «съесть» больше стоимости изделий — отрицательная выручка
 * сломала бы средний чек и любые проверки `revenue > 0`.
 */
export function orderItemsRevenue(order: Pick<FinanceOrder, 'itemsAmount' | 'discount'>): Kopecks {
  const items = Math.max(0, Math.trunc(order.itemsAmount));
  const discount = Math.max(0, Math.trunc(order.discount));
  return Math.max(0, items - discount);
}

/** Полная выручка заказа: изделия минус скидка плюс доставка. */
export function orderRevenueKopecks(
  order: Pick<FinanceOrder, 'itemsAmount' | 'discount' | 'deliveryCost'>,
): Kopecks {
  const delivery = Math.max(0, Math.trunc(order.deliveryCost));
  return orderItemsRevenue(order) + delivery;
}

/**
 * Считает выручку периода по выбранной базе.
 *
 * База — существующая настройка `revenue_basis` (§6 [плана](plans/PLAN.md)):
 *
 * - `due_date` — заказы со сроком выдачи внутри периода; «получено» — платежи
 *   этих заказов (их деньги относятся к их сроку);
 * - `payment_date` — заказы, по которым были платежи в периоде; «получено» —
 *   платежи с датой в периоде.
 *
 * Изделия и доставка считаются РАЗДЕЛЬНЫМИ числами: маржинальность относится
 * только к изделиям. Пустой период даёт нули без деления на ноль.
 */
export function summarizeRevenue(
  orders: readonly FinanceOrder[],
  payments: readonly RevenuePayment[],
  period: FinancePeriod,
  basis: RevenueBasis,
): RevenueSummary {
  const cancelledOrderIds = new Set(
    orders.filter((order) => !isFinanceCountedOrder(order)).map((order) => order.id),
  );

  const periodOrders = orders.filter(
    (order) => isFinanceCountedOrder(order) && isOrderInPeriod(order, payments, period, basis),
  );
  const periodOrderIds = new Set(periodOrders.map((order) => order.id));

  const itemsRevenue = sumKopecks(periodOrders.map(orderItemsRevenue));
  const deliveryRevenue = sumKopecks(
    periodOrders.map((order) => Math.max(0, Math.trunc(order.deliveryCost))),
  );
  const total = itemsRevenue + deliveryRevenue;

  // Развилка B: платежи отменённых заказов вне «получено» при ОБЕИХ базах
  // выручки; строки платежей в базе при этом сохраняются.
  const paid =
    basis === 'payment_date'
      ? sumKopecks(
          payments
            .filter((payment) => !cancelledOrderIds.has(payment.orderId))
            .filter((payment) => isWithinPeriod(payment.paidAt, period))
            .map((p) => p.amount),
        )
      : sumKopecks(
          payments
            .filter(
              (payment) =>
                periodOrderIds.has(payment.orderId) && !cancelledOrderIds.has(payment.orderId),
            )
            .map((payment) => payment.amount),
        );

  return {
    itemsRevenue,
    deliveryRevenue,
    total,
    paid,
    due: Math.max(0, total - paid),
    ordersCount: periodOrders.length,
  };
}

/** Относится ли заказ к периоду по выбранной базе выручки. */
function isOrderInPeriod(
  order: FinanceOrder,
  payments: readonly RevenuePayment[],
  period: FinancePeriod,
  basis: RevenueBasis,
): boolean {
  if (basis === 'due_date') return isWithinPeriod(order.dueDate, period);

  return payments.some(
    (payment) => payment.orderId === order.id && isWithinPeriod(payment.paidAt, period),
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Средний чек и расходы
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Средний чек: `count > 0 ? round(total / count) : 0`.
 *
 * При нулевом числе заказов деления на ноль не происходит — возвращается ноль.
 * Округление выполняется один раз в конце расчёта.
 */
export function averageTicket(total: Kopecks, count: number): Kopecks {
  if (!Number.isFinite(count) || count <= 0) return 0;
  return roundKopecks(total / count);
}

/**
 * Суммы расходов по категориям.
 *
 * Возвращаются ВСЕ категории `EXPENSE_CATEGORIES`, пустые — нулями: сводке
 * нужна полная картина «где ноль», а не только ненулевые строки. Сумма
 * категорий точно равна сумме расходов — каждая сумма попадает ровно в одну
 * категорию.
 */
export function expensesByCategory(
  expenses: readonly ExpenseLike[],
): Record<ExpenseCategory, Kopecks> {
  const result = Object.fromEntries(EXPENSE_CATEGORIES.map((category) => [category, 0])) as Record<
    ExpenseCategory,
    Kopecks
  >;

  for (const expense of expenses) {
    const category = expense.category as ExpenseCategory;
    if (category in result && Number.isFinite(expense.amount)) {
      result[category] += Math.trunc(expense.amount);
    }
  }

  return result;
}

/** Итог расходов периода: общие и заказные одной суммой. */
export function totalExpenses(expenses: readonly ExpenseLike[]): Kopecks {
  return sumKopecks(expenses.map((expense) => expense.amount));
}

/**
 * Разделяет расходы на «затраты заказов» и «общие» — аддитивно к `total`.
 *
 * Правило классификации ровно одно: непустой `orderId` → затраты заказа,
 * пустой/`null`/отсутствующий → общий расход периода. Дополнительной
 * арифметики нет: суммы обеих групп считаются из ОДНОЙ коллекции тем же
 * [`sumKopecks`](money.ts:102), что и [`totalExpenses`](finance.ts:410),
 * поэтому `orderLinked + general === total` держится по построению.
 */
export function splitExpensesByOrder(expenses: readonly ExpenseLike[]): {
  orderLinked: Kopecks;
  general: Kopecks;
} {
  const orderLinked: Kopecks[] = [];
  const general: Kopecks[] = [];

  for (const expense of expenses) {
    if (typeof expense.orderId === 'string' && expense.orderId !== '') {
      orderLinked.push(expense.amount);
    } else {
      general.push(expense.amount);
    }
  }

  return { orderLinked: sumKopecks(orderLinked), general: sumKopecks(general) };
}

// ─────────────────────────────────────────────────────────────────────────────
// Топы
// ─────────────────────────────────────────────────────────────────────────────

/** Одна единица продажи изделия: нормализованная единица и её количество. */
export interface TopProductQuantity {
  /** Единица отображения: `kg` (масса), `l` (объём) или `pcs` (штуки). */
  unit: Unit;
  /** Продано в этой единице за период (дробное для веса/объёма). */
  quantity: number;
}

/**
 * Порядок единиц отображения в строке топа: масса → объём → штуки.
 * Фиксирован, чтобы подписи «Продано» шли предсказуемо (§2, п. 4).
 */
export const TOP_QUANTITY_UNIT_ORDER: readonly Unit[] = ['kg', 'l', 'pcs'];

/** Строка топа изделий. */
export interface TopProduct {
  /** Изделие каталога; `null`, если изделие удалено. */
  productId: string | null;
  name: string;
  /** Выручка изделия за период, копейки — ОДНА на изделие, по всем единицам. */
  revenue: Kopecks;
  /**
   * Продано по единицам: до трёх записей в порядке `kg`, `l`, `pcs`
   * ([`TOP_QUANTITY_UNIT_ORDER`](finance.ts:1)); пустые (нулевые) опущены.
   * Нормализация `g → kg`, `ml → l` — через [`displayUnit()`](units.ts:1).
   */
  quantities: readonly TopProductQuantity[];
}

/** Строка топа клиентов. */
export interface TopClient {
  clientId: string;
  name: string;
  /** Выручка клиента за период, копейки. */
  revenue: Kopecks;
  /** Число заказов клиента за период. */
  ordersCount: number;
}

/**
 * Топ изделий по выручке.
 *
 * Ожидает уже отобранные заказы периода: фильтрация — ответственность
 * вызывающего кода, чтобы домен не тянул период в топы. Ключ группировки —
 * `productId`, а для удалённых изделий — имя. При равных суммах порядок
 * стабилен (по ключу), поэтому результат детерминирован.
 */
export function topProducts(
  orders: readonly FinanceOrder[],
  limit: number = DEFAULT_TOP_LIMIT,
): TopProduct[] {
  // Аккумулятор: ключ изделия → выручка (одна на изделие) и количества по
  // единицам отображения. Второй формулы денег нет — только `lineTotalKopecks`.
  const buckets = new Map<
    string,
    { productId: string | null; name: string; revenue: Kopecks; quantities: Map<Unit, number> }
  >();

  for (const order of orders) {
    if (!isFinanceCountedOrder(order)) continue;

    for (const item of order.items) {
      const key = item.productId ?? `name:${item.name}`;
      const revenue = lineTotalKopecks(item.qty, item.unitPrice);

      let bucket = buckets.get(key);
      if (bucket === undefined) {
        bucket = { productId: item.productId, name: item.name, revenue: 0, quantities: new Map() };
        buckets.set(key, bucket);
      }

      // Выручка — ОДНА на изделие по всем единицам (§2, п. 3).
      bucket.revenue += revenue;

      // Единица отображения и количество в ней: `g → kg`, `ml → l`, `pcs → pcs`.
      // Единственная точка нормализации — `displayUnit` + существующий
      // `convertQuantity` (второй таблицы коэффициентов нет, §2, п. 2).
      const unit = displayUnit(item.unit);
      const quantity = convertQuantity(item.qty, item.unit, unit) ?? 0;
      if (quantity !== 0) {
        bucket.quantities.set(unit, (bucket.quantities.get(unit) ?? 0) + quantity);
      }
    }
  }

  return [...buckets.values()]
    .sort((left, right) => {
      if (right.revenue !== left.revenue) return right.revenue - left.revenue;
      // Стабильный порядок при равных суммах: по ключу изделия.
      const leftKey = left.productId ?? left.name;
      const rightKey = right.productId ?? right.name;
      return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0;
    })
    .slice(0, normalizeLimit(limit))
    .map((bucket) => ({
      productId: bucket.productId,
      name: bucket.name,
      revenue: bucket.revenue,
      // Порядок фиксирован: `kg → l → pcs`; пустые (нулевые) записи опущены.
      quantities: TOP_QUANTITY_UNIT_ORDER.flatMap<TopProductQuantity>((unit) => {
        const quantity = bucket.quantities.get(unit);
        return quantity === undefined || quantity === 0 ? [] : [{ unit, quantity }];
      }),
    }));
}

/**
 * Топ клиентов по выручке.
 *
 * Ожидает уже отобранные заказы периода. Выручка клиента — полная выручка
 * его заказов (изделия минус скидка плюс доставка). При равных суммах порядок
 * стабилен по имени, затем по ID.
 */
export function topClients(
  orders: readonly FinanceOrder[],
  limit: number = DEFAULT_TOP_LIMIT,
): TopClient[] {
  const buckets = new Map<string, TopClient>();

  for (const order of orders) {
    if (!isFinanceCountedOrder(order)) continue;

    const revenue = orderRevenueKopecks(order);
    const existing = buckets.get(order.clientId);

    if (existing === undefined) {
      buckets.set(order.clientId, {
        clientId: order.clientId,
        name: order.clientName,
        revenue,
        ordersCount: 1,
      });
      continue;
    }

    existing.revenue += revenue;
    existing.ordersCount += 1;
  }

  return [...buckets.values()]
    .sort((left, right) => {
      if (right.revenue !== left.revenue) return right.revenue - left.revenue;
      if (left.name !== right.name) return left.name < right.name ? -1 : 1;
      return left.clientId < right.clientId ? -1 : left.clientId > right.clientId ? 1 : 0;
    })
    .slice(0, normalizeLimit(limit));
}

/** Приводит лимит к неотрицательному целому; мусорный лимит — значение по умолчанию. */
function normalizeLimit(limit: number): number {
  if (!Number.isFinite(limit)) return DEFAULT_TOP_LIMIT;
  return Math.max(0, Math.trunc(limit));
}

// ─────────────────────────────────────────────────────────────────────────────
// Ряд выручки по месяцам
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Дата привязки заказа к месяцу по базе выручки — ЕДИНСТВЕННОЕ выражение правила
 * (§5, вариант 1): `payment_date` → последняя оплата `paidOn`, `due_date` → срок
 * выдачи `dueDate`. Его переиспользуют ряд выручки, разбиение по месяцам и
 * границы листания [`salesMonthBounds`](finance.ts:1); второй «копии» логики нет.
 */
export function orderBasisDate(order: FinanceOrder, basis: RevenueBasis): DateOnly | null {
  return basis === 'payment_date' ? order.paidOn : order.dueDate;
}

/** Точка ряда выручки: месяц и его выручка. */
export interface MonthlyRevenuePoint {
  /** Первое число месяца, `YYYY-MM-01`. */
  month: DateOnly;
  /** Выручка месяца, копейки. */
  revenue: Kopecks;
}

/**
 * Ряд выручки по месяцам для графика.
 *
 * Месяцы без заказов дают точку с нулём, а не пропуск: разрыв в графике
 * читается как «данных нет», хотя на самом деле в этот месяц просто не было
 * выручки. База определяет, по какой дате заказ попадает в месяц: `due_date` —
 * по сроку выдачи, `payment_date` — по дате оплаты.
 */
export function monthlyRevenueSeries(
  orders: readonly FinanceOrder[],
  period: FinancePeriod,
  basis: RevenueBasis,
): MonthlyRevenuePoint[] {
  const firstMonth = startOfMonthDateOnly(period.from);
  const lastMonth = startOfMonthDateOnly(period.to);

  const buckets = new Map<DateOnly, Kopecks>();
  for (let month = firstMonth; month <= lastMonth; month = addMonthsToDateOnly(month, 1)) {
    buckets.set(month, 0);
  }

  for (const order of orders) {
    if (!isFinanceCountedOrder(order)) continue;

    const sourceDate = orderBasisDate(order, basis);
    if (sourceDate === null || !isWithinPeriod(sourceDate, period)) continue;

    const month = startOfMonthDateOnly(sourceDate);
    if (!buckets.has(month)) continue;
    buckets.set(month, (buckets.get(month) ?? 0) + orderRevenueKopecks(order));
  }

  return [...buckets.entries()].map(([month, revenue]) => ({ month, revenue }));
}

// ─────────────────────────────────────────────────────────────────────────────
// Ряд чистой прибыли по месяцам
//
// Правило модуля «нет второй формулы» (см. заголовок) распространяется и на
// месячный ряд прибыли: он НЕ считает прибыль сам. Вход домена разрезается по
// месяцам (`splitInputsByMonth`), и для каждого месяца вызывается существующий
// `financeSummary()` — единственная точка, где живёт `calculateNetProfit()`.
// Месяцы отличаются только подмножеством входа (заказы, себестоимость их
// снимков, расходы по дате); «получено», налог и прибыль считаются теми же
// правилами, что и для любого периода.
//
// Развилка правки №7 (EDIT-12), выбран ВАРИАНТ 1: себестоимость заказа
// относится к тому же месяцу, по которому заказ попал в ряд выручки (при базе
// `payment_date` — месяц `paidOn`, при `due_date` — месяц `dueDate`). Так
// выручка и себестоимость заказа остаются в одном месяце, и график прибыли
// согласован с графиком выручки по одной и той же `revenue_basis`.
// ─────────────────────────────────────────────────────────────────────────────

/** Точка ряда чистой прибыли: месяц и его разложение. */
export interface MonthlyProfitPoint {
  /** Первое число месяца, `YYYY-MM-01`. */
  month: DateOnly;
  /**
   * Чистая прибыль месяца, копейки. Может быть отрицательной: месяц-убыток
   * показывается, а не приводится к нулю (см. `calculateNetProfit()` §3.4).
   */
  profit: Kopecks;
  /**
   * Полное разложение месяца (`paid`, `cost`, `expenses`, `tax`, `netProfit`,
   * `marginPercent`). Задел для EDIT-13: пирог разложения берёт те же
   * составляющие, а не считает финансы заново.
   */
  breakdown: ProfitBreakdown;
}

/**
 * Расход с календарной датой — «источник месяца» для разложения.
 *
 * Доменный минимум: [`ExpenseLike`](finance.ts:224) содержит только категорию
 * и сумму, а для разложения по месяцам нужен месяц расхода. Полная модель
 * чтения [`ExpenseView`](../data/repositories/expenses.ts:41) структурно
 * совместима с этим типом, поэтому сервис передаёт строки без преобразования.
 */
export interface ExpenseWithDate extends ExpenseLike {
  /** Дата расхода, `YYYY-MM-DD`: по ней расход попадает в месяц. */
  date: DateOnly;
}

/**
 * Вход домена с «источниками месяцев»: расширение [`FinanceSummaryInput`](finance.ts:595)
 * ровно двумя полями, которых нет в сводке.
 *
 * - `costByOrder` — себестоимость каждого заказа (снимок `cost_snapshot`): в
 *   сводке `cost` приходит одной суммой, а разложению нужен вклад каждого заказа;
 * - `expenseRows` — расходы с датой: `ExpenseLike` не содержит даты, а месяц
 *   расхода для разложения обязателен.
 *
 * Оба поля аддитивны: существующие потребители `FinanceSummaryInput` их не
 * видят (расширяющий тип), а `financeSummary()` их просто игнорирует.
 */
export interface FinanceSummaryInputWithMonthSource extends FinanceSummaryInput {
  /** Себестоимость каждого заказа по `id` (снимок), копейки. */
  costByOrder: Readonly<Record<string, Kopecks>>;
  /** Расходы с датой — источник месяца расхода для разложения. */
  expenseRows: readonly ExpenseWithDate[];
}

/**
 * Вход домена, разрезанный по месяцам: для каждого месяца — свой
 * [`FinanceSummaryInput`](finance.ts:595).
 *
 * Единый источник финансовых данных — общий и для ряда прибыли, и (задел) для
 * разложения пирога EDIT-13. Разбиение — чистая функция: никакой арифметики
 * прибыли, только отбор подмножества уже готового входа.
 *
 * Правила отбора (развилка №7, вариант 1):
 *
 * - первый/последний месяц — как в [`monthlyRevenueSeries`](finance.ts:555);
 *   месяцы без данных дают полный вход с нулями, а не пропуск;
 * - `orders` месяца — заказы, чей месяц привязки по базе равен месяцу (`due_date`
 *   — месяц `dueDate`; `payment_date` — месяц `paidOn`), отменённые исключены
 *   доменным [`isFinanceCountedOrder`](finance.ts:248);
 * - `cost` — сумма снимков себестоимости именно этих заказов (вариант 1:
 *   себестоимость в месяце привязки заказа, как у выручки);
 * - `expenses` — расходы, чья `date` попадает в границы месяца;
 * - `payments` — передаются ЦЕЛИКОМ: [`summarizeRevenue`](finance.ts:304) и
 *   `taxableIncomeFor()` внутри `financeSummary()` сами отбирают выплаты по
 *   базе и границам месяца — «получено» и налог считаются теми же правилами;
 * - `taxSettings` / `taxInNetProfit` — без изменений.
 */
export function splitInputsByMonth(
  input: FinanceSummaryInputWithMonthSource,
  period: FinancePeriod,
  basis: RevenueBasis,
): { month: DateOnly; input: FinanceSummaryInput }[] {
  const firstMonth = startOfMonthDateOnly(period.from);
  const lastMonth = startOfMonthDateOnly(period.to);

  const countedOrders = input.orders.filter((order) => isFinanceCountedOrder(order));

  // Месяц привязки каждого заказа по базе выручки — ЕДИНСТВЕННОЕ правило,
  // тем же выражением, что и в `monthlyRevenueSeries` (§5, вариант 1).
  const orderMonth = new Map<string, DateOnly>();
  for (const order of countedOrders) {
    const sourceDate = orderBasisDate(order, basis);
    if (sourceDate === null || !isWithinPeriod(sourceDate, period)) continue;
    orderMonth.set(order.id, startOfMonthDateOnly(sourceDate));
  }

  const result: { month: DateOnly; input: FinanceSummaryInput }[] = [];

  for (let month = firstMonth; month <= lastMonth; month = addMonthsToDateOnly(month, 1)) {
    const monthPeriod: FinancePeriod = { from: month, to: endOfMonthDateOnly(month) };

    const monthOrders = countedOrders.filter((order) => orderMonth.get(order.id) === month);

    // Себестоимость месяца — сумма снимков ровно этих заказов (вариант 1).
    const cost = sumKopecks(monthOrders.map((order) => input.costByOrder[order.id] ?? 0));

    // Расходы месяца — по дате расхода, границы включительны.
    const monthExpenses = input.expenseRows.filter((row) => isWithinPeriod(row.date, monthPeriod));

    result.push({
      month,
      input: {
        orders: monthOrders,
        // Платежи целиком: домен сам отбирает их по базе и границам месяца.
        payments: input.payments,
        expenses: monthExpenses.map((row) => ({ category: row.category, amount: row.amount })),
        period: monthPeriod,
        basis,
        cost,
        taxSettings: input.taxSettings,
        taxInNetProfit: input.taxInNetProfit,
      },
    });
  }

  return result;
}

/**
 * Ряд чистой прибыли по месяцам.
 *
 * Реализован ЧЕРЕЗ [`splitInputsByMonth`](finance.ts:1): собственной
 * группировки нет, и для каждого месяца вызывается существующий
 * [`financeSummary()`](finance.ts:639), из результата берётся `profit`. Вторая
 * формула прибыли не создаётся — `netProfit` считает `calculateNetProfit()`
 * внутри сводки (инвариант заголовка модуля).
 */
export function monthlyProfitSeries(
  input: FinanceSummaryInputWithMonthSource,
  period: FinancePeriod,
  basis: RevenueBasis,
): MonthlyProfitPoint[] {
  return splitInputsByMonth(input, period, basis).map(({ month, input: monthInput }) => {
    const summary = financeSummary(monthInput);
    return { month, profit: summary.profit.netProfit, breakdown: summary.profit };
  });
}

/**
 * Выручка и чистая прибыль произвольного календарного периода как ОДНА сводка.
 *
 * Период подаётся целиком (`financeSummary` отбирает заказы и платежи сама),
 * поэтому результат тождествен блоку «Сводка»/«Разложение выручки» для того же
 * периода. Себестоимость — сумма снимков заказов, отобранных ТЕМ ЖЕ правилом,
 * что и в сводке ([`isOrderInPeriod`](finance.ts:365)); расходы — по дате.
 * Ни одна формула не переписывается — арифметика целиком в
 * [`financeSummary`](finance.ts:987).
 */
function incomeTotalsForPeriod(
  input: FinanceSummaryInputWithMonthSource,
  period: FinancePeriod,
  basis: RevenueBasis,
): { revenue: Kopecks; profit: Kopecks } {
  const periodOrders = input.orders.filter(
    (order) => isFinanceCountedOrder(order) && isOrderInPeriod(order, input.payments, period, basis),
  );
  const cost = sumKopecks(periodOrders.map((order) => input.costByOrder[order.id] ?? 0));
  const expenses = input.expenseRows
    .filter((row) => isWithinPeriod(row.date, period))
    .map((row) => ({ category: row.category, amount: row.amount }));

  const summary = financeSummary({
    orders: input.orders,
    payments: input.payments,
    expenses,
    period,
    basis,
    cost,
    taxSettings: input.taxSettings,
    taxInNetProfit: input.taxInNetProfit,
  });

  return { revenue: summary.revenue.total, profit: summary.profit.netProfit };
}

/**
 * Ряд «доход» по месяцам: выручка и прибыль ОДНОГО месяца вместе (EDIT-30).
 *
 * ПЕРЕСМОТР (визуальный гейт EDIT-30). Каждый месяц — отдельная
 * [`financeSummary`](finance.ts:987) на ПОЛНЫХ границах месяца (`01…последнее
 * число`), поэтому значения совпадают с блоком «Разложение выручки»/«Сводка»
 * за тот же месяц при обеих базах. Раньше ряд обрезался НАЧАЛОМ последнего
 * месяца (`span.to = bounds.last`) и заказы последнего месяца выпадали —
 * выручка последнего месяца была нулевой; плюс выручку и прибыль считали два
 * разных ряда с разными правилами месяца по `payment_date`.
 */
export function monthlyIncomeSeries(
  input: FinanceSummaryInputWithMonthSource,
  period: FinancePeriod,
  basis: RevenueBasis,
): IncomeMonthPoint[] {
  const firstMonth = startOfMonthDateOnly(period.from);
  const lastMonth = startOfMonthDateOnly(period.to);
  const result: IncomeMonthPoint[] = [];

  for (let month = firstMonth; month <= lastMonth; month = addMonthsToDateOnly(month, 1)) {
    const monthPeriod: FinancePeriod = { from: month, to: endOfMonthDateOnly(month) };
    const totals = incomeTotalsForPeriod(input, monthPeriod, basis);
    result.push({ month, revenue: totals.revenue, profit: totals.profit });
  }

  return result;
}

/**
 * Ряд «доход» по годам: выручка и прибыль ОДНОГО года вместе (EDIT-30).
 *
 * ПЕРЕСМОТР (визуальный гейт EDIT-30). Год считается ОДНОЙ сводкой на полных
 * границах года (`01-01…12-31`), как «Разложение выручки» за период «Год», а
 * НЕ суммой месячных сводок: при базе `payment_date` заказ с платежами в
 * нескольких месяцах попал бы в каждый такой месяц, и сумма месяцев была бы
 * больше годовой выручки. Так год согласован с годовой сводкой при обеих базах.
 */
export function yearlyIncomeSeries(
  input: FinanceSummaryInputWithMonthSource,
  period: FinancePeriod,
  basis: RevenueBasis,
): IncomeYearPoint[] {
  const firstYear = Number(period.from.slice(0, 4));
  const lastYear = Number(period.to.slice(0, 4));
  const result: IncomeYearPoint[] = [];

  for (let year = firstYear; year <= lastYear; year += 1) {
    const yearPeriod: FinancePeriod = { from: `${year}-01-01`, to: `${year}-12-31` };
    const totals = incomeTotalsForPeriod(input, yearPeriod, basis);
    result.push({ year: String(year), revenue: totals.revenue, profit: totals.profit });
  }

  return result;
}

// ─────────────────────────────────────────────────────────────────────────────
// Ряд «доход» (выручка + прибыль вместе) — диаграмма «Мои доходы» (EDIT-30)
//
// Периодо-независимое представление: границы шкалы берутся из фактических
// продаж ([`salesMonthBounds`](finance.ts:1)), а значения — из уже посчитанных
// `monthlyRevenueSeries`/`monthlyProfitSeries`. Второй формулы здесь нет:
// сервис лишь сшивает две существующие точки по одному и тому же месяцу.
// ─────────────────────────────────────────────────────────────────────────────

/** Границы месяцев с фактическими продажами (для листания диаграммы). */
export interface SalesMonthBounds {
  /** Первый месяц с продажами, `YYYY-MM-01`; `null` — продаж нет. */
  first: DateOnly | null;
  /** Последний месяц с продажами, `YYYY-MM-01`; `null` — продаж нет. */
  last: DateOnly | null;
}

/**
 * Первый и последний месяцы, в которые попадает хотя бы один заказ по базе.
 *
 * Правило привязки месяца — то же, что у ряда выручки: дату заказа даёт
 * [`orderBasisDate`](finance.ts:1), отменённые исключает
 * [`isFinanceCountedOrder`](finance.ts:1). Диапазон всегда `first ≤ last`
 * (первое число месяца); нет считаемых заказов → `{ first: null, last: null }`.
 *
 * ПЕРЕСМОТР (визуальный гейт EDIT-30). Для базы `payment_date` переданные
 * `payments` расширяют границы до месяцев ЛЮБОГО платежа заказа, а не только
 * месяца последней оплаты: иначе месяц с одной лишь промежуточной оплатой не
 * попал бы в диапазон, и ряд «доход» разошёлся бы со сводкой того же месяца.
 * Без `payments` поведение прежнее — месяц [`orderBasisDate`](finance.ts:1)
 * (месяц последней оплаты); существующие вызовы и тесты не меняются.
 */
export function salesMonthBounds(
  orders: readonly FinanceOrder[],
  basis: RevenueBasis,
  payments: readonly RevenuePayment[] = [],
): SalesMonthBounds {
  let first: DateOnly | null = null;
  let last: DateOnly | null = null;

  const include = (date: DateOnly | null): void => {
    if (date === null || !isDateOnly(date)) return;
    const month = startOfMonthDateOnly(date);
    if (first === null || month < first) first = month;
    if (last === null || month > last) last = month;
  };

  for (const order of orders) {
    if (!isFinanceCountedOrder(order)) continue;

    if (basis === 'payment_date') {
      const own = payments.filter((payment) => payment.orderId === order.id);
      if (own.length > 0) {
        for (const payment of own) include(payment.paidAt);
      } else {
        // Заказ без платёжных записей: дату даёт прежнее правило.
        include(orderBasisDate(order, basis));
      }
      continue;
    }

    include(orderBasisDate(order, basis));
  }

  return { first, last };
}

/** Месяц диаграммы «Мои доходы»: выручка и чистая прибыль вместе. */
export interface IncomeMonthPoint {
  /** Первое число месяца, `YYYY-MM-01`. */
  month: DateOnly;
  /** Выручка месяца, копейки (из `monthlyRevenueSeries`). */
  revenue: Kopecks;
  /** Чистая прибыль месяца, копейки (из `monthlyProfitSeries`; может быть < 0). */
  profit: Kopecks;
}

/** Ряд «доход»: месячные точки, годовые точки и фактический диапазон шкалы. */
export interface IncomeSeries {
  months: IncomeMonthPoint[];
  /**
   * Годовые точки — ОТДЕЛЬНЫЕ сводки по годам (не сумма месяцев), чтобы при базе
   * `payment_date` год совпадал с «Разложением выручки» за период «Год».
   */
  years: IncomeYearPoint[];
  /** Первый месяц показанной шкалы (граница или текущий месяц, если данных нет). */
  firstMonth: DateOnly;
  /** Последний месяц показанной шкалы. */
  lastMonth: DateOnly;
}

/** Год диаграммы «Мои доходы»: сумма года по месяцам. */
export interface IncomeYearPoint {
  /** Календарный год, `YYYY`. */
  year: string;
  /** Выручка года, копейки. */
  revenue: Kopecks;
  /** Чистая прибыль года, копейки (может быть < 0). */
  profit: Kopecks;
}

/**
 * Сворачивает месячные точки в годы.
 *
 * Ни одна формула не пересчитывается: складываются УЖЕ посчитанные месячные
 * значения тем же [`sumKopecks`](money.ts:102), что и везде. Годы идут по
 * возрастанию, месяцы без данных (нули) на результат не влияют, а сумма
 * годовых значений по построению равна сумме месячных.
 */
export function yearlyIncomeFromMonthly(
  months: readonly IncomeMonthPoint[],
): IncomeYearPoint[] {
  const buckets = new Map<string, { revenue: Kopecks[]; profit: Kopecks[] }>();

  for (const point of months) {
    const year = point.month.slice(0, 4);
    const bucket = buckets.get(year);
    if (bucket === undefined) {
      buckets.set(year, { revenue: [point.revenue], profit: [point.profit] });
      continue;
    }
    bucket.revenue.push(point.revenue);
    bucket.profit.push(point.profit);
  }

  return [...buckets.entries()]
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([year, bucket]) => ({
      year,
      revenue: sumKopecks(bucket.revenue),
      profit: sumKopecks(bucket.profit),
    }));
}

// ─────────────────────────────────────────────────────────────────────────────
// Итоговая сводка
// ─────────────────────────────────────────────────────────────────────────────

/** Расходы периода в сводке. */
export interface ExpenseSummary {
  /** Итог расходов: общие и заказные одной суммой. */
  total: Kopecks;
  /** Разбивка по категориям; пустые — нулями. */
  byCategory: Record<ExpenseCategory, Kopecks>;
  /**
   * НОВОЕ (EDIT-13, аддитивно): затраты заказов — расходы со ссылкой на заказ.
   * Вместе с [`general`](finance.ts:1) точно даёт `total` (см. `financeSummary`).
   */
  orderLinked: Kopecks;
  /**
   * НОВОЕ (EDIT-13, аддитивно): общие расходы периода — расходы без ссылки
   * на заказ. `orderLinked + general === total` гарантируется конструкцией.
   */
  general: Kopecks;
}

/** Вход итоговой сводки финансов. */
export interface FinanceSummaryInput {
  /** Заказы (домен сам отбирает период по базе выручки). */
  orders: readonly FinanceOrder[];
  payments: readonly RevenuePayment[];
  expenses: readonly ExpenseLike[];
  period: FinancePeriod;
  basis: RevenueBasis;
  /** Себестоимость изделий выполненных заказов периода, копейки. */
  cost: Kopecks;
  /** Настройки налога (`tax_mode`, ставки). */
  taxSettings: TaxSettings;
  /** Настройка `tax_in_net_profit`: вычитать ли налог в чистой прибыли. */
  taxInNetProfit: boolean;
}

/** Итоговая сводка периода. */
export interface FinanceSummary {
  period: FinancePeriod;
  basis: RevenueBasis;
  /** Выручка: изделия, доставка, итог, получено, остаток, число заказов. */
  revenue: RevenueSummary;
  /** Средний чек периода. */
  averageTicket: Kopecks;
  /** Расходы периода: итог и по категориям. */
  expenses: ExpenseSummary;
  /** Налог НПД: база, суммы по ставкам, оговорка. */
  tax: TaxBreakdown;
  /** Чистая прибыль: получено минус себестоимость, расходы и налог. */
  profit: ProfitBreakdown;
}

/**
 * Считает итоговую сводку периода.
 *
 * Чистая прибыль считается ТОЛЬКО через существующий
 * [`calculateNetProfit()`](tax.ts:238) — вторая формула не создаётся (§3.4).
 * `ProfitInput.expenses` — сумма расходов периода (общие + заказные) одной
 * суммой: категории не меняют формулу прибыли.
 *
 * При `tax_in_net_profit = false` налог передаётся в прибыль нулём, но база
 * налога и `tax` возвращаются заполненными справочно (по образцу `mode = 'none'`
 * в [`calculateTax()`](tax.ts:155)): пользователь видит порядок цифр, даже
 * когда не хочет вычитать налог из прибыли.
 */
export function financeSummary(input: FinanceSummaryInput): FinanceSummary {
  const revenue = summarizeRevenue(input.orders, input.payments, input.period, input.basis);

  const byCategory = expensesByCategory(input.expenses);
  const expensesTotal = totalExpenses(input.expenses);
  // EDIT-13: то же разбиение расходов по признаку `orderId` из ТОЙ ЖЕ
  // коллекции, что и `expensesTotal`, — поэтому `orderLinked + general`
  // равно `expensesTotal` по построению (вход пирога разложения).
  const { orderLinked, general } = splitExpensesByOrder(input.expenses);

  const tax = calculateTax(taxableIncomeFor(input), input.taxSettings);

  const profit = calculateNetProfit({
    paid: revenue.paid,
    cost: input.cost,
    // Общие и заказные расходы — одной суммой; упаковка вычитается здесь
    // ровно один раз (см. инвариант в заголовке модуля).
    expenses: expensesTotal,
    tax: input.taxInNetProfit ? tax.tax : 0,
  });

  return {
    period: input.period,
    basis: input.basis,
    revenue,
    averageTicket: averageTicket(revenue.total, revenue.ordersCount),
    expenses: { total: expensesTotal, byCategory, orderLinked, general },
    tax,
    profit,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Разложение выручки на секторы (правка №8, EDIT-13)
//
// Пирог — производное ИТОГОВОЙ сводки: `revenueBreakdown()` НЕ считает ни одной
// финансовой цифры. Все значения берутся из готового `FinanceSummary`, поэтому
// вторая формула прибыли/налога/выручки не создаётся (инвариант заголовка
// модуля). Сумма знаковых значений секторов равна `revenue.total` по построению
// (доказательство в `plans/EDIT-13-PIE-CHART.md` §3.3): «не оплачено» —
// балансирующий остаток `total − paid`, а `netProfit` = `paid − cost − expenses
// − tax`. Сходимость держится и при отрицательных `netProfit` (убыток) и `due`
// (переплата).
// ─────────────────────────────────────────────────────────────────────────────

/** Сектор разложения выручки. Порядок секторов — детерминированный. */
export type RevenueSectorKind =
  | 'cost' // Себестоимость изделий
  | 'orderExpenses' // Затраты заказов
  | 'generalExpenses' // Общие расходы
  | 'tax' // Налог (тот, что вычтен из прибыли)
  | 'netProfit' // Чистая прибыль (может быть < 0)
  | 'due'; // Не оплачено (может быть < 0 — переплата)

/** Сектор разложения: знаковое значение и площадная величина. */
export interface RevenueSector {
  kind: RevenueSectorKind;
  label: string;
  /** Копейки со знаком; сумма по всем секторам равна `total` (инвариант §3.3). */
  value: Kopecks;
  /** Модуль значения — площадь сектора на круге (диаграмма не знает про минус). */
  magnitude: Kopecks;
  /** Признак отрицательного сектора (убыток или переплата) — для тона и подписи. */
  isNegative: boolean;
}

/** Разложение выручки периода на секторы. */
export interface RevenueBreakdown {
  /** База пирога — выручка периода `revenue.total`. */
  total: Kopecks;
  /** Секторы в детерминированном порядке: cost, orderExpenses, generalExpenses, tax, netProfit, due. */
  sectors: RevenueSector[];
  /** Сходимость: сумма знаковых значений секторов равна `total`. */
  isBalanced: boolean;
  /** Период закрыт в убыток: `netProfit < 0`. */
  hasLoss: boolean;
  /** Переплата: `total − paid < 0` (аванс больше выручки периода). */
  isOverpaid: boolean;
}

/**
 * Разложение выручки периода на секторы из готовой сводки.
 *
 * Ни одна финансовая формула не повторяется: значения берутся из
 * [`financeSummary()`](finance.ts:846). Сектор «Не оплачено» — балансирующий
 * остаток `revenue.total − revenue.paid` (знаковый): при переплате он
 * отрицателен, и сходимость сохраняется. Убыток (`netProfit < 0`) не
 * исключается и не приводится к нулю — площадь берётся по модулю.
 */
export function revenueBreakdown(summary: FinanceSummary): RevenueBreakdown {
  const total = summary.revenue.total;
  // Балансирующий остаток со знаком: при переплате становится отрицательным.
  const due = total - summary.revenue.paid;

  const sectors: RevenueSector[] = [
    makeSector('cost', 'Себестоимость изделий', summary.profit.cost),
    makeSector('orderExpenses', 'Затраты заказов', summary.expenses.orderLinked),
    makeSector('generalExpenses', 'Общие расходы', summary.expenses.general),
    makeSector('tax', 'Налог', summary.profit.tax),
    makeSector('netProfit', 'Чистая прибыль', summary.profit.netProfit),
    makeSector('due', 'Не оплачено', due),
  ];

  const sum = sumKopecks(sectors.map((sector) => sector.value));

  return {
    total,
    sectors,
    isBalanced: sum === total,
    hasLoss: summary.profit.netProfit < 0,
    isOverpaid: due < 0,
  };
}

/** Сектор разложения: знаковое значение и его модуль-площадь. */
function makeSector(kind: RevenueSectorKind, label: string, value: Kopecks): RevenueSector {
  const safe = isValidKopecks(value) ? value : 0;
  return { kind, label, value: safe, magnitude: Math.abs(safe), isNegative: safe < 0 };
}

/**
 * Налоговая база периода: полученные деньги с типом клиента из снимка заказа.
 *
 * Налогом облагается **факт получения денег**, поэтому база строится по
 * платежам периода (независимо от базы выручки — налог всегда кассовый).
 * Тип клиента берётся из заказа-владельца платежа: смена признака клиента
 * задним числом не должна искажать налог. Платёж без найденного заказа
 * считается доходом от физлица — безопасное значение по умолчанию.
 */
function taxableIncomeFor(input: FinanceSummaryInput): TaxableIncome[] {
  const customerTypeByOrder = new Map<string, TaxCustomerType>();
  const cancelledOrderIds = new Set<string>();
  for (const order of input.orders) {
    if (isFinanceCountedOrder(order)) {
      customerTypeByOrder.set(order.id, order.customerType);
    } else {
      // Отменённые заказы не образуют налоговой базы (развилка B).
      cancelledOrderIds.add(order.id);
    }
  }

  return input.payments
    .filter((payment) => !cancelledOrderIds.has(payment.orderId))
    .filter((payment) => isWithinPeriod(payment.paidAt, input.period))
    .map((payment) => ({
      amount: payment.amount,
      customerType: customerTypeByOrder.get(payment.orderId) ?? 'individual',
    }));
}
