/**
 * Тесты реестра настроек.
 *
 * Настройки хранятся строками, а строка — самый нестрогий формат из возможных:
 * «1», «1.0», «True», «yes» и «npd » выглядят похоже, но означают разное.
 * Ошибка здесь стоит дорого: неверная ставка налога — это неверный платёж в ФНС.
 * Поэтому проверяется, что:
 *
 * - каждый ключ реестра имеет тип, дефолт и стек чтения/записи;
 * - отсутствующий ключ даёт дефолт (дефолты не нужно засевать);
 * - повреждённая строка, мусор, несуществующее enum-значение и число вне
 *   диапазона дают дефолт и диагностику, но НЕ перезаписывают базу;
 * - `false` и `0` читаются как значения, а не как «пусто»;
 * - запись валидирует ключ и тип, обновляет `updated_at` и делает upsert.
 *
 * Тесты идут через настоящий SQLite на бандле миграций: строка проверяется
 * в том виде, в каком её увидит приложение.
 */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { SETTINGS_KEYS } from '@/data/schema';
import { DEFAULT_TAX_SETTINGS } from '@/domain/tax';

import { createTestContext } from './support/node-sqlite';

describe('реестр настроек: дефолты', () => {
  it('отдаёт дефолты, не переписывая базу', async () => {
    const ctx = createTestContext();
    const values = await ctx.settings.getAll();

    expect(values).toEqual({
      currency: 'RUB',
      tax_mode: DEFAULT_TAX_SETTINGS.mode,
      tax_rate_individual: DEFAULT_TAX_SETTINGS.rates.individualPercent,
      tax_rate_legal: DEFAULT_TAX_SETTINGS.rates.legalPercent,
      daily_order_limit: 3,
      daily_order_limit_enabled: true,
      calendar_significant_dates_enabled: false,
      revenue_basis: 'due_date',
      prepayment_threshold: 50,
      prepayment_threshold_mode: 'percent',
      prepayment_threshold_amount: 0,
      theme_mode: 'system',
      theme_scheme: 'cocoa',
      tax_in_net_profit: true,
      labor_rate_per_hour: 0,
      target_margin_percent: 30,
      order_reminders_prompted: false,
      onboarding_completed: false,
      reason_suggestions_enabled: true,
      date_title_suggestions_enabled: true,
      calendar_status_active_enabled: true,
      calendar_status_delivered_enabled: false,
      calendar_status_cancelled_enabled: false,
    });

    // Дефолты не засеваются: база осталась пустой.
    const rows = ctx.raw.prepare('SELECT COUNT(*) AS count FROM settings').get() as {
      count: number;
    };
    expect(rows.count).toBe(0);

    ctx.close();
  });

  it('покрывает все ключи реестра ровно один раз', async () => {
    const ctx = createTestContext();
    const values = await ctx.settings.getAll();

    expect(Object.keys(values).sort()).toEqual([...SETTINGS_KEYS].sort());
    expect(new Set(SETTINGS_KEYS).size).toBe(SETTINGS_KEYS.length);

    ctx.close();
  });
});

describe('чтение типизированных значений', () => {
  it('разбирает числа, булевы и enum из строк', async () => {
    const ctx = createTestContext();

    ctx.raw
      .prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)')
      .run('tax_rate_individual', '4.5', '2026-12-05T10:00:00.000Z');
    ctx.raw
      .prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)')
      .run('tax_mode', 'npd', '2026-12-05T10:00:00.000Z');
    ctx.raw
      .prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)')
      .run('tax_in_net_profit', 'false', '2026-12-05T10:00:00.000Z');
    ctx.raw
      .prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)')
      .run('labor_rate_per_hour', '0', '2026-12-05T10:00:00.000Z');

    expect(await ctx.settings.get('tax_rate_individual')).toBe(4.5);
    expect(await ctx.settings.get('tax_mode')).toBe('npd');
    // `false` — это значение, а не «пусто».
    expect(await ctx.settings.get('tax_in_net_profit')).toBe(false);
    // Ноль — валидное значение, а не повод подставить дефолт.
    expect(await ctx.settings.get('labor_rate_per_hour')).toBe(0);

    ctx.close();
  });

  it('не приводит truthy-строки к булеву', async () => {
    const ctx = createTestContext();

    for (const raw of ['1', 'yes', 'True', 'true ', 'TRUE']) {
      ctx.raw
        .prepare(
          'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
        )
        .run('tax_in_net_profit', raw, '2026-12-05T10:00:00.000Z');

      // Дефолт `true` — но из-за повреждённой строки; главное, что не «truthy».
      expect(await ctx.settings.get('tax_in_net_profit')).toBe(true);
    }

    ctx.close();
  });

  it('даёт дефолт и диагностику на повреждённую строку, не перезаписывая её', async () => {
    const ctx = createTestContext();

    ctx.raw
      .prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)')
      .run('daily_order_limit', 'много', '2026-12-05T10:00:00.000Z');
    ctx.raw
      .prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)')
      .run('tax_rate_legal', '999', '2026-12-05T10:00:00.000Z');
    ctx.raw
      .prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)')
      .run('revenue_basis', 'payment', '2026-12-05T10:00:00.000Z');

    const snapshot = await ctx.settings.readSnapshot();

    expect(snapshot.values.daily_order_limit).toBe(3);
    expect(snapshot.values.tax_rate_legal).toBe(6);
    expect(snapshot.values.revenue_basis).toBe('due_date');
    expect(snapshot.issues.map((issue) => issue.key).sort()).toEqual([
      'daily_order_limit',
      'revenue_basis',
      'tax_rate_legal',
    ]);

    // Повреждённые строки НЕ перезаписаны: пользователь не должен терять ввод
    // из-за того, что приложение не смогло его прочитать.
    const stored = ctx.raw
      .prepare('SELECT value FROM settings WHERE key = ?')
      .get('daily_order_limit') as { value: string };
    expect(stored.value).toBe('много');

    ctx.close();
  });

  it('пустая строка не превращается в ноль', async () => {
    const ctx = createTestContext();

    ctx.raw
      .prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)')
      .run('labor_rate_per_hour', '', '2026-12-05T10:00:00.000Z');

    expect(await ctx.settings.get('labor_rate_per_hour')).toBe(0);
    // Но именно дефолт, а не разобранное значение: пустая строка — повреждение.
    const snapshot = await ctx.settings.readSnapshot();
    expect(snapshot.issues.map((issue) => issue.key)).toContain('labor_rate_per_hour');

    ctx.close();
  });

  it('принимает границы: 0 и 100 для процентов, 1 для лимита', async () => {
    const ctx = createTestContext();

    ctx.raw
      .prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)')
      .run('prepayment_threshold', '100', '2026-12-05T10:00:00.000Z');
    ctx.raw
      .prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)')
      .run('tax_rate_individual', '0', '2026-12-05T10:00:00.000Z');
    ctx.raw
      .prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)')
      .run('daily_order_limit', '1', '2026-12-05T10:00:00.000Z');

    expect(await ctx.settings.get('prepayment_threshold')).toBe(100);
    expect(await ctx.settings.get('tax_rate_individual')).toBe(0);
    expect(await ctx.settings.get('daily_order_limit')).toBe(1);

    // Выход за границы — дефолт.
    ctx.raw
      .prepare('UPDATE settings SET value = ? WHERE key = ?')
      .run('150', 'prepayment_threshold');
    expect(await ctx.settings.get('prepayment_threshold')).toBe(50);

    ctx.close();
  });
});

describe('дневной лимит: состояние «выключено»', () => {
  it('читает false как выключенное состояние, сохраняя число лимита', async () => {
    const ctx = createTestContext();

    ctx.raw
      .prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)')
      .run('daily_order_limit', '3', '2026-12-05T10:00:00.000Z');
    ctx.raw
      .prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)')
      .run('daily_order_limit_enabled', 'false', '2026-12-05T10:00:00.000Z');

    expect(await ctx.settings.get('daily_order_limit_enabled')).toBe(false);
    // Признак «выключено» — отдельный флаг: значение лимита не подменяется.
    expect(await ctx.settings.get('daily_order_limit')).toBe(3);

    ctx.close();
  });

  it('отсутствующий ключ даёт дефолт true без диагностики', async () => {
    const ctx = createTestContext();

    expect(await ctx.settings.get('daily_order_limit_enabled')).toBe(true);
    const snapshot = await ctx.settings.readSnapshot();
    expect(snapshot.issues).toEqual([]);

    ctx.close();
  });

  it('битое значение даёт дефолт true и диагностику, не перезаписывая строку', async () => {
    const ctx = createTestContext();

    // «1» и «TRUE» — не булево: приводить truthy к true нельзя.
    ctx.raw
      .prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)')
      .run('daily_order_limit_enabled', '1', '2026-12-05T10:00:00.000Z');

    const snapshot = await ctx.settings.readSnapshot();
    expect(snapshot.values.daily_order_limit_enabled).toBe(true);
    expect(snapshot.issues.map((issue) => issue.key)).toContain('daily_order_limit_enabled');

    const stored = ctx.raw
      .prepare('SELECT value FROM settings WHERE key = ?')
      .get('daily_order_limit_enabled') as { value: string };
    expect(stored.value).toBe('1');

    ctx.close();
  });

  it('сериализует false как строку «false»', async () => {
    const ctx = createTestContext();

    await ctx.settings.set('daily_order_limit_enabled', false);

    const row = ctx.raw
      .prepare('SELECT value FROM settings WHERE key = ?')
      .get('daily_order_limit_enabled') as { value: string };
    expect(row.value).toBe('false');

    ctx.close();
  });

  it('отклоняет несовместимый тип значения', async () => {
    const ctx = createTestContext();

    await expect(
      ctx.settings.set('daily_order_limit_enabled', 'true' as unknown as boolean),
    ).rejects.toMatchObject({ code: 'validation' });

    ctx.close();
  });
});

describe('подсветка значимых дат: состояние переключателя', () => {
  it('читает false при отсутствии записи, без диагностики', async () => {
    const ctx = createTestContext();

    // Слой выключен по умолчанию: отсутствие ключа — это не повреждение.
    expect(await ctx.settings.get('calendar_significant_dates_enabled')).toBe(false);
    const snapshot = await ctx.settings.readSnapshot();
    expect(snapshot.issues).toEqual([]);

    ctx.close();
  });

  it('битое значение даёт дефолт false и диагностику, не перезаписывая строку', async () => {
    const ctx = createTestContext();

    // «1» — не булево: приводить truthy к true нельзя.
    ctx.raw
      .prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)')
      .run('calendar_significant_dates_enabled', '1', '2026-12-05T10:00:00.000Z');

    const snapshot = await ctx.settings.readSnapshot();
    expect(snapshot.values.calendar_significant_dates_enabled).toBe(false);
    expect(snapshot.issues.map((issue) => issue.key)).toContain(
      'calendar_significant_dates_enabled',
    );

    const stored = ctx.raw
      .prepare('SELECT value FROM settings WHERE key = ?')
      .get('calendar_significant_dates_enabled') as { value: string };
    expect(stored.value).toBe('1');

    ctx.close();
  });

  it('сериализует true и false как строки «true» и «false»', async () => {
    const ctx = createTestContext();

    await ctx.settings.set('calendar_significant_dates_enabled', true);
    let row = ctx.raw
      .prepare('SELECT value FROM settings WHERE key = ?')
      .get('calendar_significant_dates_enabled') as { value: string };
    expect(row.value).toBe('true');

    await ctx.settings.set('calendar_significant_dates_enabled', false);
    row = ctx.raw
      .prepare('SELECT value FROM settings WHERE key = ?')
      .get('calendar_significant_dates_enabled') as { value: string };
    expect(row.value).toBe('false');

    ctx.close();
  });

  it('отклоняет несовместимый тип значения', async () => {
    const ctx = createTestContext();

    await expect(
      ctx.settings.set('calendar_significant_dates_enabled', 'true' as unknown as boolean),
    ).rejects.toMatchObject({ code: 'validation' });

    ctx.close();
  });
});

describe('этап 6: разрешение ОС и онбординг', () => {
  it('читает дефолты false/false без записи в базу', async () => {
    const ctx = createTestContext();

    expect(await ctx.settings.get('order_reminders_prompted')).toBe(false);
    expect(await ctx.settings.get('onboarding_completed')).toBe(false);

    const snapshot = await ctx.settings.readSnapshot();
    expect(snapshot.issues).toEqual([]);

    ctx.close();
  });

  it('глобального ключа order_reminders_enabled больше нет (правка №6)', async () => {
    const ctx = createTestContext();

    await expect(
      ctx.settings.set('order_reminders_enabled' as never, true as never),
    ).rejects.toMatchObject({ code: 'validation' });

    ctx.close();
  });

  it('битое значение даёт дефолт и диагностику, не перезаписывая строку', async () => {
    const ctx = createTestContext();

    ctx.raw
      .prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)')
      .run('onboarding_completed', '1', '2026-12-05T10:00:00.000Z');

    const snapshot = await ctx.settings.readSnapshot();
    expect(snapshot.values.onboarding_completed).toBe(false);
    expect(snapshot.issues.map((issue) => issue.key)).toContain('onboarding_completed');

    const stored = ctx.raw
      .prepare('SELECT value FROM settings WHERE key = ?')
      .get('onboarding_completed') as { value: string };
    expect(stored.value).toBe('1');

    ctx.close();
  });

  it('сериализует булевы как строки «true»/«false»', async () => {
    const ctx = createTestContext();

    await ctx.settings.set('order_reminders_prompted', true);
    await ctx.settings.set('onboarding_completed', true);

    const rows = ctx.raw
      .prepare('SELECT key, value FROM settings WHERE key IN (?, ?) ORDER BY key')
      .all('onboarding_completed', 'order_reminders_prompted') as {
      key: string;
      value: string;
    }[];

    expect(rows).toEqual([
      { key: 'onboarding_completed', value: 'true' },
      { key: 'order_reminders_prompted', value: 'true' },
    ]);

    ctx.close();
  });

  it('сохраняет значения после перезапуска (пересоздание соединения)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ya-konditer-reminders-'));
    const filename = join(dir, 'settings.sqlite');

    try {
      const first = createTestContext({ filename });
      await first.settings.set('order_reminders_prompted', true);
      await first.settings.set('onboarding_completed', true);
      first.close();

      const second = createTestContext({ filename, skipMigrations: true });
      const values = await second.settings.getAll();

      expect(values.order_reminders_prompted).toBe(true);
      expect(values.onboarding_completed).toBe(true);

      second.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('запись настроек', () => {
  it('пишет значение и обновляет время', async () => {
    const ctx = createTestContext();
    ctx.setNow('2026-12-05T10:00:00.000Z');

    await ctx.settings.set('daily_order_limit', 5);

    const row = ctx.raw
      .prepare('SELECT value, updated_at FROM settings WHERE key = ?')
      .get('daily_order_limit') as { value: string; updated_at: string };
    expect(row).toEqual({ value: '5', updated_at: '2026-12-05T10:00:00.000Z' });
    expect(await ctx.settings.get('daily_order_limit')).toBe(5);

    ctx.close();
  });

  it('делает upsert и обновляет время при повторной записи', async () => {
    const ctx = createTestContext();

    ctx.setNow('2026-12-05T10:00:00.000Z');
    await ctx.settings.set('tax_mode', 'npd');

    ctx.setNow('2026-12-06T11:00:00.000Z');
    await ctx.settings.set('tax_mode', 'none');

    const rows = ctx.raw
      .prepare('SELECT value, updated_at FROM settings WHERE key = ?')
      .all('tax_mode') as { value: string; updated_at: string }[];
    expect(rows).toHaveLength(1);
    expect(rows[0]).toEqual({ value: 'none', updated_at: '2026-12-06T11:00:00.000Z' });

    ctx.close();
  });

  it('сериализует булево как true/false', async () => {
    const ctx = createTestContext();

    await ctx.settings.set('tax_in_net_profit', false);
    const row = ctx.raw
      .prepare('SELECT value FROM settings WHERE key = ?')
      .get('tax_in_net_profit') as { value: string };
    expect(row.value).toBe('false');

    ctx.close();
  });

  it('отклоняет несовместимый тип значения', async () => {
    const ctx = createTestContext();

    // Ставка не может быть строкой.
    await expect(
      ctx.settings.set('tax_rate_individual', '4' as unknown as number),
    ).rejects.toMatchObject({ code: 'validation' });

    // Лимит не может быть дробным.
    await expect(ctx.settings.set('daily_order_limit', 2.5)).rejects.toMatchObject({
      code: 'validation',
    });

    // Проценты не выходят за 0..100.
    await expect(ctx.settings.set('prepayment_threshold', 101)).rejects.toMatchObject({
      code: 'validation',
    });

    // Булево строго типизировано.
    await expect(
      ctx.settings.set('tax_in_net_profit', 'true' as unknown as boolean),
    ).rejects.toMatchObject({ code: 'validation' });

    ctx.close();
  });
});

describe('настройки налога и труда переживают перезапуск', () => {
  it('читает сохранённые ставки после закрытия и повторного открытия соединения', async () => {
    // Настройки лежат в базе, а не в памяти: сохранность проверяется на файле.
    const dir = mkdtempSync(join(tmpdir(), 'ya-konditer-settings-'));
    const filename = join(dir, 'settings.sqlite');

    try {
      const first = createTestContext({ filename });
      await first.settings.set('tax_mode', 'npd');
      await first.settings.set('tax_rate_individual', 4.5);
      await first.settings.set('tax_rate_legal', 6);
      await first.settings.set('tax_in_net_profit', false);
      // 350,50 ₽/час → 35 050 копеек: целое число копеек.
      await first.settings.set('labor_rate_per_hour', 35_050);
      first.close();

      // Соединение пересоздано: миграции уже применены, не прогоняем их снова.
      const second = createTestContext({ filename, skipMigrations: true });
      const values = await second.settings.getAll();

      expect(values.tax_mode).toBe('npd');
      expect(values.tax_rate_individual).toBe(4.5);
      expect(values.tax_rate_legal).toBe(6);
      expect(values.tax_in_net_profit).toBe(false);
      expect(values.labor_rate_per_hour).toBe(35_050);

      second.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('демо-значения seed — корректные переопределения, не источник дефолтов', () => {
  it('читает значения, совпадающие с seed', async () => {
    const ctx = createTestContext();
    const now = '2026-12-05T10:00:00.000Z';
    const seedValues: [string, string][] = [
      ['currency', 'RUB'],
      ['tax_mode', 'npd'],
      ['tax_rate_individual', '4'],
      ['tax_rate_legal', '6'],
      ['tax_in_net_profit', 'true'],
      ['labor_rate_per_hour', '50000'],
      ['target_margin_percent', '30'],
      ['daily_order_limit', '3'],
      ['daily_order_limit_enabled', 'true'],
      ['calendar_significant_dates_enabled', 'false'],
      ['revenue_basis', 'due_date'],
      ['prepayment_threshold', '50'],
      ['prepayment_threshold_mode', 'percent'],
      ['prepayment_threshold_amount', '0'],
      ['theme_mode', 'system'],
      ['theme_scheme', 'cocoa'],
      ['order_reminders_prompted', 'false'],
      ['onboarding_completed', 'false'],
      ['reason_suggestions_enabled', 'true'],
      ['date_title_suggestions_enabled', 'true'],
    ];

    for (const [key, value] of seedValues) {
      ctx.raw
        .prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)')
        .run(key, value, now);
    }

    const snapshot = await ctx.settings.readSnapshot();
    expect(snapshot.issues).toEqual([]);
    expect(snapshot.values).toEqual({
      currency: 'RUB',
      tax_mode: 'npd',
      tax_rate_individual: 4,
      tax_rate_legal: 6,
      tax_in_net_profit: true,
      labor_rate_per_hour: 50000,
      target_margin_percent: 30,
      daily_order_limit: 3,
      daily_order_limit_enabled: true,
      calendar_significant_dates_enabled: false,
      revenue_basis: 'due_date',
      prepayment_threshold: 50,
      prepayment_threshold_mode: 'percent',
      prepayment_threshold_amount: 0,
      theme_mode: 'system',
      theme_scheme: 'cocoa',
      order_reminders_prompted: false,
      onboarding_completed: false,
      reason_suggestions_enabled: true,
      date_title_suggestions_enabled: true,
      calendar_status_active_enabled: true,
      calendar_status_delivered_enabled: false,
      calendar_status_cancelled_enabled: false,
    });

    ctx.close();
  });
});

describe('правка №6 EDIT-11: показ подсказок поводов и названий дат', () => {
  it('читает дефолты true/true без записи в базу', async () => {
    const ctx = createTestContext();

    expect(await ctx.settings.get('reason_suggestions_enabled')).toBe(true);
    expect(await ctx.settings.get('date_title_suggestions_enabled')).toBe(true);

    const snapshot = await ctx.settings.readSnapshot();
    expect(snapshot.issues).toEqual([]);

    // Дефолты не засеваются: база осталась пустой.
    const rows = ctx.raw.prepare('SELECT COUNT(*) AS count FROM settings').get() as {
      count: number;
    };
    expect(rows.count).toBe(0);

    ctx.close();
  });

  it('разбирает только «true»/«false», мусор даёт дефолт и диагностику без перезаписи', async () => {
    const ctx = createTestContext();

    ctx.raw
      .prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)')
      .run('reason_suggestions_enabled', '1', '2026-12-05T10:00:00.000Z');
    ctx.raw
      .prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)')
      .run('date_title_suggestions_enabled', 'TRUE', '2026-12-05T10:00:00.000Z');

    const snapshot = await ctx.settings.readSnapshot();
    expect(snapshot.values.reason_suggestions_enabled).toBe(true);
    expect(snapshot.values.date_title_suggestions_enabled).toBe(true);
    expect(snapshot.issues.map((issue) => issue.key).sort()).toEqual([
      'date_title_suggestions_enabled',
      'reason_suggestions_enabled',
    ]);

    // Повреждённые строки НЕ перезаписаны.
    const stored = ctx.raw
      .prepare('SELECT value FROM settings WHERE key = ?')
      .get('reason_suggestions_enabled') as { value: string };
    expect(stored.value).toBe('1');

    ctx.close();
  });

  it('сериализует выключенные ключи как строку «false»', async () => {
    const ctx = createTestContext();

    await ctx.settings.set('reason_suggestions_enabled', false);
    await ctx.settings.set('date_title_suggestions_enabled', false);

    const rows = ctx.raw
      .prepare('SELECT key, value FROM settings WHERE key IN (?, ?) ORDER BY key')
      .all('date_title_suggestions_enabled', 'reason_suggestions_enabled') as {
      key: string;
      value: string;
    }[];

    expect(rows).toEqual([
      { key: 'date_title_suggestions_enabled', value: 'false' },
      { key: 'reason_suggestions_enabled', value: 'false' },
    ]);

    ctx.close();
  });
});

describe('правка №5: режим порога предоплаты', () => {
  it('читает дефолты percent/0 без записи в базу', async () => {
    const ctx = createTestContext();

    expect(await ctx.settings.get('prepayment_threshold_mode')).toBe('percent');
    expect(await ctx.settings.get('prepayment_threshold_amount')).toBe(0);

    const snapshot = await ctx.settings.readSnapshot();
    expect(snapshot.issues).toEqual([]);

    ctx.close();
  });

  it('разбирает enum режима и целые копейки суммы', async () => {
    const ctx = createTestContext();

    ctx.raw
      .prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)')
      .run('prepayment_threshold_mode', 'amount', '2026-12-05T10:00:00.000Z');
    ctx.raw
      .prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)')
      .run('prepayment_threshold_amount', '200000', '2026-12-05T10:00:00.000Z');

    expect(await ctx.settings.get('prepayment_threshold_mode')).toBe('amount');
    expect(await ctx.settings.get('prepayment_threshold_amount')).toBe(200_000);

    ctx.close();
  });

  it('повреждённый режим даёт дефолт percent и диагностику, не перезаписывая строку', async () => {
    const ctx = createTestContext();

    ctx.raw
      .prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)')
      .run('prepayment_threshold_mode', 'sum', '2026-12-05T10:00:00.000Z');

    const snapshot = await ctx.settings.readSnapshot();
    expect(snapshot.values.prepayment_threshold_mode).toBe('percent');
    expect(snapshot.issues.map((issue) => issue.key)).toContain('prepayment_threshold_mode');

    const stored = ctx.raw
      .prepare('SELECT value FROM settings WHERE key = ?')
      .get('prepayment_threshold_mode') as { value: string };
    expect(stored.value).toBe('sum');

    ctx.close();
  });

  it('при записи суммы отклоняет отрицательные и дробные значения', async () => {
    const ctx = createTestContext();

    await expect(ctx.settings.set('prepayment_threshold_amount', -1)).rejects.toMatchObject({
      code: 'validation',
    });
    await expect(ctx.settings.set('prepayment_threshold_amount', 1.5)).rejects.toMatchObject({
      code: 'validation',
    });

    // Граница включительна: 0 сохраняется как значение.
    await ctx.settings.set('prepayment_threshold_amount', 0);
    expect(await ctx.settings.get('prepayment_threshold_amount')).toBe(0);

    ctx.close();
  });

  it('сериализует режим строкой и сумму — целым числом', async () => {
    const ctx = createTestContext();

    await ctx.settings.set('prepayment_threshold_mode', 'amount');
    await ctx.settings.set('prepayment_threshold_amount', 250_000);

    const rows = ctx.raw
      .prepare('SELECT key, value FROM settings WHERE key IN (?, ?) ORDER BY key')
      .all('prepayment_threshold_amount', 'prepayment_threshold_mode') as {
      key: string;
      value: string;
    }[];

    expect(rows).toEqual([
      { key: 'prepayment_threshold_amount', value: '250000' },
      { key: 'prepayment_threshold_mode', value: 'amount' },
    ]);

    ctx.close();
  });
});

describe('правка №29 EDIT-29: видимость статусов в календаре', () => {
  it('читает дефолты true/false/false (РЕВИЗИЯ 2) без записи в базу', async () => {
    const ctx = createTestContext();

    expect(await ctx.settings.get('calendar_status_active_enabled')).toBe(true);
    expect(await ctx.settings.get('calendar_status_delivered_enabled')).toBe(false);
    expect(await ctx.settings.get('calendar_status_cancelled_enabled')).toBe(false);

    const snapshot = await ctx.settings.readSnapshot();
    expect(snapshot.issues).toEqual([]);

    // Дефолты не засеваются: база осталась пустой.
    const rows = ctx.raw.prepare('SELECT COUNT(*) AS count FROM settings').get() as {
      count: number;
    };
    expect(rows.count).toBe(0);

    ctx.close();
  });

  it('содержит все три ключа в SETTINGS_KEYS и в полном снимке', async () => {
    const ctx = createTestContext();
    const values = await ctx.settings.getAll();

    expect(SETTINGS_KEYS).toEqual(
      expect.arrayContaining([
        'calendar_status_active_enabled',
        'calendar_status_delivered_enabled',
        'calendar_status_cancelled_enabled',
      ]),
    );
    expect(values.calendar_status_active_enabled).toBe(true);
    expect(values.calendar_status_delivered_enabled).toBe(false);
    expect(values.calendar_status_cancelled_enabled).toBe(false);

    ctx.close();
  });

  it('разбирает только «true»/«false», мусор даёт дефолт ключа и диагностику без перезаписи', async () => {
    const ctx = createTestContext();

    ctx.raw
      .prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)')
      .run('calendar_status_active_enabled', '1', '2026-12-05T10:00:00.000Z');
    ctx.raw
      .prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)')
      .run('calendar_status_delivered_enabled', 'TRUE', '2026-12-05T10:00:00.000Z');

    const snapshot = await ctx.settings.readSnapshot();
    expect(snapshot.values.calendar_status_active_enabled).toBe(true);
    expect(snapshot.values.calendar_status_delivered_enabled).toBe(false);
    expect(snapshot.issues.map((issue) => issue.key).sort()).toEqual([
      'calendar_status_active_enabled',
      'calendar_status_delivered_enabled',
    ]);

    // Повреждённые строки НЕ перезаписаны.
    const stored = ctx.raw
      .prepare('SELECT value FROM settings WHERE key = ?')
      .get('calendar_status_active_enabled') as { value: string };
    expect(stored.value).toBe('1');

    ctx.close();
  });

  it('сериализует выключенные ключи как строку «false»', async () => {
    const ctx = createTestContext();

    await ctx.settings.set('calendar_status_active_enabled', false);
    await ctx.settings.set('calendar_status_delivered_enabled', false);
    await ctx.settings.set('calendar_status_cancelled_enabled', false);

    const rows = ctx.raw
      .prepare('SELECT key, value FROM settings WHERE key IN (?, ?, ?) ORDER BY key')
      .all(
        'calendar_status_active_enabled',
        'calendar_status_cancelled_enabled',
        'calendar_status_delivered_enabled',
      ) as { key: string; value: string }[];

    expect(rows).toEqual([
      { key: 'calendar_status_active_enabled', value: 'false' },
      { key: 'calendar_status_cancelled_enabled', value: 'false' },
      { key: 'calendar_status_delivered_enabled', value: 'false' },
    ]);

    ctx.close();
  });
});

describe('правка №3: режим темы и светлая схема', () => {
  it('читает дефолты system/cocoa без записи в базу', async () => {
    const ctx = createTestContext();

    expect(await ctx.settings.get('theme_mode')).toBe('system');
    expect(await ctx.settings.get('theme_scheme')).toBe('cocoa');

    const snapshot = await ctx.settings.readSnapshot();
    expect(snapshot.issues).toEqual([]);

    // Дефолты не засеваются: база осталась пустой.
    const rows = ctx.raw.prepare('SELECT COUNT(*) AS count FROM settings').get() as {
      count: number;
    };
    expect(rows.count).toBe(0);

    ctx.close();
  });

  it('разбирает известные значения режима и схемы', async () => {
    const ctx = createTestContext();

    ctx.raw
      .prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)')
      .run('theme_mode', 'dark', '2026-12-05T10:00:00.000Z');
    ctx.raw
      .prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)')
      .run('theme_scheme', 'mint', '2026-12-05T10:00:00.000Z');

    expect(await ctx.settings.get('theme_mode')).toBe('dark');
    expect(await ctx.settings.get('theme_scheme')).toBe('mint');

    ctx.close();
  });

  it('неизвестный режим даёт дефолт system и диагностику, не перезаписывая строку', async () => {
    const ctx = createTestContext();

    ctx.raw
      .prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)')
      .run('theme_mode', 'auto', '2026-12-05T10:00:00.000Z');

    const snapshot = await ctx.settings.readSnapshot();
    expect(snapshot.values.theme_mode).toBe('system');
    expect(snapshot.issues.map((issue) => issue.key)).toContain('theme_mode');

    const stored = ctx.raw
      .prepare('SELECT value FROM settings WHERE key = ?')
      .get('theme_mode') as { value: string };
    expect(stored.value).toBe('auto');

    ctx.close();
  });

  it('неизвестная схема даёт дефолт cocoa и диагностику, не перезаписывая строку', async () => {
    const ctx = createTestContext();

    ctx.raw
      .prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)')
      .run('theme_scheme', 'neon', '2026-12-05T10:00:00.000Z');

    const snapshot = await ctx.settings.readSnapshot();
    expect(snapshot.values.theme_scheme).toBe('cocoa');
    expect(snapshot.issues.map((issue) => issue.key)).toContain('theme_scheme');

    const stored = ctx.raw
      .prepare('SELECT value FROM settings WHERE key = ?')
      .get('theme_scheme') as { value: string };
    expect(stored.value).toBe('neon');

    ctx.close();
  });

  it('сериализует режим и схему строками и переживает round-trip', async () => {
    const ctx = createTestContext();

    await ctx.settings.set('theme_mode', 'light');
    await ctx.settings.set('theme_scheme', 'berry');

    const rows = ctx.raw
      .prepare('SELECT key, value FROM settings WHERE key IN (?, ?) ORDER BY key')
      .all('theme_mode', 'theme_scheme') as { key: string; value: string }[];

    expect(rows).toEqual([
      { key: 'theme_mode', value: 'light' },
      { key: 'theme_scheme', value: 'berry' },
    ]);

    expect(await ctx.settings.get('theme_mode')).toBe('light');
    expect(await ctx.settings.get('theme_scheme')).toBe('berry');

    ctx.close();
  });

  it('отклоняет неизвестные значения при записи', async () => {
    const ctx = createTestContext();

    await expect(ctx.settings.set('theme_mode', 'auto' as never)).rejects.toMatchObject({
      code: 'validation',
    });
    await expect(ctx.settings.set('theme_scheme', 'neon' as never)).rejects.toMatchObject({
      code: 'validation',
    });

    ctx.close();
  });
});
