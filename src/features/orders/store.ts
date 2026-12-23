/**
 * Общий кэш заказов: Zustand-store поверх репозиториев.
 *
 * Слой реализует §4 `plans/STAGE-2-ORDERS.md`: «нормализованные факты по ID
 * (сводка с индивидуальными суммами платежей), дополнение карточки и история
 * платежей по ID, результаты запросов как упорядоченные ID». Кэш живёт только
 * в памяти и привязан к экземпляру БД: [`createOrdersStore()`](store.ts)
 * вызывается из [`OrdersServiceProvider`](CompositionProvider.tsx:31), где
 * на смену базы создаётся новый сервис и, значит, новый стор.
 *
 * Ключевые решения документа, отражённые здесь:
 *
 * - для ключа запроса держится `loading | ready | error`, признак устаревания
 *   и идентификатор запроса (`QueryMeta`);
 * - одновременные чтения по ключу дедуплицируются, а ответы от прежней
 *   ревизии/БД не применяются — результат отбрасывается, а признак
 *   устаревания сохраняется, чтобы активный экран перечитал данные;
 * - деньги нигде не хранятся второй формулой: и строки, и «Сегодня», и карточка
 *   берут [`calculateOrderBalance()`](../../domain/balance.ts:90) по ID и
 *   текущему дню через `selectors`;
 * - после commit одним обновлением публикуются факты и детали, повышается
 *   ревизия данных и инвалидируются затронутые выборки.
 *
 * Стор не зависит от React: `createStore` из `zustand/vanilla` (CommonJS,
 * работает в Node-тестах). React-хуки — тонкая обёртка в [`hooks.ts`](hooks.ts).
 */

import { createStore } from 'zustand/vanilla';
import type { StoreApi } from 'zustand/vanilla';

import { calculateOrderBalance } from '@/domain/balance';
import type { OrderBalance } from '@/domain/balance';
import { startOfMonthDateOnly } from '@/lib/dates';
import type { DateOnly } from '@/lib/dates';

import type { ClientOption, CreateClientInput } from '@/data/repositories/clients';
import type {
  AddPaymentInput,
  ChangeStatusInput,
  CreateOrderInput,
  OrderDetail,
  OrderFilters,
  OrderPage,
  OrderSummary,
  UpdateOrderInput,
} from '@/data/repositories/shared';
import type { CreateProductInput, ProductOption } from '@/data/repositories/products';
import type { SettingsKey, SettingsValues } from '@/data/settings';

import {
  CALENDAR_HOLIDAYS_KEY_PREFIX,
  calendarFilters,
  calendarHolidaysRange,
  calendarQueryKey,
  clientsQueryKey,
  DEFAULT_OPTION_LIMIT,
  holidaysQueryKey,
  ordersQueryKey,
  productsQueryKey,
  TODAY_KEY_PREFIX,
  todayFilters,
  todayQueryKey,
} from './keys';
import type { OrdersService } from './service';

/** Состояние ключа запроса. */
export type QueryStatus = 'loading' | 'ready' | 'error';

/** Метаданные ключа запроса: состояние, устаревание и идентификатор попытки. */
export interface QueryMeta {
  status: QueryStatus;
  /** Данные ключа устарели после мутации и требуют перечитывания. */
  stale: boolean;
  /** Ошибка последнего чтения (при `status: 'error'`). */
  error?: unknown;
  /** Идентификатор запроса: ответы «не текущей» попытки не применяются. */
  requestId: number;
}

/** Состояние кэша заказов. */
export interface OrdersStoreState {
  /** Нормализованные факты по ID: сводка с индивидуальными суммами платежей. */
  summaries: Record<string, OrderSummary>;
  /** Дополнение карточки и история платежей по ID. */
  details: Record<string, OrderDetail>;
  /** Результаты запросов списка как упорядоченные ID. */
  pages: Record<string, string[]>;
  /** Признак следующей страницы по ключу выборки. */
  hasMore: Record<string, boolean>;
  /** Состояние ключей запросов. */
  queries: Record<string, QueryMeta>;
  /** Варианты быстрого поиска клиентов по ключу поиска. */
  clientOptions: Record<string, ClientOption[]>;
  /** Варианты быстрого поиска изделий по ключу поиска. */
  productOptions: Record<string, ProductOption[]>;
  /** Типизированный снимок настроек. */
  settings: SettingsValues;
  /** Загружен ли штатный снимок настроек. */
  settingsLoaded: boolean;
  /** Выходные дни календаря по ключу выборки: отсортированные даты месяца. */
  holidays: Record<string, DateOnly[]>;
  /** Один локальный сегодняшний день для всех селекторов. */
  today: DateOnly;
  /** Растёт на каждой публикации данных: маркер актуальной ревизии. */
  dataRevision: number;
  /** Счётчик отброшенных устаревших чтений (для проверок и наблюдаемости). */
  droppedReads: number;
}

/** Селекторы над состоянием: единая точка денежных представлений. */
export interface OrdersSelectors {
  /** Заказы «Сегодня» по текущему дню стора. */
  todayOrders(state: OrdersStoreState): OrderSummary[];
  /** Строки обычного списка «Заказы» по фильтрам. */
  orderList(state: OrdersStoreState, filters?: OrderFilters): OrderSummary[];
  /** Строки месячной выборки календаря. */
  calendarOrders(state: OrdersStoreState, month: DateOnly): OrderSummary[];
  /** Множество выходных дней месяца для подсветки сетки. */
  calendarHolidays(state: OrdersStoreState, month: DateOnly): ReadonlySet<DateOnly>;
  /** Сводка заказа по ID из общего снимка. */
  orderSummary(state: OrdersStoreState, id: string): OrderSummary | undefined;
  /** Полная карточка по ID, если она загружена. */
  orderDetail(state: OrdersStoreState, id: string): OrderDetail | undefined;
  /** Единый баланс заказа на текущий день. */
  orderBalance(state: OrdersStoreState, id: string): OrderBalance | undefined;
  /** Остаток к оплате по заказу на текущий день (0 при отсутствии данных). */
  orderDueToday(state: OrdersStoreState, id: string): number;
  /** Есть ли следующая страница у выборки фильтров. */
  hasMore(state: OrdersStoreState, filters?: OrderFilters): boolean;
  /** Метаданные ключа запроса. */
  queryMeta(state: OrdersStoreState, key: string): QueryMeta | undefined;
  /** Устарел ли ключ запроса и ждёт перечитывания. */
  isQueryStale(state: OrdersStoreState, key: string): boolean;
}

/** Действия стора. */
export interface OrdersStoreActions {
  /** Устанавливает локальный сегодняшний день и переоценивает «Сегодня». */
  setToday(day: DateOnly): void;

  /** Загружает (при необходимости) полную карточку по требованию. */
  loadOrder(id: string, options?: { force?: boolean }): Promise<void>;
  /** Загружает выборку списка заказов по фильтрам и ключу. */
  loadOrders(filters?: OrderFilters, options?: { key?: string; force?: boolean }): Promise<void>;
  /** Загружает активные заказы со сроком до завтра («Сегодня»). */
  loadToday(day?: DateOnly, options?: { force?: boolean }): Promise<void>;
  /** Загружает активные заказы месяца (календарь). */
  loadCalendar(month: DateOnly, options?: { force?: boolean }): Promise<void>;
  /** Загружает варианты поиска клиентов. */
  searchClients(query: string, limit?: number): Promise<void>;
  /** Создаёт клиента и обновляет варианты поиска. */
  createClient(input: CreateClientInput): Promise<ClientOption>;
  /** Загружает варианты поиска изделий. */
  searchProducts(query: string, limit?: number): Promise<void>;
  /** Создаёт изделие и обновляет варианты поиска. */
  createProduct(input: CreateProductInput): Promise<ProductOption>;
  /** Загружает штатный снимок настроек. */
  loadSettings(options?: { force?: boolean }): Promise<void>;
  /** Загружает выходные дни месяца видимой сетки календаря. */
  loadHolidays(month: DateOnly, options?: { force?: boolean }): Promise<void>;
  /** Ставит или снимает выходной день; инвалидирует только выборку выходных. */
  setHoliday(date: DateOnly, isHoliday: boolean): Promise<void>;

  /** Создаёт заказ и публикует факт и детали одним обновлением. */
  createOrder(input: CreateOrderInput): Promise<OrderDetail>;
  /** Добавляет доплату и заменяет снимок карточки. */
  addPayment(orderId: string, input: AddPaymentInput): Promise<OrderDetail>;
  /** Меняет статус и инвалидирует выборки, зависящие от членства. */
  changeStatus(orderId: string, input: ChangeStatusInput): Promise<OrderDetail>;
  /** Редактирует заказ и инвалидирует выборки, зависящие от членства. */
  updateOrder(orderId: string, input: UpdateOrderInput): Promise<OrderDetail>;
  /** Записывает настройку и обновляет общий снимок. */
  setSetting(key: SettingsKey, value: SettingsValues[SettingsKey]): Promise<void>;

  /** Селекторы над состоянием. */
  selectors: OrdersSelectors;
}

/** Полный API стора: состояние Zustand плюс действия. */
export type OrdersStoreApi = StoreApi<OrdersStoreState> & OrdersStoreActions;

/** Ключ карточки в `queries`. */
function orderKey(id: string): string {
  return `order|${id}`;
}

/** Ключ штатного снимка настроек. */
const SETTINGS_KEY = 'settings';

/** Префиксы выборок, зависящих от членства (статус, срок, период, страница). */
const MEMBERSHIP_PREFIXES = ['orders|', TODAY_KEY_PREFIX, 'calendar|'] as const;

/** Сводит полную карточку к сводке — тому же входу `BalanceOrder`. */
export function summaryFromDetail(detail: OrderDetail): OrderSummary {
  return {
    id: detail.id,
    status: detail.status,
    clientId: detail.clientId,
    clientName: detail.client?.name ?? '',
    clientArchived: detail.client?.archived ?? false,
    dueDate: detail.dueDate,
    dueTime: detail.dueTime,
    fulfillment: detail.fulfillment,
    itemsAmount: detail.itemsAmount,
    discount: detail.discount,
    deliveryCost: detail.delivery.cost,
    totalAmount: detail.totalAmount,
    payments: detail.payments.map((payment) => ({ amount: payment.amount })),
  };
}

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

/** Удаляет значения всех ключей с указанными префиксами. */
function dropByPrefixes<T>(
  record: Record<string, T>,
  prefixes: readonly string[],
): Record<string, T> {
  const next: Record<string, T> = {};

  for (const key of Object.keys(record)) {
    if (!prefixes.some((prefix) => key.startsWith(prefix))) {
      const value = record[key];
      if (value !== undefined) next[key] = value;
    }
  }

  return next;
}

/**
 * Создаёт стор над сервисом (БД + репозитории + внедрённые `deps`).
 *
 * Все чтения идут через `service`, поэтому в тестах достаточно передать сервис
 * над `node:sqlite` — запросы, ключи и инвалидация проверяются без устройства.
 */
export function createOrdersStore(service: OrdersService): OrdersStoreApi {
  const store = createStore<OrdersStoreState>(() => ({
    summaries: {},
    details: {},
    pages: {},
    hasMore: {},
    queries: {},
    clientOptions: {},
    productOptions: {},
    settings: {} as SettingsValues,
    settingsLoaded: false,
    holidays: {},
    today: '',
    dataRevision: 0,
    droppedReads: 0,
  }));

  let requestSeq = 0;
  const nextRequestId = () => {
    requestSeq += 1;
    return requestSeq;
  };

  // Последовательность быстрых поисков справочников: ответ на устаревший
  // запрос не должен перезаписать более свежий (защита от запоздавших ответов).
  let clientSearchSeq = 0;
  let productSearchSeq = 0;

  /** Текущее состояние стора. */
  const state = (): OrdersStoreState => store.getState();

  /** Метаданные ключа запроса. */
  const queryMeta = (key: string): QueryMeta | undefined => state().queries[key];

  /** Устанавливает состояние ключа запроса, сохраняя прочие ключи. */
  const setQuery = (key: string, meta: QueryMeta): void => {
    store.setState((prev) => ({ queries: { ...prev.queries, [key]: meta } }));
  };

  /** Регистрирует отброшенное устаревшее чтение. */
  const markDropped = (): void => {
    store.setState((prev) => ({ droppedReads: prev.droppedReads + 1 }));
  };

  /** Общая загрузка выборки списка: дедупликация, устаревание, публикация. */
  async function loadList(
    filters: OrderFilters,
    key: string,
    options: { force?: boolean },
  ): Promise<void> {
    const meta = queryMeta(key);
    const stale = meta?.stale === true;
    const hasData = state().pages[key] !== undefined;

    // Дедупликация одновременных чтений по ключу.
    if (meta?.status === 'loading' && options.force !== true) return;
    // Свежие данные не перечитываем; устаревшие — перечитываем сразу.
    if (hasData && !stale && options.force !== true) return;

    const requestId = nextRequestId();
    setQuery(key, { status: 'loading', stale: false, requestId });

    let page: OrderPage;
    try {
      page = await service.orders.list(filters);
    } catch (error) {
      setQuery(key, { status: 'error', stale: true, error, requestId });
      return;
    }

    // Ответ прежней ревизии/БД не применяется: инвалидация уже пометила ключ
    // устаревшим, поэтому новый набор ID может быть неточным. Признак
    // устаревания сохраняем — активный экран перечитает данные.
    if (queryMeta(key)?.stale === true) {
      setQuery(key, { status: 'ready', stale: true, requestId });
      markDropped();
      return;
    }

    store.setState((prev) => {
      const summaries = { ...prev.summaries };
      for (const row of page.rows) summaries[row.id] = row;

      return {
        summaries,
        pages: { ...prev.pages, [key]: page.rows.map((row) => row.id) },
        hasMore: { ...prev.hasMore, [key]: page.hasMore },
        queries: { ...prev.queries, [key]: { status: 'ready', stale: false, requestId } },
      };
    });
  }

  /** Публикация заказа после commit: факты, детали, ревизия и инвалидация. */
  function publish(
    detail: OrderDetail,
    scope: { membership?: boolean; todayGroups?: boolean },
  ): void {
    store.setState((prev) => {
      const membership = scope.membership === true;
      const todayGroups = scope.todayGroups === true;

      const prefixes = membership ? MEMBERSHIP_PREFIXES : todayGroups ? [TODAY_KEY_PREFIX] : [];

      return {
        summaries: { ...prev.summaries, [detail.id]: summaryFromDetail(detail) },
        details: { ...prev.details, [detail.id]: detail },
        queries: prefixes.length > 0 ? invalidateByPrefixes(prev.queries, prefixes) : prev.queries,
        hasMore: prefixes.length > 0 ? dropByPrefixes(prev.hasMore, prefixes) : prev.hasMore,
        dataRevision: prev.dataRevision + 1,
      };
    });
  }

  /** Загружает карточку по требованию. */
  async function loadOrder(id: string, options: { force?: boolean } = {}): Promise<void> {
    const key = orderKey(id);
    const meta = queryMeta(key);
    const stale = meta?.stale === true;
    const cached = state().details[id] !== undefined;

    if (meta?.status === 'loading' && options.force !== true) return;
    if (cached && !stale && options.force !== true) return;

    const requestId = nextRequestId();
    setQuery(key, { status: 'loading', stale: false, requestId });

    let detail: OrderDetail | null;
    try {
      detail = await service.orders.getById(id);
    } catch (error) {
      setQuery(key, { status: 'error', stale: true, error, requestId });
      return;
    }

    if (queryMeta(key)?.stale === true) {
      setQuery(key, { status: 'ready', stale: true, requestId });
      markDropped();
      return;
    }

    // Отсутствие заказа — не ошибка: экран покажет «Заказ не найден».
    if (detail === null) {
      setQuery(key, { status: 'ready', stale: false, requestId });
      return;
    }

    store.setState((prev) => ({
      details: { ...prev.details, [id]: detail },
      queries: { ...prev.queries, [key]: { status: 'ready', stale: false, requestId } },
    }));
  }

  const selectors: OrdersSelectors = {
    todayOrders(current) {
      const ids = current.pages[todayQueryKey(current.today)] ?? [];
      return ids
        .map((id) => current.summaries[id] ?? detailSummary(current, id))
        .filter((row): row is OrderSummary => row !== undefined);
    },
    orderList(current, filters = {}) {
      const ids = current.pages[ordersQueryKey(filters)] ?? [];
      return ids
        .map((id) => current.summaries[id] ?? detailSummary(current, id))
        .filter((row): row is OrderSummary => row !== undefined);
    },
    calendarOrders(current, month) {
      const ids = current.pages[calendarQueryKey(month)] ?? [];
      return ids
        .map((id) => current.summaries[id] ?? detailSummary(current, id))
        .filter((row): row is OrderSummary => row !== undefined);
    },
    calendarHolidays(current, month) {
      const dates = current.holidays[holidaysQueryKey(month)] ?? [];
      return new Set(dates);
    },
    orderSummary(current, id) {
      return current.summaries[id] ?? detailSummary(current, id);
    },
    orderDetail(current, id) {
      return current.details[id];
    },
    orderBalance(current, id) {
      const summary = current.summaries[id] ?? detailSummary(current, id);
      if (summary === undefined) return undefined;
      return calculateOrderBalance(summary, current.today);
    },
    orderDueToday(current, id) {
      const summary = current.summaries[id] ?? detailSummary(current, id);
      if (summary === undefined) return 0;
      return calculateOrderBalance(summary, current.today).due;
    },
    hasMore(current, filters = {}) {
      return current.hasMore[ordersQueryKey(filters)] === true;
    },
    queryMeta(current, key) {
      return current.queries[key];
    },
    isQueryStale(current, key) {
      return current.queries[key]?.stale === true;
    },
  };

  // Селекторы описаны отдельно, чтобы их можно было применять и как чистые
  // функции над состоянием (в тестах), и через `store.getState()`.
  function detailSummary(current: OrdersStoreState, id: string): OrderSummary | undefined {
    const detail = current.details[id];
    return detail === undefined ? undefined : summaryFromDetail(detail);
  }

  const api = store as unknown as OrdersStoreApi;

  api.selectors = selectors;

  api.setToday = (day) => {
    if (state().today === day) return;
    store.setState((prev) => ({
      today: day,
      // Баланс и подписи сроков переоцениваются у всех экранов (селекторы
      // читают `state.today`); дневные выборки помечаются устаревшими, чтобы
      // «Сегодня» сменил ключ диапазона и перечитал набор кандидатов.
      queries: invalidateByPrefixes(prev.queries, [TODAY_KEY_PREFIX]),
    }));
  };

  api.loadOrders = (filters = {}, options = {}) =>
    loadList(filters, options.key ?? ordersQueryKey(filters), options);

  api.loadToday = (day, options = {}) => {
    const target = day ?? state().today;
    return loadList(todayFilters(target), todayQueryKey(target), options);
  };

  api.loadCalendar = (month, options = {}) =>
    loadList(calendarFilters(month), calendarQueryKey(month), options);

  api.loadOrder = loadOrder;

  api.searchClients = async (query, limit = DEFAULT_OPTION_LIMIT) => {
    const key = clientsQueryKey(query, limit);
    clientSearchSeq += 1;
    const seq = clientSearchSeq;

    const options = await service.clients.search(query, limit);

    // Запоздавший ответ более раннего поиска не применяется.
    if (seq !== clientSearchSeq) {
      markDropped();
      return;
    }

    store.setState((prev) => ({
      clientOptions: { ...prev.clientOptions, [key]: options },
    }));
  };

  api.createClient = async (input) => {
    const option = await service.clients.create(input);

    // Обновляем варианты соответствующего поиска и сразу выбираем запись.
    // Заказы не инвалидируются до сохранения самого заказа.
    store.setState((prev) => {
      const clientOptions = dropByPrefixes(prev.clientOptions, ['clients|']);
      clientOptions[clientsQueryKey(option.name, DEFAULT_OPTION_LIMIT)] = [option];
      return { clientOptions };
    });

    return option;
  };

  api.searchProducts = async (query, limit = DEFAULT_OPTION_LIMIT) => {
    const key = productsQueryKey(query, limit);
    productSearchSeq += 1;
    const seq = productSearchSeq;

    const options = await service.products.search(query, limit);

    if (seq !== productSearchSeq) {
      markDropped();
      return;
    }

    store.setState((prev) => ({
      productOptions: { ...prev.productOptions, [key]: options },
    }));
  };

  api.createProduct = async (input) => {
    const option = await service.products.create(input);

    store.setState((prev) => {
      const productOptions = dropByPrefixes(prev.productOptions, ['products|']);
      productOptions[productsQueryKey(option.name, DEFAULT_OPTION_LIMIT)] = [option];
      return { productOptions };
    });

    return option;
  };

  api.loadSettings = async (options = {}) => {
    const meta = queryMeta(SETTINGS_KEY);
    if (meta?.status === 'loading' && options.force !== true) return;
    if (state().settingsLoaded && options.force !== true) return;

    const requestId = nextRequestId();
    setQuery(SETTINGS_KEY, { status: 'loading', stale: false, requestId });

    try {
      const snapshot = await service.settings.readSnapshot();
      store.setState({
        settings: snapshot.values,
        settingsLoaded: true,
        queries: {
          ...state().queries,
          [SETTINGS_KEY]: { status: 'ready', stale: false, requestId },
        },
      });
    } catch (error) {
      setQuery(SETTINGS_KEY, { status: 'error', stale: true, error, requestId });
    }
  };

  api.setSetting = async (key, value) => {
    await service.settings.set(key, value);

    // После записи настройки обновляется общий снимок и переоцениваются
    // зависимые представления, без перечитывания заказов.
    const snapshot = await service.settings.readSnapshot();
    store.setState({ settings: snapshot.values, settingsLoaded: true });
  };

  /** Общая загрузка выходных месяца: дедупликация, устаревание, публикация. */
  async function loadHolidaysImpl(month: DateOnly, options: { force?: boolean }): Promise<void> {
    const key = holidaysQueryKey(month);
    const meta = queryMeta(key);
    const stale = meta?.stale === true;
    const hasData = state().holidays[key] !== undefined;

    if (meta?.status === 'loading' && options.force !== true) return;
    if (hasData && !stale && options.force !== true) return;

    const requestId = nextRequestId();
    setQuery(key, { status: 'loading', stale: false, requestId });

    let dates: DateOnly[];
    try {
      dates = await service.calendarHolidays.list(calendarHolidaysRange(month));
    } catch (error) {
      setQuery(key, { status: 'error', stale: true, error, requestId });
      return;
    }

    // Ответ прежней ревизии после мутации не применяется: ключ помечен
    // устаревшим, активный экран перечитает выборку.
    if (queryMeta(key)?.stale === true) {
      setQuery(key, { status: 'ready', stale: true, requestId });
      markDropped();
      return;
    }

    store.setState((prev) => ({
      holidays: { ...prev.holidays, [key]: dates },
      queries: { ...prev.queries, [key]: { status: 'ready', stale: false, requestId } },
    }));
  }

  api.loadHolidays = (month, options = {}) => loadHolidaysImpl(month, options);

  api.setHoliday = async (date, isHoliday) => {
    if (isHoliday) {
      await service.calendarHolidays.add(date);
    } else {
      await service.calendarHolidays.remove(date);
    }

    // Инвалидируется только выборка выходных (§6.4): заказы и настройки не
    // перечитываются. Все загруженные месяцы помечаются устаревшими, а месяц
    // изменённой даты перечитывается сразу, если он уже в кэше.
    store.setState((prev) => ({
      queries: invalidateByPrefixes(prev.queries, [CALENDAR_HOLIDAYS_KEY_PREFIX]),
    }));

    const month = startOfMonthDateOnly(date);
    const monthKey = holidaysQueryKey(month);
    if (state().holidays[monthKey] !== undefined || queryMeta(monthKey) !== undefined) {
      await loadHolidaysImpl(month, { force: true });
    }
  };

  api.createOrder = async (input) => {
    const created = await service.orders.create(input);
    publish(created, { membership: true });
    return created;
  };

  api.addPayment = async (orderId, input) => {
    const result = await service.payments.add(orderId, input);
    // Снимок карточки и история заменяются. Результаты фильтров по статусу и
    // периоду и состав календаря не меняются; «Сегодня» пересобирает группы
    // и итог из тех же ID кандидатов, поэтому помечаются только дневные выборки.
    publish(result.order, { todayGroups: true });
    return result.order;
  };

  api.changeStatus = async (orderId, input) => {
    const updated = await service.orders.changeStatus(orderId, input);
    // Членство может измениться: статус добавляет/убирает ID в подборках
    // «Сегодня», месячной выборке и страницах «Заказов».
    publish(updated, { membership: true });
    return updated;
  };

  api.updateOrder = async (orderId, input) => {
    const updated = await service.orders.update(orderId, input);
    // Срок и суммы входят в состав выборок и в порядок сортировки, поэтому
    // членство может измениться — как при смене статуса.
    publish(updated, { membership: true });
    return updated;
  };

  return api;
}
