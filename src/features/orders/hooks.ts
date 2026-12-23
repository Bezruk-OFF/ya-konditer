/**
 * React-хуки чтения и мутаций заказов.
 *
 * Хуки — тонкая обёртка над React-независимым стором ([`store.ts`](store.ts)):
 * подписка на общее состояние, запуск чтений по требованию и доступ к
 * селекторам денег. Вся арифметика и правила инвалидации живут в сторе, поэтому
 * проверяются Node-тестами без устройства; здесь — только жизненный цикл React.
 *
 * Ключевые правила §4 `plans/STAGE-2-ORDERS.md`:
 *
 * - хуки подписываются на общее состояние, а карточка грузит полную модель
 *   по требованию (`useOrder`);
 * - день обновляется у ближайшей **местной** полуночи и при возврате
 *   приложения на передний план; при смене дня «Сегодня» меняет ключ диапазона,
 *   а баланс и подписи сроков переоцениваются для всех экранов;
 * - мутации идут через стор, а защита от повторного submit действует в
 *   обработчике и на кнопке (`busy`).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useStore } from 'zustand';

import { today as localToday } from '@/lib/dates';
import type { DateOnly } from '@/lib/dates';

import type {
  AddPaymentInput,
  ChangeStatusInput,
  CreateOrderInput,
  OrderFilters,
  UpdateOrderInput,
} from '@/data/repositories/shared';
import type { ClientOption, CreateClientInput } from '@/data/repositories/clients';
import type { CreateProductInput, ProductOption } from '@/data/repositories/products';
import type { SettingsKey, SettingsValues } from '@/data/settings';
import type { ThemeMode, ThemeScheme } from '@/domain/theme';

import { useOrdersService, useOrdersStore } from './CompositionProvider';
import { calendarQueryKey, holidaysQueryKey, ordersQueryKey, todayQueryKey } from './keys';
import type { OrdersStoreState } from './store';

/** Метаданные ключа запроса плюс удобные флаги для экрана. */
export interface QueryInfo {
  isLoading: boolean;
  isStale: boolean;
  isError: boolean;
  error: unknown;
}

/** Приводит метаданные ключа к флагам для интерфейса. */
function queryInfo(state: OrdersStoreState, key: string): QueryInfo {
  const meta = state.queries[key];
  return {
    isLoading: meta?.status === 'loading',
    isStale: meta?.stale === true,
    isError: meta?.status === 'error',
    error: meta?.error,
  };
}

/** Сколько миллисекунд осталось до ближайшей местной полуночи. */
function msUntilNextLocalMidnight(from: Date): number {
  const next = new Date(from);
  next.setHours(24, 0, 0, 0);
  return next.getTime() - from.getTime();
}

/**
 * Один локальный сегодняшний день для всех селекторов.
 *
 * Обновляется у ближайшей местной полуночи и при возврате приложения на
 * передний план — как требует §4. Значение переживает фоновый режим: таймер
 * может не сработать, но при `active` день синхронизируется заново.
 */
export function useToday(): DateOnly {
  const api = useOrdersStore();
  const day = useStore(api, (state) => state.today);

  useEffect(() => {
    const sync = () => api.setToday(localToday());

    // Синхронизируем сразу: при холодном старте могла смениться дата.
    sync();

    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      timer = setTimeout(
        () => {
          sync();
          schedule();
        },
        Math.max(1_000, msUntilNextLocalMidnight(new Date())),
      );
    };
    schedule();

    const subscription = AppState.addEventListener('change', (status) => {
      if (status === 'active') sync();
    });

    return () => {
      clearTimeout(timer);
      subscription.remove();
    };
  }, [api]);

  return day;
}

/** Активные заказы «Сегодня»: три секции строит компонент из готовых балансов. */
export function useTodayOrders() {
  const api = useOrdersStore();
  const day = useToday();
  const state = useStore(api, (current) => current);

  useEffect(() => {
    void api.loadToday(day);
  }, [api, day]);

  const reload = useCallback(() => api.loadToday(day, { force: true }), [api, day]);
  const rows = useMemo(() => api.selectors.todayOrders(state), [api, state]);

  return {
    rows,
    ...queryInfo(state, todayQueryKey(day)),
    reload,
  };
}

/** Активные заказы месяца для календаря; месячный результат группируется по дням. */
export function useCalendarOrders(month: DateOnly) {
  const api = useOrdersStore();
  const state = useStore(api, (current) => current);
  const key = calendarQueryKey(month);

  useEffect(() => {
    void api.loadCalendar(month);
  }, [api, month]);

  const reload = useCallback(() => api.loadCalendar(month, { force: true }), [api, month]);
  const rows = useMemo(() => api.selectors.calendarOrders(state, month), [api, state, month]);

  return {
    rows,
    ...queryInfo(state, key),
    reload,
  };
}

/**
 * Выходные дни месяца видимой сетки календаря (правка №2 EDIT-7, §6.4).
 *
 * Возвращает готовое множество дат для подсветки — `ReadonlySet<DateOnly>`,
 * как слой значимых дат. Чтение идёт по месяцу сетки; при монтировании выборка
 * загружается, при мутации `useToggleCalendarHoliday` помечается устаревшей и
 * перечитывается стором.
 */
export function useCalendarHolidays(month: DateOnly): ReadonlySet<DateOnly> {
  const api = useOrdersStore();
  const state = useStore(api, (current) => current);
  const key = holidaysQueryKey(month);

  useEffect(() => {
    void api.loadHolidays(month);
  }, [api, month]);

  // Мемоизация зависит от ключа выборки: смена дня внутри месяца ключ не меняет.
  return useMemo(
    () => api.selectors.calendarHolidays(state, month),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [api, state, key],
  );
}

/** Список «Заказы» по фильтрам; в ключ входят фильтры и страница. */
export function useOrders(filters: OrderFilters = {}) {
  const api = useOrdersStore();
  const state = useStore(api, (current) => current);
  const key = ordersQueryKey(filters);

  // Запускаем чтение по зависимости от ключа, а не от объекта фильтров:
  // новый объект с теми же значениями не должен вызывать повторный запрос.
  useEffect(() => {
    void api.loadOrders(filters);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, key]);

  const reload = useCallback(() => api.loadOrders(filters, { force: true }), [api, filters]);
  const rows = useMemo(() => api.selectors.orderList(state, filters), [api, state, filters]);
  const hasMore = useMemo(() => api.selectors.hasMore(state, filters), [api, state, filters]);

  return {
    rows,
    hasMore,
    ...queryInfo(state, key),
    reload,
  };
}

/** Полная карточка заказа: загружается по требованию по ID. */
export function useOrder(id: string | undefined) {
  const api = useOrdersStore();
  const state = useStore(api, (current) => current);

  useEffect(() => {
    if (id === undefined || id === '') return;
    void api.loadOrder(id);
  }, [api, id]);

  const reload = useCallback(() => {
    if (id === undefined || id === '') return Promise.resolve();
    return api.loadOrder(id, { force: true });
  }, [api, id]);

  const detail = id === undefined ? undefined : state.details[id];
  const key = id === undefined ? '' : `order|${id}`;

  return {
    detail,
    ...(key === ''
      ? { isLoading: false, isStale: false, isError: false, error: undefined }
      : queryInfo(state, key)),
    reload,
  };
}

/** Единый баланс заказа на текущий день: одна формула для всех представлений. */
export function useOrderBalance(id: string | undefined) {
  const api = useOrdersStore();
  const state = useStore(api, (current) => current);

  return useMemo(() => {
    if (id === undefined) return undefined;
    return api.selectors.orderBalance(state, id);
  }, [api, state, id]);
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

/** Создание заказа через общий координатор; публикует карточку и инвалидирует подборки. */
export function useCreateOrder() {
  const api = useOrdersStore();
  const run = useCallback((input: CreateOrderInput) => api.createOrder(input), [api]);
  return useMutation(run);
}

/** Доплата: заменяет снимок карточки и историю, «Сегодня» пересобирает группы. */
export function useAddPayment() {
  const api = useOrdersStore();
  const run = useCallback(
    (orderId: string, input: AddPaymentInput) => api.addPayment(orderId, input),
    [api],
  );
  return useMutation(run);
}

/** Смена статуса: инвалидирует выборки, зависящие от членства. */
export function useChangeOrderStatus() {
  const api = useOrdersStore();
  const run = useCallback(
    (orderId: string, input: ChangeStatusInput) => api.changeStatus(orderId, input),
    [api],
  );
  return useMutation(run);
}

/** Редактирование заказа: инвалидирует выборки, зависящие от членства. */
export function useUpdateOrder() {
  const api = useOrdersStore();
  const run = useCallback(
    (orderId: string, input: UpdateOrderInput) => api.updateOrder(orderId, input),
    [api],
  );
  return useMutation(run);
}

/** Пометка/снятие выходного дня: инвалидирует только выборку выходных. */
export function useToggleCalendarHoliday() {
  const api = useOrdersStore();
  const run = useCallback(
    (date: DateOnly, isHoliday: boolean) => api.setHoliday(date, isHoliday),
    [api],
  );
  return useMutation(run);
}

/** Штатный снимок настроек и статус его загрузки. */
export function useSettings() {
  const api = useOrdersStore();
  const state = useStore(api, (current) => current);

  useEffect(() => {
    void api.loadSettings();
  }, [api]);

  const reload = useCallback(() => api.loadSettings({ force: true }), [api]);

  return {
    values: state.settings,
    loaded: state.settingsLoaded,
    ...queryInfo(state, 'settings'),
    reload,
  };
}

/** Одно значение настройки с гарантированным дефолтом снимка. */
export function useSetting<K extends SettingsKey>(key: K): SettingsValues[K] {
  const { values } = useSettings();
  return values[key];
}

/**
 * Режим темы и светлая схема из снимка настроек (правка №3).
 *
 * Тонкая типизированная обёртка над [`useSetting`](hooks.ts:…): даёт узкие типы
 * `ThemeMode`/`ThemeScheme` и один подписанный флаг загрузки, чтобы экран
 * профиля и `ThemeProvider` не читали настройки напрямую (§2 п. 2 EDIT-8).
 * Запись — через [`useSetTheme()`](hooks.ts:…), без второй копии источника.
 */
export function useThemeSettings(): {
  mode: ThemeMode;
  scheme: ThemeScheme;
  loaded: boolean;
} {
  const { values, loaded } = useSettings();
  return { mode: values.theme_mode, scheme: values.theme_scheme, loaded };
}

/**
 * Запись режима и/или светлой схемы темы (правка №3).
 *
 * Оборачивает `api.setSetting` без новой логики: снимок настроек обновляется
 * сразу, поэтому `ThemeProvider` перекрашивает приложение без перезапуска.
 * Ошибка записи пробрасывается наверх (экран профиля показывает сообщение и
 * не сбрасывает выбор, §4.4 EDIT-8).
 */
export function useSetTheme(): {
  setMode: (mode: ThemeMode) => Promise<void>;
  setScheme: (scheme: ThemeScheme) => Promise<void>;
} {
  const api = useOrdersStore();

  const setMode = useCallback((mode: ThemeMode) => api.setSetting('theme_mode', mode), [api]);
  const setScheme = useCallback(
    (scheme: ThemeScheme) => api.setSetting('theme_scheme', scheme),
    [api],
  );

  return { setMode, setScheme };
}

/** Поиск клиентов и быстрое создание с обновлением вариантов. */
export function useClientOptions() {
  const api = useOrdersStore();
  const state = useStore(api, (current) => current);
  const search = useCallback(
    (query: string, limit?: number) => api.searchClients(query, limit),
    [api],
  );
  const create = useCallback(
    (input: CreateClientInput): Promise<ClientOption> => api.createClient(input),
    [api],
  );
  return { options: state.clientOptions, search, create };
}

/** Поиск изделий и быстрое создание с обновлением вариантов. */
export function useProductOptions() {
  const api = useOrdersStore();
  const state = useStore(api, (current) => current);
  const search = useCallback(
    (query: string, limit?: number) => api.searchProducts(query, limit),
    [api],
  );
  const create = useCallback(
    (input: CreateProductInput): Promise<ProductOption> => api.createProduct(input),
    [api],
  );
  return { options: state.productOptions, search, create };
}

/**
 * Запрос разрешения ОС на напоминания о заказах (этап 6, §8.4; правка №6).
 *
 * Глобального переключателя `order_reminders_enabled` больше нет: per-order
 * настройка живёт в карточке заказа. Хук отдаёт **императивный** запрос
 * разрешения без хранения его состояния: состояние ОС не читается заранее
 * (правка №9, EDIT-9 §3 п. 1). Разрешение запрашивается в момент первого
 * включения напоминания в карточке; повторные включения ОС гасит сама.
 * Запрос фиксирует `order_reminders_prompted` (отличает «отклонил ранее» от
 * «ещё не спрашивали»).
 *
 * ПЕРЕСМОТР (правка №9, EDIT-9 РЕВИЗИЯ 2, §3.5, §6.3). РЕВИЗИЯ 1 добавляла
 * чтение фактического состояния при монтировании (`getPermissionState`) и
 * поле `permissionGranted`. Решение откачено: состояние разрешения — не
 * отдельная UI-сущность, а побочный эффект включения напоминания. Возврат к
 * контракту этапа 6: императивный `requestPermission` и запись флага
 * `order_reminders_prompted`.
 */
export function useOrderReminders(): {
  busy: boolean;
  requestPermission: () => Promise<boolean>;
} {
  const service = useOrdersService();
  const api = useOrdersStore();
  const [busy, setBusy] = useState(false);

  const requestPermission = useCallback(async (): Promise<boolean> => {
    setBusy(true);
    try {
      const granted = await service.reminders.requestPermission();
      // Флаг «разрешение запрашивалось» сохраняется при первом включении.
      await api.setSetting('order_reminders_prompted', true);
      return granted;
    } finally {
      setBusy(false);
    }
  }, [api, service]);

  return { busy, requestPermission };
}
