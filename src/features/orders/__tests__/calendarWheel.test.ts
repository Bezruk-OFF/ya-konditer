/**
 * Тесты чистой логики пикера выбора месяца и года (`WheelDatePicker`, вариант B).
 *
 * Пикер выбирает ТОЛЬКО месяц и год, а день сохраняется от исходной даты и лишь
 * ограничивается последним днём целевого месяца. Визуальный слой (лента чипов,
 * сетка месяцев, жесты) здесь не участвует и проверяется отдельно.
 *
 * Проверяется математика из [`../calendar.ts`](../calendar.ts): число дней в
 * месяце, ограничение дня, сборка и разбор `DateOnly`, «Сегодня» как местная
 * дата, лента чипов-годов «текущий −5 … +2» и применение месяца/года с
 * сохранением дня.
 */

import { today, toDateOnly } from '@/lib/dates';

import {
  CALENDAR_YEAR_BACK,
  CALENDAR_YEAR_COUNT,
  CALENDAR_YEAR_FORWARD,
  MAX_WHEEL_YEAR,
  MIN_WHEEL_YEAR,
  WHEEL_MONTH_COUNT,
  applyMonthYear,
  buildCalendarYearRange,
  buildDateFromWheel,
  clampDayToMonth,
  dateOnlyToWheelParts,
  daysInWheelMonth,
  isYearInCalendarRange,
  wheelToday,
} from '../calendar';

describe('«Пикер месяца и года»: число дней в месяце', () => {
  it('знает длину каждого месяца обычного года', () => {
    expect(daysInWheelMonth(2026, 1)).toBe(31);
    expect(daysInWheelMonth(2026, 2)).toBe(28);
    expect(daysInWheelMonth(2026, 3)).toBe(31);
    expect(daysInWheelMonth(2026, 4)).toBe(30);
    expect(daysInWheelMonth(2026, 11)).toBe(30);
    expect(daysInWheelMonth(2026, 12)).toBe(31);
  });

  it('применяет правило високосного года: 2000 и 2028 — да, 1900 и 2100 — нет', () => {
    expect(daysInWheelMonth(2000, 2)).toBe(29);
    expect(daysInWheelMonth(2028, 2)).toBe(29);
    expect(daysInWheelMonth(1900, 2)).toBe(28);
    expect(daysInWheelMonth(2100, 2)).toBe(28);
    expect(daysInWheelMonth(2027, 2)).toBe(28);
  });

  it('работает на границах формата DateOnly', () => {
    expect(daysInWheelMonth(MIN_WHEEL_YEAR, 1)).toBe(31);
    expect(daysInWheelMonth(MIN_WHEEL_YEAR, 2)).toBe(28);
    expect(daysInWheelMonth(MAX_WHEEL_YEAR, 12)).toBe(31);
  });

  it('удерживает номер месяца в диапазоне 1..12: 0 → январь, 13 → декабрь', () => {
    expect(daysInWheelMonth(2026, 0)).toBe(31);
    expect(daysInWheelMonth(2026, 13)).toBe(31);
    expect(daysInWheelMonth(2026, -1)).toBe(31);
  });

  it('помнит, что в году ровно 12 месяцев', () => {
    expect(WHEEL_MONTH_COUNT).toBe(12);
  });
});

describe('«Пикер месяца и года»: ограничение дня при смене месяца/года', () => {
  it('переносит 31-е в последнее число короткого месяца', () => {
    expect(clampDayToMonth(2026, 4, 31)).toBe(30);
    expect(clampDayToMonth(2026, 6, 31)).toBe(30);
    expect(clampDayToMonth(2026, 2, 31)).toBe(28);
  });

  it('переносит 29-е в 28-е у невисокосного февраля и сохраняет у високосного', () => {
    expect(clampDayToMonth(2027, 2, 29)).toBe(28);
    expect(clampDayToMonth(2100, 2, 29)).toBe(28);
    expect(clampDayToMonth(2028, 2, 29)).toBe(29);
    expect(clampDayToMonth(2000, 2, 30)).toBe(29);
  });

  it('не трогает день, который есть в месяце, и удерживает нижнюю границу', () => {
    expect(clampDayToMonth(2026, 12, 15)).toBe(15);
    expect(clampDayToMonth(2026, 1, 1)).toBe(1);
    expect(clampDayToMonth(2026, 5, 0)).toBe(1);
    expect(clampDayToMonth(2026, 5, -3)).toBe(1);
  });
});

describe('«Пикер месяца и года»: сборка и разбор DateOnly', () => {
  it('собирает корректную календарную дату', () => {
    expect(buildDateFromWheel(2026, 12, 5)).toBe('2026-12-05');
    expect(buildDateFromWheel(2028, 2, 29)).toBe('2028-02-29');
    expect(buildDateFromWheel(MIN_WHEEL_YEAR, 1, 1)).toBe('0001-01-01');
    expect(buildDateFromWheel(MAX_WHEEL_YEAR, 12, 31)).toBe('9999-12-31');
  });

  it('ограничивает день последним числом целевого месяца', () => {
    expect(buildDateFromWheel(2026, 4, 31)).toBe('2026-04-30');
    expect(buildDateFromWheel(2027, 2, 31)).toBe('2027-02-28');
    expect(buildDateFromWheel(2027, 2, 29)).toBe('2027-02-28');
    expect(buildDateFromWheel(2100, 2, 29)).toBe('2100-02-28');
    expect(buildDateFromWheel(2000, 2, 29)).toBe('2000-02-29');
    expect(buildDateFromWheel(2028, 2, 31)).toBe('2028-02-29');
  });

  it('возвращает пустую строку для значений вне допустимого диапазона', () => {
    expect(buildDateFromWheel(0, 1, 1)).toBe('');
    expect(buildDateFromWheel(10000, 1, 1)).toBe('');
    expect(buildDateFromWheel(2026, 0, 1)).toBe('');
    expect(buildDateFromWheel(2026, 13, 1)).toBe('');
    expect(buildDateFromWheel(2026, 1, 0)).toBe('');
    expect(buildDateFromWheel(2026, 1, -3)).toBe('');
  });

  it('разбирает DateOnly обратно в колонки и переживает round-trip', () => {
    expect(dateOnlyToWheelParts('2026-12-05')).toEqual({ day: 5, month: 12, year: 2026 });
    expect(dateOnlyToWheelParts('2028-02-29')).toEqual({ day: 29, month: 2, year: 2028 });
    expect(dateOnlyToWheelParts('2026-02-30')).toBeNull();
    expect(dateOnlyToWheelParts('мусор')).toBeNull();

    const parts = dateOnlyToWheelParts('2100-02-28');
    expect(parts).not.toBeNull();
    if (parts !== null) {
      expect(buildDateFromWheel(parts.year, parts.month, parts.day)).toBe('2100-02-28');
    }
  });
});

describe('«Пикер месяца и года»: «Сегодня» — местная дата', () => {
  it('совпадает с локальными компонентами текущего момента, а не с UTC', () => {
    const now = new Date();
    const local = `${String(now.getFullYear()).padStart(4, '0')}-${String(
      now.getMonth() + 1,
    ).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

    expect(wheelToday()).toBe(local);
    expect(wheelToday()).toBe(today());
  });

  it('берёт день из местной полуночи, игнорируя UTC-смещение', () => {
    // 00:30 местного времени в Красноярске (UTC+7) — ещё предыдущие сутки по UTC.
    const localMidnight = new Date(2026, 0, 1, 0, 30);
    expect(toDateOnly(localMidnight)).toBe('2026-01-01');
  });

  it('«Сегодня» проходит полный круг: части → сборка == исходная дата', () => {
    const parts = dateOnlyToWheelParts(wheelToday());
    expect(parts).not.toBeNull();
    if (parts !== null) {
      expect(buildDateFromWheel(parts.year, parts.month, parts.day)).toBe(wheelToday());
    }
  });
});

describe('«Пикер месяца и года»: лента чипов-годов', () => {
  it('задаёт диапазон «текущий −5 … +2» и восемь значений', () => {
    expect(CALENDAR_YEAR_BACK).toBe(5);
    expect(CALENDAR_YEAR_FORWARD).toBe(2);
    expect(CALENDAR_YEAR_COUNT).toBe(8);
  });

  it('строит годы по возрастанию от текущего −5 до текущего +2 включительно', () => {
    expect(buildCalendarYearRange(2026)).toEqual([2021, 2022, 2023, 2024, 2025, 2026, 2027, 2028]);
    expect(buildCalendarYearRange(2005)).toEqual([2000, 2001, 2002, 2003, 2004, 2005, 2006, 2007]);
  });

  it('по краям ленты лежат именно −5 и +2, а длина равна CALENDAR_YEAR_COUNT', () => {
    const years = buildCalendarYearRange(2026);
    expect(years).toHaveLength(CALENDAR_YEAR_COUNT);
    expect(years[0]).toBe(2026 - CALENDAR_YEAR_BACK);
    expect(years[years.length - 1]).toBe(2026 + CALENDAR_YEAR_FORWARD);
  });

  it('приводит текущий год к целому', () => {
    expect(buildCalendarYearRange(2026.9)).toEqual(buildCalendarYearRange(2026));
  });

  it('проверяет вхождение года в допустимый диапазон включительно', () => {
    expect(isYearInCalendarRange(2021, 2026)).toBe(true);
    expect(isYearInCalendarRange(2026, 2026)).toBe(true);
    expect(isYearInCalendarRange(2028, 2026)).toBe(true);
    expect(isYearInCalendarRange(2020, 2026)).toBe(false);
    expect(isYearInCalendarRange(2029, 2026)).toBe(false);
  });
});

describe('«Пикер месяца и года»: применение месяца и года с сохранением дня', () => {
  it('сохраняет день при смене месяца и года (пример из спецификации)', () => {
    // 9 декабря 2026 → март 2005 = 9 марта 2005.
    expect(applyMonthYear('2026-12-09', 3, 2005)).toBe('2005-03-09');
  });

  it('меняет только месяц, оставляя год и день', () => {
    expect(applyMonthYear('2026-12-09', 7, 2026)).toBe('2026-07-09');
  });

  it('меняет только год, оставляя месяц и день', () => {
    expect(applyMonthYear('2026-12-09', 12, 2025)).toBe('2025-12-09');
  });

  it('ограничивает 31-е и 30-е последним днём короткого месяца', () => {
    expect(applyMonthYear('2026-01-31', 4, 2026)).toBe('2026-04-30');
    expect(applyMonthYear('2026-01-31', 6, 2026)).toBe('2026-06-30');
    expect(applyMonthYear('2026-03-31', 2, 2026)).toBe('2026-02-28');
    expect(applyMonthYear('2026-01-30', 2, 2027)).toBe('2027-02-28');
  });

  it('ограничивает 29 февраля при смене високосного года на невисокосный (29 → 28)', () => {
    expect(applyMonthYear('2028-02-29', 2, 2027)).toBe('2027-02-28');
    expect(applyMonthYear('2028-02-29', 2, 2100)).toBe('2100-02-28');
    expect(applyMonthYear('2028-02-29', 2, 1900)).toBe('1900-02-28');
  });

  it('сохраняет 29 февраля при смене високосного года на високосный', () => {
    expect(applyMonthYear('2028-02-29', 2, 2024)).toBe('2024-02-29');
    expect(applyMonthYear('2028-02-29', 2, 2000)).toBe('2000-02-29');
  });

  it('день 28 остаётся 28-м при переходе на високосный февраль (не «промотируется» в 29)', () => {
    expect(applyMonthYear('2027-02-28', 2, 2028)).toBe('2028-02-28');
    expect(applyMonthYear('2026-12-28', 2, 2024)).toBe('2024-02-28');
  });

  it('возвращает пустую строку для некорректной исходной даты', () => {
    expect(applyMonthYear('мусор', 3, 2005)).toBe('');
    expect(applyMonthYear('2026-02-30', 3, 2005)).toBe('');
    expect(applyMonthYear('', 1, 2026)).toBe('');
  });
});
