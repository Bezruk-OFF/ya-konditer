/**
 * React-хуки слоя финансов (этап 5, §7.1 `plans/STAGE-5-FINANCE.md`).
 *
 * Тонкая обёртка над React-независимым кэшем ([`store.ts`](store.ts)): подписка
 * на общее состояние, запуск чтений по требованию, перечитывание устаревших
 * выборок и защита от повторного submit. Правила ключей и инвалидации живут
 * в чистом модуле и покрыты Node-тестами — здесь только жизненный цикл React.
 *
 * Финансовые расчёты приходят готовыми из домена через стор: хуки ничего не
 * считают, а лишь читают кэш и запускают мутации.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useStore } from 'zustand';

import type { FinancePeriod, IncomeSeries, RevenueBasis } from '@/domain/finance';
import type { TaxCustomerType, TaxSettings } from '@/domain/tax';

import type {
  CreateExpenseInput,
  ExpenseView,
  UpdateExpenseInput,
} from '@/data/repositories/expenses';
import type { DateOnly } from '@/lib/dates';

import { useFinanceStore } from './CompositionProvider';
import {
  FINANCE_DEFAULT_TOP_LIMIT,
  financeIncomeKey,
  financeProfitSeriesKey,
  financeSeriesKey,
  financeSummaryKey,
  financeTopsKey,
  orderExpensesKey,
} from './keys';
import { orderExpensesModel } from './orderExpenses';
import type { OrderExpensesModel } from './orderExpenses';
import type { FinanceStoreState } from './store';

/** Метаданные ключа запроса, приведённые к флагам экрана. */
export interface QueryInfo {
  isLoading: boolean;
  isStale: boolean;
  isError: boolean;
  error: unknown;
}

/** Приводит метаданные ключа к флагам интерфейса. */
function queryInfo(state: FinanceStoreState, key: string): QueryInfo {
  const meta = state.queries[key];
  return {
    isLoading: meta?.status === 'loading',
    isStale: meta?.stale === true,
    isError: meta?.status === 'error',
    error: meta?.error,
  };
}

/**
 * Сводка периода.
 *
 * После мутации расхода, записи заказа или платежа стор помечает сводку
 * устаревшей — хук перечитывает её, не теряя уже показанные числа.
 */
export function useFinanceSummary(period: FinancePeriod, basis: RevenueBasis) {
  const api = useFinanceStore();
  const state = useStore(api, (current) => current);
  const key = financeSummaryKey(period, basis);
  const summary = state.summaries[key];
  const info = queryInfo(state, key);

  // Период читается по ключу: новый объект с теми же значениями не должен
  // вызывать повторный запрос.
  const load = useCallback(
    (force: boolean) => api.loadSummary(period, basis, { force }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [api, key],
  );

  useEffect(() => {
    void load(false);
  }, [load]);

  // После мутации выборка устарела: перечитываем, сохраняя прежние данные.
  useEffect(() => {
    if (info.isStale) void load(true);
  }, [info.isStale, load]);

  const reload = useCallback(() => load(true), [load]);

  return {
    summary,
    /** Чтение завершилось: можно отличать «нет данных» от «ещё грузим». */
    settled: summary !== undefined && !info.isLoading,
    ...info,
    reload,
  };
}

/** Ряд выручки по месяцам для графика. */
export function useRevenueSeries(period: FinancePeriod, basis: RevenueBasis) {
  const api = useFinanceStore();
  const state = useStore(api, (current) => current);
  const key = financeSeriesKey(period, basis);
  const points = state.series[key];
  const info = queryInfo(state, key);

  const load = useCallback(
    (force: boolean) => api.loadSeries(period, basis, { force }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [api, key],
  );

  useEffect(() => {
    void load(false);
  }, [load]);

  useEffect(() => {
    if (info.isStale) void load(true);
  }, [info.isStale, load]);

  const reload = useCallback(() => load(true), [load]);

  return {
    points: points ?? [],
    settled: points !== undefined && !info.isLoading,
    ...info,
    reload,
  };
}

/**
 * Месячный ряд чистой прибыли для графика (правка №7, EDIT-12).
 *
 * Точная копия [`useRevenueSeries`](hooks.ts:99) на новом ключе
 * ([`financeProfitSeriesKey`](keys.ts:1)) и действии
 * [`loadProfitSeries`](store.ts:1): тот же жизненный цикл React — чтение в
 * `useEffect`, перечитывание устаревшей выборки, `reload`. Прибыль приходит
 * готовой из домена через стор; хук ничего не считает.
 */
export function useProfitSeries(period: FinancePeriod, basis: RevenueBasis) {
  const api = useFinanceStore();
  const state = useStore(api, (current) => current);
  const key = financeProfitSeriesKey(period, basis);
  const points = state.profitSeries[key];
  const info = queryInfo(state, key);

  const load = useCallback(
    (force: boolean) => api.loadProfitSeries(period, basis, { force }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [api, key],
  );

  useEffect(() => {
    void load(false);
  }, [load]);

  useEffect(() => {
    if (info.isStale) void load(true);
  }, [info.isStale, load]);

  const reload = useCallback(() => load(true), [load]);

  return {
    points: points ?? [],
    settled: points !== undefined && !info.isLoading,
    ...info,
    reload,
  };
}

/**
 * Ряд «доход» (выручка + прибыль помесячно) для диаграммы «Мои доходы»
 * (правка №3, EDIT-30).
 *
 * Жизненный цикл — как у [`useProfitSeries`](hooks.ts:140): чтение в
 * `useEffect`, перечитывание устаревшей выборки, `reload`. Ключ
 * [`financeIncomeKey`](keys.ts:1) не содержит периода, поэтому смена периода
 * экрана ряд не перечитывает. Прибыль и выручка приходят готовыми из домена;
 * хук ничего не считает.
 */
export function useIncomeSeries(
  basis: RevenueBasis,
  today: DateOnly,
): {
  series: IncomeSeries | undefined;
  settled: boolean;
  isLoading: boolean;
  isStale: boolean;
  isError: boolean;
  error: unknown;
  reload: () => void;
} {
  const api = useFinanceStore();
  const state = useStore(api, (current) => current);
  const key = financeIncomeKey(basis);
  const series = state.incomeSeries[key];
  const info = queryInfo(state, key);

  // База читается по ключу: `today` в ключ не входит, поэтому влияет только на
  // сам результат (пустой случай), а не на повторное чтение.
  const load = useCallback(
    (force: boolean) => api.loadIncomeSeries(basis, today, { force }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [api, key, today],
  );

  useEffect(() => {
    void load(false);
  }, [load]);

  useEffect(() => {
    if (info.isStale) void load(true);
  }, [info.isStale, load]);

  const reload = useCallback(() => load(true), [load]);

  return {
    series,
    settled: series !== undefined && !info.isLoading,
    ...info,
    reload,
  };
}

/** Топы изделий и клиентов по выручке периода. */
export function useFinanceTops(
  period: FinancePeriod,
  limit: number = FINANCE_DEFAULT_TOP_LIMIT,
  basis: RevenueBasis = 'due_date',
) {
  const api = useFinanceStore();
  const state = useStore(api, (current) => current);
  const key = financeTopsKey(period, limit);
  const tops = state.tops[key];
  const info = queryInfo(state, key);

  const load = useCallback(
    (force: boolean) => api.loadTops(period, limit, { force, basis }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [api, key, basis],
  );

  useEffect(() => {
    void load(false);
  }, [load]);

  useEffect(() => {
    if (info.isStale) void load(true);
  }, [info.isStale, load]);

  const reload = useCallback(() => load(true), [load]);

  return {
    products: tops?.products ?? [],
    clients: tops?.clients ?? [],
    settled: tops !== undefined && !info.isLoading,
    ...info,
    reload,
  };
}

/** Изменяемые поля заказа, нужные модели «Затраты заказа». */
export interface OrderExpensesSource {
  costSnapshot: number;
  totalAmount: number;
  dueDate: DateOnly;
  payments: readonly { amount: number }[];
  /**
   * Тип клиента из **снимка** заказа: ставка предварительного налога берётся
   * по состоянию на момент оформления, а не по текущему признаку клиента.
   */
  customerType: TaxCustomerType;
  /** Настройки налога из ЛК: режим и ставки (мини-правка 5-3, пункт 4). */
  taxSettings: TaxSettings;
  /** Настройка `tax_in_net_profit`: вычитать ли налог из предварительной прибыли. */
  taxInNetProfit: boolean;
}

/**
 * Блок «Затраты заказа»: строки, итог затрат и полная себестоимость.
 *
 * Модель считается чистой функцией [`orderExpensesModel()`](orderExpenses.ts:1)
 * от закэшированных затрат и полей заказа. Общий итог, оплаты и остаток заказа
 * приходят из баланса и затратами **не меняются** (решения №21, №29).
 */
export function useOrderExpenses(
  orderId: string | null,
  source: OrderExpensesSource,
  today: DateOnly,
) {
  const api = useFinanceStore();
  const state = useStore(api, (current) => current);
  const validId = orderId === null || orderId === '' ? null : orderId;
  const key = validId === null ? null : orderExpensesKey(validId);
  const expenses = validId === null ? undefined : state.orderExpenses[validId];
  const info =
    key === null
      ? { isLoading: false, isStale: false, isError: false, error: undefined }
      : queryInfo(state, key);

  useEffect(() => {
    if (validId === null) return;
    void api.loadOrderExpenses(validId);
  }, [api, validId]);

  useEffect(() => {
    if (validId !== null && info.isStale) void api.loadOrderExpenses(validId, { force: true });
  }, [api, validId, info.isStale]);

  const reload = useCallback(async () => {
    if (validId === null) return;
    await api.loadOrderExpenses(validId, { force: true });
  }, [api, validId]);

  const model: OrderExpensesModel = orderExpensesModel(
    {
      costSnapshot: source.costSnapshot,
      totalAmount: source.totalAmount,
      dueDate: source.dueDate,
      payments: source.payments,
      expenses: expenses ?? [],
      customerType: source.customerType,
      taxSettings: source.taxSettings,
      taxInNetProfit: source.taxInNetProfit,
    },
    today,
  );

  return {
    model,
    rows: model.rows,
    expensesTotal: model.expensesTotal,
    fullCost: model.fullCost,
    settled: validId !== null && expenses !== undefined && !info.isLoading,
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

/** Действия записи строки расхода. */
export interface SaveExpenseActions {
  /** Создать строку расхода (заказную или общую) с защитой от двойного submit. */
  submit(input: CreateExpenseInput): Promise<ExpenseView | undefined>;
  /** Обновить строку расхода по идентификатору. */
  update(id: string, input: UpdateExpenseInput): Promise<ExpenseView | undefined>;
  /** Удалить строку расхода физически. */
  remove(id: string): Promise<void | undefined>;
  busy: boolean;
}

/**
 * Создание/правка/удаление строки расхода.
 *
 * Одна мутация в полёте на обработчик; после каждой записи стор помечает
 * устаревшими сводку, ряд, топы и затраты затронутого заказа (§7.1).
 */
export function useSaveExpense(): SaveExpenseActions {
  const api = useFinanceStore();

  const create = useCallback((input: CreateExpenseInput) => api.createExpense(input), [api]);
  const updateExpense = useCallback(
    (id: string, input: UpdateExpenseInput) => api.updateExpense(id, input),
    [api],
  );
  const removeExpense = useCallback((id: string) => api.removeExpense(id), [api]);

  const createMutation = useMutation<[CreateExpenseInput], ExpenseView>(create);
  const updateMutation = useMutation<[string, UpdateExpenseInput], ExpenseView>(updateExpense);
  const removeMutation = useMutation<[string], void>(removeExpense);

  return {
    submit: createMutation.submit,
    update: updateMutation.submit,
    remove: removeMutation.submit,
    busy: createMutation.busy || updateMutation.busy || removeMutation.busy,
  };
}
