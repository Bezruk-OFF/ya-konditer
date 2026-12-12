/**
 * Чистая модель фильтров и подписей списка каталога (§7 `plans/STAGE-3-CLIENTS.md`).
 *
 * Модуль отделяет вёрстку от правил: какие варианты фильтра предлагать, как
 * назвать выбранный вариант и что считать «фильтры не заданы». Ничего не знает
 * ни о React, ни о базе — входы и выходы обычные данные — поэтому проверяется
 * Node-тестами.
 *
 * Русские склонения и формулировки живут здесь, а не в компонентах: подписи
 * интерфейса принадлежат визуальному слою, а домен считает деньги и статусы.
 */

import type { CatalogFilters, CatalogSort, CatalogStatus } from '@/data/repositories/products';

/** Варианты фильтра по статусу в порядке показа. */
export const CATALOG_STATUS_OPTIONS: readonly { value: CatalogStatus; label: string }[] = [
  { value: 'active', label: 'Действующие' },
  { value: 'archived', label: 'Архив' },
  { value: 'all', label: 'Все' },
];

/** Подписи статусов: одно место, где значение превращается в слово. */
const STATUS_LABELS: Record<CatalogStatus, string> = {
  active: 'Действующие',
  archived: 'Архив',
  all: 'Все',
};

/** Варианты порядка строк: от привычного «по названию» к редким. */
export const CATALOG_SORT_OPTIONS: readonly { value: CatalogSort; label: string }[] = [
  { value: 'name_asc', label: 'По названию' },
  { value: 'name_desc', label: 'По названию, обратный' },
  { value: 'price_asc', label: 'Сначала дешёвые' },
  { value: 'price_desc', label: 'Сначала дорогие' },
  { value: 'created_desc', label: 'Сначала новые' },
];

/** Подписи порядка строк. */
const SORT_LABELS: Record<CatalogSort, string> = {
  name_asc: 'По названию',
  name_desc: 'По названию, обратный',
  price_asc: 'Сначала дешёвые',
  price_desc: 'Сначала дорогие',
  created_desc: 'Сначала новые',
};

/**
 * Фильтры по умолчанию: действующие изделия по названию.
 *
 * Архив по умолчанию скрыт: в ежедневной работе нужны изделия, которые можно
 * подставить в заказ, а архив — редкая задача «вернуть забытое».
 */
export const DEFAULT_CATALOG_FILTERS: CatalogFilters = { status: 'active', sort: 'name_asc' };

/** Подпись статуса для фильтра и заголовка пустого состояния. */
export function catalogStatusLabel(status: CatalogStatus): string {
  return STATUS_LABELS[status];
}

/** Подпись порядка строк; отсутствующий порядок — «по названию». */
export function catalogSortLabel(sort: CatalogSort | undefined): string {
  return SORT_LABELS[sort ?? 'name_asc'];
}

/**
 * Заданы ли условия, отличные от состояния по умолчанию.
 *
 * Нужно, чтобы предложить «Сбросить»: показывать сброс при пустом поиске и
 * статусе «Действующие» значит предлагать действие без последствий.
 */
export function hasActiveCatalogFilters(filters: CatalogFilters): boolean {
  return (
    (filters.query ?? '').trim() !== '' ||
    (filters.category ?? '').trim() !== '' ||
    (filters.status ?? 'active') !== 'active' ||
    (filters.sort ?? 'name_asc') !== 'name_asc'
  );
}

/** Русское склонение слова «изделие» по числу. */
export function productsCountLabel(count: number): string {
  const abs = Math.abs(Math.trunc(count));
  const mod100 = abs % 100;
  const mod10 = abs % 10;

  const word =
    mod100 >= 11 && mod100 <= 14
      ? 'изделий'
      : mod10 === 1
        ? 'изделие'
        : mod10 >= 2 && mod10 <= 4
          ? 'изделия'
          : 'изделий';

  return `${count} ${word}`;
}
