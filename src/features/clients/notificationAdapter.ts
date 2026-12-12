/**
 * Тонкий адаптер над `expo-notifications` (этап 3, решение №10 §13 `plans/PLAN.md`).
 *
 * Зачем адаптер. Нативный модуль нельзя тянуть в код, который исполняется при
 * импорте: приложение собирается и под web, а в Node-тестах нативного рантайма
 * нет вовсе. Поэтому загрузка `expo-notifications` ленивая — только в момент
 * реальной операции и только на нативной платформе, — а сервис напоминаний
 * ([`notificationService.ts`](notificationService.ts)) работает с интерфейсом
 * [`SystemNotificationsAdapter`](notificationAdapter.ts) и подменяет его в тестах.
 *
 * `expo-constants` импортируется статически: это чистый JS-модуль без нативных
 * зависимостей (на web он тоже работает), и он нужен, чтобы отличить Expo Go от
 * development/standalone-сборок ещё до обращения к нативному API уведомлений.
 *
 * Возможности Google Play не требуются: используются только локальные
 * уведомления с датой-триггером, интернет и push-токены не нужны.
 */

import Constants from 'expo-constants';
import { NativeModules, Platform } from 'react-native';

import type { ReminderPlan } from './reminders';

/** Идентификатор Android-канала, в котором показываются напоминания о датах. */
export const SIGNIFICANT_DATES_CHANNEL_ID = 'significant-dates';

/**
 * Возможности уведомлений ОС, которыми пользуется сервис.
 *
 * `null` от [`loadSystemNotifications`](notificationAdapter.ts) означает, что
 * уведомления недоступны (web, отсутствует модуль) — тогда сервис просто
 * ничего не планирует, но продолжает сохранять даты.
 */
export interface SystemNotificationsAdapter {
  /** Наличие разрешения на уведомления. */
  getPermissionGranted(): Promise<boolean>;
  /** Запрашивает разрешение; возвращает итоговое состояние. */
  requestPermission(): Promise<boolean>;
  /** Идентификаторы всех запланированных в ОС уведомлений. */
  getScheduledIds(): Promise<string[]>;
  /** Планирует уведомление и возвращает его идентификатор. */
  schedule(plan: ReminderPlan): Promise<string>;
  /** Отменяет уведомление; повторная отмена не считается ошибкой. */
  cancel(notificationId: string): Promise<void>;
}

/** Форма модуля `expo-notifications`, нужная адаптеру (без статического импорта). */
type NotificationsModule = typeof import('expo-notifications');

/**
 * Нативная ли платформа, где `expo-notifications` реально доступен.
 *
 * Web собирается из того же кода, но локальные уведомления там ведут себя иначе
 * и модуль может отсутствовать, поэтому web обрабатывается как «недоступно».
 */
export function isNotificationRuntime(): boolean {
  return Platform.OS === 'ios' || Platform.OS === 'android';
}

/** Значение `Constants.executionEnvironment`, которым помечены store-клиенты. */
const STORE_CLIENT_ENVIRONMENT = 'storeClient';

/**
 * Запущено ли приложение в Expo Go (а не в development/standalone-сборке).
 *
 * Зачем отдельная проверка. В Expo Go модуль `expo-notifications` присутствует
 * ЧАСТИЧНО: JS-часть загружается и выглядит рабочей, но нативный менеджер
 * каналов не поднят, поэтому [`ensureChannel`](notificationAdapter.ts) падает
 * на `setNotificationChannelAsync` с `NullPointerException`. Это
 * документированное ограничение Expo Go, а не регрессия логики. Здесь мы
 * определяем эту среду заранее, чтобы уйти в ветку «уведомления недоступны»
 * без обращения к нативному API.
 *
 * Почему не только `executionEnvironment === 'storeClient'`. По документации
 * SDK 58 этим значением помечены И Expo Go, И development build с
 * `expo-dev-client` ([`docs-constants.md`](https://docs.expo.dev/versions/v58.0.0/sdk/constants.md)
 * → `ExecutionEnvironment.StoreClient`). Отключать уведомления в dev-build
 * нельзя: там нативный стек поднят и напоминания обязаны работать. Поэтому
 * среду уточняем по нативному модулю dev-клиента: `EXDevLauncher` есть только
 * в development build (тот же признак использует сам `expo-constants` для
 * выбора манифеста, см. `node_modules/expo-constants/build/Constants.js`).
 */
export function isExpoGoRuntime(): boolean {
  try {
    if ((Constants.executionEnvironment as string) !== STORE_CLIENT_ENVIRONMENT) {
      return false;
    }
    const devLauncher: unknown = NativeModules.EXDevLauncher;
    return devLauncher === undefined || devLauncher === null;
  } catch {
    // Не смогли определить среду — считаем, что это не Expo Go, и позволяем
    // обычной ветке загрузки модуля решить по факту доступности.
    return false;
  }
}

/**
 * Готовит адаптер над переданным модулем.
 *
 * Вынесено отдельной функцией: в тестах можно подсунуть фейковый модуль и
 * проверить форму запроса без нативного рантайма.
 */
export function createExpoNotificationsAdapter(
  module: NotificationsModule,
): SystemNotificationsAdapter {
  // На Android уведомления показываются через канал; на iOS он не нужен.
  async function ensureChannel(): Promise<void> {
    if (Platform.OS !== 'android') return;
    await module.setNotificationChannelAsync(SIGNIFICANT_DATES_CHANNEL_ID, {
      name: 'Напоминания о датах',
      importance: module.AndroidImportance.HIGH,
    });
  }

  return {
    async getPermissionGranted() {
      const status = await module.getPermissionsAsync();
      return status.granted;
    },
    async requestPermission() {
      const status = await module.requestPermissionsAsync();
      return status.granted;
    },
    async getScheduledIds() {
      const requests = await module.getAllScheduledNotificationsAsync();
      return requests.map((request) => request.identifier);
    },
    async schedule(plan) {
      await ensureChannel();
      return module.scheduleNotificationAsync({
        content: {
          title: plan.title,
          body: plan.body,
          data: plan.data,
        },
        trigger: {
          type: module.SchedulableTriggerInputTypes.DATE,
          date: plan.moment,
          channelId: SIGNIFICANT_DATES_CHANNEL_ID,
        },
      });
    },
    async cancel(notificationId) {
      await module.cancelScheduledNotificationAsync(notificationId);
    },
  };
}

/** Кэш ленивой загрузки: `undefined` — ещё не загружали, `null` — недоступно. */
let cached: SystemNotificationsAdapter | null | undefined;

/**
 * Лениво загружает адаптер нативного модуля.
 *
 * `null` — если платформа не поддерживает уведомления, мы в Expo Go или модуль
 * не установлен. Динамический `import()` используется сознательно: статический
 * импорт вытянул бы нативный модуль в web-бандл и в тесты.
 */
export async function loadSystemNotifications(): Promise<SystemNotificationsAdapter | null> {
  if (cached !== undefined) return cached;

  if (!isNotificationRuntime()) {
    cached = null;
    return cached;
  }

  if (isExpoGoRuntime()) {
    // Expo Go: JS-модуль есть, но нативные каналы не подняты — безопасно
    // уходим в ветку «уведомления недоступны», не трогая нативный API.
    cached = null;
    return cached;
  }

  try {
    const module = (await import('expo-notifications')) as unknown as NotificationsModule;
    cached = createExpoNotificationsAdapter(module);
    return cached;
  } catch {
    // Модуль недоступен (например, нативное приложение не пересобрано):
    // приложение продолжает работать без напоминаний.
    cached = null;
    return cached;
  }
}

/** Сбрасывает кэш ленивой загрузки. Нужен тестам и повторной инициализации. */
export function resetSystemNotificationsCache(): void {
  cached = undefined;
}
