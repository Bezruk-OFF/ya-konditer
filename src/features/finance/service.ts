/**
 * Точка композиции финансов (этап 5, §7 `plans/STAGE-5-FINANCE.md`).
 *
 * Репозитории расходов, заказов и настроек уже собираются общим сервисом
 * заказов: расходы обслуживают и сводку периода, и блок «Затраты заказа»,
 * заказы нужны выручке и топам, настройки — ставкам налога и базе выручки.
 * Здесь они не пересобираются, а берутся из того же сервиса — так `deps`
 * остаются управляемыми, а на смену базы слой получает новый набор
 * репозиториев вместе с заказами (второй доступ к БД не создаётся).
 *
 * Модуль готовит **вход домена** ([`FinanceSummaryInput`](../../domain/finance.ts:550)):
 * отбирает заказы и платежи периода, читает расходы и настройки. Ни один
 * финансовый **расчёт** здесь не выполняется — суммы, налог и прибыль считает
 * домен [`finance.ts`](../../domain/finance.ts:1); вторая формула не создаётся.
 */

import type {
  ExpenseLike,
  ExpenseWithDate,
  FinanceOrder,
  FinancePeriod,
  FinanceSummaryInputWithMonthSource,
  IncomeSeries,
  MonthlyProfitPoint,
  RevenueBasis,
  RevenuePayment,
} from '@/domain/finance';
import {
  isFinanceCountedOrder,
  isWithinPeriod,
  monthlyIncomeSeries,
  monthlyProfitSeries,
  salesMonthBounds,
  yearlyIncomeSeries,
} from '@/domain/finance';
import type { Kopecks } from '@/domain/money';
import { sumKopecks } from '@/domain/money';
import type { TaxSettings } from '@/domain/tax';
import type { DateOnly, IsoDateTime } from '@/lib/dates';
import { startOfMonthDateOnly, toDateOnly } from '@/lib/dates';

import type { ExpenseView, ExpensesRepository } from '@/data/repositories/expenses';
import type { OrdersRepository } from '@/data/repositories/orders';
import type { OrderDetail } from '@/data/repositories/shared';
import type { SettingsRepository } from '@/data/settings';

import type { OrdersService } from '@/features/orders/service';

/** Репозитории, которыми пользуется слой финансов. */
export interface FinanceService {
  /** Заказы: выручка, топы и себестоимость периода. */
  orders: OrdersRepository;
  /** Расходы: общие за период и затраты конкретного заказа. */
  expenses: ExpensesRepository;
  /** Настройки: база выручки, ставки налога, `tax_in_net_profit`. */
  settings: SettingsRepository;
}

/** Собирает сервис финансов из общего сервиса заказов. */
export function createFinanceService(service: OrdersService): FinanceService {
  return { orders: service.orders, expenses: service.expenses, settings: service.settings };
}

/**
 * Вход домена: заказы, платежи, расходы, себестоимость и настройки налога.
 *
 * Правка №7 (EDIT-12) расширяет вход **аддитивно** двумя полями — «источниками
 * месяцев» для ряда прибыли ([`costByOrder`](service.ts:1), [`expenseRows`](service.ts:1)):
 * существующие потребители (сводка, ряд выручки, топы) их не читают, а одно
 * чтение обслуживает оба ряда (выручку и прибыль), без второго доступа к БД.
 */
export interface FinanceInputs {
  /** Заказы во всём объёме, нужном домену (он сам отбирает период). */
  orders: FinanceOrder[];
  /** Все платежи прочитанных заказов — вход выручки и налога. */
  payments: RevenuePayment[];
  /** Расходы периода (общие и заказные). */
  expenses: ExpenseLike[];
  /** Себестоимость изделий выполненных заказов периода, копейки. */
  cost: Kopecks;
  /** Настройки налога: режим и ставки. */
  taxSettings: TaxSettings;
  /** Вычитать ли налог в чистой прибыли. */
  taxInNetProfit: boolean;
  /**
   * НОВОЕ (EDIT-12): себестоимость каждого заказа (снимок) — источник
   * себестоимости для разложения по месяцам. Собирается в `assembleInputs`
   * локально; наружу экспонируется тем же чтением.
   */
  costByOrder: Record<string, Kopecks>;
  /**
   * НОВОЕ (EDIT-12): расходы с датой — те же строки `expenses.list({ from, to })`
   * до преобразования в [`ExpenseLike`](service.ts:1); нужны месяц расхода.
   */
  expenseRows: ExpenseWithDate[];
}

/** Момент получения денег (ISO) в календарную дату `YYYY-MM-DD`. */
function isoToDateOnly(value: IsoDateTime): DateOnly {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? toDateOnly(new Date()) : toDateOnly(parsed);
}

/** Карточка заказа → заказ домена финансов + платежи + снимок себестоимости. */
function toFinanceOrder(detail: OrderDetail): {
  order: FinanceOrder;
  payments: RevenuePayment[];
  costSnapshot: Kopecks;
} {
  const payments: RevenuePayment[] = detail.payments.map((payment) => ({
    orderId: detail.id,
    amount: payment.amount,
    paidAt: isoToDateOnly(payment.paidAt),
  }));

  // Дата последней оплаты: ряд выручки по базе `payment_date` берёт её как
  // единственную точку привязки заказа к месяцу (домен §3.3).
  const lastPaidOn =
    payments.length === 0
      ? null
      : [...payments]
          .map((payment) => payment.paidAt)
          .sort()
          .at(-1)!;

  return {
    order: {
      id: detail.id,
      clientId: detail.clientId,
      clientName: detail.client?.name ?? '',
      itemsAmount: detail.itemsAmount,
      discount: detail.discount,
      deliveryCost: detail.delivery.cost,
      dueDate: detail.dueDate,
      paidOn: lastPaidOn,
      customerType: detail.customerType,
      status: detail.status,
      items: detail.items.map((item) => ({
        productId: item.productId,
        name: item.name,
        qty: item.qty,
        unitPrice: item.unitPrice,
        unit: item.unit, // НОВОЕ (EDIT-31): единица из снимка order_items.unit.
      })),
    },
    payments,
    costSnapshot: detail.costSnapshot,
  };
}

/**
 * Отбирает заказы периода по выбранной базе выручки.
 *
 * Правило отбора зеркалит доменный [`summarizeRevenue()`](../../domain/finance.ts:279):
 * `due_date` — заказы со сроком выдачи внутри периода; `payment_date` — заказы,
 * по которым есть платёж с датой в периоде. Отбор нужен только для
 * себестоимости и топов (в сводке домен отбирает сам), поэтому вынесен сюда и
 * использует доменный `isWithinPeriod` — второй **арифметики** нет.
 *
 * Отменённые заказы отбрасываются доменным предикатом
 * [`isFinanceCountedOrder()`](../../domain/finance.ts:1): из-за этого
 * себестоимость периода считается только по неотменённым заказам. Правило
 * берётся из домена, а не повторяется здесь.
 */
export function selectPeriodOrders(
  orders: readonly FinanceOrder[],
  payments: readonly RevenuePayment[],
  period: FinancePeriod,
  basis: RevenueBasis,
): FinanceOrder[] {
  const counted = orders.filter(isFinanceCountedOrder);

  if (basis === 'due_date') {
    return counted.filter((order) => isWithinPeriod(order.dueDate, period));
  }

  return counted.filter((order) =>
    payments.some(
      (payment) => payment.orderId === order.id && isWithinPeriod(payment.paidAt, period),
    ),
  );
}

/**
 * Собирает вход домена из карточек заказов, расходов и настроек.
 *
 * Развилка A: расходы, привязанные к отменённому заказу (`expenses.order_id`),
 * отсеиваются здесь по набору `cancelledOrderIds` — без join и без изменения
 * контракта репозитория расходов (статусная логика не протаскивается в слой
 * данных). Расходы без `orderId` (общие расходы периода) остаются.
 */
function assembleInputs(
  details: readonly OrderDetail[],
  expenses: readonly ExpenseView[],
  taxSettings: TaxSettings,
  taxInNetProfit: boolean,
  period: FinancePeriod,
  basis: RevenueBasis,
): FinanceInputs {
  const orders: FinanceOrder[] = [];
  const payments: RevenuePayment[] = [];
  const costByOrder = new Map<string, Kopecks>();
  const cancelledOrderIds = new Set<string>();

  for (const detail of details) {
    const mapped = toFinanceOrder(detail);
    orders.push(mapped.order);
    payments.push(...mapped.payments);
    costByOrder.set(mapped.order.id, mapped.costSnapshot);
    if (!isFinanceCountedOrder(mapped.order)) cancelledOrderIds.add(mapped.order.id);
  }

  const periodOrders = selectPeriodOrders(orders, payments, period, basis);
  // Себестоимость изделий заказов периода: снимок из карточки (без затрат —
  // упаковка и прочее приходят расходами, §3.5).
  const cost = sumKopecks(periodOrders.map((order) => costByOrder.get(order.id) ?? 0));

  // Отсев расходов отменённых заказов (развилка A): общие расходы периода
  // (`orderId === null`) сохраняются, затраты отменённого заказа — нет.
  // Отбор применяется один раз и обслуживает оба представления: `expenses`
  // (сумма для сводки) и `expenseRows` (с датой — для разложения по месяцам).
  // Иначе сумма месячной прибыли разошлась бы с прибылью периода.
  const keptExpenses = expenses.filter(
    (expense) => expense.orderId === null || !cancelledOrderIds.has(expense.orderId),
  );

  return {
    orders,
    payments,
    // EDIT-13: признак привязки к заказу проходит ТОТ ЖЕ отсев отменённых
    // заказов, что и сумма расходов (`keptExpenses`), поэтому разбиение
    // «затраты заказов / общие» согласовано с `expenses.total` сводки.
    expenses: keptExpenses.map((expense) => ({
      category: expense.category,
      amount: expense.amount,
      orderId: expense.orderId,
    })),
    // Себестоимость по каждому заказу — наружу из того же чтения (EDIT-12).
    costByOrder: Object.fromEntries(costByOrder),
    // Расходы с датой — источник месяца расхода для разложения (EDIT-12).
    expenseRows: keptExpenses.map((expense) => ({
      category: expense.category,
      amount: expense.amount,
      date: expense.date,
    })),
    cost,
    taxSettings,
    taxInNetProfit,
  };
}

/**
 * Адаптер входа финансов к домену по месяцам — ЕДИНСТВЕННАЯ сборка
 * [`FinanceSummaryInputWithMonthSource`](../../domain/finance.ts:1) в сервисе.
 * Её переиспользуют и ряд прибыли периода ([`profitSeriesFromInputs`](service.ts:1)),
 * и периодо-независимый ряд «доход» ([`incomeSeriesFromInputs`](service.ts:1)):
 * второй сборки входа нет, формула остаётся единственной в домене.
 */
function toMonthSourceInput(
  inputs: FinanceInputs,
  period: FinancePeriod,
  basis: RevenueBasis,
): FinanceSummaryInputWithMonthSource {
  return {
    orders: inputs.orders,
    payments: inputs.payments,
    expenses: inputs.expenses,
    period,
    basis,
    cost: inputs.cost,
    taxSettings: inputs.taxSettings,
    taxInNetProfit: inputs.taxInNetProfit,
    costByOrder: inputs.costByOrder,
    expenseRows: inputs.expenseRows,
  };
}

/**
 * Месячный ряд прибыли за период: разложение ТОГО ЖЕ входа финансов по
 * месяцам (`financeSummary` на каждый месяц). Никакой второй формулы:
 * арифметика целиком в домене ([`finance.ts`](../../domain/finance.ts:1)),
 * сервис лишь адаптирует [`FinanceInputs`](service.ts:1) к входу домена
 * [`FinanceSummaryInputWithMonthSource`](../../domain/finance.ts:1).
 */
export function profitSeriesFromInputs(
  inputs: FinanceInputs,
  period: FinancePeriod,
  basis: RevenueBasis,
): MonthlyProfitPoint[] {
  return monthlyProfitSeries(toMonthSourceInput(inputs, period, basis), period, basis);
}

/**
 * Ряд «доход» для диаграммы, НЕЗАВИСИМЫЙ от периода экрана (EDIT-30).
 *
 * Диапазон берётся из фактических продаж ([`salesMonthBounds`](../../domain/finance.ts:1))
 * либо сворачивается к текущему месяцу, если продаж нет. Выручка и прибыль
 * одного месяца берутся из ОДНОГО разбиения входа и ОДНОЙ сводки месяца
 * ([`monthlyIncomeSeries`](../../domain/finance.ts:1)) — второй формулы нет.
 *
 * ПЕРЕСМОТР (визуальный гейт EDIT-30). Прежняя версия сшивала ДВА разных ряда:
 * [`monthlyRevenueSeries`](../../domain/finance.ts:1) для выручки и
 * [`monthlyProfitSeries`](../../domain/finance.ts:1) для прибыли. У них разные
 * правила привязки заказа к месяцу по базе `payment_date` (месяц ПОСЛЕДНЕЙ
 * оплаты против «любого платежа месяца» в сводке), поэтому выручка и прибыль
 * одного месяца расходились, а выручка могла обнуляться. Теперь обе величины
 * идут из одной сводки — согласованно при обеих базах.
 */
export function incomeSeriesFromInputs(
  inputs: FinanceInputs,
  basis: RevenueBasis,
  today: DateOnly,
): IncomeSeries {
  // Платежи передаются в границы: при базе `payment_date` месяц ЛЮБОЙ оплаты
  // заказа расширяет диапазон, согласуясь со сводкой месяца (визуальный гейт).
  const bounds = salesMonthBounds(inputs.orders, basis, inputs.payments);
  const currentMonth = startOfMonthDateOnly(today);
  const span: FinancePeriod =
    bounds.first !== null && bounds.last !== null
      ? { from: bounds.first, to: bounds.last }
      : { from: currentMonth, to: currentMonth };

  const monthSource = toMonthSourceInput(inputs, span, basis);
  const months = monthlyIncomeSeries(monthSource, span, basis);
  // Годы считаются ОТДЕЛЬНЫМИ сводками (не суммой месяцев): при `payment_date`
  // это совпадает с «Разложением выручки» за период «Год».
  const years = yearlyIncomeSeries(monthSource, span, basis);

  return {
    months,
    years,
    firstMonth: months[0]?.month ?? currentMonth,
    lastMonth: months[months.length - 1]?.month ?? currentMonth,
  };
}

/**
 * Читает вход домена финансов за период.
 *
 * Карточки заказов читаются по одной: минимум полей, нужный домену (позиции —
 * топам, платежи — выручке и налогу, снимок себестоимости — прибыли), есть
 * только в карточке, а не в сводке списка. Приложение однопользовательское и
 * offline-first, поэтому объём заказов мал.
 */
export async function readFinanceInputs(
  service: FinanceService,
  period: FinancePeriod,
  basis: RevenueBasis,
): Promise<FinanceInputs> {
  const page = await service.orders.list({});
  const details: OrderDetail[] = [];

  for (const row of page.rows) {
    const detail = await service.orders.getById(row.id);
    if (detail !== null) details.push(detail);
  }

  const expenses = await service.expenses.list({ from: period.from, to: period.to });
  const values = await service.settings.getAll();

  const taxSettings: TaxSettings = {
    mode: values.tax_mode,
    rates: {
      individualPercent: values.tax_rate_individual,
      legalPercent: values.tax_rate_legal,
    },
  };

  return assembleInputs(details, expenses, taxSettings, values.tax_in_net_profit, period, basis);
}
