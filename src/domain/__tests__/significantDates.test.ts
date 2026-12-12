/**
 * Тесты ближайшего вхождения ежегодной значимой даты (§5 `plans/STAGE-3-CLIENTS.md`).
 *
 * Особое внимание — 29 февраля: без переноса на 28 февраля в невисокосный год
 * событие пропадало бы из напоминаний три года из четырёх.
 */

import {
  annualOccurrenceInYear,
  nextAnnualOccurrence,
  occurrenceReminderDate,
} from '@/domain/significantDates';

describe('вхождение ежегодной даты в конкретном году', () => {
  it('сохраняет день и месяц', () => {
    expect(annualOccurrenceInYear('1990-12-05', 2026)).toBe('2026-12-05');
    expect(annualOccurrenceInYear('2001-01-01', 2027)).toBe('2027-01-01');
  });

  it('переносит 29 февраля на 28-е в невисокосный год', () => {
    expect(annualOccurrenceInYear('2024-02-29', 2024)).toBe('2024-02-29');
    expect(annualOccurrenceInYear('2024-02-29', 2025)).toBe('2025-02-28');
    expect(annualOccurrenceInYear('2024-02-29', 2026)).toBe('2026-02-28');
    expect(annualOccurrenceInYear('2024-02-29', 2028)).toBe('2028-02-29');
  });

  it('возвращает null для некорректной даты', () => {
    expect(annualOccurrenceInYear('2026-02-30', 2027)).toBeNull();
    expect(annualOccurrenceInYear('05.12.2026', 2027)).toBeNull();
  });
});

describe('ближайшее вхождение не раньше сегодня', () => {
  it('берёт вхождение текущего года, если оно ещё впереди', () => {
    expect(nextAnnualOccurrence('1990-12-05', '2026-06-01')).toBe('2026-12-05');
  });

  it('возвращает сегодня, если событие сегодня', () => {
    expect(nextAnnualOccurrence('1990-12-05', '2026-12-05')).toBe('2026-12-05');
  });

  it('переносит на следующий год, если вхождение уже прошло', () => {
    expect(nextAnnualOccurrence('1990-12-05', '2026-12-10')).toBe('2027-12-05');
  });

  it('переносит 29 февраля на 28-е в невисокосный год', () => {
    // Следующий после 2026 год — 2027, невисокосный.
    expect(nextAnnualOccurrence('2024-02-29', '2026-03-01')).toBe('2027-02-28');
    // В високосном 2028 году день сохраняется.
    expect(nextAnnualOccurrence('2024-02-29', '2027-03-01')).toBe('2028-02-29');
  });

  it('возвращает null для некорректных входов', () => {
    expect(nextAnnualOccurrence('2026-02-30', '2026-06-01')).toBeNull();
    expect(nextAnnualOccurrence('1990-12-05', 'сегодня')).toBeNull();
  });
});

describe('дата показа напоминания', () => {
  it('отсчитывает дни назад от фактического вхождения', () => {
    expect(occurrenceReminderDate('1990-12-05', '2026-06-01', 3)).toBe('2026-12-02');
    expect(occurrenceReminderDate('1990-12-05', '2026-12-05', 0)).toBe('2026-12-05');
  });

  it('считает от 28 февраля при переносе с 29-го', () => {
    expect(occurrenceReminderDate('2024-02-29', '2026-03-01', 1)).toBe('2027-02-27');
  });

  it('трактует отрицательное число дней как ноль', () => {
    expect(occurrenceReminderDate('1990-12-05', '2026-06-01', -5)).toBe('2026-12-05');
  });
});
