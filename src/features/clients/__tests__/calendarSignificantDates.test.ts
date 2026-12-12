/**
 * Тесты проекции значимых дат на диапазон календаря (этап 3.1).
 *
 * Модуль чистый — React и база не нужны, поэтому проверяются именно правила
 * §3.1: разовые и ежегодные даты, правило «29 февраля → 28 февраля» домена,
 * переход через границу года и соседние дни сетки, стабильный порядок вывода.
 */

import type { ClientSignificantDateEntry } from '@/data/repositories/clients';

import {
  groupSignificantDatesRange,
  projectSignificantDatesToRange,
  significantDateEventsForDay,
} from '../calendarSignificantDates';
import type { SignificantDatesRange } from '../calendarSignificantDates';

/** Строит запись значимой даты с разумными значениями по умолчанию. */
function entry(
  input: Partial<ClientSignificantDateEntry> & { date: string },
): ClientSignificantDateEntry {
  return {
    dateId: input.dateId ?? 'date-1',
    clientId: input.clientId ?? 'client-1',
    clientName: input.clientName ?? 'Мария',
    title: input.title ?? 'День рождения',
    date: input.date,
    isAnnual: input.isAnnual ?? true,
  };
}

/** Диапазон месяца: от первого до последнего числа. */
function monthRange(from: string, to: string): SignificantDatesRange {
  return { from, to };
}

describe('projectSignificantDatesToRange: ежегодная дата 29 февраля', () => {
  const birthday = entry({ dateId: 'd1', clientName: 'Мария', date: '2000-02-29', isAnnual: true });

  it('в невисокосный год подсвечивает 28 февраля', () => {
    const projection = projectSignificantDatesToRange(
      [birthday],
      monthRange('2027-02-01', '2027-02-28'),
    );

    expect(projection.highlightedDays).toEqual(['2027-02-28']);
    expect(projection.daysWithEvents.has('2027-02-28')).toBe(true);
  });

  it('в високосный год подсвечивает 29 февраля, а не 28-е', () => {
    const projection = projectSignificantDatesToRange(
      [birthday],
      monthRange('2028-02-01', '2028-02-29'),
    );

    expect(projection.highlightedDays).toEqual(['2028-02-29']);
    expect(projection.daysWithEvents.has('2028-02-28')).toBe(false);
  });
});

describe('projectSignificantDatesToRange: разовая дата', () => {
  const once = entry({ dateId: 'd1', clientName: 'Мария', date: '2026-12-25', isAnnual: false });

  it('точная дата в диапазоне подсвечена', () => {
    const projection = projectSignificantDatesToRange(
      [once],
      monthRange('2026-12-01', '2026-12-31'),
    );

    expect(projection.highlightedDays).toEqual(['2026-12-25']);
  });

  it('дата вне диапазона не подсвечена', () => {
    const projection = projectSignificantDatesToRange(
      [once],
      monthRange('2027-01-01', '2027-01-31'),
    );

    expect(projection.highlightedDays).toEqual([]);
    expect(projection.daysWithEvents.size).toBe(0);
  });
});

describe('projectSignificantDatesToRange: диапазон охватывает два года (декабрь → январь)', () => {
  it('вхождение учитывается в каждом году отдельно', () => {
    const december = entry({ dateId: 'd-dec', clientName: 'Анна', date: '2000-12-20' });
    const january = entry({ dateId: 'd-jan', clientName: 'Борис', date: '2000-01-10' });

    const projection = projectSignificantDatesToRange(
      [december, january],
      monthRange('2026-12-15', '2027-01-15'),
    );

    // Декабрьское вхождение — в 2026-м, январское — уже в 2027-м.
    expect(projection.highlightedDays).toEqual(['2026-12-20', '2027-01-10']);
  });
});

describe('projectSignificantDatesToRange: соседние дни сетки (диапазон шире месяца)', () => {
  it('дни соседних месяцев внутри диапазона подсвечиваются', () => {
    const lastOfDecember = entry({
      dateId: 'd1',
      clientName: 'Мария',
      date: '2026-12-31',
      isAnnual: false,
    });
    const firstOfFebruary = entry({
      dateId: 'd2',
      clientName: 'Мария',
      date: '2027-02-01',
      isAnnual: false,
    });

    const projection = projectSignificantDatesToRange(
      [lastOfDecember, firstOfFebruary],
      // Диапазон шире месяца января: захватывает и декабрь, и февраль.
      monthRange('2026-12-28', '2027-02-02'),
    );

    expect(projection.highlightedDays).toEqual(['2026-12-31', '2027-02-01']);
  });
});

describe('projectSignificantDatesToRange: пустой набор', () => {
  it('возвращает пустые результаты без ошибок', () => {
    const projection = projectSignificantDatesToRange([], monthRange('2026-12-01', '2026-12-31'));

    expect(projection.highlightedDays).toEqual([]);
    expect(projection.daysWithEvents.size).toBe(0);
    expect(significantDateEventsForDay([], '2026-12-25')).toEqual([]);
    expect(groupSignificantDatesRange([], monthRange('2026-12-01', '2026-12-31'))).toEqual({});
  });
});

describe('projectSignificantDatesToRange: несколько событий в дне', () => {
  it('день в highlightedDays не дублируется, но группировка хранит все события', () => {
    const first = entry({ dateId: 'a', clientName: 'Анна', date: '2000-06-01' });
    const second = entry({ dateId: 'b', clientName: 'Борис', date: '2000-06-01' });

    const range = monthRange('2026-06-01', '2026-06-30');
    const projection = projectSignificantDatesToRange([first, second], range);

    expect(projection.highlightedDays).toEqual(['2026-06-01']);

    const grouped = groupSignificantDatesRange([first, second], range);
    expect(grouped['2026-06-01']?.map((item) => item.dateId)).toEqual(['a', 'b']);
  });
});

describe('significantDateEventsForDay: стабильный порядок', () => {
  it('сортирует по имени клиента, затем названию, затем id даты', () => {
    const entries: ClientSignificantDateEntry[] = [
      entry({ dateId: 'b', clientName: 'Борис', title: 'Годовщина', date: '2000-06-01' }),
      entry({ dateId: 'z', clientName: 'Анна', title: 'День рождения', date: '2000-06-01' }),
      entry({ dateId: 'a', clientName: 'Анна', title: 'Свадьба', date: '2000-06-01' }),
      entry({ dateId: 'a2', clientName: 'Анна', title: 'День рождения', date: '2000-06-01' }),
    ];

    const events = significantDateEventsForDay(entries, '2026-06-01');

    expect(events).toEqual([
      { dateId: 'a2', clientId: 'client-1', clientName: 'Анна', title: 'День рождения' },
      { dateId: 'z', clientId: 'client-1', clientName: 'Анна', title: 'День рождения' },
      { dateId: 'a', clientId: 'client-1', clientName: 'Анна', title: 'Свадьба' },
      { dateId: 'b', clientId: 'client-1', clientName: 'Борис', title: 'Годовщина' },
    ]);
    // Порядок не зависит от порядка входа.
    expect(significantDateEventsForDay([...entries].reverse(), '2026-06-01')).toEqual(events);
  });

  it('ежегодное событие не попадает в чужой день', () => {
    const entries = [entry({ dateId: 'd1', clientName: 'Анна', date: '2000-06-01' })];

    expect(significantDateEventsForDay(entries, '2026-06-02')).toEqual([]);
  });
});

describe('инвариант: удаление даты снимает подсветку', () => {
  it('набор без удалённой записи не содержит её день и событие', () => {
    const keep = entry({ dateId: 'keep', clientName: 'Анна', date: '2000-06-10' });
    const removed = entry({ dateId: 'removed', clientName: 'Борис', date: '2000-06-11' });

    const range = monthRange('2026-06-01', '2026-06-30');
    const withBoth = projectSignificantDatesToRange([keep, removed], range);
    expect(withBoth.highlightedDays).toEqual(['2026-06-10', '2026-06-11']);

    // Удаление даты — это просто набор без её записи: чистая проверка.
    const afterRemoval = projectSignificantDatesToRange([keep], range);
    expect(afterRemoval.highlightedDays).toEqual(['2026-06-10']);
    expect(afterRemoval.daysWithEvents.has('2026-06-11')).toBe(false);
    expect(significantDateEventsForDay([keep], '2026-06-11')).toEqual([]);
  });
});
