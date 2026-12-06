/**
 * Тесты настроек соединения с базой.
 *
 * Проверяем то, что нельзя увидеть глазами в коде экрана: что
 * `PRAGMA foreign_keys = ON` действительно выполняется при каждом открытии
 * приложения и что оно идёт до остальных настроек. Без него правила
 * `ON DELETE` в схеме не действуют, и удаление клиента молча оставляет
 * заказы-сироты — ошибка, которую пользователь заметит через месяц.
 *
 * Клиент подменяется заглушкой: тест не требует нативного SQLite
 * и работает в Node.
 */

import type { SQLiteDatabase } from 'expo-sqlite';

import {
  DATABASE_NAME,
  DATABASE_PRAGMAS,
  JOURNAL_MODE_WAL_PRAGMA,
  applyDatabasePragmas,
  isDatabaseAvailable,
} from '@/data/db';

/** Заглушка соединения: запоминает выполненные команды и умеет падать по требованию. */
function createClientStub(options?: { failOn?: string }) {
  const executed: string[] = [];

  const client = {
    execAsync: async (source: string): Promise<void> => {
      if (options?.failOn !== undefined && source.includes(options.failOn)) {
        throw new Error('PRAGMA not supported');
      }
      executed.push(source);
    },
  };

  return { client: client as unknown as SQLiteDatabase, executed };
}

describe('applyDatabasePragmas', () => {
  it('включает проверку внешних ключей', async () => {
    const { client, executed } = createClientStub();

    await applyDatabasePragmas(client);

    expect(executed).toContain('PRAGMA foreign_keys = ON;');
  });

  it('выполняет проверку внешних ключей первым делом', async () => {
    const { client, executed } = createClientStub();

    await applyDatabasePragmas(client);

    // Если хоть один запрос уйдёт раньше, он может успеть изменить данные
    // без контроля ссылочной целостности.
    expect(executed[0]).toBe('PRAGMA foreign_keys = ON;');
  });

  it('применяет все обязательные настройки до попытки включить WAL', async () => {
    const { client, executed } = createClientStub();

    await applyDatabasePragmas(client);

    expect(executed).toEqual([...DATABASE_PRAGMAS, JOURNAL_MODE_WAL_PRAGMA]);
  });

  it('не падает, если журнал WAL недоступен платформе', async () => {
    const { client, executed } = createClientStub({ failOn: 'journal_mode' });

    await expect(applyDatabasePragmas(client)).resolves.toBeUndefined();

    // Обязательные настройки всё равно применились.
    expect(executed).toEqual([...DATABASE_PRAGMAS]);
  });

  it('не скрывает ошибку обязательной настройки', async () => {
    const { client } = createClientStub({ failOn: 'foreign_keys' });

    // Молчаливое продолжение без контроля внешних ключей хуже падения при старте:
    // пользователь начнёт терять связанные данные, не понимая причины.
    await expect(applyDatabasePragmas(client)).rejects.toThrow('PRAGMA not supported');
  });
});

describe('имя файла базы', () => {
  it('указывает постоянный файл в песочнице приложения', () => {
    expect(DATABASE_NAME).toBe('ya-konditer.db');
  });
});

describe('доступность базы на платформе', () => {
  it('на Android доступна без дополнительных условий', () => {
    // Нативная сборка: SQLite встроен в систему, SharedArrayBuffer не нужен.
    expect(
      isDatabaseAvailable({
        platform: 'android',
        hasSharedArrayBuffer: false,
        crossOriginIsolated: false,
      }),
    ).toBe(true);
  });

  it('на iOS доступна без дополнительных условий', () => {
    expect(
      isDatabaseAvailable({
        platform: 'ios',
        hasSharedArrayBuffer: false,
        crossOriginIsolated: false,
      }),
    ).toBe(true);
  });

  it('на web доступна в кросс-изолированном контексте', () => {
    // Так выглядит вкладка http://localhost:8081: COEP/COOP применены,
    // SharedArrayBuffer доступен, синхронный драйвер Drizzle работает.
    expect(
      isDatabaseAvailable({
        platform: 'web',
        hasSharedArrayBuffer: true,
        crossOriginIsolated: true,
      }),
    ).toBe(true);
  });

  it('на web недоступна без SharedArrayBuffer', () => {
    // Так выглядит вкладка http://192.168.x.x:8081 — адрес в локальной сети
    // не является безопасным источником, изоляции нет.
    expect(
      isDatabaseAvailable({
        platform: 'web',
        hasSharedArrayBuffer: false,
        crossOriginIsolated: false,
      }),
    ).toBe(false);
  });

  it('на web недоступна, если браузер не подтвердил кросс-изоляцию', () => {
    // `crossOriginIsolated` может отсутствовать в старых браузерах.
    // Считаем окружение неподходящим: молчаливое падение миграции хуже
    // режима предпросмотра.
    expect(
      isDatabaseAvailable({
        platform: 'web',
        hasSharedArrayBuffer: true,
        crossOriginIsolated: undefined,
      }),
    ).toBe(false);
  });

  it('на web недоступна, если заголовки COEP/COOP не применились', () => {
    expect(
      isDatabaseAvailable({
        platform: 'web',
        hasSharedArrayBuffer: true,
        crossOriginIsolated: false,
      }),
    ).toBe(false);
  });
});
