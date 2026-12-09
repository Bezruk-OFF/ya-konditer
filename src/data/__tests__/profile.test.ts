/**
 * Интеграционные тесты репозитория профиля кондитера.
 *
 * Тесты идут через настоящий SQLite на том же бандле миграций, что видит
 * приложение, и через тот же драйвер Drizzle, что и на устройстве: проверяется
 * сгенерированный репозиторием SQL, а не его пересказ.
 *
 * Ключевые свойства (этап 2.5, §3.1):
 *
 * - `get()` при отсутствии записи возвращает пустую форму, а не ошибку;
 * - `save()` заводит единственную строку и повторным вызовом её перезаписывает,
 *   не плодя дубликатов;
 * - пустые строки трактуются как отсутствие значения, значения обрезаются;
 * - данные живут в базе, а не в памяти репозитория: после закрытия и повторного
 *   открытия соединения профиль читается.
 */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { CONFECTIONER_PROFILE_ID } from '@/data/schema';
import { EMPTY_CONFECTIONER_PROFILE } from '@/data/repositories/profile';

import { createTestContext } from './support/node-sqlite';
import type { TestContext } from './support/node-sqlite';

/** Число строк в таблице профиля. */
function profileRowCount(ctx: TestContext): number {
  const row = ctx.raw.prepare('SELECT COUNT(*) AS count FROM confectioner_profile').get() as {
    count: number;
  };
  return row.count;
}

describe('профиль кондитера: чтение', () => {
  it('при отсутствии записи возвращает пустую форму, а не ошибку', async () => {
    const ctx = createTestContext();

    await expect(ctx.profile.get()).resolves.toEqual(EMPTY_CONFECTIONER_PROFILE);
    // Чтение не создаёт строку: дефолты не засеваются.
    expect(profileRowCount(ctx)).toBe(0);

    ctx.close();
  });
});

describe('профиль кондитера: сохранение', () => {
  it('заводит единственную строку с фиксированным PK `self`', async () => {
    const ctx = createTestContext();

    const saved = await ctx.profile.save({
      name: 'Анна',
      phone: '+7 913 555-01-01',
      additionalContact: '@anna',
      note: 'Домашние торты',
    });

    expect(saved).toEqual({
      name: 'Анна',
      phone: '+7 913 555-01-01',
      additionalContact: '@anna',
      note: 'Домашние торты',
    });

    const row = ctx.raw.prepare('SELECT id, name FROM confectioner_profile').get() as {
      id: string;
      name: string;
    };
    expect(row).toEqual({ id: CONFECTIONER_PROFILE_ID, name: 'Анна' });
    expect(profileRowCount(ctx)).toBe(1);

    ctx.close();
  });

  it('повторный save перезаписывает ту же строку, а не плодит записи', async () => {
    const ctx = createTestContext();

    await ctx.profile.save({ name: 'Анна' });
    await ctx.profile.save({ name: 'Кондитерская «Малина»', phone: '+7 900 000-00-00' });

    expect(profileRowCount(ctx)).toBe(1);
    await expect(ctx.profile.get()).resolves.toEqual({
      name: 'Кондитерская «Малина»',
      phone: '+7 900 000-00-00',
      additionalContact: null,
      note: null,
    });

    ctx.close();
  });

  it('сохраняет исходный created_at и обновляет updated_at при перезаписи', async () => {
    const ctx = createTestContext();

    ctx.setNow('2026-12-05T10:00:00.000Z');
    await ctx.profile.save({ name: 'Анна' });

    ctx.setNow('2026-12-06T10:00:00.000Z');
    await ctx.profile.save({ name: 'Анна', note: 'Обновлено' });

    const row = ctx.raw
      .prepare('SELECT created_at, updated_at FROM confectioner_profile')
      .get() as { created_at: string; updated_at: string };

    expect(row.created_at).toBe('2026-12-05T10:00:00.000Z');
    expect(row.updated_at).toBe('2026-12-06T10:00:00.000Z');

    ctx.close();
  });

  it('обрезает значения и трактует пустые строки как отсутствие', async () => {
    const ctx = createTestContext();

    const saved = await ctx.profile.save({
      name: '  Анна  ',
      phone: '   ',
      additionalContact: '',
      note: '   Домашние торты  ',
    });

    expect(saved).toEqual({
      name: 'Анна',
      phone: null,
      additionalContact: null,
      note: 'Домашние торты',
    });

    ctx.close();
  });
});

describe('профиль кондитера: сохранность данных', () => {
  it('читается после закрытия и повторного открытия соединения', async () => {
    // База в памяти закрывается вместе с соединением, поэтому сохранность
    // данных проверяется на файловой базе: закрываем — открываем заново.
    const dir = mkdtempSync(join(tmpdir(), 'ya-konditer-profile-'));
    const filename = join(dir, 'profile.sqlite');

    try {
      const first = createTestContext({ filename });
      await first.profile.save({
        name: 'Анна',
        phone: '+7 913 555-01-01',
        additionalContact: '@anna',
        note: 'Домашние торты',
      });
      first.close();

      // Соединение пересоздано: миграции уже применены, не прогоняем их снова.
      const second = createTestContext({ filename, skipMigrations: true });
      await expect(second.profile.get()).resolves.toEqual({
        name: 'Анна',
        phone: '+7 913 555-01-01',
        additionalContact: '@anna',
        note: 'Домашние торты',
      });
      expect(profileRowCount(second)).toBe(1);
      second.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
