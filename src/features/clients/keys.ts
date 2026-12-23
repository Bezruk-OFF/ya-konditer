/**
 * Ключи кэша клиентов (этап 3, §2–§5 `plans/STAGE-3-CLIENTS.md`).
 *
 * Кэш повторяет приём этапа 2: ключ — детерминированная строка, а не массив,
 * поэтому его удобно сравнивать в тестах и хранить в `Record`. Префиксы
 * позволяют адресовать инвалидацию по подмножеству после мутации.
 *
 * Разделение ключей по смыслу:
 *
 * - `clients|list` — списочные агрегаты (число и сумма неотменённых заказов);
 * - `clients|search|<query>` — результат поиска: он же источник совпадений
 *   по всем телефонам клиента, потому что репозиторий ищет по всем номерам;
 * - `clients|options` — предпочтительные телефоны всех клиентов: строке списка
 *   нужен телефон, а `list()` его не отдаёт;
 * - `clients|orders` — заказы, разложенные по клиентам: вход производного
 *   статуса и истории заказов (решение №11);
 * - `client|<id>` и `client|<id>|addresses` — карточка клиента и её адреса;
 * - `clients|date-titles` — сохранённые названия значимых дат (подсказки,
 *   решение №8);
 * - `clients|significant-dates` — все значимые даты всех клиентов с именами:
 *   вход подсветки календаря (этап 3.1).
 */

import type { ClientStatus } from '@/domain/clientStatus';

/** Ключ списочных агрегатов клиентов. */
export const CLIENTS_LIST_KEY = 'clients|list';

/** Ключ предпочтительных телефонов всех клиентов. */
export const CLIENTS_OPTIONS_KEY = 'clients|options';

/** Ключ заказов, разложенных по клиентам. */
export const CLIENTS_ORDERS_KEY = 'clients|orders';

/** Ключ подсказок названий значимых дат. */
export const CLIENTS_DATE_TITLES_KEY = 'clients|date-titles';

/** Ключ всех значимых дат всех клиентов — вход подсветки календаря (этап 3.1). */
export const CLIENTS_SIGNIFICANT_DATES_KEY = 'clients|significant-dates';

/** Ключ подсказок сохранённых поводов заказа (решение №7). */
export const CLIENTS_REASONS_KEY = 'clients|reasons';

/**
 * Реестр подсказок, к которому адресуется управление (правка №6 EDIT-11, §7.4).
 * `reason` — поводы заказа, `date-title` — названия значимых дат.
 */
export type PresetKind = 'reason' | 'date-title';

/**
 * Префикс ключей строк управления реестрами (правка №6 EDIT-11, §7.4).
 *
 * Лежит под общим [`CLIENTS_PREFIX`](#), поэтому инвалидация по нему покрывает
 * строки реестра автоматически, вместе с подсказками мастера и формы клиента.
 */
export const CLIENTS_PRESET_ROWS_PREFIX = 'clients|preset-rows|';

/** Ключ строк реестра для экрана управления (активные и архивные). */
export function clientsPresetRowsKey(kind: PresetKind): string {
  return `${CLIENTS_PRESET_ROWS_PREFIX}${kind}`;
}

/** Префикс ключей поиска клиентов. */
export const CLIENTS_SEARCH_PREFIX = 'clients|search|';

/** Префикс всех ключей клиентского кэша. */
export const CLIENTS_PREFIX = 'clients|';

/** Префикс ключей карточек клиента. */
export const CLIENT_PREFIX = 'client|';

/** Ключ поиска клиентов; запрос нормализуется, чтобы регистр не плодил ключи. */
export function clientsSearchKey(query: string): string {
  return `${CLIENTS_SEARCH_PREFIX}${(query ?? '').trim().toLowerCase()}`;
}

/** Ключ карточки клиента. */
export function clientKey(id: string): string {
  return `${CLIENT_PREFIX}${id}`;
}

/** Ключ адресов клиента. */
export function clientAddressesKey(id: string): string {
  return `${CLIENT_PREFIX}${id}|addresses`;
}

/** Ключ управляемой подборки отфильтрованных карточек после поиска. */
export function clientsMatchedKey(): string {
  return `${CLIENTS_SEARCH_PREFIX}matched`;
}

/**
 * Набор статусов, влияющих на порядок строк списка.
 *
 * Порядок один: «Текущий» → «Новый» → «Без заказов более 12 месяцев». Так
 * действующие клиенты оказываются выше, а «остывшие» — в самом низу и не
 * мешают выбирать новых адресатов.
 */
export const CLIENT_STATUS_ORDER: readonly ClientStatus[] = ['current', 'new', 'stale'];
