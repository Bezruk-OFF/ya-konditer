/**
 * Ключи кэша каталога (этап 3, §7 `plans/STAGE-3-CLIENTS.md`).
 *
 * Кэш повторяет приём заказов и клиентов: ключ — детерминированная строка, а не
 * массив, поэтому его удобно сравнивать в тестах и хранить в `Record`.
 * Префиксы позволяют адресовать инвалидацию по подмножеству после мутации.
 *
 * Разделение ключей по смыслу:
 *
 * - `catalog|list|<статус>|<категория>|<поиск>|<порядок>` — выборка списка.
 *   Фильтры входят в ключ, потому что репозиторий фильтрует и сортирует сам:
 *   разные наборы условий не должны перезаписывать друг друга;
 * - `catalog|categories` — свободные категории изделий: подсказки формы и
 *   варианты фильтра (отдельной таблицы категорий нет);
 * - `catalog|product|<id>` — изделие для формы редактирования.
 */

import type { CatalogFilters } from '@/data/repositories/products';

/** Префикс всех ключей каталога: по нему инвалидация находит всё подмножество. */
export const CATALOG_PREFIX = 'catalog|';

/** Префикс ключей списка каталога. */
export const CATALOG_LIST_PREFIX = 'catalog|list|';

/** Ключ свободных категорий изделий (фильтр списка и подсказки формы). */
export const CATALOG_CATEGORIES_KEY = 'catalog|categories';

/**
 * Ключ строк управления категориями: «категория + число изделий» для экрана
 * управления (правка №5 EDIT-10). Живёт под общим префиксом `catalog|`, поэтому
 * [`api.invalidate()`](store.ts) помечает его устаревшим автоматически.
 */
export const CATALOG_CATEGORY_ROWS_KEY = 'catalog|category-rows';

/** Префикс ключей карточек изделий. */
export const CATALOG_PRODUCT_PREFIX = 'catalog|product|';

/**
 * Ключ выборки списка каталога.
 *
 * В ключ входит всё, что меняет состав и порядок строк: статус (действующие,
 * архив, все), категория, поисковая строка и порядок сортировки. Значения
 * приводятся к каноническому виду — регистр поиска и пробелы по краям, — чтобы
 * «Медовик» и «медовик » не плодили ключи.
 */
export function catalogListKey(filters: CatalogFilters = {}): string {
  return [
    'catalog|list',
    filters.status ?? 'active',
    (filters.category ?? '').trim(),
    (filters.query ?? '').trim().toLowerCase(),
    filters.sort ?? 'name_asc',
  ].join('|');
}

/** Ключ изделия по идентификатору. */
export function catalogProductKey(id: string): string {
  return `${CATALOG_PRODUCT_PREFIX}${id}`;
}
