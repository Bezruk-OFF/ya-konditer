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
import { normalizePresetText, presetMergeOutcome } from '@/data/repositories/presets';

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

describe('переименование поводов (правка №6 EDIT-11)', () => {
  it('свободный ключ: меняет text/normalized, счётчик не трогает, обновляет updatedAt', async () => {
    const ctx = createTestContext();
    ctx.setNow('2026-12-01T10:00:00.000Z');
    const preset = await ctx.presets.saveReason('День рождения');

    ctx.setNow('2026-12-02T10:00:00.000Z');
    const result = await ctx.presets.renameReason(preset.id, '  Юбилей  ');

    expect(result.merged).toBe(false);
    expect(result.absorbed).toBe(0);
    expect(result.preset).toMatchObject({
      id: preset.id,
      text: 'Юбилей',
      normalized: 'юбилей',
      usageCount: 1,
      archived: false,
    });

    const [listed] = await ctx.presets.listReasons();
    expect(listed?.text).toBe('Юбилей');
    expect(listed?.usageCount).toBe(1);

    const row = ctx.raw
      .prepare(
        'SELECT text, normalized, usage_count, updated_at FROM order_reason_presets WHERE id = ?',
      )
      .get(preset.id) as {
      text: string;
      normalized: string;
      usage_count: number;
      updated_at: string;
    };
    expect(row).toEqual({
      text: 'Юбилей',
      normalized: 'юбилей',
      usage_count: 1,
      updated_at: '2026-12-02T10:00:00.000Z',
    });

    ctx.close();
  });

  it('тот же нормализованный ключ: меняет только регистр текста, merged = false', async () => {
    const ctx = createTestContext();
    const preset = await ctx.presets.saveReason('день рождения');

    const result = await ctx.presets.renameReason(preset.id, 'День Рождения');

    expect(result.merged).toBe(false);
    expect(result.absorbed).toBe(0);
    expect(result.preset.text).toBe('День Рождения');
    expect(result.preset.normalized).toBe('день рождения');
    expect(await ctx.presets.listReasons()).toHaveLength(1);

    ctx.close();
  });

  it('merge: суммирует счётчики, архивирует поглощённую, оставляет одну активную', async () => {
    const ctx = createTestContext();
    ctx.setNow('2026-12-01T10:00:00.000Z');
    const survivor = await ctx.presets.saveReason('Юбилей');
    await ctx.presets.saveReason('Юбилей'); // счётчик выжившей = 2
    const loser = await ctx.presets.saveReason('Годовщина'); // счётчик поглощаемой = 1

    ctx.setNow('2026-12-02T10:00:00.000Z');
    const result = await ctx.presets.renameReason(loser.id, 'Юбилей');

    // Выживает запись, на которой нажали (id = loser.id), ключ — новый текст.
    expect(result.merged).toBe(true);
    expect(result.absorbed).toBe(1);
    expect(result.preset).toMatchObject({
      id: loser.id,
      text: 'Юбилей',
      normalized: 'юбилей',
      usageCount: 3,
      archived: false,
    });

    const active = await ctx.presets.listReasons();
    expect(active.map((item) => item.id)).toEqual([loser.id]);

    // Поглощённая строка архивирована, но не удалена жёстко.
    const survivorRow = ctx.raw
      .prepare('SELECT archived_at FROM order_reason_presets WHERE id = ?')
      .get(survivor.id) as { archived_at: string | null };
    expect(survivorRow.archived_at).toBe('2026-12-02T10:00:00.000Z');

    ctx.close();
  });

  it('merge: lastUsedAt выжившей — более свежий из двух', async () => {
    const ctx = createTestContext();
    // Цель переименования — «старая» запись; поглощаемая — «свежая».
    ctx.setNow('2026-12-01T10:00:00.000Z');
    const target = await ctx.presets.saveReason('Метка');
    ctx.setNow('2026-12-05T10:00:00.000Z');
    await ctx.presets.saveReason('Свежая');

    ctx.setNow('2026-12-06T10:00:00.000Z');
    const result = await ctx.presets.renameReason(target.id, 'Свежая');

    expect(result.merged).toBe(true);
    // Свежесть выжившей — от поглощённой (более поздняя), а не момент операции.
    expect(result.preset.lastUsedAt).toBe('2026-12-05T10:00:00.000Z');
    expect(result.preset.usageCount).toBe(2);

    ctx.close();
  });

  it('несуществующий/архивный id → not_found', async () => {
    const ctx = createTestContext();
    const preset = await ctx.presets.saveReason('Повод');

    await expect(ctx.presets.renameReason('нет-такого', 'Другое')).rejects.toMatchObject({
      code: 'not_found',
    });

    await ctx.presets.removeReason(preset.id);
    await expect(ctx.presets.renameReason(preset.id, 'Другое')).rejects.toMatchObject({
      code: 'not_found',
    });

    ctx.close();
  });

  it('пустой/пробельный текст → validation', async () => {
    const ctx = createTestContext();
    const preset = await ctx.presets.saveReason('Повод');

    await expect(ctx.presets.renameReason(preset.id, '   ')).rejects.toMatchObject({
      code: 'validation',
    });

    ctx.close();
  });

  it('includeArchived возвращает архивные, обычное чтение — нет', async () => {
    const ctx = createTestContext();
    const active = await ctx.presets.saveReason('Активный');
    const archived = await ctx.presets.saveReason('Архивный');
    await ctx.presets.removeReason(archived.id);

    const withoutArchived = await ctx.presets.listReasons();
    expect(withoutArchived.map((item) => item.id)).toEqual([active.id]);
    expect(withoutArchived[0]?.archived).toBe(false);

    const withArchived = await ctx.presets.listReasons({ includeArchived: true });
    expect(withArchived.map((item) => item.id).sort()).toEqual([active.id, archived.id].sort());
    expect(withArchived.find((item) => item.id === archived.id)?.archived).toBe(true);

    ctx.close();
  });

  it('реестры независимы: renameReason не трогает названия дат', async () => {
    const ctx = createTestContext();
    const reason = await ctx.presets.saveReason('Повод');
    await ctx.presets.saveDateTitle('День рождения');

    await ctx.presets.renameReason(reason.id, 'Новый повод');

    expect(await ctx.presets.listDateTitles()).toHaveLength(1);
    expect((await ctx.presets.listDateTitles())[0]?.text).toBe('День рождения');

    ctx.close();
  });
});

describe('переименование названий дат (правка №6 EDIT-11)', () => {
  it('merge работает и во втором реестре, не задевая поводы', async () => {
    const ctx = createTestContext();
    const survivor = await ctx.presets.saveDateTitle('Годовщина');
    const loser = await ctx.presets.saveDateTitle('Годовщина свадьбы');
    await ctx.presets.saveReason('Повод');

    const result = await ctx.presets.renameDateTitle(loser.id, 'Годовщина');

    expect(result.merged).toBe(true);
    expect(result.absorbed).toBe(1);
    expect(result.preset.usageCount).toBe(2);
    const survivorRow = ctx.raw
      .prepare('SELECT archived_at FROM date_title_presets WHERE id = ?')
      .get(survivor.id) as { archived_at: string | null };
    expect(survivorRow.archived_at).not.toBeNull();
    // Поводы не затронуты.
    expect(await ctx.presets.listReasons()).toHaveLength(1);

    ctx.close();
  });
});

describe('политика merge (чистое правило)', () => {
  it('суммирует счётчики и берёт более свежий lastUsedAt', () => {
    const outcome = presetMergeOutcome(
      { usageCount: 2, lastUsedAt: '2026-12-01T10:00:00.000Z' },
      { usageCount: 3, lastUsedAt: '2026-12-05T10:00:00.000Z' },
      '2026-12-06T10:00:00.000Z',
    );

    expect(outcome).toEqual({
      usageCount: 5,
      lastUsedAt: '2026-12-05T10:00:00.000Z',
      archiveLoserAt: '2026-12-06T10:00:00.000Z',
    });
  });

  it('при двух null берёт момент операции', () => {
    const outcome = presetMergeOutcome(
      { usageCount: 1, lastUsedAt: null },
      { usageCount: 1, lastUsedAt: null },
      '2026-12-06T10:00:00.000Z',
    );

    expect(outcome.lastUsedAt).toBe('2026-12-06T10:00:00.000Z');
    expect(outcome.usageCount).toBe(2);
  });
});
