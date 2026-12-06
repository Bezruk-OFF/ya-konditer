/**
 * Провайдер базы данных: экземпляр Drizzle, миграции при старте и доступ
 * к нему из экранов.
 *
 * Почему миграции запускаются здесь, а не в `app/_layout.tsx`:
 * порядок «настройки соединения → миграции → первый экран» — это правило
 * домена данных, а не деталь навигации. Держим его рядом со схемой, чтобы
 * добавление нового маршрута не могло случайно его нарушить.
 *
 * Экраны не работают с `expo-sqlite` напрямую: они берут готовый экземпляр
 * через `useDatabase()`. На этапе v2.0 этот файл станет единственным местом
 * подмены источника на сетевой.
 */

import { drizzle } from 'drizzle-orm/expo-sqlite';
import { migrate } from 'drizzle-orm/expo-sqlite/migrator';
import { useSQLiteContext } from 'expo-sqlite';
import type { SQLiteDatabase } from 'expo-sqlite';
import { createContext, useContext, useMemo } from 'react';
import type { ReactNode } from 'react';
import { Platform } from 'react-native';

import { applyDatabasePragmas, isDatabaseAvailable } from './db';
import migrations from './migrations/bundle.generated';
import * as schema from './schema';
import { isDatabaseEmpty, seedDemoData } from './seed';

/** Экземпляр Drizzle с типизированной схемой и связями. */
export function createDatabase(client: SQLiteDatabase) {
  return drizzle(client, { schema });
}

export type AppDatabase = ReturnType<typeof createDatabase>;

const DatabaseContext = createContext<AppDatabase | null>(null);

/**
 * Доступна ли база на текущей платформе.
 *
 * Правило живёт в `db.ts` (`isDatabaseAvailable`), потому что оно проверяется
 * юнит-тестами. Здесь только чтение окружения: платформа, наличие
 * `SharedArrayBuffer` и признак кросс-изоляции.
 *
 * На web без кросс-изолированного контекста база не подключается, и приложение
 * открывается в режиме предпросмотра вёрстки. Это осознанное решение:
 * v1 — продукт для Android (`plans/PLAN.md`, раздел 0), web нужен лишь чтобы
 * быстро посмотреть вёрстку и показать её заказчику.
 */
export function isDatabaseSupported(): boolean {
  const globals = globalThis as { crossOriginIsolated?: boolean };

  return isDatabaseAvailable({
    platform: Platform.OS,
    hasSharedArrayBuffer: typeof SharedArrayBuffer !== 'undefined',
    crossOriginIsolated: globals.crossOriginIsolated,
  });
}

/**
 * Доступ к базе или `null`, если её нет.
 *
 * Нужен там, где отсутствие базы — нормальное состояние, а не ошибка:
 * например, диагностической карточке на экране «Сегодня», которая должна
 * объяснить, почему данных нет, вместо падения приложения.
 * Для рабочих экранов с данными используйте `useDatabase()`.
 */
export function useOptionalDatabase(): AppDatabase | null {
  return useContext(DatabaseContext);
}

/**
 * Доступ к базе из экранов и хуков.
 *
 * Бросает ошибку вместо возврата null: экран, отрисованный без базы, не должен
 * изображать «пустой список» — это скрыло бы настоящую причину. Тексты ошибок
 * разные, потому что причины разные: одно дело «забыли провайдер в layout»,
 * другое — «браузер не умеет локальный SQLite».
 */
export function useDatabase(): AppDatabase {
  const database = useContext(DatabaseContext);

  if (database === null) {
    throw new Error(
      Platform.OS === 'web'
        ? 'На web база данных недоступна: браузеру нужен кросс-изолированный контекст. ' +
            'Открывайте приложение на Android (Expo Go, эмулятор или APK) ' +
            'или работайте через http://localhost вместо адреса в локальной сети.'
        : 'useDatabase вызван вне DatabaseProvider',
    );
  }

  return database;
}

/**
 * Подготовка базы при запуске приложения: настройки соединения и миграции.
 *
 * Вызывается один раз, до отрисовки первого экрана (`SQLiteProvider.onInit`).
 * Если миграция упадёт, приложение не покажет интерфейс с полупустой базой:
 * ошибка уйдёт в `onError` провайдера, и пользователь увидит экран ошибки,
 * а не «пропавшие» заказы.
 */
export async function initializeDatabase(client: SQLiteDatabase): Promise<void> {
  try {
    await applyDatabasePragmas(client);

    const database = createDatabase(client);
    await migrate(database, migrations);

    // Демо-данные — только в режиме разработки и только в пустую базу.
    // Проверка на пустоту важна: иначе каждый перезапуск удалял бы записи,
    // созданные вручную во время проверки, и разработчик не смог бы понять,
    // «пропали данные» или «сид перезаписал».
    if (__DEV__ && isDatabaseEmpty(database)) {
      seedDemoData(database);
    }
  } catch (error) {
    const globals = globalThis as { crossOriginIsolated?: boolean };
    const cause = error instanceof Error ? error.cause : undefined;

    // Диагностика: мигратор Drizzle подменяет настоящую ошибку текстом запроса
    // «Failed to run the query '...'», а причина уходит в `cause`.
    // Без этой строки по сообщению невозможно понять, что случилось.
    console.error('[db] миграция не применилась', {
      platform: Platform.OS,
      message: error instanceof Error ? error.message : String(error),
      cause: cause instanceof Error ? `${cause.name}: ${cause.message}` : cause,
      crossOriginIsolated: globals.crossOriginIsolated,
      hasSharedArrayBuffer: typeof SharedArrayBuffer,
    });

    throw error;
  }
}

/** Делает экземпляр базы доступным всем экранам приложения. */
export function DatabaseProvider({ children }: { children: ReactNode }) {
  const client = useSQLiteContext();
  const database = useMemo(() => createDatabase(client), [client]);

  return <DatabaseContext.Provider value={database}>{children}</DatabaseContext.Provider>;
}
