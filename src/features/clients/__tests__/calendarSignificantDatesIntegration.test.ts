/**
 * Сквозной интеграционный тест «репозиторий → проекция» для подсветки
 * значимых дат в календаре (этап 3.1, решение №12).
 *
 * Существующие тесты проверяют слои по отдельности: `clients.test.ts` —
 * что [`listAllSignificantDates`](../../../data/repositories/clients.ts)
 * перечитывает набор после [`removeSignificantDate`](../../../data/repositories/clients.ts),
 * а `calendarSignificantDates.test.ts` — что чистая проекция снимает день,
 * если записи в наборе нет. Здесь проверяется **стык**: реальные данные из
 * настоящего SQLite (стенд `node-sqlite`, как в репозиторных тестах)
 * проходят через [`projectSignificantDatesToRange`](../calendarSignificantDates.ts),
 * и подсветка дня меняется в такт добавлению/удалению даты.
 *
 * Это и есть критерий приёмки «удаление даты снимает подсветку, добавление —
 * появляется» на интеграционном уровне: ни один из слоёв не замокан.
 */

import { createTestContext } from '@/data/__tests__/support/node-sqlite';

import { projectSignificantDatesToRange } from '../calendarSignificantDates';
import type { SignificantDatesRange } from '../calendarSignificantDates';

describe('календарная подсветка: репозиторий + проекция (этап 3.1)', () => {
  it('добавление подсвечивает день, удаление снимает подсветку, повторное добавление возвращает её', async () => {
    const ctx = createTestContext();
    try {
      // Диапазон месяца, в котором лежит значимая дата.
      const range: SignificantDatesRange = { from: '2026-06-01', to: '2026-06-30' };
      const client = await ctx.clients.create({ name: 'Мария' });

      // Исходно дат нет — проекция пустого набора не подсвечивает ничего.
      const before = projectSignificantDatesToRange(
        await ctx.clients.listAllSignificantDates(),
        range,
      );
      expect(before.highlightedDays).toEqual([]);

      // Добавляем разовую дату на 15 июня — чтение из репозитория + проекция
      // дают подсвеченный день и событие в нём.
      const created = await ctx.clients.addSignificantDate(client.id, {
        title: 'День рождения',
        date: '2026-06-15',
        isAnnual: false,
      });

      const afterAdd = projectSignificantDatesToRange(
        await ctx.clients.listAllSignificantDates(),
        range,
      );
      expect(afterAdd.highlightedDays).toEqual(['2026-06-15']);
      expect(afterAdd.daysWithEvents.has('2026-06-15')).toBe(true);

      // Удаляем дату — повторное чтение и проекция больше не подсвечивают день.
      await ctx.clients.removeSignificantDate(client.id, created.id);

      const afterRemove = projectSignificantDatesToRange(
        await ctx.clients.listAllSignificantDates(),
        range,
      );
      expect(afterRemove.highlightedDays).toEqual([]);
      expect(afterRemove.daysWithEvents.has('2026-06-15')).toBe(false);

      // Новая дата на тот же день — подсветка появляется снова.
      await ctx.clients.addSignificantDate(client.id, {
        title: 'Годовщина',
        date: '2026-06-15',
        isAnnual: false,
      });

      const afterReadd = projectSignificantDatesToRange(
        await ctx.clients.listAllSignificantDates(),
        range,
      );
      expect(afterReadd.highlightedDays).toEqual(['2026-06-15']);
    } finally {
      ctx.close();
    }
  });

  it('ежегодная дата, добавленная в прошлом, подсвечивает день текущего года, а удаление снимает её', async () => {
    const ctx = createTestContext();
    try {
      const range: SignificantDatesRange = { from: '2026-06-01', to: '2026-06-30' };
      const client = await ctx.clients.create({ name: 'Анна' });

      const created = await ctx.clients.addSignificantDate(client.id, {
        title: 'День рождения',
        date: '1990-06-20',
        isAnnual: true,
      });

      const afterAdd = projectSignificantDatesToRange(
        await ctx.clients.listAllSignificantDates(),
        range,
      );
      expect(afterAdd.highlightedDays).toEqual(['2026-06-20']);

      await ctx.clients.removeSignificantDate(client.id, created.id);

      const afterRemove = projectSignificantDatesToRange(
        await ctx.clients.listAllSignificantDates(),
        range,
      );
      expect(afterRemove.highlightedDays).toEqual([]);
    } finally {
      ctx.close();
    }
  });
});
