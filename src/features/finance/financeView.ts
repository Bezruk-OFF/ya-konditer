/**
 * Чистые модели блоков экрана «Финансы» (этап 5, фаза 5.4, §7.2, §7.3
 * `plans/STAGE-5-FINANCE.md`).
 *
 * Модуль не зависит ни от React, ни от базы данных: на вход подаются уже
 * посчитанные доменные значения (сводка, ряд, топы, налог, прибыль, расходы),
 * на выходе — строки и подписи для показа. Благодаря этому правила экрана
 * («какие строки, в каком порядке, с какой подписью») проверяются Node-тестами
 * без устройства.
 *
 * Ключевые правила, которые модуль не переопределяет:
 *
 * - ни одна сумма не пересчитывается: значения берутся из [`finance.ts`](../../domain/finance.ts:1),
 *   [`tax.ts`](../../domain/tax.ts:1) и [`orderExpenses.ts`](orderExpenses.ts:1);
 * - каждая цифра идёт с подписью и расшифровкой (`hint`), а не одиночным числом:
 *   «прибыль без разложения не вызывает доверия» (§7.2);
 * - выручка изделий и доставка — РАЗНЫЕ строки: маржинальность относится только
 *   к изделиям (§3.3);
 * - блок затрат заказа показывает итог затрат и полную себестоимость, но НЕ
 *   меняет итог, оплаты и остаток заказа (решения №21, №29).
 */

import {
  EXPENSE_CATEGORIES,
  type ExpenseCategory,
  type FinancePeriod,
  type FinancePeriodKind,
  type FinanceSummary,
  type IncomeSeries,
  type IncomeYearPoint,
  type MonthlyProfitPoint,
  type MonthlyRevenuePoint,
  type RevenueBasis,
  type RevenueBreakdown,
  type RevenueSector,
  type RevenueSectorKind,
  type TopClient,
  type TopProduct,
} from '@/domain/finance';
import type { Kopecks } from '@/domain/money';
import { formatKopecks, kopecksToRubles } from '@/domain/money';
import type { Unit } from '@/domain/units';
import type { ProfitBreakdown, TaxBreakdown } from '@/domain/tax';
import {
  addDaysToDateOnly,
  addMonthsToDateOnly,
  addYearsToDateOnly,
  formatDateRange,
  formatLongDate,
  formatMonthTitle,
} from '@/lib/dates';
import type { DateOnly } from '@/lib/dates';

import type { ExpenseView } from '@/data/repositories/expenses';

import type { OrderExpensesModel } from './orderExpenses';

/* ─────────────────────────────────────────────────────────────────────────
 * Период
 * ───────────────────────────────────────────────────────────────────────── */

/** Вариант выбора периода: вид и его подпись на экране. */
export interface PeriodOption {
  kind: FinancePeriodKind;
  label: string;
  /** Подсказка для доступности: что именно покажет вариант. */
  hint: string;
}

/** Варианты периода в порядке показа: от самого короткого к самому длинному. */
export const FINANCE_PERIOD_OPTIONS: readonly PeriodOption[] = [
  { kind: 'day', label: 'День', hint: 'Выручка и расходы одного дня' },
  { kind: 'week', label: 'Неделя', hint: 'Текущая неделя с понедельника по воскресенье' },
  { kind: 'month', label: 'Месяц', hint: 'Календарный месяц выбранного дня' },
  { kind: 'year', label: 'Год', hint: 'Календарный год выбранного дня' },
  {
    kind: 'custom',
    label: 'Произвольный период',
    hint: 'Произвольный диапазон: укажите даты начала и конца',
  },
];

/** Подпись варианта периода; неизвестный вид даёт «Период». */
export function periodOptionLabel(kind: FinancePeriodKind): string {
  return FINANCE_PERIOD_OPTIONS.find((option) => option.kind === kind)?.label ?? 'Период';
}

/**
 * Заголовок выбранного периода по виду (правка №38, EDIT-38 §3.1).
 *
 * Формат подписи — правило экрана, а не домена: границы по-прежнему считает
 * [`normalizePeriod()`](../../domain/finance.ts:123), второй формулы нет.
 *
 * - `day` — «5 декабря 2026» ([`formatLongDate`](../../lib/dates.ts:180), с годом);
 * - `week` — «1 — 7 декабря» (без года; обе границы `d MMMM`, разделитель — тире);
 * - `month` — «Декабрь 2026» ([`formatMonthTitle`](../../lib/dates.ts:223), не диапазон);
 * - `year` — «2026 год» (год со словом «год», не диапазон; визуальный гейт);
 * - `custom` — диапазон с годом ([`formatDateRange`](../../lib/dates.ts:260)).
 */
export function periodRangeLabel(period: FinancePeriod, kind: FinancePeriodKind): string {
  switch (kind) {
    case 'day':
      return formatLongDate(period.from);
    case 'week':
      return formatDateRangeShort(period.from, period.to);
    case 'month':
      return formatMonthTitle(period.from);
    case 'year':
      return `${period.from.slice(0, 4)} год`;
    case 'custom':
      return formatDateRange(period.from, period.to);
  }
}

/**
 * Годы статистики по убыванию (правка №38, EDIT-38 §3.2).
 *
 * Источник — ряд «Мои доходы» ([`IncomeSeries.years`](../../domain/finance.ts:1008)):
 * годы приходят на экран готовыми и здесь лишь приводятся к порядку показа и
 * уникальности. Значения не вида `YYYY` отбрасываются. Новых чтений и формул нет.
 */
export function availableYears(years: readonly string[]): string[] {
  const unique = new Set<string>();
  for (const year of years) {
    const value = year.trim();
    if (/^\d{4}$/.test(value)) unique.add(value);
  }
  return [...unique].sort((left, right) => (left < right ? 1 : left > right ? -1 : 0));
}

/**
 * Диапазон без года: «1 — 7 декабря» (месяц один раз) либо «28 декабря — 3 января»
 * (месяц у каждой границы).
 *
 * Локальный хелпер представления (не домен): нужен только подписи недели на
 * экране «Финансы» (§2 п. 1, §3.1). Месяц не повторяется, если у обеих границ
 * он совпадает, — так самый длинный формат недели (`EDIT-38` §2 п. 7) короче и
 * укладывается в одну строку. Год не показывается даже при переходе через
 * границу года (§8 п. 3). Если границу разобрать не удалось, отдаём
 * [`formatDateRange`](../../lib/dates.ts:260) — подпись с годом лучше пустой.
 */
function formatDateRangeShort(from: DateOnly, to: DateOnly): string {
  const parts = splitDateOnly(from);
  const endParts = splitDateOnly(to);
  const startLabel = formatDayMonth(from);
  const endLabel = formatDayMonth(to);
  if (parts === null || endParts === null || startLabel === '' || endLabel === '') {
    return formatDateRange(from, to);
  }
  if (parts.month === endParts.month) {
    return `${parts.day} — ${endLabel}`;
  }
  return `${startLabel} — ${endLabel}`;
}

/** Разбирает `YYYY-MM-DD` в числа месяца и дня. Некорректная строка даёт `null`. */
function splitDateOnly(value: DateOnly): { month: number; day: number } | null {
  const [year, month, day] = value.split('-');
  if (year === undefined || month === undefined || day === undefined) return null;
  const monthNumber = Number(month);
  const dayNumber = Number(day);
  if (!Number.isFinite(monthNumber) || !Number.isFinite(dayNumber)) return null;
  return { month: monthNumber, day: dayNumber };
}

/** День и месяц в родительном падеже: «7 декабря». Некорректная дата даёт пустую строку. */
function formatDayMonth(value: DateOnly): string {
  const parts = splitDateOnly(value);
  if (parts === null) return '';
  const name = MONTH_GENITIVE[parts.month - 1];
  if (name === undefined) return '';
  return `${parts.day} ${name}`;
}

/** Подпись базы выручки: по какой дате заказ попадает в период. */
export function basisLabel(basis: RevenueBasis): string {
  return basis === 'payment_date' ? 'по датам оплат' : 'по сроку выдачи';
}

/**
 * Сдвиг опоры периода на одну единицу режима: день/неделя/месяц/год.
 *
 * Это чистая модель представления (правила экрана, а не домена): границы
 * считает [`normalizePeriod()`](../../domain/finance.ts:123), а шаг опоры —
 * стрелки `‹ ›` у строки периода. День — ±1 день, неделя — ±7 дней,
 * месяц — ±1 месяц, год — ±1 год — поверх существующих хелперов
 * [`src/lib/dates.ts`](../../lib/dates.ts:1). Для `'custom'` функция не
 * вызывается: тип параметра этого не допускает.
 */
export function shiftPeriodAnchor(
  anchor: DateOnly,
  kind: Extract<FinancePeriodKind, 'day' | 'week' | 'month' | 'year'>,
  direction: -1 | 1,
): DateOnly {
  switch (kind) {
    case 'day':
      return addDaysToDateOnly(anchor, direction);
    case 'week':
      return addDaysToDateOnly(anchor, 7 * direction);
    case 'month':
      return addMonthsToDateOnly(anchor, direction);
    case 'year':
      return addYearsToDateOnly(anchor, direction);
  }
}

const MONTH_GENITIVE = [
  'января',
  'февраля',
  'марта',
  'апреля',
  'мая',
  'июня',
  'июля',
  'августа',
  'сентября',
  'октября',
  'ноября',
  'декабря',
] as const;

/** Короткие подписи месяцев для оси графика. */
const MONTH_SHORT = [
  'янв',
  'фев',
  'мар',
  'апр',
  'май',
  'июн',
  'июл',
  'авг',
  'сен',
  'окт',
  'ноя',
  'дек',
] as const;

/* ─────────────────────────────────────────────────────────────────────────
 * Общие строки показа
 * ───────────────────────────────────────────────────────────────────────── */

/** Смысловая подсветка строки: та же, что принимает `MoneyText`. */
export type MoneyTone = 'default' | 'muted' | 'success' | 'danger';

/** Строка с подписью и суммой в копейках. */
export interface MoneyLine {
  key: string;
  label: string;
  value: Kopecks;
  tone: MoneyTone;
  /** Расшифровка: как получилась цифра. Показывается мелким текстом. */
  hint?: string;
}

/** Склоняет существительное при числе: 1 заказ, 2 заказа, 5 заказов. */
export function pluralize(count: number, one: string, few: string, many: string): string {
  const value = Math.abs(Math.trunc(count));
  const mod10 = value % 10;
  const mod100 = value % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return few;
  return many;
}

/** Подпись числа заказов: «5 заказов». */
export function ordersCountLabel(count: number): string {
  return `${count} ${pluralize(count, 'заказ', 'заказа', 'заказов')}`;
}

/** Подпись числа изделий/позиций: «3 изделия». */
export function itemsCountLabel(count: number): string {
  return `${count} ${pluralize(count, 'изделие', 'изделия', 'изделий')}`;
}

/** Количество для подписи строки топа: «1,5» без лишних нулей. */
export function formatQuantityView(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Math.round(value * 1000) / 1000;
  return String(rounded).replace('.', ',');
}

/**
 * Подписи единиц отображения топа: `kg → «кг»`, `l → «л»`, `pcs → «шт.»`.
 *
 * Локальная копия слов — как у уже существующих локальных копий
 * ([`OrderCard.tsx:77`](../orders/components/OrderCard.tsx:77),
 * [`WizardSteps.tsx:42`](../orders/components/wizard/WizardSteps.tsx:42)):
 * общий реестр подписей поднимать вне объёма правки (§2, п. 7). Числовая
 * нормализация при этом НЕ дублируется — она целиком в [`units.ts`](../../domain/units.ts:1).
 */
const QUANTITY_UNIT_LABELS: { readonly [U in Unit]: string } = {
  kg: 'кг',
  l: 'л',
  pcs: 'шт.',
  g: 'г',
  ml: 'мл',
};

/** Подпись единицы отображения топа: `kg → «кг»`, `l → «л»`, `pcs → «шт.»`. */
export function quantityUnitLabel(unit: Unit): string {
  return QUANTITY_UNIT_LABELS[unit];
}

/* ─────────────────────────────────────────────────────────────────────────
 * Сводка
 * ───────────────────────────────────────────────────────────────────────── */

/**
 * Строки блока «Сводка».
 *
 * Изделия и доставка — отдельные строки (§3.3): маржинальность относится
 * только к изделиям, а доставка — «чужая» выручка. Итог подписан расшифровкой
 * «изделия + доставка», остаток — «выручка − получено».
 */
export function summaryLines(summary: FinanceSummary): MoneyLine[] {
  const { revenue, averageTicket } = summary;

  // ПЕРЕСМОТР (правка №3, EDIT-32 §4.3): расшифровка остаётся только у строки
  // «Получено» — у остальных пунктов доходов подсказка убрана.
  const lines: MoneyLine[] = [
    {
      key: 'items',
      label: 'Выручка изделий',
      value: revenue.itemsRevenue,
      tone: 'default',
    },
    {
      key: 'delivery',
      label: 'Выручка доставки',
      value: revenue.deliveryRevenue,
      tone: 'muted',
    },
    {
      key: 'total',
      label: 'Выручка всего',
      value: revenue.total,
      tone: 'default',
    },
    {
      key: 'paid',
      label: 'Получено',
      value: revenue.paid,
      tone: revenue.paid > 0 ? 'success' : 'muted',
      hint: 'Деньги, фактически принятые за период',
    },
    {
      key: 'due',
      label: 'Остаток к получению',
      value: revenue.due,
      tone: revenue.due > 0 ? 'danger' : 'muted',
    },
    {
      key: 'average',
      label: 'Средний чек',
      value: averageTicket,
      tone: 'default',
    },
  ];

  return lines;
}

/** Число заказов периода отдельной подписью: это счётчик, а не сумма. */
export function ordersCountText(summary: FinanceSummary): string {
  return ordersCountLabel(summary.revenue.ordersCount);
}

/* ─────────────────────────────────────────────────────────────────────────
 * График выручки по месяцам
 * ───────────────────────────────────────────────────────────────────────── */

/** Точка графика в рублях: значение для `BarChart` и подписи для доступности. */
export interface RevenueChartPoint {
  month: DateOnly;
  /** Выручка месяца в копейках — как пришла из домена. */
  revenue: Kopecks;
  /** Значение для графика в рублях (библиотека работает в единицах столбца). */
  value: number;
  /** Короткая подпись оси: «дек». */
  label: string;
  /** Полная подпись для доступности: «Декабрь 2026: 12 000 ₽». */
  accessibilityLabel: string;
}

/**
 * Точки графика выручки.
 *
 * Месяцы без заказов приходят из домена точками с нулём (`monthlyRevenueSeries`),
 * поэтому разрыв в графике не появляется: ноль — это «выручки не было»,
 * а не «данных нет» (§3.3).
 */
export function revenueChartPoints(points: readonly MonthlyRevenuePoint[]): RevenueChartPoint[] {
  return points.map((point) => ({
    month: point.month,
    revenue: point.revenue,
    value: kopecksToRubles(point.revenue),
    label: monthShortLabel(point.month),
    accessibilityLabel: `${formatMonthTitle(point.month)}: ${formatKopecks(point.revenue)}`,
  }));
}

/** Короткая подпись месяца для оси: «дек». Некорректная дата даёт пустую строку. */
export function monthShortLabel(month: DateOnly): string {
  const index = Number(month.slice(5, 7)) - 1;
  return MONTH_SHORT[index] ?? '';
}

/** Максимум шкалы графика: максимальная выручка месяца или 0. */
export function chartMaxValue(points: readonly RevenueChartPoint[]): number {
  return points.reduce((max, point) => (point.value > max ? point.value : max), 0);
}

/** Есть ли в ряду хоть одна ненулевая точка: иначе график бессмысленен. */
export function hasRevenue(points: readonly RevenueChartPoint[]): boolean {
  return points.some((point) => point.revenue > 0);
}

/* ─────────────────────────────────────────────────────────────────────────
 * График прибыли по месяцам (правка №7, EDIT-12 §6.1)
 *
 * Тот же ряд месяцев, что и у выручки, но со знаком: месяц-убыток не
 * прячется (§2, п. 7). Рубрики подписи со знаком «−» даёт [`formatKopecks`].
 * ───────────────────────────────────────────────────────────────────────── */

/**
 * Точка графика прибыли в рублях: значение и подписи.
 *
 * В отличие от [`RevenueChartPoint`](financeView.ts:237), значение МОЖЕТ быть
 * отрицательным: месяц-убыток показывается, а не приводится к нулю.
 */
export interface ProfitChartPoint {
  month: DateOnly;
  /** Чистая прибыль месяца в копейках — как пришла из домена (знак сохранён). */
  profit: Kopecks;
  /** Значение для графика в рублях (библиотека работает в единицах столбца). */
  value: number;
  /** Короткая подпись оси: «дек». */
  label: string;
  /** Полная подпись для доступности: «Декабрь 2026: 12 000 ₽» или «…: −3 000 ₽». */
  accessibilityLabel: string;
  /** Месяц-убыток: столбец рисуется смысловым тоном `danger` (§10, п. 3). */
  isLoss: boolean;
}

/**
 * Точки графика прибыли.
 *
 * Значения в рублях — [`kopecksToRubles()`](../../domain/money.ts:48) (та же
 * единица столбца, что у выручки), подписи — [`monthShortLabel`](financeView.ts:267)
 * и [`formatMonthTitle`](../../lib/dates.ts:1) + [`formatKopecks`](../../domain/money.ts:85).
 * Знак убытка сохраняется: ноль — «прибыли не было», минус — «месяц в убытке».
 */
export function profitChartPoints(points: readonly MonthlyProfitPoint[]): ProfitChartPoint[] {
  return points.map((point) => ({
    month: point.month,
    profit: point.profit,
    value: kopecksToRubles(point.profit),
    label: monthShortLabel(point.month),
    accessibilityLabel: `${formatMonthTitle(point.month)}: ${formatKopecks(point.profit)}`,
    isLoss: point.profit < 0,
  }));
}

/**
 * Верх шкалы графика прибыли: максимальная положительная прибыль месяца или 0.
 *
 * Если максимум нулевой (только убытки), график всё равно рисуется по нижней
 * границе: см. [`profitChartMinValue`](financeView.ts:1) и `mostNegativeValue`.
 */
export function profitChartMaxValue(points: readonly ProfitChartPoint[]): number {
  return points.reduce((max, point) => (point.value > max ? point.value : max), 0);
}

/** Нижняя граница графика прибыли: минимальная (самая отрицательная) прибыль или 0. */
export function profitChartMinValue(points: readonly ProfitChartPoint[]): number {
  return points.reduce((min, point) => (point.value < min ? point.value : min), 0);
}

/** Есть ли в ряду прибыли хоть одна ненулевая точка: иначе график бессмысленен. */
export function hasProfit(points: readonly ProfitChartPoint[]): boolean {
  return points.some((point) => point.profit !== 0);
}

/* ─────────────────────────────────────────────────────────────────────────
 * Диаграмма «Мои доходы» (правка №3, EDIT-30 §5.1)
 *
 * Единый блок выручки и прибыли: пара столбцов на месяц/год. Модель не
 * считает ни одной суммы — только переводит готовые доменные значения
 * ([`IncomeSeries`](../../domain/finance.ts:847)/[`IncomeYearPoint`](../../domain/finance.ts:856))
 * в рубли для `BarChart` и в подписи для доступности. Второй формулы нет.
 * ───────────────────────────────────────────────────────────────────────── */

/** Видимость рядов диаграммы: обе кнопки-тумблера независимы (§5.2). */
export interface IncomeVisibility {
  revenue: boolean;
  profit: boolean;
}

/**
 * Пара столбцов одного месяца/года: выручка и прибыль в рублях.
 *
 * `key` — опознавательный знак точки (`YYYY-MM-01` для месяца, `YYYY` для
 * года): по нему сравнивается выбранный столбец, поэтому он не зависит от
 * подписи оси и остаётся стабильным при смене подписи.
 */
export interface IncomeBarPair {
  /** `YYYY-MM-01` (месяц) или `YYYY` (год). */
  key: string;
  /** Короткая подпись оси: «дек» или «2026». */
  label: string;
  /** Выручка, рубли (для `BarChart`). */
  revenueRub: number;
  /** Прибыль, рубли (знак сохранён). */
  profitRub: number;
  /** Подпись для скринридера: «Декабрь 2026: выручка 12 000 ₽, прибыль −3 000 ₽». */
  accessibilityLabel: string;
}

/**
 * Пары столбцов по месяцам ряда «доход».
 *
 * Месяцы без продаж приходят из домена точками с нулями (непрерывный ряд
 * `first..last`), поэтому разрывов в диаграмме нет: ноль честно значит «не было».
 */
export function incomeBarsForMonths(series: IncomeSeries): IncomeBarPair[] {
  return series.months.map((point) => ({
    key: point.month,
    label: monthShortLabel(point.month),
    revenueRub: kopecksToRubles(point.revenue),
    profitRub: kopecksToRubles(point.profit),
    accessibilityLabel: `${formatMonthTitle(point.month)}: выручка ${formatKopecks(
      point.revenue,
    )}, прибыль ${formatKopecks(point.profit)}`,
  }));
}

/** Пары столбцов по годам: подпись оси — сам год, сумма года — из домена. */
export function incomeBarsForYears(years: readonly IncomeYearPoint[]): IncomeBarPair[] {
  return years.map((point) => ({
    key: point.year,
    label: point.year,
    revenueRub: kopecksToRubles(point.revenue),
    profitRub: kopecksToRubles(point.profit),
    accessibilityLabel: `${point.year}: выручка ${formatKopecks(
      point.revenue,
    )}, прибыль ${formatKopecks(point.profit)}`,
  }));
}

/**
 * Верх шкалы диаграммы: максимум по ВИДИМЫМ рядам.
 *
 * Выручка и положительная прибыль поднимают верх; убыток вниз не тянет —
 * его считает [`incomeMinValue`](financeView.ts:1) через `mostNegativeValue`.
 */
export function incomeMaxValue(pairs: readonly IncomeBarPair[], visible: IncomeVisibility): number {
  let max = 0;
  for (const pair of pairs) {
    if (visible.revenue && pair.revenueRub > max) max = pair.revenueRub;
    if (visible.profit && pair.profitRub > max) max = pair.profitRub;
  }
  return max;
}

/** Нижняя граница диаграммы: минимум прибыли по видимым рядам, но не выше нуля. */
export function incomeMinValue(pairs: readonly IncomeBarPair[], visible: IncomeVisibility): number {
  if (!visible.profit) return 0;
  let min = 0;
  for (const pair of pairs) {
    if (pair.profitRub < min) min = pair.profitRub;
  }
  return min;
}

/** Есть ли в ВИДИМЫХ рядах хоть одна ненулевая точка: иначе диаграмма бессмысленна. */
export function incomeHasData(pairs: readonly IncomeBarPair[], visible: IncomeVisibility): boolean {
  return pairs.some(
    (pair) => (visible.revenue && pair.revenueRub > 0) || (visible.profit && pair.profitRub !== 0),
  );
}

/**
 * Округляет шаг оси до «красивого» числа (1, 2 или 5 на разряд): подписи оси
 * читаются как «−2 000 ₽», а не «−1 857 ₽». Нечисло/ноль даёт `0`.
 */
function niceAxisStep(raw: number): number {
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  const power = Math.pow(10, Math.floor(Math.log10(raw)));
  const normalized = raw / power;
  const multiplier = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
  return multiplier * power;
}

/** Готовая шкала диаграммы: верх, низ и шаги осей (в рублях). */
export interface IncomeAxis {
  /** Верх шкалы (положительная часть), рубли. */
  maxValue: number;
  /** Низ шкалы (отрицательная часть прибыли), рубли, ≤ 0. */
  mostNegativeValue: number;
  /** Шаг одной секции оси, рубли. */
  stepValue: number;
  /** Число секций выше нуля. */
  noOfSections: number;
  /** Число секций ниже нуля — от фактического минимума, чтобы столбцы не обрезались. */
  noOfSectionsBelowXAxis: number;
}

/**
 * Считает шкалу диаграммы так, чтобы НИ положительные, ни отрицательные
 * столбцы не обрезались (§5.1).
 *
 * Один общий шаг оси для обоих знаков (иначе убыток и выручка были бы
 * несравнимы), шаг округлён до «красивого» числа. Число секций ниже нуля —
 * `ceil(|минимум| / шаг)`: ровно столько, сколько нужно самому глубокому
 * убытку, а не фиксированные две секции.
 */
export function incomeAxis(pairs: readonly IncomeBarPair[], visible: IncomeVisibility): IncomeAxis {
  const positive = Math.max(incomeMaxValue(pairs, visible), 0);
  const negative = Math.max(-incomeMinValue(pairs, visible), 0);
  // Ориентир — 4 секции для доминирующей стороны, шаг округлён до «красивого».
  const stepValue = niceAxisStep(Math.max(positive, negative) / 4);

  if (stepValue === 0) {
    return {
      maxValue: 1,
      mostNegativeValue: 0,
      stepValue: 1,
      noOfSections: 1,
      noOfSectionsBelowXAxis: 0,
    };
  }

  // `maxValue` и `mostNegativeValue` кратны шагу: `maxValue / noOfSections`
  // совпадает с переданным `stepValue`, поэтому шкала рисуется ровно,
  // а число секций — ровно столько, сколько нужно столбцам.
  const noOfSections = Math.max(Math.ceil(positive / stepValue), positive > 0 ? 1 : 0);
  const noOfSectionsBelowXAxis = negative > 0 ? Math.ceil(negative / stepValue) : 0;

  return {
    maxValue: stepValue * noOfSections,
    mostNegativeValue: -stepValue * noOfSectionsBelowXAxis,
    stepValue,
    noOfSections: Math.max(noOfSections, 1),
    noOfSectionsBelowXAxis,
  };
}

/** Что выбрано под диаграммой: режим и знак точки (месяц или год). */
export interface IncomeSelection {
  mode: 'month' | 'year';
  /** `YYYY-MM-01` для месяца, `YYYY` для года — как `key` пары. */
  key: string;
}

/** Подпись выбранного месяца/года для блока под графиком. */
export function incomeSelectionTitle(selection: IncomeSelection): string {
  return selection.mode === 'month' ? formatMonthTitle(selection.key) : selection.key;
}

/* ─────────────────────────────────────────────────────────────────────────
 * Круговая диаграмма разложения выручки (правка №8, EDIT-13 §4.1)
 *
 * Чистая модель круга, выносок и легенды: на вход — готовое разложение
 * [`revenueBreakdown()`](../../domain/finance.ts:935) из сводки, на выход —
 * данные `PieChart`, геометрия выносок сумм и строки легенды. Ни одна сумма
 * не пересчитывается.
 *
 * ПЕРЕСМОТР (правка №8, EDIT-13, решения заказчика от 2026-12-24). Прежний
 * вариант брал цвета из runtime-палитры и печатал суммы в легенде; принят макет
 * с ФИКСИРОВАННОЙ палитрой секторов (не зависящей от цветовой схемы), суммами
 * вне круга на ломаных выносках и легендой-маркерами в два столбца. Прежние
 * решения не удаляются молча: цвета теперь константа [`SECTOR_COLORS`],
 * подписи сумм живут в [`sectorCallouts()`], а легенда — в
 * [`sectorLegendLines()`].
 *
 * Формулировки со знаком сохраняются: отрицательная прибыль — «Убыток»,
 * отрицательное «не оплачено» — «Переплата» (§3.3).
 * ───────────────────────────────────────────────────────────────────────── */

/**
 * Фиксированные цвета секторов (решение заказчика). Намеренно НЕ из темы:
 * цвет — смысловой опознавательный знак сектора, он не должен «плыть» между
 * светлыми схемами. Жёлтый затемнён до золотистого для читаемости на светлом фоне.
 */
export const SECTOR_COLORS: Record<RevenueSectorKind, string> = {
  cost: '#D32F2F', // себестоимость изделий — красный
  orderExpenses: '#EF6C00', // затраты заказов — оранжевый
  generalExpenses: '#7B1FA2', // общие расходы — фиолетовый
  tax: '#1565C0', // налог — синий
  netProfit: '#2E9E4F', // чистая прибыль — зелёный
  due: '#D9A400', // не оплачено — золотистый (читаемо на белом)
};

/** Сектор круга: площадь, опознавательный цвет и подпись доступности. */
export interface SectorChartItem {
  kind: RevenueSectorKind;
  /** Значение для `PieChart`: модуль (круг не знает про минус). */
  value: number;
  /** Цвет из фиксированной палитры [`SECTOR_COLORS`]. */
  color: string;
  /** Сумма со знаком, но БЕЗ знака рубля: место экономится под подписи выносок. */
  amountText: string;
  /** Подпись для скринридера: «Чистая прибыль: 12 000 ₽». */
  accessibilityLabel: string;
}

/**
 * Подпись сектора со знаком и смыслом.
 *
 * Отрицательная прибыль — «Убыток», отрицательное «не оплачено» —
 * «Переплата» (§3.3). Остальные секторы сохраняют доменный ярлык.
 */
export function sectorDisplayLabel(sector: {
  kind: RevenueSectorKind;
  label: string;
  isNegative: boolean;
}): string {
  if (sector.kind === 'netProfit' && sector.isNegative) return 'Убыток';
  if (sector.kind === 'due' && sector.isNegative) return 'Переплата';
  return sector.label;
}

/**
 * Порядок секторов на круге, заданный заказчиком (по часовой стрелке от 12):
 * налог → себестоимость → затраты заказов → общие расходы → не оплачено →
 * чистая прибыль (чистая прибыль примыкает к 12 часам слева и заканчивается на 12).
 */
const SECTOR_CLOCK_ORDER: readonly RevenueSectorKind[] = [
  'tax',
  'cost',
  'orderExpenses',
  'generalExpenses',
  'due',
  'netProfit',
];

/**
 * Секторы в порядке круга и с ненулевой площадью. Нулевые не рисуются — иначе
 * `PieChart` показал бы вырожденную долю, а выноска указывала бы в пустоту.
 * Порядок массива = порядок долей по часовой стрелке, поэтому он и есть раскладка.
 */
function orderedSectors(breakdown: RevenueBreakdown): RevenueSector[] {
  const byKind = new Map<RevenueSectorKind, RevenueSector>(
    breakdown.sectors.map((sector) => [sector.kind, sector]),
  );
  return SECTOR_CLOCK_ORDER.flatMap((kind) => {
    const sector = byKind.get(kind);
    return sector !== undefined && sector.magnitude > 0 ? [sector] : [];
  });
}

/** Секторы круга: площадь, цвет и сумма в порядке часовой стрелки (§4.2). */
export function sectorChartItems(breakdown: RevenueBreakdown): SectorChartItem[] {
  return orderedSectors(breakdown).map((sector) => {
    const displayLabel = sectorDisplayLabel(sector);
    return {
      kind: sector.kind,
      value: sector.magnitude,
      color: SECTOR_COLORS[sector.kind],
      // Сумма без «₽»: символ занимает место, а сумма и так денежная.
      amountText: formatKopecks(sector.value, { withSymbol: false }),
      accessibilityLabel: `${displayLabel}: ${formatKopecks(sector.value)}`,
    };
  });
}

/**
 * Ширина подписи суммы у выноски: без знака «₽» суммы короткие, поэтому резерв
 * узкий — выигранное место уходит на увеличение радиуса круга.
 */
export const CALLOUT_LABEL_WIDTH = 52;
/** Половина высоты строки подписи: центрирует текст на полке ломаной. */
const CALLOUT_LABEL_HALF = 8;

/** Геометрия блока диаграммы: круг по центру и место под выноски по бокам. */
export interface PieLayout {
  /** Проп `radius` для `PieChart` (в точках). */
  radius: number;
  /** Ширина блока (круг + боковые выноски с подписями). */
  width: number;
  /** Высота блока (круг + вертикальный запас под выноски). */
  height: number;
  /** Центр круга по X в координатах блока. */
  centerX: number;
  /** Центр круга по Y в координатах блока. */
  centerY: number;
}

/** Отступ излома ломаной наружу от кольца. */
const CALLOUT_ELBOW_PAD = 12;
/** Горизонтальная полка выноски за изломом. */
const CALLOUT_SHELF_PAD = 8;
/** Зазор между концом полки и подписью. */
const CALLOUT_LABEL_GAP = 4;
/** Минимальный и максимальный радиус круга: узкий экран — компактнее. */
const CALLOUT_RADIUS_MIN = 32;
const CALLOUT_RADIUS_MAX = 92;
/** Вертикальный запас блока сверх круга и выносок. */
const CALLOUT_VERTICAL_PAD = 12;

/**
 * Геометрия блока диаграммы под доступную ширину контейнера.
 *
 * Круг центрируется, по бокам резервируется место под выноски с суммами.
 * Размеры считаются от ширины, поэтому блок целиком укладывается в карточку
 * и ничего не обрезается; на узком экране круг просто становится меньше.
 */
export function pieLayout(containerWidth: number): PieLayout {
  const width = Math.max(200, Math.round(containerWidth > 0 ? containerWidth : 320));
  const sideReserve =
    CALLOUT_LABEL_WIDTH + CALLOUT_LABEL_GAP + CALLOUT_ELBOW_PAD + CALLOUT_SHELF_PAD;
  // Радиус считается ОТ ширины: круг и обе боковые выноски всегда вместе
  // укладываются в блок, поэтому подписи сумм не обрезаются ни на узком экране.
  const radius = Math.round(
    Math.min(CALLOUT_RADIUS_MAX, Math.max(CALLOUT_RADIUS_MIN, width / 2 - sideReserve)),
  );
  const centerX = width / 2;
  const centerY = radius + CALLOUT_ELBOW_PAD + CALLOUT_VERTICAL_PAD;
  const height = centerY + radius + CALLOUT_ELBOW_PAD + CALLOUT_VERTICAL_PAD;
  return { radius, width, height, centerX, centerY };
}

/** Сторона выноски: правая половина круга или левая. */
export type CalloutSide = 'left' | 'right';

/** Выноска суммы за пределами круга: ломаная-указатель и подпись. */
export interface SectorCallout {
  kind: RevenueSectorKind;
  /** Цвет ломаной и подписи — цвет своего сектора ([`SECTOR_COLORS`]). */
  color: string;
  side: CalloutSide;
  /** Подпись суммы со знаком: «−3 000 ₽» для убытка и переплаты. */
  text: string;
  /** Точки ломаной в координатах блока диаграммы. */
  points: string;
  /** Левый край подписи по X (с учётом ширины [`CALLOUT_LABEL_WIDTH`]). */
  labelLeft: number;
  /** Центр подписи по Y. */
  labelTop: number;
  accessibilityLabel: string;
}

/**
 * Выноски сумм вокруг круга: одна на каждый нарисованный сектор.
 *
 * Сумма не вписывается внутрь кольца (тонкие секторы и узкие экраны ломали бы
 * текст), поэтому все суммы выносятся наружу и соединяются с сектором ломаной
 * линией-указателем без наконечника. Точка привязки — середина дуги сектора.
 */
export function sectorCallouts(breakdown: RevenueBreakdown, layout: PieLayout): SectorCallout[] {
  // Тот же порядок, что у долей круга: выноска каждой суммы привязана к середине
  // своей дуги, поэтому раскладка обязана совпадать с `sectorChartItems`.
  const drawn = orderedSectors(breakdown);
  const totalMagnitude = drawn.reduce((sum, sector) => sum + sector.magnitude, 0);
  const { radius, centerX, centerY } = layout;

  let cumulative = 0;
  return drawn.map((sector) => {
    const fraction = totalMagnitude === 0 ? 0 : sector.magnitude / totalMagnitude;
    const mid = cumulative + fraction / 2;
    cumulative += fraction;

    // Угол середины сектора: 0 рад — «12 часов», далее по часовой стрелке.
    const theta = 2 * Math.PI * mid;
    const sin = Math.sin(theta);
    const cos = Math.cos(theta);
    const side: CalloutSide = sin >= 0 ? 'right' : 'left';

    const startX = centerX + (radius + 2) * sin;
    const startY = centerY - (radius + 2) * cos;
    const elbowX = centerX + (radius + CALLOUT_ELBOW_PAD) * sin;
    const elbowY = centerY - (radius + CALLOUT_ELBOW_PAD) * cos;
    const shelfX =
      side === 'right'
        ? centerX + radius + CALLOUT_ELBOW_PAD + CALLOUT_SHELF_PAD
        : centerX - radius - CALLOUT_ELBOW_PAD - CALLOUT_SHELF_PAD;

    const labelLeft =
      side === 'right'
        ? shelfX + CALLOUT_LABEL_GAP
        : shelfX - CALLOUT_LABEL_GAP - CALLOUT_LABEL_WIDTH;

    const displayLabel = sectorDisplayLabel(sector);
    return {
      kind: sector.kind,
      color: SECTOR_COLORS[sector.kind],
      side,
      text: formatKopecks(sector.value, { withSymbol: false }),
      points: `${startX},${startY} ${elbowX},${elbowY} ${shelfX},${elbowY}`,
      labelLeft,
      // `-CALLOUT_LABEL_HALF`: подпись центрируется НА полке ломаной, а не
      // свисает под ней (`top` в RN — верхний край, а не центр строки).
      labelTop: elbowY - CALLOUT_LABEL_HALF,
      accessibilityLabel: `${displayLabel}: ${formatKopecks(sector.value)}`,
    };
  });
}

/** Строка легенды-маркера: цвет и подпись сектора (без сумм). */
export interface SectorLegendItem {
  kind: RevenueSectorKind;
  color: string;
  label: string;
  accessibilityLabel: string;
}

/**
 * Порядок легенды, заданный заказчиком (два столбца по три строки):
 * прибыль/себестоимость/не оплачено, затем затраты/общие/налог.
 */
const SECTOR_LEGEND_ORDER: readonly RevenueSectorKind[] = [
  'netProfit',
  'cost',
  'due',
  'orderExpenses',
  'generalExpenses',
  'tax',
];

/**
 * Строки легенды-маркеров: цветной квадратик и название сектора.
 *
 * Суммы и проценты из легенды убраны намеренно (решение заказчика): они уже
 * стоят на выносках вокруг круга, а легенда нужна лишь как расшифровка цвета.
 * Порядок — по [`SECTOR_LEGEND_ORDER`], чтобы столбцы читались как в макете.
 */
export function sectorLegendLines(breakdown: RevenueBreakdown): SectorLegendItem[] {
  const byKind = new Map<RevenueSectorKind, RevenueSector>(
    breakdown.sectors.map((sector) => [sector.kind, sector]),
  );
  return SECTOR_LEGEND_ORDER.flatMap((kind) => {
    const sector = byKind.get(kind);
    if (sector === undefined) return [];
    const displayLabel = sectorDisplayLabel(sector);
    return [
      {
        kind: sector.kind,
        color: SECTOR_COLORS[sector.kind],
        label: displayLabel,
        accessibilityLabel: displayLabel,
      },
    ];
  });
}

/** Есть ли что раскладывать: пирог строится от выручки, при нуле — пусто (§4.4). */
export function hasBreakdown(breakdown: RevenueBreakdown): boolean {
  return breakdown.total > 0;
}

/* ─────────────────────────────────────────────────────────────────────────
 * Топы
 * ───────────────────────────────────────────────────────────────────────── */

/** Строка топа: название, список подписей и сумма. */
export interface TopRow {
  key: string;
  title: string;
  /** Подписи под названием: у изделий — до трёх «Продано: …», у клиентов — одна. */
  details: readonly string[];
  /** Сумма строки, копейки (у изделий — общая по всем единицам). */
  value: Kopecks;
}

/**
 * Строки топа изделий: название, записи «Продано» по единицам и общая выручка.
 *
 * Изделие показывается ОДИН раз, а подписей «Продано» может быть до трёх
 * (масса, объём, штуки): каждой записи [`TopProduct.quantities`] соответствует
 * своя строка «Продано: 1,5 кг». Порядок задан доменом (`kg → l → pcs`); пустой
 * `quantities` даёт изделие без «Продано». Сумма — одна общая по всем единицам.
 */
export function topProductRows(products: readonly TopProduct[]): TopRow[] {
  return products.map((product) => ({
    key: product.productId ?? `name:${product.name}`,
    title: product.name.trim() === '' ? 'Без названия' : product.name,
    details:
      product.quantities.length === 0
        ? []
        : product.quantities.map(
            (q) => `Продано: ${formatQuantityView(q.quantity)} ${quantityUnitLabel(q.unit)}`,
          ),
    value: product.revenue,
  }));
}

/** Строки топа клиентов: имя, число заказов и выручка. */
export function topClientRows(clients: readonly TopClient[]): TopRow[] {
  return clients.map((client) => ({
    key: client.clientId,
    title: client.name.trim() === '' ? 'Без имени' : client.name,
    details: [ordersCountLabel(client.ordersCount)],
    value: client.revenue,
  }));
}

/* ─────────────────────────────────────────────────────────────────────────
 * Расходы по категориям
 * ───────────────────────────────────────────────────────────────────────── */

/** Подписи категорий расходов на человеческом языке. */
export const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  ingredients: 'Ингредиенты',
  packaging: 'Упаковка',
  delivery: 'Доставка',
  rent: 'Аренда',
  ads: 'Реклама',
  equipment: 'Оборудование',
  taxes: 'Налоги',
  other: 'Прочее',
};

/** Варианты категории для формы расхода. */
export const EXPENSE_CATEGORY_OPTIONS: readonly { category: ExpenseCategory; label: string }[] =
  EXPENSE_CATEGORIES.map((category) => ({
    category,
    label: EXPENSE_CATEGORY_LABELS[category],
  }));

/** Подпись категории; неизвестное значение показывается как «Прочее». */
export function expenseCategoryLabel(category: ExpenseCategory): string {
  return EXPENSE_CATEGORY_LABELS[category] ?? 'Прочее';
}

/** Строка расходов по категории. */
export interface ExpenseCategoryRow {
  category: ExpenseCategory;
  label: string;
  value: Kopecks;
  /** Ноль в категории — «здесь не тратили», а не пропуск строки. */
  isEmpty: boolean;
}

/**
 * Строки расходов по всем категориям.
 *
 * Возвращаются ВСЕ категории, включая нулевые: сводке нужна полная картина
 * «где ноль», а не только ненулевые строки. Сумма строк равна итогу расходов —
 * каждая сумма попадает ровно в одну категорию.
 */
export function expenseCategoryRows(
  byCategory: Record<ExpenseCategory, Kopecks>,
): ExpenseCategoryRow[] {
  return EXPENSE_CATEGORIES.map((category) => {
    const value = byCategory[category] ?? 0;
    return {
      category,
      label: expenseCategoryLabel(category),
      value,
      isEmpty: value === 0,
    };
  });
}

/** Общие расходы периода: строки БЕЗ привязки к заказу (их правят на экране). */
export function generalExpenses(rows: readonly ExpenseView[]): ExpenseView[] {
  return rows.filter((row) => row.orderId === null);
}

/** Затраты заказов периода: строки СО ссылкой на заказ (их правят в карточке). */
export function orderLinkedTotal(rows: readonly ExpenseView[]): Kopecks {
  return rows.reduce((total, row) => (row.orderId === null ? total : total + row.amount), 0);
}

/* ─────────────────────────────────────────────────────────────────────────
 * Налог и чистая прибыль
 * ───────────────────────────────────────────────────────────────────────── */

/** Строка блока налога: подпись, сумма и признак «итог». */
export interface BreakdownLine extends MoneyLine {
  /** Итоговая строка блока: выделяется крупнее остальных. */
  isTotal?: boolean;
}

/**
 * Строки расчёта налога НПД.
 *
 * Показываются обе базы и обе суммы налога: ставка у физлиц и юрлиц разная,
 * и одиночное «налог 2 000 ₽» не даёт проверить цифру. При режиме `none`
 * база заполнена справочно, а налог — нули: пользователь видит порядок цифр.
 */
export function taxLines(tax: TaxBreakdown): BreakdownLine[] {
  const { base, rates } = tax;
  const isNpd = tax.mode === 'npd';

  return [
    {
      key: 'base-individual',
      label: isNpd ? `Получено от физлиц (${rates.individualPercent} %)` : 'Получено от физлиц',
      value: base.individual,
      tone: 'muted',
      hint: 'Налоговая база по ставке для физлиц',
    },
    {
      key: 'base-legal',
      label: isNpd ? `Получено от юрлиц (${rates.legalPercent} %)` : 'Получено от юрлиц',
      value: base.legal,
      tone: 'muted',
      hint: 'Налоговая база по ставке для юрлиц и ИП',
    },
    {
      key: 'tax-individual',
      label: 'Налог с физлиц',
      value: tax.individualTax,
      tone: 'default',
    },
    {
      key: 'tax-legal',
      label: 'Налог с юрлиц',
      value: tax.legalTax,
      tone: 'default',
    },
    {
      key: 'tax-total',
      label: 'Налог всего',
      value: tax.tax,
      tone: tax.tax > 0 ? 'danger' : 'muted',
      hint: tax.mode === 'none' ? 'Режим налога выключен в настройках' : 'НПД по ставкам',
      isTotal: true,
    },
  ];
}

/** Показывать ли оговорку о налоге: только когда есть цифра налога (§3.4). */
export function taxDisclaimerText(tax: TaxBreakdown): string | null {
  return tax.disclaimer.trim() === '' ? null : tax.disclaimer;
}

/**
 * Строки расшифровки чистой прибыли.
 *
 * Формула домена — `получено − себестоимость − расходы − налог`. Вычитаемые
 * строки отдаются отрицательными: блок читается как выписка, и сумма строк
 * сходится с итогом без пояснений. Сама прибыль может быть отрицательной —
 * убыток показывается, а не прячется (§3.4).
 */
export function profitLines(profit: ProfitBreakdown): BreakdownLine[] {
  const netTone: MoneyTone = profit.netProfit < 0 ? 'danger' : 'success';

  return [
    {
      key: 'paid',
      label: 'Получено',
      value: profit.paid,
      tone: 'default',
      hint: 'Деньги, принятые за период',
    },
    {
      key: 'cost',
      label: 'Себестоимость изделий',
      value: -profit.cost,
      tone: 'muted',
      hint: 'Снимки себестоимости выполненных заказов',
    },
    {
      key: 'expenses',
      label: 'Расходы периода',
      value: -profit.expenses,
      tone: 'muted',
      hint: 'Общие расходы и затраты заказов',
    },
    {
      key: 'tax',
      label: 'Налог',
      value: -profit.tax,
      tone: 'muted',
      hint: 'НПД по ставкам; при выключенной настройке — ноль',
    },
    {
      key: 'net',
      label: 'Чистая прибыль',
      value: profit.netProfit,
      tone: netTone,
      hint: 'Получено − себестоимость − расходы − налог',
      isTotal: true,
    },
  ];
}

/** Подпись маржинальности прибыли: «20 % от полученного». Пустая выручка — пусто. */
export function profitMarginText(profit: ProfitBreakdown): string | null {
  return profit.paid > 0 ? `${profit.marginPercent} % от полученного` : null;
}

/* ─────────────────────────────────────────────────────────────────────────
 * Блок «Затраты заказа» в карточке
 * ───────────────────────────────────────────────────────────────────────── */

/** Подпись блока затрат заказа: что означают эти деньги. */
export const ORDER_EXPENSES_NOTE =
  'Затраты заказа — ваши расходы: упаковка, декор, доставка. Итог заказа, оплаты и остаток они не меняют.';

/**
 * Оговорка под предварительной чистой прибылью (мини-правка 5-3, пункт 4).
 *
 * Название «Чистая прибыль по заказу» — расчёт, а не факт: выручка берётся как
 * «Итого» блока денег выше при полной оплате, а отдельная строка «Выручка» не
 * дублируется (§3.4). Константа рядом с [`ORDER_EXPENSES_NOTE`](financeView.ts:506),
 * чтобы формулировка не расползалась по экранам.
 */
export const ORDER_PROFIT_NOTE =
  'Предварительный расчёт; выручка — «Итого» заказа выше, при полной оплате.';

/**
 * Строки блока «Затраты заказа» с предварительной чистой прибылью.
 *
 * Себестоимость изделий — снимок заказа (`cost_snapshot`), затраты — сумма
 * строк расхода, полная себестоимость — их сумма. Ни одна из строк не меняет
 * итог заказа: значения берутся из чистой модели [`orderExpensesModel()`](orderExpenses.ts:101),
 * где итог, оплаты и остаток считаются только по полям заказа (решения №21, №29).
 *
 * После «Полной себестоимости» добавляются справочные предварительные строки
 * (пункт 4): «Налог (предварительно)» — только при налоге > 0, и итоговая
 * «Чистая прибыль по заказу» — тон по знаку (убыток `danger`). Строка «Выручка»
 * не дублируется: это «Итого» блока денег выше, о чём говорит оговорка.
 */
export function orderExpenseLines(model: OrderExpensesModel): BreakdownLine[] {
  const lines: BreakdownLine[] = [
    {
      key: 'items-cost',
      label: 'Себестоимость изделий',
      value: model.itemsCost,
      tone: 'muted',
      hint: 'Снимок себестоимости заказа',
    },
    {
      key: 'expenses',
      label: 'Затраты заказа',
      value: model.expensesTotal,
      tone: 'default',
      hint: 'Упаковка, декор и прочие расходы по заказу',
    },
    {
      key: 'full-cost',
      label: 'Полная себестоимость',
      value: model.fullCost,
      tone: 'default',
      hint: 'Себестоимость изделий + затраты заказа',
    },
  ];

  // Налог показывается только когда он есть: нулевая строка — шум (§3.4).
  if (model.tax > 0) {
    lines.push({
      key: 'tax',
      label: 'Налог (предварительно)',
      value: model.tax,
      tone: 'muted',
      hint: 'НПД со всей выручки заказа по ставке типа клиента',
    });
  }

  lines.push({
    key: 'net-profit',
    label: 'Чистая прибыль по заказу',
    value: model.netProfit,
    // Убыток — красным и отрицательным числом: скрывать минус нельзя (§3.4).
    tone: model.netProfit < 0 ? 'danger' : 'success',
    hint: 'Итого − полная себестоимость − налог (при полной оплате)',
    isTotal: true,
  });

  return lines;
}

/* ─────────────────────────────────────────────────────────────────────────
 * Единый CTA в блоках расходов (правка №4)
 * ───────────────────────────────────────────────────────────────────────── */

/** Вид блока расходов: затраты заказа или общие расходы периода. */
export type ExpenseBlockKind = 'order' | 'period';

/**
 * Единственная точка CTA действия в блоке расходов (правка №4).
 *
 * Правило: у блока расходов ровно один CTA — постоянная нижняя кнопка,
 * видимая и в пустом состоянии, и при наличии строк. Пустое состояние
 * объясняет следующий шаг текстом и CTA НЕ дублирует.
 */
export interface ExpenseBlockAction {
  /** Видна ли постоянная нижняя кнопка в любом состоянии блока. */
  readonly persistent: true;
  /** Показывает ли пустое состояние собственную кнопку действия. */
  readonly emptyStateAction: false;
}

/** Метаданные CTA блока расходов: одно действие на блок, без дубля в пустом состоянии. */
export function expenseBlockAction(_kind: ExpenseBlockKind): ExpenseBlockAction {
  return { persistent: true, emptyStateAction: false };
}
