/**
 * Чистая логика раздела настроек в личном кабинете профиля.
 *
 * Здесь живёт то, что можно проверить без монтирования React: разбор ввода
 * ставок налога и ставки трудозатрат, а также извлечение «человеческого»
 * сообщения из ошибки валидации репозитория настроек. Экран
 * [`profile.tsx`](../../app/profile.tsx:1) остаётся тонким — вся проверка ввода
 * тут, а единственным источником правды по допустимым значениям остаются схемы
 * реестра [`settings.ts`](../../data/settings.ts:99): этот модуль диапазоны
 * не дублирует, чтобы границы не «разошлись».
 */

import { RepositoryError } from '@/data/repositories/types';
import { parseAmountToKopecks } from '@/domain/money';
import type { Kopecks } from '@/domain/money';

/**
 * Разбирает ввод налоговой ставки в процентах.
 *
 * Принимаем только форму «число»: запятая и точка равноценны как десятичный
 * разделитель. «4» — да, «4,5» и «4.5» — да; «много», «−1» и пустое — нет.
 * Возвращаем `null`, чтобы форма показала подсказку и не отправила мусор.
 *
 * Диапазон 0–100 здесь не проверяется: единственным источником правды остаётся
 * `percentSchema` в реестре настроек — вторая граница «разошлась» бы с первой.
 */
export function parsePercentInput(raw: string): number | null {
  const cleaned = raw.trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

/**
 * Разбирает ввод ставки трудозатрат в рублях в целые копейки/час.
 *
 * Хранение — целое число копеек (`nonNegativeIntegerSchema`), поэтому разбор
 * делает доменный [`parseAmountToKopecks()`](../../domain/money.ts:62): терпимый
 * к «350», «350,50», «350 ₽». Отрицательная ставка не имеет смысла и
 * отбрасывается здесь же, чтобы поле подсветилось, а не молча сохранилось.
 */
export function parseLaborRateToKopecks(raw: string): Kopecks | null {
  const kopecks = parseAmountToKopecks(raw);
  if (kopecks === null || kopecks < 0) return null;
  return kopecks;
}

/**
 * Разбирает ввод фиксированной суммы порога предоплаты в рублях.
 *
 * Хранение — целое число копеек (`nonNegativeIntegerSchema`), поэтому разбор
 * делает доменный [`parseAmountToKopecks()`](../../domain/money.ts:62): терпимый
 * к «2000», «2 000», «2000,50», «2 000 ₽». Отрицательная сумма не имеет смысла
 * и отбрасывается здесь же — обёртка над тем же приёмом, что
 * [`parseLaborRateToKopecks()`](#parseLaborRateToKopecks).
 */
export function parsePrepaymentAmountInput(raw: string): Kopecks | null {
  const kopecks = parseAmountToKopecks(raw);
  if (kopecks === null || kopecks < 0) return null;
  return kopecks;
}

/**
 * Разбирает ввод целого процента (0..100) для настроек ЛК.
 *
 * Используется редакторами `target_margin_percent` (целевая маржа) и
 * `prepayment_threshold` (порог предоплаты) — обоим нужны целые проценты,
 * а не дробные ставки налога. «30» — да; «30,5», «−1», пустое и мусор — нет.
 * Верхняя граница 99 у целевой маржи проверяется схемой реестра настроек:
 * вторая граница здесь «разошлась» бы с первой, поэтому 100 отклоняет
 * репозиторий с понятным сообщением.
 */
export function parseWholePercentInput(raw: string): number | null {
  const cleaned = raw.trim().replace(',', '.');
  if (!/^\d+$/.test(cleaned)) return null;
  const value = Number(cleaned);
  return Number.isSafeInteger(value) && value >= 0 && value <= 100 ? value : null;
}

/**
 * Достаёт «человеческое» сообщение из ошибки валидации настройки.
 *
 * Репозиторий настроек кладёт в `details.issues` причины Zod-схемы — это и есть
 * сообщение из `validation` («Ставка не может превышать 100 %» и т. п.). Если
 * причина недоступна, возвращаем `null`: вызывающий код покажет общий текст.
 */
export function validationMessage(error: unknown): string | null {
  if (!(error instanceof RepositoryError) || error.code !== 'validation') return null;

  const details = error.details as { issues?: { message?: string }[] } | undefined;
  const first = details?.issues?.[0]?.message;
  return typeof first === 'string' && first !== '' ? first : null;
}
