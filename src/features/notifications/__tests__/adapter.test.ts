/**
 * Тесты общего слоя уведомлений (этап 6, §6.1).
 *
 * Проверяются каналы и то, что `schedule` берёт канал **из плана**: один адаптер
 * обслуживает и значимые даты (`significant-dates`), и сроки заказов
 * (`order-deadlines`). Нативный модуль не поднимается — роль модуля
 * `expo-notifications` играет мок со шпионами.
 */

import * as Notifications from 'expo-notifications';

import { ORDER_DEADLINES_CHANNEL_ID, SIGNIFICANT_DATES_CHANNEL_ID, channelName } from '../channels';
import { createExpoNotificationsAdapter } from '../adapter';
import type { NotificationsModule } from '../adapter';
import type { NotificationPlan } from '../plan';

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { executionEnvironment: 'standalone' },
}));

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

const notificationsMock = Notifications as unknown as {
  setNotificationChannelAsync: jest.Mock;
  scheduleNotificationAsync: jest.Mock;
  cancelScheduledNotificationAsync: jest.Mock;
};

beforeEach(() => {
  jest.clearAllMocks();
  notificationsMock.scheduleNotificationAsync.mockResolvedValue('n-new');
});

describe('каналы уведомлений', () => {
  it('объявляет оба канала и их человекочитаемые имена', () => {
    expect(SIGNIFICANT_DATES_CHANNEL_ID).toBe('significant-dates');
    expect(ORDER_DEADLINES_CHANNEL_ID).toBe('order-deadlines');
    expect(channelName(SIGNIFICANT_DATES_CHANNEL_ID)).toBe('Напоминания о датах');
    expect(channelName(ORDER_DEADLINES_CHANNEL_ID)).toBe('Сроки заказов');
  });

  it('для неизвестного канала возвращает его идентификатор', () => {
    expect(channelName('custom')).toBe('custom');
  });
});

describe('createExpoNotificationsAdapter: канал из плана', () => {
  it('планирует уведомление в канале, указанном в плане', async () => {
    const adapter = createExpoNotificationsAdapter(Notifications as unknown as NotificationsModule);
    const plan: NotificationPlan = {
      title: 'Срок заказа: Мария',
      body: 'Сегодня срок выдачи',
      moment: new Date(2026, 5, 20, 9, 0, 0),
      channelId: ORDER_DEADLINES_CHANNEL_ID,
      data: { kind: 'orderDue', orderId: 'o1' },
    };

    const id = await adapter.schedule(plan);

    expect(id).toBe('n-new');
    const call = notificationsMock.scheduleNotificationAsync.mock.calls[0]?.[0] as {
      content: { title: string; data: unknown };
      trigger: { channelId: string };
    };
    expect(call.content.title).toBe('Срок заказа: Мария');
    expect(call.trigger.channelId).toBe(ORDER_DEADLINES_CHANNEL_ID);
  });

  it('отменяет уведомление по идентификатору', async () => {
    const adapter = createExpoNotificationsAdapter(Notifications as unknown as NotificationsModule);

    await adapter.cancel('n-1');

    expect(notificationsMock.cancelScheduledNotificationAsync).toHaveBeenCalledWith('n-1');
  });
});
