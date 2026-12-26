/**
 * Кэш финансов: Zustand-store поверх сервиса (этап 5, §7.1
 * `plans/STAGE-5-FINANCE.md`).
 *
 * Повторяет приём заказов, каталога и рецептов: стор не зависит от React,
 * ключи — детерминированные строки, чтения дедуплицируются по ключу, мутации
 * помечают затронутые выборки устаревшими, а `dataRevision` защищает от гонки
 * чтения и записи.
 *
 * Стор — тонкий слой: он читает вход домена ([`service.ts`](service.ts)) и
 * передаёт его домену [`finance.ts`](../../domain/finance.ts:1). Ни одна
 * финансовая формула здесь не повторяется — вся арифметика живёт в домене.
 *
 * Правила инвалидации (§7.1):
 *
 * - мутация расхода (create/update/remove) помечает `finance|summary`,
 *   `finance|series`, `finance|tops` и `expenses|order|<orderId>` затронутого
 *   заказа;
 * - создание/смена статуса заказа и платежи помечают `finance|summary`,
 *   `finance|series` и `finance|income` (метод `invalidateOrderWrites`; событие
 *   передаёт **мост** [`subscribeFinanceInvalidation`](settingsBridge.ts:1) —
 *   подписка на публикацию стора заказов по `dataRevision`, а не вызывающий
 *   код/UI; ряд «доход» добавлен правкой №3 EDIT-30);
 * - смена налоговых настроек (`tax_mode`, ставки, `tax_in_net_profit`) в снимке
 *   стора заказов тем же мостом помечает сводку и ряд — налоговые поля в ключ
 *   не входят, поэтому без моста кэш держал старые суммы (правка №3 EDIT-28);
 * - снимки заказов **не** инвалидируются от изменения рецепта или ингредиента:
 *   префиксы этого модуля (`finance|`, `expenses|`) не пересекают ключи рецептов
 *   (`recipes|…`, `ingredients|…`) и снимков заказов (`orders|…`).
 */

import { createStore } from 'zustand/vanilla';
import type { StoreApi } from 'zustand/vanilla';

import { financeSummary, monthlyRevenueSeries, topClients, topProducts } from '@/domain/finance';
import type {
  FinancePeriod,
  FinanceSummary,
  IncomeSeries,
  MonthlyProfitPoint,
  MonthlyRevenuePoint,
  RevenueBasis,
  TopClient,
  TopProduct,
} from '@/domain/finance';

import type {
  CreateExpenseInput,
  ExpenseView,
  UpdateExpenseInput,
} from '@/data/repositories/expenses';

import type { DateOnly } from '@/lib/dates';

import {
  EXPENSES_PREFIX,
  FINANCE_DEFAULT_TOP_LIMIT,
  FINANCE_INCOME_PREFIX,
  FINANCE_PREFIX,
  FINANCE_SERIES_PREFIX,
  FINANCE_SUMMARY_PREFIX,
  financeIncomeKey,
  financeProfitSeriesKey,
  financeSeriesKey,
  financeSummaryKey,
  financeTopsKey,
  orderExpensesKey,
} from './keys';
import {
  incomeSeriesFromInputs,
  profitSeriesFromInputs,
  readFinanceInputs,
  selectPeriodOrders,
} from './service';
import type { FinanceInputs, FinanceService } from './service';

/** Состояние ключа запроса. */
export type QueryStatus = 'loading' | 'ready' | 'error';

/** Метаданные ключа запроса: состояние, устаревание и причина ошибки. */
export interface QueryMeta {
  status: QueryStatus;
  /** Данные устарели после мутации и требуют перечитывания. */
  stale: boolean;
  error?: unknown;
}

/** Топы периода: изделия и клиенты по выручке. */
export interface FinanceTops {
  products: TopProduct[];
  clients: TopClient[];
}

/**
 * Префиксы, по которым инвалидируется весь кэш финансов.
 *
 * Список намеренно не содержит ключей заказов, рецептов и ингредиентов:
 * снимки заказов неприкосновенны (§7.1). Вынесено в константу, чтобы тест мог
 * зафиксировать правило.
 */
export const FINANCE_CACHE_PREFIXES = [FINANCE_PREFIX, EXPENSES_PREFIX] as const;

/**
 * Охват чтения входов для периодо-независимого ряда «доход» (EDIT-30).
 *
 * Ряд сам строит диапазон из фактических продаж
 * ([`salesMonthBounds`](../../domain/finance.ts:1)), поэтому расходы нужно
 * прочитать «за всё время», а не за период экрана. Границы-«sentinel» покрывают
 * любые реальные даты расхода (`expenses.date`) и не влияют на ряд, который
 * ограничен продажами.
 */
const INCOME_SPAN: FinancePeriod = { from: '0001-01-01', to: '9999-12-31' };

/** Состояние кэша финансов. */
export interface FinanceStoreState {
  /** Сводки по ключу `finance|summary|<период>|<база>`. */
  summaries: Record<string, FinanceSummary>;
  /** Ряды выручки по ключу `finance|series|<период>|<база>`. */
  series: Record<string, MonthlyRevenuePoint[]>;
  /** Ряды чистой прибыли по ключу `finance|series|<период>|<база>|profit` (EDIT-12). */
  profitSeries: Record<string, MonthlyProfitPoint[]>;
  /** Ряды «доход» по ключу `finance|income|<база>` (EDIT-30). */
  incomeSeries: Record<string, IncomeSeries>;
  /** Топы по ключу `finance|tops|<период>|<лимит>`. */
  tops: Record<string, FinanceTops>;
  /** Затраты заказов по ключу `expenses|order|<orderId>`. */
  orderExpenses: Record<string, ExpenseView[]>;
  /** Состояние ключей запросов. */
  queries: Record<string, QueryMeta>;
  /** Растёт на каждой мутации: маркер актуальной ревизии данных. */
  dataRevision: number;
}

/** Действия кэша финансов. */
export interface FinanceStoreActions {
  loadSummary(
    period: FinancePeriod,
    basis: RevenueBasis,
    options?: { force?: boolean },
  ): Promise<void>;
  loadSeries(
    period: FinancePeriod,
    basis: RevenueBasis,
    options?: { force?: boolean },
  ): Promise<void>;
  /** Месячный ряд прибыли (EDIT-12): разложение того же входа через домен. */
  loadProfitSeries(
    period: FinancePeriod,
    basis: RevenueBasis,
    options?: { force?: boolean },
  ): Promise<void>;
  /**
   * Ряд «доход» диаграммы «Мои доходы» (EDIT-30): периодо-независимый,
   * диапазон берётся из фактических продаж, `today` влияет только на пустой
   * случай. Кэшируется по ключу `finance|income|<база>`.
   */
  loadIncomeSeries(
    basis: RevenueBasis,
    today: DateOnly,
    options?: { force?: boolean },
  ): Promise<void>;
  loadTops(
    period: FinancePeriod,
    limit?: number,
    options?: { force?: boolean; basis?: RevenueBasis },
  ): Promise<void>;
  loadOrderExpenses(orderId: string, options?: { force?: boolean }): Promise<void>;

  createExpense(input: CreateExpenseInput): Promise<ExpenseView>;
  updateExpense(id: string, input: UpdateExpenseInput): Promise<ExpenseView>;
  removeExpense(id: string): Promise<void>;

  /** Помечает сводку и ряд устаревшими после записи заказа или платежа. */
  invalidateOrderWrites(): void;

  /** Помечает устаревшими выборки с указанными префиксами (по умолчанию все). */
  invalidate(prefixes?: readonly string[]): void;
}

/** Полный API кэша финансов. */
export type FinanceStoreApi = StoreApi<FinanceStoreState> & FinanceStoreActions;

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

/** Создаёт кэш финансов над сервисом. */
export function createFinanceStore(service: FinanceService): FinanceStoreApi {
  const store = createStore<FinanceStoreState>(() => ({
    summaries: {},
    series: {},
    profitSeries: {},
    incomeSeries: {},
    tops: {},
    orderExpenses: {},
    queries: {},
    dataRevision: 0,
  }));

  const state = (): FinanceStoreState => store.getState();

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

  /** Сводка из уже прочитанного входа: единственная точка сборки входа домена. */
  function summaryFromInputs(inputs: FinanceInputs, period: FinancePeriod, basis: RevenueBasis) {
    return financeSummary({ ...inputs, period, basis });
  }

  const api = store as unknown as FinanceStoreApi;

  api.loadSummary = async (period, basis, options = {}) => {
    const key = financeSummaryKey(period, basis);
    const hasData = state().summaries[key] !== undefined;
    if (skip(key, hasData, options.force === true)) return;

    setQuery(key, { status: 'loading', stale: false });
    await run(
      key,
      state().dataRevision,
      async () => summaryFromInputs(await readFinanceInputs(service, period, basis), period, basis),
      (summary) => store.setState((prev) => ({ summaries: { ...prev.summaries, [key]: summary } })),
    );
  };

  api.loadSeries = async (period, basis, options = {}) => {
    const key = financeSeriesKey(period, basis);
    const hasData = state().series[key] !== undefined;
    if (skip(key, hasData, options.force === true)) return;

    setQuery(key, { status: 'loading', stale: false });
    await run(
      key,
      state().dataRevision,
      async () => {
        const inputs = await readFinanceInputs(service, period, basis);
        return monthlyRevenueSeries(inputs.orders, period, basis);
      },
      (points) => store.setState((prev) => ({ series: { ...prev.series, [key]: points } })),
    );
  };

  /**
   * Месячный ряд прибыли (правка №7, EDIT-12).
   *
   * По образцу [`loadSeries`](store.ts:222): ТО ЖЕ чтение входа домена
   * ([`readFinanceInputs`](service.ts:210)) обслуживает оба ряда — выручку и
   * прибыль, второй доступ к базе ради графика не создаётся. Запись — через
   * общий `run(...)` и `skip(...)` (дедупликация и защита от гонки ревизии).
   * Кэшируется под отдельным ключом [`financeProfitSeriesKey`](keys.ts:1) под
   * тем же [`FINANCE_SERIES_PREFIX`](keys.ts:34), поэтому существующая
   * инвалидация ряда помечает и ряд прибыли устаревшим.
   */
  api.loadProfitSeries = async (period, basis, options = {}) => {
    const key = financeProfitSeriesKey(period, basis);
    const hasData = state().profitSeries[key] !== undefined;
    if (skip(key, hasData, options.force === true)) return;

    setQuery(key, { status: 'loading', stale: false });
    await run(
      key,
      state().dataRevision,
      async () => {
        const inputs = await readFinanceInputs(service, period, basis);
        return profitSeriesFromInputs(inputs, period, basis);
      },
      (points) =>
        store.setState((prev) => ({ profitSeries: { ...prev.profitSeries, [key]: points } })),
    );
  };

  /**
   * Ряд «доход» для диаграммы «Мои доходы» (правка №3, EDIT-30).
   *
   * Периодо-независимо: диапазон берётся из фактических продаж внутри
   * [`incomeSeriesFromInputs`](service.ts:1), поэтому чтение входа домена
   * выполняется на весь объём данных, а не на период экрана. Ключ
   * [`financeIncomeKey`](keys.ts:1) содержит только базу; запись — через общий
   * `run(...)`/`skip(...)`. `today` в ключ не входит: он влияет только на
   * случай без продаж (сворачивание к текущему месяцу).
   */
  api.loadIncomeSeries = async (basis, today, options = {}) => {
    const key = financeIncomeKey(basis);
    const hasData = state().incomeSeries[key] !== undefined;
    if (skip(key, hasData, options.force === true)) return;

    setQuery(key, { status: 'loading', stale: false });
    await run(
      key,
      state().dataRevision,
      async () => {
        // Диапазон ряда берётся из границ продаж, поэтому вход читается «за всё
        // время»: расходы нужны за месяцы продаж, а не за период экрана.
        const inputs = await readFinanceInputs(service, INCOME_SPAN, basis);
        return incomeSeriesFromInputs(inputs, basis, today);
      },
      (series) =>
        store.setState((prev) => ({ incomeSeries: { ...prev.incomeSeries, [key]: series } })),
    );
  };

  api.loadTops = async (period, limit = FINANCE_DEFAULT_TOP_LIMIT, options = {}) => {
    const key = financeTopsKey(period, limit);
    const hasData = state().tops[key] !== undefined;
    if (skip(key, hasData, options.force === true)) return;

    // База отбора не входит в ключ топов по спецификации
    // (`finance|tops|<период>|<лимит>`), поэтому по умолчанию берётся
    // `due_date` — детерминированно, без зависимости от настройки.
    const basis = options.basis ?? 'due_date';

    setQuery(key, { status: 'loading', stale: false });
    await run(
      key,
      state().dataRevision,
      async (): Promise<FinanceTops> => {
        const inputs = await readFinanceInputs(service, period, basis);
        const periodOrders = selectPeriodOrders(inputs.orders, inputs.payments, period, basis);
        return {
          products: topProducts(periodOrders, limit),
          clients: topClients(periodOrders, limit),
        };
      },
      (tops) => store.setState((prev) => ({ tops: { ...prev.tops, [key]: tops } })),
    );
  };

  api.loadOrderExpenses = async (orderId, options = {}) => {
    const key = orderExpensesKey(orderId);
    const hasData = state().orderExpenses[orderId] !== undefined;
    if (skip(key, hasData, options.force === true)) return;

    setQuery(key, { status: 'loading', stale: false });
    await run(
      key,
      state().dataRevision,
      () => service.expenses.listForOrder(orderId),
      (rows) =>
        store.setState((prev) => ({
          orderExpenses: { ...prev.orderExpenses, [orderId]: rows },
        })),
    );
  };

  /**
   * Помечает устаревшими выборки с указанными префиксами и повышает ревизию.
   *
   * По умолчанию — весь кэш финансов (`finance|…`, `expenses|…`). Ключи
   * рецептов, ингредиентов и снимков заказов сюда не входят: снимок заказа
   * неприкосновенен (§7.1).
   */
  api.invalidate = (prefixes = FINANCE_CACHE_PREFIXES) => {
    store.setState((prev) => ({
      queries: invalidateByPrefixes(prev.queries, prefixes),
      dataRevision: prev.dataRevision + 1,
    }));
  };

  /**
   * Убирает строку расхода из закэшированного списка затрат заказа.
   * Точечная правка кэша сохраняет уже показанные строки после мутации.
   */
  const dropCachedExpense = (orderId: string | null | undefined, expenseId: string): void => {
    if (orderId === null || orderId === undefined || orderId === '') return;
    store.setState((prev) => {
      const rows = prev.orderExpenses[orderId];
      if (rows === undefined) return {};
      return {
        orderExpenses: {
          ...prev.orderExpenses,
          [orderId]: rows.filter((row) => row.id !== expenseId),
        },
      };
    });
  };

  /**
   * Мутация расхода: устаревают сводка, ряд и топы (`FINANCE_PREFIX`), а также
   * список затрат затронутого заказа. Заказ читается точечно — остальные
   * карточки не перечитываются.
   */
  const invalidateExpenseWrite = (orderIds: readonly (string | null | undefined)[]): void => {
    const prefixes: string[] = [FINANCE_PREFIX];
    for (const orderId of orderIds) {
      if (orderId !== null && orderId !== undefined && orderId !== '') {
        prefixes.push(orderExpensesKey(orderId));
      }
    }
    api.invalidate(prefixes);
  };

  api.createExpense = async (input) => {
    const created = await service.expenses.create(input);
    invalidateExpenseWrite([created.orderId]);
    store.setState((prev) => {
      const orderId = created.orderId;
      const existing = orderId === null ? undefined : prev.orderExpenses[orderId];
      if (orderId === null || existing === undefined) return {};
      return { orderExpenses: { ...prev.orderExpenses, [orderId]: [...existing, created] } };
    });
    return created;
  };

  api.updateExpense = async (id, input) => {
    // Старый заказ читаем до записи: расход мог быть перенесён на другой заказ,
    // и тогда устареть должны оба списка затрат.
    const before = await service.expenses.getById(id);
    const updated = await service.expenses.update(id, input);
    invalidateExpenseWrite([before?.orderId, updated.orderId]);
    dropCachedExpense(before?.orderId, id);
    store.setState((prev) => {
      const orderId = updated.orderId;
      const existing = orderId === null ? undefined : prev.orderExpenses[orderId];
      if (orderId === null || existing === undefined) return {};
      return { orderExpenses: { ...prev.orderExpenses, [orderId]: [...existing, updated] } };
    });
    return updated;
  };

  api.removeExpense = async (id) => {
    const before = await service.expenses.getById(id);
    await service.expenses.remove(id);
    invalidateExpenseWrite([before?.orderId]);
    dropCachedExpense(before?.orderId, id);
  };

  /**
   * Запись заказа или платёж меняют выручку: устаревают сводка, ряд и ряд
   * «доход» (EDIT-30, §4.3). Без последнего префикса запись заказа не обновила
   * бы диаграмму «Мои доходы» до пересоздания кэша.
   */
  api.invalidateOrderWrites = () => {
    api.invalidate([FINANCE_SUMMARY_PREFIX, FINANCE_SERIES_PREFIX, FINANCE_INCOME_PREFIX]);
  };

  return api;
}
