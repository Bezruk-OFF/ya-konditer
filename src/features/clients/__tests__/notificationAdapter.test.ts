/**
 * Тесты детекта Expo Go в адаптере уведомлений (дефект D1, решение №10 §13
 * `plans/PLAN.md`).
 *
 * Что фиксируем. В Expo Go модуль `expo-notifications` присутствует ЧАСТИЧНО:
 * JS-часть выглядит рабочей, но нативный менеджер каналов не поднят и
 * `setNotificationChannelAsync` падает с `NullPointerException`. Адаптер обязан
 * заранее распознать эту среду и вернуть `null`, не трогая нативный API, — а в
 * development/standalone-сборках, наоборот, продолжить работать.
 *
 * Как воспроизводим среду в jest. Настоящие значения `executionEnvironment` и
 * наличие нативного модуля dev-клиента от окружения недетерминированы, поэтому
 * `expo-constants` мокается управляемым объектом, а модуль dev-клиента
 * (`NativeModules.EXDevLauncher`) добавляется/удаляется вручную. `expo-notifications`
 * мокается шпионами, чтобы (а) не тянуть натив в Node и (б) доказать, что в
 * Expo Go нативные вызовы не выполняются вовсе.
 */

import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { NativeModules } from 'react-native';

import { createTestContext } from '@/data/__tests__/support/node-sqlite';

import {
  createExpoNotificationsAdapter,
  isExpoGoRuntime,
  loadSystemNotifications,
  resetSystemNotificationsCache,
} from '../notificationAdapter';
import { createSignificantDateReminderService } from '../notificationService';

// `expo-constants` мокается: управляем `executionEnvironment` из тестов.
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { executionEnvironment: 'storeClient' },
}));

// `expo-notifications` мокается: шпионы объявлены внутри фабрики, поэтому
// подъём `jest.mock` над импортами не создаёт обращений к ещё не объявленным
// переменным, а ссылки на шпионов берём из самого мок-модуля.
jest.mock('expo-notifications', () => ({
  __esModule: true,
  AndroidImportance: { HIGH: 4 },
  SchedulableTriggerInputTypes: { DATE: 'date' },
  setNotificationChannelAsync: jest.fn(),
  scheduleNotificationAsync: jest.fn(),
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
  getAllScheduledNotificationsAsync: jest.fn(),
  cancelScheduledNotificationAsync: jest.fn(),
}));

const TODAY = '2026-06-15';

/** Управляемое поле `executionEnvironment` в мок-константах. */
const constantsEnv = Constants as unknown as { executionEnvironment: string };

/** Управляемый список нативных модулей (виден адаптеру через `react-native`). */
const nativeModules = NativeModules as unknown as Record<string, unknown>;

/** Нативные вызовы `expo-notifications` в виде jest-шпионов. */
const notificationsMock = Notifications as unknown as {
  setNotificationChannelAsync: jest.Mock;
  scheduleNotificationAsync: jest.Mock;
  getPermissionsAsync: jest.Mock;
  requestPermissionsAsync: jest.Mock;
  getAllScheduledNotificationsAsync: jest.Mock;
  cancelScheduledNotificationAsync: jest.Mock;
};

/** Имитирует development build: PRESENT-модуль `EXDevLauncher`. */
function enterDevelopmentBuild(): void {
  nativeModules.EXDevLauncher = { manifestString: '{}' };
}

/** Имитирует Expo Go: нативного модуля dev-клиента нет. */
function enterExpoGo(): void {
  delete nativeModules.EXDevLauncher;
}

beforeEach(() => {
  resetSystemNotificationsCache();
  jest.clearAllMocks();
  enterExpoGo();
  constantsEnv.executionEnvironment = 'storeClient';
  notificationsMock.getPermissionsAsync.mockResolvedValue({ granted: true });
  notificationsMock.requestPermissionsAsync.mockResolvedValue({ granted: true });
  notificationsMock.getAllScheduledNotificationsAsync.mockResolvedValue([]);
  notificationsMock.scheduleNotificationAsync.mockResolvedValue('n-new');
});

afterEach(() => {
  delete nativeModules.EXDevLauncher;
});

describe('детект Expo Go: isExpoGoRuntime', () => {
  it('истина в Expo Go (storeClient без нативного модуля dev-клиента)', () => {
    constantsEnv.executionEnvironment = 'storeClient';
    enterExpoGo();

    expect(isExpoGoRuntime()).toBe(true);
  });

  it('ложь в development build (storeClient, но есть EXDevLauncher)', () => {
    constantsEnv.executionEnvironment = 'storeClient';
    enterDevelopmentBuild();

    expect(isExpoGoRuntime()).toBe(false);
  });

  it('ложь в standalone-сборке', () => {
    constantsEnv.executionEnvironment = 'standalone';
    enterExpoGo();

    expect(isExpoGoRuntime()).toBe(false);
  });

  it('ложь в bare-окружении', () => {
    constantsEnv.executionEnvironment = 'bare';
    enterExpoGo();

    expect(isExpoGoRuntime()).toBe(false);
  });
});

describe('загрузка адаптера по среде', () => {
  it('в Expo Go возвращает null и не обращается к нативному API', async () => {
    constantsEnv.executionEnvironment = 'storeClient';
    enterExpoGo();

    await expect(loadSystemNotifications()).resolves.toBeNull();

    expect(notificationsMock.setNotificationChannelAsync).not.toHaveBeenCalled();
    expect(notificationsMock.scheduleNotificationAsync).not.toHaveBeenCalled();
    expect(notificationsMock.getAllScheduledNotificationsAsync).not.toHaveBeenCalled();
    expect(notificationsMock.getPermissionsAsync).not.toHaveBeenCalled();
  });

  it('в development build охранная проверка Expo Go не срабатывает (dev не сломан)', async () => {
    constantsEnv.executionEnvironment = 'storeClient';
    enterDevelopmentBuild();

    // Ключевая гарантия: в dev-build ветка Expo Go не перехватывает загрузку.
    expect(isExpoGoRuntime()).toBe(false);

    // Ленивый `import('expo-notifications')` внутри `loadSystemNotifications`
    // babel-jest не трансформирует (в Metro он работает), поэтому работоспособность
    // адаптера в dev-сборке проверяем напрямую — на том же моке модуля.
    const adapter = createExpoNotificationsAdapter(
      Notifications as unknown as Parameters<typeof createExpoNotificationsAdapter>[0],
    );

    await expect(adapter.getPermissionGranted()).resolves.toBe(true);
    expect(notificationsMock.getPermissionsAsync).toHaveBeenCalledTimes(1);
  });

  it('повторная загрузка отдаёт закэшированный null в Expo Go', async () => {
    constantsEnv.executionEnvironment = 'storeClient';
    enterExpoGo();

    await expect(loadSystemNotifications()).resolves.toBeNull();
    await expect(loadSystemNotifications()).resolves.toBeNull();

    expect(notificationsMock.getPermissionsAsync).not.toHaveBeenCalled();
  });
});

describe('Expo Go сквозь сервис: null-адаптер и сохранение даты', () => {
  it('reconcileAll очищает неактуальные id и не трогает нативный API', async () => {
    constantsEnv.executionEnvironment = 'storeClient';
    enterExpoGo();

    const ctx = createTestContext();
    const client = await ctx.clients.create({ name: 'Мария' });
    const record = await ctx.clients.addSignificantDate(client.id, {
      title: 'День рождения',
      date: '1990-06-20',
      isAnnual: true,
      reminderEnabled: true,
      notificationIds: ['n-1'],
    });

    // Ровно как в приложении на старте: сервис берёт настоящий адаптер.
    const service = createSignificantDateReminderService(ctx.clients, {
      loadAdapter: loadSystemNotifications,
      today: () => TODAY,
    });

    await service.reconcileAll();

    const dates = await ctx.clients.listSignificantDates(client.id);
    expect(dates.find((date) => date.id === record.id)?.notificationIds).toEqual([]);
    expect(notificationsMock.setNotificationChannelAsync).not.toHaveBeenCalled();
    expect(notificationsMock.cancelScheduledNotificationAsync).not.toHaveBeenCalled();
    expect(notificationsMock.scheduleNotificationAsync).not.toHaveBeenCalled();

    ctx.close();
  });

  it('сохранение значимой даты сохраняет саму дату без уведомления', async () => {
    constantsEnv.executionEnvironment = 'storeClient';
    enterExpoGo();

    const ctx = createTestContext();
    const client = await ctx.clients.create({ name: 'Мария' });
    const record = await ctx.clients.addSignificantDate(client.id, {
      title: 'День рождения',
      date: '1990-06-20',
      isAnnual: true,
      reminderEnabled: true,
    });

    const service = createSignificantDateReminderService(ctx.clients, {
      loadAdapter: loadSystemNotifications,
      today: () => TODAY,
    });

    await service.ensureSavedDate(client.id, record.id, 'Мария');

    const dates = await ctx.clients.listSignificantDates(client.id);
    const saved = dates.find((date) => date.id === record.id);
    expect(saved?.title).toBe('День рождения');
    expect(saved?.date).toBe('1990-06-20');
    expect(saved?.notificationIds).toEqual([]);
    expect(notificationsMock.scheduleNotificationAsync).not.toHaveBeenCalled();

    ctx.close();
  });
});
