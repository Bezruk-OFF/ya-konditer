/**
 * Конфигурация drizzle-kit: генерация SQL-миграций из схемы.
 *
 * Команды:
 *   npx drizzle-kit generate   — создать миграцию по изменениям схемы
 *   npx drizzle-kit check      — проверить целостность журнала миграций
 *   npx drizzle-kit studio     — посмотреть данные (не используется на Android)
 *
 * Драйвер `expo` важен: он заставляет drizzle-kit готовить миграции так,
 * как их потребляет `drizzle-orm/expo-sqlite/migrator` — обычный SQL плюс
 * журнал `meta/_journal.json`.
 *
 * Миграции обязательны: любое изменение схемы применяется через них (правило 8
 * из `plans/PLAN.md`). Пересоздание таблиц на устройстве пользователя
 * означает потерю заказов за всё время работы.
 */

import { defineConfig } from 'drizzle-kit';

/**
 * Схема не импортирует нативные модули Expo: идентификаторы передаёт
 * вызывающий код, а не `$defaultFn`. Если однажды в схеме появится импорт
 * экспо-модуля, `drizzle-kit generate` упадёт на чтении схемы в Node —
 * генерацию миграций придётся снова развязывать от рантайма приложения.
 */
export default defineConfig({
  dialect: 'sqlite',
  driver: 'expo',
  schema: './src/data/schema.ts',
  out: './src/data/migrations',
  strict: true,
  verbose: true,
});
