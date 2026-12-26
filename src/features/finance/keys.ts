/**
 * Ключи кэша финансов (этап 5, §7.1 `plans/STAGE-5-FINANCE.md`).
 *
 * Повторяет приём заказов, каталога и рецептов: ключ — детерминированная
 * строка, а не массив, поэтому его удобно сравнивать в тестах и хранить
 * в `Record`. Префиксы позволяют адресовать инвалидацию по подмножеству.
 *
 * Разделение ключей по смыслу:
 *
 * - `finance|summary|<период>|<база>` — сводка периода (выручка, получено,
 *   остаток, средний чек, расходы, налог, прибыль);
 * - `finance|series|<период>|<база>` — ряд выручки по месяцам;
 * - `finance|series|<период>|<база>|profit` — ряд чистой прибыли по месяцам
 *   (правка №7, EDIT-12): отдельный ключ рядом с выручкой, под тем же префиксом,
 *   чтобы инвалидация ряда покрывала обе выборки;
 * - `finance|income|<база>` — ряд «доход» диаграммы «Мои доходы» (EDIT-30):
 *   периодо-независимый (в ключе только база), выручка и прибыль вместе;
 * - `finance|tops|<период>|<лимит>` — топ изделий и клиентов;
 * - `expenses|order|<orderId>` — затраты конкретного заказа (блок карточки).
 *
 * Период в ключе сериализуется канонично (`from..to`, при необходимости
 * с перестановкой границ): одинаковые периоды дают одинаковый ключ, а
 * «перевёрнутый» диапазон не плодит вторую запись.
 *
 * Инвалидация финансов адресует ключи заказов только косвенно: снимки заказов
 * (`orders|…`, `today|…`, `calendar|…`) не пересчитываются от расхода — префиксы
 * этого модуля их не пересекают.
 */

import type { FinancePeriod, RevenueBasis } from '@/domain/finance';

/** Префикс всех ключей финансов: покрывает сводку, ряд и топы. */
export const FINANCE_PREFIX = 'finance|';

/** Префикс ключей сводки периода. */
export const FINANCE_SUMMARY_PREFIX = 'finance|summary|';

/** Префикс ключей ряда выручки по месяцам. */
export const FINANCE_SERIES_PREFIX = 'finance|series|';

/**
 * Префикс ключей ряда «доход» — диаграмма «Мои доходы» (правка №3, EDIT-30).
 *
 * Отдельная ветка под общим [`FINANCE_PREFIX`](keys.ts:31): ряд не зависит от
 * периода экрана (в ключ входит только база), поэтому его нельзя держать под
 * `finance|series|` — иначе смена периода плодила бы записи.
 */
export const FINANCE_INCOME_PREFIX = 'finance|income|';

/** Префикс ключей топов изделий и клиентов. */
export const FINANCE_TOPS_PREFIX = 'finance|tops|';

/** Префикс всех ключей расходов: общие за период и затраты заказа. */
export const EXPENSES_PREFIX = 'expenses|';

/** Префикс ключей затрат конкретного заказа. */
export const EXPENSES_ORDER_PREFIX = 'expenses|order|';

/** Ограничение топов по умолчанию: топ-5 изделий и клиентов (§7.2). */
export const FINANCE_DEFAULT_TOP_LIMIT = 5;

/**
 * Приводит период к каноническому виду `from..to`.
 *
 * Границы переставляются при обратном порядке (`from > to`), чтобы
 * «перевёрнутый» диапазон давал тот же ключ, что и нормальный: домен
 * (`normalizePeriod`) уже гарантирует `from ≤ to`, но ключ не должен от этого
 * зависеть.
 */
export function canonicalPeriod(period: FinancePeriod): string {
  const [from, to] = period.from <= period.to ? [period.from, period.to] : [period.to, period.from];
  return `${from}..${to}`;
}

/** Приводит лимит к неотрицательному целому; мусорный лимит — значение по умолчанию. */
function normalizeLimit(limit: number): number {
  if (!Number.isFinite(limit)) return FINANCE_DEFAULT_TOP_LIMIT;
  return Math.max(0, Math.trunc(limit));
}

/** Ключ сводки периода по выбранной базе выручки. */
export function financeSummaryKey(period: FinancePeriod, basis: RevenueBasis): string {
  return `${FINANCE_SUMMARY_PREFIX}${canonicalPeriod(period)}|${basis}`;
}

/** Ключ ряда выручки по месяцам периода. */
export function financeSeriesKey(period: FinancePeriod, basis: RevenueBasis): string {
  return `${FINANCE_SERIES_PREFIX}${canonicalPeriod(period)}|${basis}`;
}

/**
 * Ключ ряда чистой прибыли по месяцам периода (правка №7, EDIT-12).
 *
 * Отдельный ключ под тем же [`FINANCE_SERIES_PREFIX`](keys.ts:34): значения
 * различаются (выручка vs чистая прибыль), а инвалидация адресует префикс —
 * обе выборки устаревают согласованно. База и период включены в ключ, как у
 * ряда выручки.
 */
export function financeProfitSeriesKey(period: FinancePeriod, basis: RevenueBasis): string {
  return `${FINANCE_SERIES_PREFIX}${canonicalPeriod(period)}|${basis}|profit`;
}

/**
 * Ключ ряда «доход» (правка №3, EDIT-30).
 *
 * Включает **только базу** (`due_date`/`payment_date`), но **не период**: шкала
 * диаграммы свободна от выбранного периода, поэтому смена периода экрана не
 * перечитывает ряд, а смена базы — перечитывает. Ключ начинается с
 * [`FINANCE_PREFIX`](keys.ts:31), поэтому инвалидация всей финансовой группы его
 * уже покрывает.
 */
export function financeIncomeKey(basis: RevenueBasis): string {
  return `${FINANCE_INCOME_PREFIX}${basis}`;
}

/** Ключ топов изделий и клиентов периода. */
export function financeTopsKey(
  period: FinancePeriod,
  limit: number = FINANCE_DEFAULT_TOP_LIMIT,
): string {
  return `${FINANCE_TOPS_PREFIX}${canonicalPeriod(period)}|${normalizeLimit(limit)}`;
}

/** Ключ затрат конкретного заказа. */
export function orderExpensesKey(orderId: string): string {
  return `${EXPENSES_ORDER_PREFIX}${orderId}`;
}
