/**
 * Интеграционные тесты репозитория выходных дней календаря (правка №2 EDIT-7,
 * `plans/EDIT-7-CALENDAR-SETTINGS.md` §6.3) на стенде `node-sqlite`.
 *
 * Проверяются запросы, которые порождает репозиторий, на настоящем SQLite:
 *
 * - `add` ставит дату выходной и идемпотентен (уникальность по дате);
 * - `add` нормализует дату к каноническому `YYYY-MM-DD` (обрезает пробелы);
 * - `list` возвращает диапазон включительно и по возрастанию;
 * - `remove` снимает дату; удаление отсутствующей не падает;
 * - невалидная дата даёт ошибку `validation`.
 */

import { createTestContext } from './support/node-sqlite';

describe('выходные дни: CRUD', () => {
  it('add ставит выходной и list возвращает его', async () => {
    const ctx = createTestContext();

    await ctx.calendarHolidays.add('2027-01-01', 'Новый год');

    expect(await ctx.calendarHolidays.list({ from: '2026-12-01', to: '2027-01-31' })).toEqual([
      '2027-01-01',
    ]);

    ctx.close();
  });

  it('add идемпотентен: повторная дата не плодит строки (уникальный индекс)', async () => {
    const ctx = createTestContext();

    await ctx.calendarHolidays.add('2027-01-01', 'Новый год');
    await ctx.calendarHolidays.add('2027-01-01', 'Снова Новый год');

    const dates = await ctx.calendarHolidays.list({ from: '2027-01-01', to: '2027-01-01' });
    expect(dates).toEqual(['2027-01-01']);

    const count = ctx.raw.prepare('SELECT COUNT(*) AS n FROM calendar_holidays').get() as {
      n: number;
    };
    expect(count.n).toBe(1);

    ctx.close();
  });

  it('list возвращает диапазон включительно, по возрастанию', async () => {
    const ctx = createTestContext();

    await ctx.calendarHolidays.add('2027-01-10');
    await ctx.calendarHolidays.add('2027-01-01');
    await ctx.calendarHolidays.add('2027-01-05');
    await ctx.calendarHolidays.add('2027-02-01');

    // Границы включительны, февраль вне диапазона — не возвращается.
    expect(await ctx.calendarHolidays.list({ from: '2027-01-01', to: '2027-01-31' })).toEqual([
      '2027-01-01',
      '2027-01-05',
      '2027-01-10',
    ]);

    ctx.close();
  });

  it('remove снимает дату, отсутствующая не падает', async () => {
    const ctx = createTestContext();

    await ctx.calendarHolidays.add('2027-01-01');
    await ctx.calendarHolidays.remove('2027-01-01');
    expect(await ctx.calendarHolidays.list({ from: '2027-01-01', to: '2027-01-01' })).toEqual([]);

    // Повторное удаление и удаление несуществующей даты — не ошибка.
    await expect(ctx.calendarHolidays.remove('2027-01-01')).resolves.toBeUndefined();
    await expect(ctx.calendarHolidays.remove('2030-05-05')).resolves.toBeUndefined();

    ctx.close();
  });
});

describe('выходные дни: нормализация и валидация', () => {
  it('add нормализует дату с пробелами к каноническому виду', async () => {
    const ctx = createTestContext();

    await ctx.calendarHolidays.add('  2027-01-01  ');

    const row = ctx.raw.prepare('SELECT date FROM calendar_holidays').get() as { date: string };
    expect(row.date).toBe('2027-01-01');

    ctx.close();
  });

  it('невалидная дата отклоняется с кодом validation', async () => {
    const ctx = createTestContext();

    await expect(ctx.calendarHolidays.add('2027-02-30')).rejects.toMatchObject({
      code: 'validation',
    });
    await expect(ctx.calendarHolidays.add('01.01.2027')).rejects.toMatchObject({
      code: 'validation',
    });

    ctx.close();
  });

  it('пустая заметка нормализуется в NULL', async () => {
    const ctx = createTestContext();

    await ctx.calendarHolidays.add('2027-01-01', '   ');

    const row = ctx.raw.prepare('SELECT note FROM calendar_holidays').get() as {
      note: string | null;
    };
    expect(row.note).toBeNull();

    ctx.close();
  });
});
