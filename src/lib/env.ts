/**
 * Доступ к переменным окружения в одном месте.
 *
 * Прямое чтение `process.env.EXPO_PUBLIC_*` по всему коду приводит к тому,
 * что при переходе на облачную синхронизацию (этап v2.0) придётся искать
 * адреса сервисов по всему проекту. Здесь они собраны в один объект
 * с понятными именами.
 */

/** Адрес облачного бэкенда. Пусто в v1: приложение полностью офлайн. */
export const SUPABASE_URL: string = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';

/** Публичный ключ облачного бэкенда. Пусто в v1. */
export const SUPABASE_ANON_KEY: string = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';

/**
 * Включена ли облачная синхронизация.
 * Пока всегда false: в первой версии данные не покидают устройство.
 */
export const isCloudSyncEnabled = SUPABASE_URL !== '' && SUPABASE_ANON_KEY !== '';

/** Режим отладки: включает демо-данные и подробные логи. */
export const isDebugMode = __DEV__;
