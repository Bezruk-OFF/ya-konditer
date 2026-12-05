/**
 * Денежные расчёты приложения «Я кондитер».
 *
 * Главное правило: все суммы внутри приложения хранятся и считаются
 * ТОЛЬКО в копейках, целым числом. Никогда не используем число с плавающей
 * точкой для денег — ошибка округления в себестоимости разрушает доверие
 * ко всей финансовой картине приложения.
 *
 * Модуль не зависит от React и от базы данных, поэтому покрывается
 * юнит-тестами без запуска эмулятора.
 */

/** Сумма в копейках. Целое число, может быть отрицательным (например, скидка). */
export type Kopecks = number;

const KOPECKS_PER_RUBLE = 100;

/** Неразрывный пробел: разделитель разрядов и отбивка символа рубля. */
const NBSP = '\u00A0';

/**
 * Проверяет, что значение является корректной суммой в копейках.
 * Отсекает NaN, бесконечность и дробные значения — они всегда означают ошибку в логике.
 */
export function isValidKopecks(value: unknown): value is Kopecks {
  return typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value);
}

/**
 * Приводит число копеек к целому.
 * Применяется на границах, где появляется результат деления или процент.
 */
export function roundKopecks(value: number): Kopecks {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value);
}

/** Рубли в копейки. Округляет до копейки, чтобы не тянуть дробный хвост. */
export function rublesToKopecks(rubles: number): Kopecks {
  if (!Number.isFinite(rubles)) return 0;
  return roundKopecks(rubles * KOPECKS_PER_RUBLE);
}

/**
 * Копейки в рубли.
 * Возвращает дробное число: только для отображения и графиков, не для расчётов.
 */
export function kopecksToRubles(kopecks: Kopecks): number {
  return kopecks / KOPECKS_PER_RUBLE;
}

/**
 * Разбирает сумму, введённую пользователем в текстовое поле.
 *
 * Терпимо относится к тому, как люди реально пишут суммы:
 * «1 250», «1250,50», «1250.5», «1 250 ₽», « 900 », пустая строка.
 * Запятая и точка равноценны как десятичный разделитель,
 * пробелы (включая неразрывные) внутри числа игнорируются.
 *
 * Возвращает копейки или null, если строку нельзя понять как сумму.
 */
export function parseAmountToKopecks(input: string): Kopecks | null {
  if (typeof input !== 'string') return null;

  const cleaned = input
    .replace(/\s|\u00A0/g, '')
    .replace(/₽|руб\.?|р\./gi, '')
    .trim();

  if (cleaned === '') return null;

  // Оставляем только цифры, минус и разделитель. Разделитель нормализуем в точку.
  const normalized = cleaned.replace(/,/g, '.');
  if (!/^-?\d*\.?\d*$/.test(normalized)) return null;
  if (normalized === '.' || normalized === '-' || normalized === '-.') return null;

  const asNumber = Number(normalized);
  if (!Number.isFinite(asNumber)) return null;

  // Округляем до копейки: третьего знака после запятой в деньгах не существует.
  return roundKopecks(asNumber * KOPECKS_PER_RUBLE);
}

/** Форматирует копейки для показа: 125000 превращается в «1 250 ₽». */
export function formatKopecks(kopecks: Kopecks, options?: { withSymbol?: boolean }): string {
  const withSymbol = options?.withSymbol ?? true;
  const safe = isValidKopecks(kopecks) ? kopecks : 0;

  const negative = safe < 0;
  const absolute = Math.abs(safe);
  const rubles = Math.trunc(absolute / KOPECKS_PER_RUBLE);
  const remainder = absolute % KOPECKS_PER_RUBLE;

  const rublesText = rubles.toString().replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
  const sign = negative ? '−' : '';
  const fraction = remainder === 0 ? '' : `,${remainder.toString().padStart(2, '0')}`;

  return `${sign}${rublesText}${fraction}${withSymbol ? `${NBSP}₽` : ''}`;
}

/** Суммирует список сумм, игнорируя некорректные значения. */
export function sumKopecks(values: readonly Kopecks[]): Kopecks {
  return values.reduce<Kopecks>((total, value) => total + (isValidKopecks(value) ? value : 0), 0);
}

/**
 * Берёт процент от суммы, округляя до копейки.
 * Используется для скидок, налогов и расчёта себестоимости.
 */
export function percentOfKopecks(kopecks: Kopecks, percent: number): Kopecks {
  if (!Number.isFinite(percent) || !Number.isFinite(kopecks)) return 0;
  return roundKopecks((kopecks * percent) / 100);
}

/**
 * Считает сумму по позиции заказа: количество умножить на цену за единицу.
 * Количество может быть дробным (например, 1,5 кг), цена передаётся в копейках.
 */
export function lineTotalKopecks(quantity: number, unitPrice: Kopecks): Kopecks {
  if (!Number.isFinite(quantity) || !isValidKopecks(unitPrice)) return 0;
  return roundKopecks(quantity * unitPrice);
}

/**
 * Делит сумму на количество и возвращает цену за единицу.
 * При нулевом или отрицательном количестве возвращает 0, чтобы не делить на ноль.
 */
export function unitPriceKopecks(total: Kopecks, quantity: number): Kopecks {
  if (!Number.isFinite(quantity) || quantity <= 0 || !isValidKopecks(total)) return 0;
  return roundKopecks(total / quantity);
}

/**
 * Делит сумму между несколькими частями пропорционально весам.
 * Нужен для распределения скидки или доставки по позициям заказа.
 *
 * Остаток от округления добавляется к последней части, поэтому сумма долей
 * всегда точно равна исходной сумме. Это критично для финансовых отчётов:
 * потерянная копейка превращается в расхождение, которое пользователь
 * не сможет объяснить и начнёт не доверять расчётам приложения.
 *
 * Возвращает массив той же длины, что и список весов.
 */
export function splitKopecks(total: Kopecks, weights: readonly number[]): Kopecks[] {
  const partsCount = weights.length;
  if (partsCount === 0) return [];
  if (!isValidKopecks(total)) return weights.map(() => 0);

  /** Приводит вес к неотрицательному числу: отрицательный или мусорный вес считаем нулём. */
  const normalizeWeight = (weight: number | undefined): number =>
    typeof weight === 'number' && Number.isFinite(weight) && weight > 0 ? weight : 0;

  const normalizedWeights = weights.map(normalizeWeight);
  const totalWeight = normalizedWeights.reduce((sum, weight) => sum + weight, 0);

  if (totalWeight === 0) {
    // Веса не заданы — делим поровну, остаток отдаём последней части.
    const base = Math.trunc(total / partsCount);
    const parts = normalizedWeights.map(() => base);
    parts[partsCount - 1] = total - base * (partsCount - 1);
    return parts;
  }

  const parts: Kopecks[] = [];
  let distributed = 0;

  for (let index = 0; index < partsCount - 1; index += 1) {
    const part = roundKopecks((total * (normalizedWeights[index] ?? 0)) / totalWeight);
    parts.push(part);
    distributed += part;
  }

  // Последняя часть забирает остаток: сумма долей всегда равна исходной сумме.
  parts.push(total - distributed);
  return parts;
}
