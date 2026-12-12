import {
  addDaysToDateOnly,
  addMonthsToDateOnly,
  addYearsToDateOnly,
  daysBetween,
  daysUntil,
  describeDueDate,
  endOfMonthDateOnly,
  formatDateDots,
  formatDateRange,
  formatDateWithWeekday,
  formatLongDate,
  formatMonthTitle,
  formatShortDate,
  isDateOnly,
  isOverdue,
  isSameDateOnly,
  parseDateOnly,
  sortDateOnly,
  startOfMonthDateOnly,
  toDateOnly,
  weekRangeDateOnly,
} from '../dates';

describe('даты: проверка календарной даты', () => {
  it('принимает корректные даты', () => {
    expect(isDateOnly('2026-12-05')).toBe(true);
    expect(isDateOnly('2026-01-01')).toBe(true);
    expect(isDateOnly('2024-02-29')).toBe(true);
  });

  it('отвергает несуществующие дни, хотя формат соблюдён', () => {
    // 30 февраля формату соответствует, но такого дня нет.
    expect(isDateOnly('2026-02-30')).toBe(false);
    expect(isDateOnly('2026-13-01')).toBe(false);
    expect(isDateOnly('2025-02-29')).toBe(false);
  });

  it('отвергает момент времени и произвольные строки', () => {
    expect(isDateOnly('2026-12-05T10:00:00Z')).toBe(false);
    expect(isDateOnly('05.12.2026')).toBe(false);
    expect(isDateOnly('')).toBe(false);
    expect(isDateOnly(null)).toBe(false);
    expect(isDateOnly(20261205)).toBe(false);
  });
});

describe('даты: форматы и сдвиг по годам', () => {
  it('форматирует дату точками как дд.мм.гггг', () => {
    expect(formatDateDots('2026-12-05')).toBe('05.12.2026');
    expect(formatDateDots('2026-01-01')).toBe('01.01.2026');
    expect(formatDateDots('2026-02-30')).toBe('');
  });

  it('сдвигает год и приводит 29 февраля к 28-му в невисокосный год', () => {
    expect(addYearsToDateOnly('2026-12-05', 1)).toBe('2027-12-05');
    expect(addYearsToDateOnly('2026-12-05', -1)).toBe('2025-12-05');
    expect(addYearsToDateOnly('2024-02-29', 1)).toBe('2025-02-28');
    expect(addYearsToDateOnly('абв', 1)).toBe('абв');
  });

  it('сдвигает месяц вперёд и назад на календарной шкале', () => {
    expect(addMonthsToDateOnly('2026-12-05', 1)).toBe('2027-01-05');
    expect(addMonthsToDateOnly('2026-12-05', 12)).toBe('2027-12-05');
    expect(addMonthsToDateOnly('2026-12-05', -12)).toBe('2025-12-05');
    expect(addMonthsToDateOnly('2026-12-05', -1)).toBe('2026-11-05');
  });

  it('приводит несуществующий день к последнему дню целевого месяца', () => {
    // 31 марта назад на месяц — 28 февраля в невисокосный год.
    expect(addMonthsToDateOnly('2026-03-31', -1)).toBe('2026-02-28');
    expect(addMonthsToDateOnly('2024-03-31', -1)).toBe('2024-02-29');
    expect(addMonthsToDateOnly('абв', 1)).toBe('абв');
  });
});

describe('даты: преобразование и сдвиг', () => {
  it('преобразует объект Date в календарную строку', () => {
    expect(toDateOnly(new Date(2026, 11, 5))).toBe('2026-12-05');
    expect(toDateOnly(new Date(2026, 0, 1))).toBe('2026-01-01');
  });

  it('разбирает строку в начало дня и возвращает null на мусоре', () => {
    const parsed = parseDateOnly('2026-12-05');
    expect(parsed).not.toBeNull();
    expect(parsed?.getHours()).toBe(0);
    expect(parsed?.getMinutes()).toBe(0);

    expect(parseDateOnly('2026-02-30')).toBeNull();
    expect(parseDateOnly('абв')).toBeNull();
  });

  it('сдвигает дату вперёд и назад через границы месяца и года', () => {
    expect(addDaysToDateOnly('2026-12-05', 1)).toBe('2026-12-06');
    expect(addDaysToDateOnly('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDaysToDateOnly('2026-01-01', -1)).toBe('2025-12-31');
    expect(addDaysToDateOnly('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('не портит дату при сдвиге на ноль', () => {
    expect(addDaysToDateOnly('2026-12-05', 0)).toBe('2026-12-05');
  });

  it('переживает переход на летнее время без сдвига дня', () => {
    // Именно из-за таких переходов дедлайн хранится как календарная дата, а не момент времени.
    expect(addDaysToDateOnly('2026-03-28', 1)).toBe('2026-03-29');
    expect(addDaysToDateOnly('2026-10-24', 1)).toBe('2026-10-25');
  });
});

describe('даты: разница и просрочка', () => {
  it('считает разницу в календарных днях', () => {
    expect(daysBetween('2026-12-05', '2026-12-06')).toBe(1);
    expect(daysBetween('2026-12-05', '2026-12-05')).toBe(0);
    expect(daysBetween('2026-12-06', '2026-12-05')).toBe(-1);
    expect(daysBetween('2026-12-05', '2027-01-05')).toBe(31);
  });

  it('определяет, сколько дней до срока', () => {
    expect(daysUntil('2026-12-10', '2026-12-05')).toBe(5);
    expect(daysUntil('2026-12-05', '2026-12-05')).toBe(0);
    expect(daysUntil('2026-12-01', '2026-12-05')).toBe(-4);
  });

  it('помечает просрочку только для прошедших дат', () => {
    expect(isOverdue('2026-12-01', '2026-12-05')).toBe(true);
    expect(isOverdue('2026-12-05', '2026-12-05')).toBe(false);
    expect(isOverdue('2026-12-10', '2026-12-05')).toBe(false);
  });

  it('сравнивает даты на совпадение дня', () => {
    expect(isSameDateOnly('2026-12-05', '2026-12-05')).toBe(true);
    expect(isSameDateOnly('2026-12-05', '2026-12-06')).toBe(false);
  });
});

describe('даты: границы периодов', () => {
  it('находит границы месяца', () => {
    expect(startOfMonthDateOnly('2026-12-15')).toBe('2026-12-01');
    expect(endOfMonthDateOnly('2026-12-15')).toBe('2026-12-31');
    expect(startOfMonthDateOnly('2026-02-10')).toBe('2026-02-01');
    expect(endOfMonthDateOnly('2026-02-10')).toBe('2026-02-28');
  });

  it('находит границы месяца в високосный год', () => {
    expect(endOfMonthDateOnly('2024-02-10')).toBe('2024-02-29');
  });

  it('находит границы недели с понедельника по воскресенье', () => {
    // 5 декабря 2026 — суббота, значит неделя идёт с 30 ноября по 6 декабря.
    expect(weekRangeDateOnly('2026-12-05')).toEqual({ from: '2026-11-30', to: '2026-12-06' });
  });

  it('для понедельника неделя начинается тем же днём', () => {
    // 30 ноября 2026 — понедельник.
    expect(weekRangeDateOnly('2026-11-30')).toEqual({ from: '2026-11-30', to: '2026-12-06' });
  });

  it('сортирует даты по возрастанию и не мутирует входной массив', () => {
    const input = ['2026-12-05', '2026-01-15', '2026-06-30'];
    const sorted = sortDateOnly(input);

    expect(sorted).toEqual(['2026-01-15', '2026-06-30', '2026-12-05']);
    expect(input).toEqual(['2026-12-05', '2026-01-15', '2026-06-30']);
  });
});

describe('даты: формат для интерфейса на русском', () => {
  it('показывает длинную дату', () => {
    expect(formatLongDate('2026-12-05')).toBe('5 декабря 2026');
  });

  it('показывает короткую дату с точкой после сокращения месяца', () => {
    // Так принято в русском: «5 дек.» с точкой, а не «5 дек».
    expect(formatShortDate('2026-12-05')).toBe('5 дек.');
    expect(formatShortDate('2026-01-15')).toBe('15 янв.');
  });

  it('показывает дату с днём недели', () => {
    expect(formatDateWithWeekday('2026-12-05')).toBe('5 декабря, суббота');
  });

  it('показывает название месяца с заглавной буквы', () => {
    expect(formatMonthTitle('2026-12-05')).toBe('Декабрь 2026');
    expect(formatMonthTitle('2026-03-01')).toBe('Март 2026');
  });

  it('возвращает пустую строку вместо «Invalid Date»', () => {
    expect(formatLongDate('абв')).toBe('');
    expect(formatShortDate('')).toBe('');
    expect(formatMonthTitle('2026-13-01')).toBe('');
  });
});

describe('даты: человеческое описание срока', () => {
  const from = '2026-12-05';

  it('называет ближайшие дни словами', () => {
    // Слова надёжнее даты: меньше шансов перепутать день и пропустить выдачу.
    expect(describeDueDate('2026-12-05', from)).toBe('Сегодня');
    expect(describeDueDate('2026-12-06', from)).toBe('Завтра');
    expect(describeDueDate('2026-12-07', from)).toBe('Послезавтра');
  });

  it('подсчитывает срок в днях в пределах недели', () => {
    expect(describeDueDate('2026-12-08', from)).toBe('Через 3 дн.');
    expect(describeDueDate('2026-12-11', from)).toBe('Через 6 дн.');
  });

  it('честно сообщает о просрочке', () => {
    expect(describeDueDate('2026-12-04', from)).toBe('Просрочено на 1 день');
    expect(describeDueDate('2026-12-02', from)).toBe('Просрочено на 3 дн.');
    expect(describeDueDate('2026-11-25', from)).toBe('Просрочено на 10 дн.');
  });

  it('для дальних дат показывает дату вместо счётчика дней', () => {
    expect(describeDueDate('2026-12-20', from)).toBe('20 декабря 2026');
    expect(describeDueDate('2027-01-15', from)).toBe('15 января 2027');
  });
});

describe('даты: диапазон для заголовка недели', () => {
  it('указывает год один раз, если обе границы в одном году', () => {
    // Неделя с понедельника часто пересекает границу месяца — месяц у обеих границ.
    expect(formatDateRange('2026-11-30', '2026-12-06')).toBe('30 ноября — 6 декабря 2026');
    expect(formatDateRange('2026-12-07', '2026-12-13')).toBe('7 декабря — 13 декабря 2026');
  });

  it('указывает год у каждой границы при переходе через новый год', () => {
    expect(formatDateRange('2026-12-28', '2027-01-03')).toBe('28 декабря 2026 — 3 января 2027');
  });

  it('для некорректной даты возвращает пустую строку', () => {
    expect(formatDateRange('абв', '2026-12-06')).toBe('');
    expect(formatDateRange('2026-12-30', '2026-02-31')).toBe('');
  });
});
