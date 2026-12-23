/**
 * Кэш клиентов: Zustand-store поверх клиентского сервиса (этап 3).
 *
 * Повторяет приём этапа 2 ([`orders/store.ts`](../orders/store.ts)): стор не
 * зависит от React, ключи — детерминированные строки, мутации публикуют свежие
 * факты и инвалидируют затронутые подборки. Отличие одно и принципиальное —
 * **решение №11**: производный статус клиента считается из истории заказов,
 * поэтому изменения заказов обязаны помечать клиентские выборки устаревшими.
 *
 * Связь с заказами — через `dataRevision`: стор заказов увеличивает счётчик на
 * каждой публикации. Клиентский стор держит собственную «отметку» ревизии, а
 * провайдер при её смене вызывает [`invalidateFromOrders`](#) — так список и
 * карточка клиента перечитываются без цикла импортов между модулями стора.
 *
 * Деньги нигде не считаются повторно: суммы приходят из `clients.list()`
 * готовыми агрегатами в копейках.
 */

import { createStore } from 'zustand/vanilla';
import type { StoreApi } from 'zustand/vanilla';

import type {
  ClientDetail,
  ClientListItem,
  ClientOption,
  ClientSignificantDateEntry,
} from '@/data/repositories/clients';
import type { ClientAddressView } from '@/data/repositories/addresses';
import type { PresetRenameResult, PresetSuggestion } from '@/data/repositories/presets';
import type { OrderSummary } from '@/data/repositories/shared';

import {
  CLIENTS_DATE_TITLES_KEY,
  CLIENTS_LIST_KEY,
  CLIENTS_OPTIONS_KEY,
  CLIENTS_ORDERS_KEY,
  CLIENTS_PRESET_ROWS_PREFIX,
  CLIENTS_REASONS_KEY,
  CLIENTS_SIGNIFICANT_DATES_KEY,
  clientsMatchedKey,
  clientsPresetRowsKey,
  clientsSearchKey,
  clientAddressesKey,
  clientKey,
} from './keys';
import type { PresetKind } from './keys';
import type { ClientsService } from './service';

/** Состояние ключа запроса. */
export type QueryStatus = 'loading' | 'ready' | 'error';

/** Метаданные ключа запроса: состояние, устаревание и причина ошибки. */
export interface QueryMeta {
  status: QueryStatus;
  /** Данные устарели после мутации и требуют перечитывания. */
  stale: boolean;
  error?: unknown;
}

/** Состояние клиентского кэша. */
export interface ClientsStoreState {
  /** Списочные агрегаты: число и сумма неотменённых заказов. */
  list: ClientListItem[];
  /** Предпочтительные телефоны всех клиентов по ID. */
  options: ClientOption[];
  /** Заказы, разложенные по ID клиента: вход статуса и истории. */
  ordersByClient: Record<string, OrderSummary[]>;
  /** Карточки клиентов по ID. */
  details: Record<string, ClientDetail>;
  /** Адреса клиентов по ID. */
  addresses: Record<string, ClientAddressView[]>;
  /** Результаты поиска: `matchedIds` — набор ID по запросу. */
  matchedIds: string[] | null;
  /** Подсказки названий значимых дат (решение №8). */
  dateTitles: PresetSuggestion[];
  /** Все значимые даты всех клиентов с именами: вход подсветки календаря (этап 3.1). */
  significantDates: ClientSignificantDateEntry[];
  /** Подсказки сохранённых поводов заказа (решение №7). */
  reasonSuggestions: PresetSuggestion[];
  /**
   * Строки управления реестрами подсказок по виду (правка №6 EDIT-11, §7.4).
   * Читаются с архивными: экран управления показывает и архивные записи.
   */
  presetRows: Record<string, PresetSuggestion[]>;
  /** Состояние ключей запросов. */
  queries: Record<string, QueryMeta>;
  /** Ревизия данных заказов, на которой построен кэш (решение №11). */
  ordersRevision: number;
}

/** Действия клиентского стора. */
export interface ClientsStoreActions {
  loadList(options?: { force?: boolean }): Promise<void>;
  loadOptions(options?: { force?: boolean }): Promise<void>;
  loadOrders(options?: { force?: boolean }): Promise<void>;
  /** Поиск по имени или любому телефону (§2). Пустой запрос — сброс фильтра. */
  search(query: string, options?: { force?: boolean }): Promise<void>;
  loadDetail(id: string, options?: { force?: boolean }): Promise<void>;
  loadAddresses(id: string, options?: { force?: boolean }): Promise<void>;
  loadDateTitles(options?: { force?: boolean }): Promise<void>;
  loadSignificantDates(options?: { force?: boolean }): Promise<void>;
  loadReasonSuggestions(options?: { force?: boolean }): Promise<void>;

  /** Читает строки реестра для экрана управления (включая архивные). */
  loadPresetRows(kind: PresetKind, options?: { force?: boolean }): Promise<void>;
  /** Переименование варианта реестра; совпадение ключа — слияние (§4.1). */
  renamePreset(kind: PresetKind, id: string, text: string): Promise<PresetRenameResult>;
  /** Архивация (мягкое удаление) варианта реестра (§4.3). */
  archivePreset(kind: PresetKind, id: string): Promise<void>;
  /** Создание варианта реестра; существующий ключ лишь поднимается (§4.3). */
  createPreset(kind: PresetKind, text: string): Promise<PresetSuggestion>;

  /** Перечитывает список с карточкой клиента и адресами после изменений. */
  refreshClient(id: string): Promise<void>;
  /** Перечитывает список клиентов и раскладку заказов. */
  refreshList(): Promise<void>;

  /** Помечает клиентские выборки устаревшими после изменений заказов. */
  invalidateFromOrders(revision: number): void;
}

/** Полный API клиентского стора. */
export type ClientsStoreApi = StoreApi<ClientsStoreState> & ClientsStoreActions;

/** Помечает устаревшими ключи с указанными префиксами. */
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

/** Виды реестров подсказок, которыми управляет экран (правка №6 EDIT-11). */
const PRESET_KINDS: readonly PresetKind[] = ['reason', 'date-title'];

/** Создаёт клиентский кэш над сервисом. */
export function createClientsStore(service: ClientsService): ClientsStoreApi {
  const store = createStore<ClientsStoreState>(() => ({
    list: [],
    options: [],
    ordersByClient: {},
    details: {},
    addresses: {},
    matchedIds: null,
    dateTitles: [],
    significantDates: [],
    reasonSuggestions: [],
    presetRows: {},
    queries: {},
    ordersRevision: 0,
  }));

  const state = (): ClientsStoreState => store.getState();

  const setQuery = (key: string, meta: QueryMeta): void => {
    store.setState((prev) => ({ queries: { ...prev.queries, [key]: meta } }));
  };

  const metaOf = (key: string): QueryMeta | undefined => state().queries[key];

  /** Нужно ли пропустить чтение: свежие данные и отсутствие `force`. */
  const skip = (key: string, force: boolean): boolean => {
    const meta = metaOf(key);
    if (meta?.status === 'loading' && !force) return true;
    if (meta?.status === 'ready' && meta.stale !== true && !force) return true;
    return false;
  };

  /** Общая обёртка чтения: состояние ключа, вызов и запись результата. */
  async function run<T>(
    key: string,
    force: boolean,
    read: () => Promise<T>,
    apply: (value: T) => void,
  ): Promise<void> {
    if (skip(key, force)) return;
    setQuery(key, { status: 'loading', stale: false });
    try {
      const value = await read();
      apply(value);
      setQuery(key, { status: 'ready', stale: false });
    } catch (error) {
      setQuery(key, { status: 'error', stale: true, error });
    }
  }

  const api = store as unknown as ClientsStoreApi;

  api.loadList = (options = {}) =>
    run(
      CLIENTS_LIST_KEY,
      options.force === true,
      () => service.clients.list({ includeArchived: true }),
      (value) => store.setState({ list: value }),
    );

  api.loadOptions = (options = {}) =>
    run(
      CLIENTS_OPTIONS_KEY,
      options.force === true,
      () => service.clients.search('', Number.MAX_SAFE_INTEGER),
      (value) => store.setState({ options: value }),
    );

  /**
   * Читает заказы и раскладывает их по клиентам.
   *
   * `orders.list` отдаёт страницы; для статуса и истории нужны **все** заказы
   * клиента, поэтому запрашиваем без страницы и группируем в памяти. Отдельного
   * репозиторного метода «заказы по клиенту» нет, и заводить его — зона данных,
   * не UI: группировка по уже прочитанному набору остаётся в UI-слое.
   */
  api.loadOrders = (options = {}) =>
    run(
      CLIENTS_ORDERS_KEY,
      options.force === true,
      async () => {
        const page = await service.orders.list();
        const grouped: Record<string, OrderSummary[]> = {};
        for (const row of page.rows) {
          const bucket = grouped[row.clientId];
          if (bucket === undefined) grouped[row.clientId] = [row];
          else bucket.push(row);
        }
        // История — от позднего срока к раннему (§3).
        for (const bucket of Object.values(grouped)) {
          bucket.sort((left, right) => {
            if (left.dueDate !== right.dueDate) return left.dueDate < right.dueDate ? 1 : -1;
            return left.id < right.id ? 1 : -1;
          });
        }
        return grouped;
      },
      (value) => store.setState({ ordersByClient: value }),
    );

  api.search = (query, options = {}) => {
    const trimmed = query.trim();
    if (trimmed === '') {
      store.setState({ matchedIds: null });
      setQuery(clientsMatchedKey(), { status: 'ready', stale: false });
      return Promise.resolve();
    }

    const key = clientsSearchKey(trimmed);
    return run(
      key,
      options.force === true,
      () => service.clients.search(trimmed, Number.MAX_SAFE_INTEGER),
      (value) => store.setState({ matchedIds: value.map((option) => option.id) }),
    );
  };

  /**
   * Читает карточку клиента.
   *
   * Отсутствие клиента — не ошибка: экран показывает «Клиент не найден».
   * Ключ при этом переходит в `ready` без карточки, и экран отличает этот
   * случай от «ещё не читали» по статусу ключа.
   */
  api.loadDetail = async (id, options = {}) => {
    const key = clientKey(id);
    if (skip(key, options.force === true)) return;

    setQuery(key, { status: 'loading', stale: false });
    try {
      const detail = await service.clients.getDetail(id);
      if (detail !== null) {
        store.setState((prev) => ({ details: { ...prev.details, [id]: detail } }));
      }
      setQuery(key, { status: 'ready', stale: false });
    } catch (error) {
      setQuery(key, { status: 'error', stale: true, error });
    }
  };

  api.loadAddresses = (id, options = {}) =>
    run(
      clientAddressesKey(id),
      options.force === true,
      () => service.addresses.list(id),
      (value) => store.setState((prev) => ({ addresses: { ...prev.addresses, [id]: value } })),
    );

  api.loadDateTitles = (options = {}) =>
    run(
      CLIENTS_DATE_TITLES_KEY,
      options.force === true,
      () => service.presets.listDateTitles({ limit: 20 }),
      (value) => store.setState({ dateTitles: value }),
    );

  api.loadSignificantDates = (options = {}) =>
    run(
      CLIENTS_SIGNIFICANT_DATES_KEY,
      options.force === true,
      () => service.clients.listAllSignificantDates(),
      (value) => store.setState({ significantDates: value }),
    );

  api.loadReasonSuggestions = (options = {}) =>
    run(
      CLIENTS_REASONS_KEY,
      options.force === true,
      () => service.presets.listReasons({ limit: 20 }),
      (value) => store.setState({ reasonSuggestions: value }),
    );

  api.loadPresetRows = (kind, options = {}) =>
    run(
      clientsPresetRowsKey(kind),
      options.force === true,
      () =>
        kind === 'reason'
          ? service.presets.listReasons({ includeArchived: true })
          : service.presets.listDateTitles({ includeArchived: true }),
      (value) =>
        store.setState((prev) => ({ presetRows: { ...prev.presetRows, [kind]: value } })),
    );

  /**
   * Инвалидирует и перечитывает подсказки после мутации реестра (§2, п. 8).
   *
   * Имя/наличие варианта входит и в подсказки мастера/формы, и в строки экрана
   * управления: помечаем устаревшими их ключи (под общим [`CLIENTS_PREFIX`](#))
   * и форсированно перечитываем подсказки, а также строки уже открытых реестров.
   */
  const refreshPresetViews = async (): Promise<void> => {
    store.setState((prev) => ({
      queries: invalidateByPrefixes(prev.queries, [
        CLIENTS_DATE_TITLES_KEY,
        CLIENTS_REASONS_KEY,
        CLIENTS_PRESET_ROWS_PREFIX,
      ]),
    }));

    const tasks: Promise<void>[] = [
      api.loadDateTitles({ force: true }),
      api.loadReasonSuggestions({ force: true }),
    ];
    for (const kind of PRESET_KINDS) {
      if (state().queries[clientsPresetRowsKey(kind)] !== undefined) {
        tasks.push(api.loadPresetRows(kind, { force: true }));
      }
    }
    await Promise.all(tasks);
  };

  api.renamePreset = async (kind, id, text) => {
    const result =
      kind === 'reason'
        ? await service.presets.renameReason(id, text)
        : await service.presets.renameDateTitle(id, text);
    await refreshPresetViews();
    return result;
  };

  api.archivePreset = async (kind, id) => {
    if (kind === 'reason') await service.presets.removeReason(id);
    else await service.presets.removeDateTitle(id);
    await refreshPresetViews();
  };

  api.createPreset = async (kind, text) => {
    const preset =
      kind === 'reason'
        ? await service.presets.saveReason(text)
        : await service.presets.saveDateTitle(text);
    await refreshPresetViews();
    return preset;
  };

  api.refreshClient = async (id) => {
    await Promise.all([
      api.loadDetail(id, { force: true }),
      api.loadList({ force: true }),
      // Телефон строки списка берётся из `clients|options`, а не из `clients|list`:
      // без перечитывания options правка телефона видна только после перезапуска (F).
      api.loadOptions({ force: true }),
      api.loadOrders({ force: true }),
      // Дата изменилась — подсветка календаря обязана обновиться немедленно
      // (решение №12): даты не зависят от заказов, поэтому перечитываются здесь,
      // а не через `invalidateFromOrders`.
      api.loadSignificantDates({ force: true }),
    ]);
  };

  api.refreshList = async () => {
    await Promise.all([
      api.loadList({ force: true }),
      api.loadOptions({ force: true }),
      api.loadOrders({ force: true }),
      api.loadSignificantDates({ force: true }),
    ]);
  };

  api.invalidateFromOrders = (revision) => {
    if (revision <= state().ordersRevision) return;
    // Решение №11: заказы изменили историю, значит статус мог измениться.
    store.setState((prev) => ({
      ordersRevision: revision,
      queries: invalidateByPrefixes(prev.queries, [CLIENTS_LIST_KEY, CLIENTS_ORDERS_KEY]),
    }));
  };

  return api;
}
