/**
 * React-хуки клиентского слоя (этап 3).
 *
 * Тонкая обёртка над React-независимым кэшем ([`store.ts`](store.ts)): подписка
 * на общее состояние, запуск чтений по требованию, перечитывание устаревших
 * выборок и защита от повторного submit. Правила сборки строк и инвалидации
 * живут в чистом модуле и покрыты Node-тестами — здесь только жизненный цикл
 * React.
 *
 * Производный статус берётся из общего «сегодня» заказов ([`useToday`](../orders/hooks.ts)):
 * смена местного дня переоценивает статус без повторного чтения (§3, решение №11).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from 'zustand';

import type {
  ClientAddressView,
  CreateAddressInput,
  UpdateAddressInput,
} from '@/data/repositories/addresses';
import type {
  ClientDetail,
  ClientSignificantDateEntry,
  ClientSignificantDateView,
} from '@/data/repositories/clients';
import type { PresetRenameResult, PresetSuggestion } from '@/data/repositories/presets';
import { useSetting, useToday } from '@/features/orders/hooks';

import { useClientsService, useClientsStore } from './CompositionProvider';
import { selectClientRows } from './clientsList';
import type { ClientRow } from './clientsList';
import { applyClientPlan } from './clientWrite';
import type { ClientWriteResult } from './clientWrite';
import type { ClientDraft } from './clientDraft';
import { planClientWrite } from './clientDraft';
import {
  CLIENTS_LIST_KEY,
  CLIENTS_ORDERS_KEY,
  CLIENTS_SIGNIFICANT_DATES_KEY,
  clientsPresetRowsKey,
  clientAddressesKey,
  clientKey,
} from './keys';
import type { PresetKind } from './keys';
import type { ClientsStoreState } from './store';

/** Метаданные ключа запроса, приведённые к флагам экрана. */
export interface QueryInfo {
  isLoading: boolean;
  isStale: boolean;
  isError: boolean;
  error: unknown;
}

/** Приводит метаданные ключа к флагам интерфейса. */
function queryInfo(state: ClientsStoreState, key: string): QueryInfo {
  const meta = state.queries[key];
  return {
    isLoading: meta?.status === 'loading',
    isStale: meta?.stale === true,
    isError: meta?.status === 'error',
    error: meta?.error,
  };
}

/**
 * Список клиентов с фильтром поиска.
 *
 * Три независимых чтения — агрегаты, телефоны и заказы — дедуплицируются по
 * своим ключам, поэтому повторные входы на экран не бьют по базе. Поиск
 * пересчитывается на каждую смену строки; пустая строка сбрасывает фильтр.
 */
export function useClients(query = '') {
  const api = useClientsStore();
  const state = useStore(api, (current) => current);
  const today = useToday();

  useEffect(() => {
    void api.loadList();
    void api.loadOptions();
    void api.loadOrders();
  }, [api]);

  useEffect(() => {
    void api.search(query);
  }, [api, query]);

  const reload = useCallback(async () => {
    await Promise.all([
      api.loadList({ force: true }),
      api.loadOptions({ force: true }),
      api.loadOrders({ force: true }),
      api.search(query, { force: true }),
    ]);
  }, [api, query]);

  const rows = useMemo<ClientRow[]>(
    () =>
      selectClientRows(state.list, state.options, state.ordersByClient, state.matchedIds, today),
    [state.list, state.options, state.ordersByClient, state.matchedIds, today],
  );

  const listInfo = queryInfo(state, CLIENTS_LIST_KEY);
  const ordersInfo = queryInfo(state, CLIENTS_ORDERS_KEY);
  const stale = listInfo.isStale || ordersInfo.isStale;

  // Устаревание после изменений заказов (решение №11): перечитываем выборки.
  useEffect(() => {
    if (stale) void reload();
  }, [stale, reload]);

  return {
    rows,
    isLoading: listInfo.isLoading && state.list.length === 0,
    isStale: stale,
    isError: listInfo.isError,
    error: listInfo.error,
    reload,
  };
}

/** Полная карточка клиента: чтение по требованию по ID. */
export function useClientDetail(id: string | undefined) {
  const api = useClientsStore();
  const state = useStore(api, (current) => current);
  const today = useToday();
  const validId = id === undefined || id === '' ? null : id;

  useEffect(() => {
    if (validId === null) return;
    void api.loadDetail(validId);
    void api.loadAddresses(validId);
  }, [api, validId]);

  const reload = useCallback(async () => {
    if (validId === null) return;
    await api.refreshClient(validId);
    await api.loadAddresses(validId, { force: true });
  }, [api, validId]);

  const info =
    validId === null
      ? { isLoading: false, isStale: false, isError: false, error: undefined }
      : queryInfo(state, clientKey(validId));
  // Статус ключа отличает «ещё не читали» от «прочитали и клиента нет»:
  // без этого первый кадр показал бы ложное «не найден». Это не состояние
  // экрана, а производное значение кэша, поэтому `setState` не нужен.
  const status = validId === null ? undefined : state.queries[clientKey(validId)]?.status;
  const settled = status !== undefined && status !== 'loading';
  const addressesInfo =
    validId === null
      ? { isLoading: false, isStale: false, isError: false, error: undefined }
      : queryInfo(state, clientAddressesKey(validId));

  // После изменения заказов карточка перечитывается: история и статус (§3).
  useEffect(() => {
    if (info.isStale && validId !== null) void api.loadDetail(validId, { force: true });
  }, [api, info.isStale, validId]);

  return {
    detail: validId === null ? undefined : state.details[validId],
    addresses: validId === null ? [] : (state.addresses[validId] ?? []),
    ordersByClient: state.ordersByClient,
    today,
    /** Чтение завершилось: можно различать «нет данных» и «ещё грузим». */
    settled,
    ...info,
    addressesStale: addressesInfo.isStale,
    reload,
  };
}

/**
 * Адресная книга клиента для выбора в мастере заказа (§6).
 *
 * Читает тот же кэш, что и карточка клиента: выбор адреса в заказе и вкладка
 * «Адреса» не рассинхронизируются. Ключ один (`client|<id>|addresses`),
 * поэтому повторный вход на экран не бьёт по базе.
 */
export function useClientAddresses(id: string | undefined): {
  addresses: ClientAddressView[];
  isLoading: boolean;
} {
  const api = useClientsStore();
  const state = useStore(api, (current) => current);
  const validId = id === undefined || id === '' ? null : id;

  useEffect(() => {
    if (validId === null) return;
    void api.loadAddresses(validId);
  }, [api, validId]);

  if (validId === null) return { addresses: [], isLoading: false };
  return {
    addresses: state.addresses[validId] ?? [],
    isLoading: state.queries[clientAddressesKey(validId)]?.status === 'loading',
  };
}

/**
 * Адресная книга клиента как редактируемый набор (§6).
 *
 * В отличие от [`useClientAddresses`](#) этот хук даёт не только чтение, но и
 * мутации: адреса живут отдельным CRUD и не входят в черновик формы клиента,
 * поэтому правки сохраняются сразу — так «ровно один адрес по умолчанию»
 * держит репозиторий, а не порядок нажатий кондитера. После каждой мутации
 * список перечитывается, чтобы карточка и выбор адреса в заказе не расходились.
 *
 * `clientId === null` — клиента ещё нет: адреса появятся после его создания,
 * поэтому мутации становятся пустыми, а интерфейс показывает подсказку.
 */
export function useAddressBook(clientId: string | null): {
  addresses: ClientAddressView[];
  isLoading: boolean;
  busy: boolean;
  createAddress: (input: CreateAddressInput) => Promise<void>;
  updateAddress: (addressId: string, input: UpdateAddressInput) => Promise<void>;
  removeAddress: (addressId: string) => Promise<void>;
  setDefaultAddress: (addressId: string) => Promise<void>;
} {
  const service = useClientsService();
  const api = useClientsStore();
  const state = useStore(api, (current) => current);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);

  // Адреса читаются тем же ключом, что карточка клиента; `useClientDetail`
  // обычно уже их запросил — повторный вызов дедуплицируется кэшем.
  useEffect(() => {
    if (clientId === null) return;
    void api.loadAddresses(clientId);
  }, [api, clientId]);

  const run = useCallback(
    async (task: () => Promise<void>): Promise<void> => {
      if (inFlight.current || clientId === null) return;
      inFlight.current = true;
      setBusy(true);
      try {
        await task();
        await api.loadAddresses(clientId, { force: true });
      } finally {
        inFlight.current = false;
        setBusy(false);
      }
    },
    [api, clientId],
  );

  const createAddress = useCallback(
    (input: CreateAddressInput) =>
      run(async () => {
        if (clientId === null) return;
        await service.addresses.create(clientId, input);
      }),
    [clientId, run, service],
  );

  const updateAddress = useCallback(
    (addressId: string, input: UpdateAddressInput) =>
      run(async () => {
        if (clientId === null) return;
        await service.addresses.update(clientId, addressId, input);
      }),
    [clientId, run, service],
  );

  const removeAddress = useCallback(
    (addressId: string) =>
      run(async () => {
        if (clientId === null) return;
        await service.addresses.remove(clientId, addressId);
      }),
    [clientId, run, service],
  );

  const setDefaultAddress = useCallback(
    (addressId: string) =>
      run(async () => {
        if (clientId === null) return;
        await service.addresses.update(clientId, addressId, { isDefault: true });
      }),
    [clientId, run, service],
  );

  if (clientId === null) {
    return {
      addresses: [],
      isLoading: false,
      busy,
      createAddress,
      updateAddress,
      removeAddress,
      setDefaultAddress,
    };
  }

  return {
    addresses: state.addresses[clientId] ?? [],
    isLoading: state.queries[clientAddressesKey(clientId)]?.status === 'loading',
    busy,
    createAddress,
    updateAddress,
    removeAddress,
    setDefaultAddress,
  };
}

/** Значимые даты карточки клиента. */
export function useSignificantDates(id: string | undefined): ClientSignificantDateView[] {
  const state = useStore(useClientsStore(), (current) => current);
  if (id === undefined) return [];
  return state.details[id]?.significantDates ?? [];
}

/**
 * Подсказки названий значимых дат из сохранённых вариантов (решение №8).
 *
 * Правка №6 EDIT-11 (§6): единая точка гейта — при выключенном ключе
 * `date_title_suggestions_enabled` возвращается пустой набор. Экран скрывает
 * чипы сам (условие `length === 0`), а свободный ввод названия не зависит от
 * флага, поэтому правок в редакторах не требуется.
 */
export function useDateTitleSuggestions(): PresetSuggestion[] {
  const api = useClientsStore();
  const state = useStore(api, (current) => current);
  const enabled = useSetting('date_title_suggestions_enabled');

  useEffect(() => {
    void api.loadDateTitles();
  }, [api]);

  return enabled ? state.dateTitles : [];
}

/**
 * Значимые даты всех клиентов для подсветки календаря (этап 3.1).
 *
 * Читает один общий набор (`clients|significant-dates`) и отдаёт его экрану;
 * проекцию на диапазон считает чистый модуль
 * [`calendarSignificantDates`](calendarSignificantDates.ts). Флаг `enabled`
 * приходит из настройки `calendar_significant_dates_enabled`: при `false` хук
 * не читает базу и возвращает пустой набор — подсветка не нужна, лишний запрос
 * не выполняется. После мутации значимой даты ключ помечается устаревшим
 * (`refreshClient`/`refreshList`), и хук перечитывает набор сам.
 */
export function useCalendarSignificantDates(enabled: boolean): {
  entries: ClientSignificantDateEntry[];
  ready: boolean;
  loading: boolean;
} {
  const api = useClientsStore();
  const state = useStore(api, (current) => current);

  useEffect(() => {
    if (!enabled) return;
    void api.loadSignificantDates();
  }, [api, enabled]);

  const stale = state.queries[CLIENTS_SIGNIFICANT_DATES_KEY]?.stale === true;
  useEffect(() => {
    if (enabled && stale) void api.loadSignificantDates({ force: true });
  }, [api, enabled, stale]);

  if (!enabled) return { entries: [], ready: false, loading: false };

  const meta = state.queries[CLIENTS_SIGNIFICANT_DATES_KEY];
  return {
    entries: state.significantDates,
    ready: meta?.status === 'ready',
    loading: meta?.status === 'loading',
  };
}

/**
 * Подсказки сохранённых поводов заказа (решение №7).
 *
 * Закрытого справочника нет: список — только подсказка, отсортированная
 * репозиторием по частоте и свежести. Свободный ввод доступен всегда.
 *
 * Правка №6 EDIT-11 (§6): единая точка гейта — при выключенном ключе
 * `reason_suggestions_enabled` возвращается пустой набор, поэтому блок
 * «Сохранённые поводы» скрывается сам, а свободный ввод остаётся.
 */
export function useReasonSuggestions(): PresetSuggestion[] {
  const api = useClientsStore();
  const state = useStore(api, (current) => current);
  const enabled = useSetting('reason_suggestions_enabled');

  useEffect(() => {
    void api.loadReasonSuggestions();
  }, [api]);

  return enabled ? state.reasonSuggestions : [];
}

/**
 * Сохраняет непустой повод как вариант-подсказку и обновляет список.
 *
 * Вызывающий решает, когда это делать (по явному действию пользователя или
 * при сохранении заказа) и как показать ошибку: сбой подсказки не должен
 * отменять уже сохранённый заказ.
 */
export function useSaveReasonPreset(): (text: string) => Promise<void> {
  const service = useClientsService();
  const api = useClientsStore();
  return useCallback(
    async (text: string) => {
      await service.presets.saveReason(text);
      await api.loadReasonSuggestions({ force: true });
    },
    [api, service],
  );
}

/**
 * Сохраняет название значимой даты как вариант-подсказку (решение №8).
 *
 * Вызывается из формы клиента после успешной записи: сохранённое название
 * становится подсказкой для будущих дат. Сбой подсказки не отменяет уже
 * сохранённого клиента — вызывающий код глушит ошибку.
 */
export function useSaveDateTitlePreset(): (text: string) => Promise<void> {
  const service = useClientsService();
  const api = useClientsStore();
  return useCallback(
    async (text: string) => {
      await service.presets.saveDateTitle(text);
      await api.loadDateTitles({ force: true });
    },
    [api, service],
  );
}

/**
 * Автосбор повода заказа при сохранении заказа (правка №6 EDIT-11, §5, вариант C).
 *
 * Автосбор остаётся включённым по умолчанию (решения №7–№8 этапа 3), но
 * подчиняется настройке показа: при выключенном ключе
 * `reason_suggestions_enabled` запись не выполняется — реестр не копится
 * «вслепую». Явное действие [`useSaveReasonPreset`](#) (кнопка в форме клиента)
 * флагом не гасится: это действие пользователя, а не подсказка (§6).
 */
export function useAutoCollectReasonPreset(): (text: string) => Promise<void> {
  const enabled = useSetting('reason_suggestions_enabled');
  const save = useSaveReasonPreset();
  return useCallback(
    async (text: string) => {
      if (!enabled) return;
      await save(text);
    },
    [enabled, save],
  );
}

/**
 * Автосбор названий значимых дат при сохранении клиента (правка №6 EDIT-11,
 * §5, вариант C). При выключенном ключе `date_title_suggestions_enabled` запись
 * не выполняется; явное действие [`useSaveDateTitlePreset`](#) не гасится.
 */
export function useAutoCollectDateTitlePreset(): (text: string) => Promise<void> {
  const enabled = useSetting('date_title_suggestions_enabled');
  const save = useSaveDateTitlePreset();
  return useCallback(
    async (text: string) => {
      if (!enabled) return;
      await save(text);
    },
    [enabled, save],
  );
}

/**
 * Сохранение формы клиента.
 *
 * План записи строит чистый модуль, применяет — [`applyClientPlan`](clientWrite.ts);
 * хук лишь публикует обновления в кэш и не даёт отправить форму дважды.
 */
export function useSaveClient() {
  const service = useClientsService();
  const api = useClientsStore();
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);

  const submit = useCallback(
    async (
      clientId: string | null,
      draft: ClientDraft,
      original: ClientDetail | null,
    ): Promise<{ result: ClientWriteResult; warnings: string[] } | undefined> => {
      if (inFlight.current) return undefined;

      const { plan } = planClientWrite(draft, original);
      if (plan === null) return undefined;

      inFlight.current = true;
      setBusy(true);
      try {
        const result = await applyClientPlan(service, clientId, plan);
        await api.refreshClient(result.id);
        return { result, warnings: result.warnings };
      } finally {
        inFlight.current = false;
        setBusy(false);
      }
    },
    [api, service],
  );

  return { submit, busy };
}

/** Архивирование клиента: мягкое удаление с обновлением списка (§2). */
export function useArchiveClient() {
  const service = useClientsService();
  const api = useClientsStore();
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);

  const submit = useCallback(
    async (id: string): Promise<boolean> => {
      if (inFlight.current) return false;
      inFlight.current = true;
      setBusy(true);
      try {
        await service.clients.archive(id);
        await api.refreshList();
        return true;
      } finally {
        inFlight.current = false;
        setBusy(false);
      }
    },
    [api, service],
  );

  return { submit, busy };
}

/** Запрос разрешения на уведомления в контексте включения напоминания (§5). */
export function useReminderPermission() {
  const service = useClientsService();
  const [busy, setBusy] = useState(false);

  const request = useCallback(async (): Promise<boolean> => {
    setBusy(true);
    try {
      return await service.reminders.requestPermission();
    } finally {
      setBusy(false);
    }
  }, [service]);

  return { request, busy };
}

/**
 * Строки реестра подсказок для экрана управления (правка №6 EDIT-11, §7.4).
 *
 * Читаются вместе с архивными: экран показывает и архивные записи, чтобы их
 * состояние было видно. Возвращается текущий список и состояние ключа, по
 * которому экран различает «пусто», «грузим» и «ошибка».
 */
export function usePresetRows(kind: PresetKind): {
  rows: PresetSuggestion[];
  isLoading: boolean;
  isStale: boolean;
  isError: boolean;
  error: unknown;
  reload: () => Promise<void>;
} {
  const api = useClientsStore();
  const state = useStore(api, (current) => current);

  useEffect(() => {
    void api.loadPresetRows(kind);
  }, [api, kind]);

  const info = queryInfo(state, clientsPresetRowsKey(kind));
  const reload = useCallback(
    () => api.loadPresetRows(kind, { force: true }),
    [api, kind],
  );

  return {
    rows: state.presetRows[kind] ?? [],
    ...info,
    reload,
  };
}

/**
 * Мутации реестра подсказок для экрана управления (правка №6 EDIT-11, §7.4).
 *
 * Тонкая обёртка над действиями стора: каждая операция после записи перечитывает
 * подсказки и строки реестра (инвалидация по клиентскому префиксу). Защита от
 * повторного submit — как у прочих мутаций фичи.
 */
export function usePresetMutations(): {
  busy: boolean;
  rename: (kind: PresetKind, id: string, text: string) => Promise<PresetRenameResult | undefined>;
  archive: (kind: PresetKind, id: string) => Promise<void>;
  create: (kind: PresetKind, text: string) => Promise<PresetSuggestion | undefined>;
} {
  const api = useClientsStore();
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);

  const run = useCallback(
    async <T,>(task: () => Promise<T>): Promise<T | undefined> => {
      if (inFlight.current) return undefined;
      inFlight.current = true;
      setBusy(true);
      try {
        return await task();
      } finally {
        inFlight.current = false;
        setBusy(false);
      }
    },
    [],
  );

  const rename = useCallback(
    (kind: PresetKind, id: string, text: string) =>
      run(() => api.renamePreset(kind, id, text)),
    [api, run],
  );

  const archive = useCallback(
    (kind: PresetKind, id: string) => run(() => api.archivePreset(kind, id)),
    [api, run],
  );

  const create = useCallback(
    (kind: PresetKind, text: string) => run(() => api.createPreset(kind, text)),
    [api, run],
  );

  return { busy, rename, archive, create };
}
