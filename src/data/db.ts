/**
 * Параметры подключения к локальной базе «Я кондитер».
 *
 * Модуль намеренно не импортирует ничего, кроме типа `SQLiteDatabase`
 * (тип стирается при сборке): его проверяют юнит-тесты без запуска устройства,
 * и он должен оставаться безопасным для Node.
 *
 * Провайдер React и экземпляр Drizzle живут в `src/data/DatabaseProvider.tsx`.
 */

import type { SQLiteDatabase } from 'expo-sqlite';

/** Имя файла базы в песочнице приложения. */
export const DATABASE_NAME = 'ya-konditer.db';

/**
 * Настройки соединения, которые обязаны примениться до первого запроса.
 *
 * `foreign_keys = ON` — ключевая строка всего файла. SQLite по умолчанию
 * не проверяет внешние ключи вообще, а значит правила `ON DELETE` из
 * `src/data/schema.ts` без этой настройки — просто описание в миграции.
 * Удаление клиента проходило бы молча и оставляло заказы-сироты.
 *
 * `busy_timeout` страхует от `SQLITE_BUSY`: при записи в транзакции и
 * параллельном чтении экрана запрос ждёт, а не падает с ошибкой.
 */
export const DATABASE_PRAGMAS = [
  'PRAGMA foreign_keys = ON;',
  'PRAGMA busy_timeout = 5000;',
] as const;

/**
 * Журнал WAL ускоряет запись и переживает аварийное закрытие приложения.
 * Держим отдельно от обязательных настроек: на некоторых платформах
 * (в частности, в web-сборке) режим недоступен.
 */
export const JOURNAL_MODE_WAL_PRAGMA = 'PRAGMA journal_mode = WAL;';

/**
 * Применяет настройки соединения.
 *
 * Вызывается до миграций и до первого запроса. Настройки действуют на
 * конкретное соединение, а не на файл базы, поэтому применяются при каждом
 * открытии приложения.
 */
export async function applyDatabasePragmas(client: SQLiteDatabase): Promise<void> {
  for (const pragma of DATABASE_PRAGMAS) {
    await client.execAsync(pragma);
  }

  try {
    await client.execAsync(JOURNAL_MODE_WAL_PRAGMA);
  } catch {
    // Режим WAL не поддерживается платформой — работаем на журнале по умолчанию.
    // Данные от этого не страдают, только скорость записи.
  }
}

/** Окружение, от которого зависит доступность локальной базы. */
export interface DatabaseEnvironment {
  /** Платформа из `Platform.OS`: `android`, `ios`, `web`, `windows`, `macos`. */
  platform: string;
  /** Доступен ли `SharedArrayBuffer` в текущем контексте. */
  hasSharedArrayBuffer: boolean;
  /** Значение `globalThis.crossOriginIsolated`; `undefined` — браузер его не сообщает. */
  crossOriginIsolated?: boolean | undefined;
}

/**
 * Работает ли локальная база на текущей платформе.
 *
 * На Android и iOS — всегда: SQLite встроен в систему, драйвер работает
 * синхронно и никаких дополнительных условий не требует.
 *
 * На web `expo-sqlite` — это WebAssembly-сборка SQLite в отдельном воркере,
 * а синхронные вызовы (их использует драйвер Drizzle) общаются с ним через
 * `SharedArrayBuffer`. Браузер выдаёт его только в кросс-изолированном
 * контексте: нужны заголовки COEP/COOP (см. `metro.config.js`) **и** безопасный
 * источник — `http://localhost` или HTTPS.
 *
 * Отсюда практическое следствие: адрес вида `http://192.168.x.x:8081`, который
 * Expo печатает рядом с localhost, не является безопасным источником. Изоляции
 * там нет, и база на web не заработает — приложение откроется в режиме
 * предпросмотра вёрстки, без данных.
 *
 * Функция чистая и принимает окружение параметром: так она проверяется
 * юнит-тестами без браузера и без `expo-sqlite`.
 */
export function isDatabaseAvailable(environment: DatabaseEnvironment): boolean {
  if (environment.platform !== 'web') return true;

  return environment.hasSharedArrayBuffer && environment.crossOriginIsolated === true;
}
