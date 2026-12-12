/**
 * Интеграционные тесты реестров подсказок (решения №7–№8) на стенде
 * `node-sqlite`.
 *
 * Ключевые свойства:
 *
 * - дедупликация нормализацией: разный регистр и пробелы не плодят строки;
 * - повторное сохранение увеличивает счётчик и обновляет свежесть;
 * - чтение упорядочено по частоте и свежести;
 * - мягкое удаление прячет подсказку, а повторное сохранение воскрешает её;
 * - поводы и названия дат живут в независимых реестрах.
 */

import { createTestContext } from './support/node-sqlite';
import { normalizePresetText } from '@/data/repositories/presets';

describe('нормализация текста подсказок', () => {
  it('сворачивает регистр и пробелы', () => {
    expect(normalizePresetText('  День   рождения ')).toBe('день рождения');
    expect(normalizePresetText('ДЕНЬ РОЖДЕНИЯ')).toBe('день рождения');
    expect(normalizePresetText('день\tрождения')).toBe('день рождения');
  });
});

describe('поводы заказа', () => {
  it('дедуплицирует нормализацией и увеличивает счётчик', async () => {
    const ctx = createTestContext();

    const first = await ctx.presets.saveReason('День рождения');
    const second = await ctx.presets.saveReason('  ДЕНЬ   РОЖДЕНИЯ  ');

    expect(second.id).toBe(first.id);
    expect(second.usageCount).toBe(2);

    const list = await ctx.presets.listReasons();
    expect(list).toHaveLength(1);
    expect(list[0]?.usageCount).toBe(2);

    ctx.close();
  });

  it('упорядочивает по частоте, затем по свежести', async () => {
    const ctx = createTestContext();

    ctx.setNow('2026-12-01T10:00:00.000Z');
    await ctx.presets.saveReason('Новый год');
    ctx.setNow('2026-12-02T10:00:00.000Z');
    await ctx.presets.saveReason('Годовщина');
    ctx.setNow('2026-12-03T10:00:00.000Z');
    // «Годовщина» выбрана второй раз — выходит вперёд по частоте.
    await ctx.presets.saveReason('Годовщина');

    const list = await ctx.presets.listReasons({ limit: 10 });
    expect(list.map((preset) => preset.text)).toEqual(['Годовщина', 'Новый год']);

    ctx.close();
  });

  it('мягко удаляет и воскрешает вариант повторным сохранением', async () => {
    const ctx = createTestContext();
    const preset = await ctx.presets.saveReason('Выписка');

    await ctx.presets.removeReason(preset.id);
    expect(await ctx.presets.listReasons()).toEqual([]);

    const revived = await ctx.presets.saveReason('выписка');
    expect(revived.id).toBe(preset.id);
    expect(await ctx.presets.listReasons()).toHaveLength(1);

    ctx.close();
  });

  it('пустой текст вариантом не становится', async () => {
    const ctx = createTestContext();

    await expect(ctx.presets.saveReason('   ')).rejects.toMatchObject({ code: 'validation' });

    ctx.close();
  });
});

describe('названия значимых дат', () => {
  it('хранится в отдельном реестре и дедуплицирует так же', async () => {
    const ctx = createTestContext();

    await ctx.presets.saveDateTitle('Годовщина свадьбы');
    await ctx.presets.saveDateTitle('годовщина  СВАДЬБЫ');

    expect(await ctx.presets.listDateTitles()).toHaveLength(1);
    // Реестры независимы: сохранение названия даты не создаёт повод.
    expect(await ctx.presets.listReasons()).toEqual([]);

    ctx.close();
  });
});
