/**
 * Тесты чистой логики карточки заказа (§8 F `plans/STAGE-2-ORDERS.md`).
 *
 * Проверяются доступные статусные действия, разметка денег, превью доплаты,
 * разбор суммы и чтение предупреждения `needs_acknowledgement`. Формулы
 * остатка не дублируются: используется доменный `calculateOrderBalance`.
 */

import { calculateOrderBalance } from '@/domain/balance';
import type { BalanceOrder } from '@/domain/balance';
import { RepositoryError } from '@/data/repositories/types';
import type { OrderDetail, OrderItemView } from '@/data/repositories/shared';

import {
  MARGIN_NOTE,
  defaultPaymentAmount,
  editOverpaymentWarning,
  itemMarginKopecks,
  orderActionLabel,
  orderBalanceLines,
  orderCardActions,
  orderMarginLines,
  orderMarginOf,
  orderMutationErrorMessage,
  orderReminderView,
  orderStatusLabel,
  parsePaymentAmount,
  previewPaymentBalance,
  readAcknowledgement,
} from '../orderCard';
import type { OrderReminderInput, OrderReminderViewOptions } from '../orderCard';

const TODAY = '2026-12-05';

/** Вход баланса с настраиваемой суммой и платежами. */
function balanceOrder(total: number, paid: number): BalanceOrder {
  return {
    totalAmount: total,
    dueDate: TODAY,
    payments: paid > 0 ? [{ amount: paid }] : [],
  };
}

describe('действия карточки по статусу', () => {
  it('из «В работе» основное действие — выдача напрямую', () => {
    // Простой режим: шага «Готов» нет, работа выдаётся сразу.
    expect(orderCardActions('in_progress', true).primary).toBe('delivered');
  });

  it('сохранённые new/confirmed/ready обслуживаются без потери шага', () => {
    expect(orderCardActions('new', true).primary).toBe('confirmed');
    expect(orderCardActions('confirmed', true).primary).toBe('in_progress');
    expect(orderCardActions('ready', true).primary).toBe('delivered');
  });

  it('терминальные статусы не предлагают переходов', () => {
    expect(orderCardActions('delivered', true).primary).toBeNull();
    expect(orderCardActions('cancelled', true).primary).toBeNull();
    expect(orderCardActions('delivered', true).canCancel).toBe(false);
    expect(orderCardActions('cancelled', true).canCancel).toBe(false);
  });

  it('отмена доступна из активных статусов', () => {
    expect(orderCardActions('in_progress', true).canCancel).toBe(true);
    expect(orderCardActions('new', true).canCancel).toBe(true);
    expect(orderCardActions('confirmed', true).canCancel).toBe(true);
    expect(orderCardActions('ready', true).canCancel).toBe(true);
  });

  it('добавить оплату можно, когда заказ не отменён и баланс готов', () => {
    expect(orderCardActions('in_progress', true).canAddPayment).toBe(true);
    expect(orderCardActions('delivered', true).canAddPayment).toBe(true);
    expect(orderCardActions('cancelled', true).canAddPayment).toBe(false);
    // Данные не готовы — платёж не предлагаем.
    expect(orderCardActions('in_progress', false).canAddPayment).toBe(false);
  });

  it('подписи действий заданы для всех целевых статусов', () => {
    expect(orderActionLabel('confirmed')).toBe('Подтвердить');
    expect(orderActionLabel('delivered')).toBe('Выдать');
    expect(orderActionLabel('cancelled')).toBe('Отменить заказ');
  });

  it('«Редактировать» показывается для невыданных и выданного, скрыта у отменённого', () => {
    for (const status of ['new', 'confirmed', 'in_progress', 'ready', 'delivered'] as const) {
      expect({ status, canEdit: orderCardActions(status, true).canEdit }).toEqual({
        status,
        canEdit: true,
      });
    }
    expect(orderCardActions('cancelled', true).canEdit).toBe(false);
    // Видимость не зависит от готовности баланса — правило только по статусу.
    expect(orderCardActions('in_progress', false).canEdit).toBe(true);
  });
});

describe('предупреждение о переплате при уменьшении суммы', () => {
  it('уменьшение суммы ниже оплаченного даёт подтверждение', () => {
    const warning = editOverpaymentWarning(
      { totalAmount: 100_000, dueDate: TODAY },
      [{ amount: 150_000 }],
      TODAY,
    );
    expect(warning).not.toBeNull();
    expect(warning).toContain('50'); // разница 50 000 копеек = 500 ₽
  });

  it('сумма выше оплаченного сохраняется молча', () => {
    expect(
      editOverpaymentWarning(
        { totalAmount: 200_000, dueDate: TODAY },
        [{ amount: 150_000 }],
        TODAY,
      ),
    ).toBeNull();
    expect(editOverpaymentWarning({ totalAmount: 100_000, dueDate: TODAY }, [], TODAY)).toBeNull();
  });
});

describe('подпись статуса в простом режиме', () => {
  it('показывает сохранённые new/confirmed/ready как «В работе»', () => {
    expect(orderStatusLabel('new')).toBe('В работе');
    expect(orderStatusLabel('confirmed')).toBe('В работе');
    expect(orderStatusLabel('ready')).toBe('В работе');
    expect(orderStatusLabel('in_progress')).toBe('В работе');
  });

  it('терминальные статусы не подменяет', () => {
    expect(orderStatusLabel('delivered')).toBe('Выдан');
    expect(orderStatusLabel('cancelled')).toBe('Отменён');
  });
});

describe('разметка денег', () => {
  it('при долге добавляет строку остатка', () => {
    const balance = calculateOrderBalance(balanceOrder(100_000, 40_000), TODAY);
    const lines = orderBalanceLines(balance);

    expect(lines.map((line) => line.label)).toEqual(['Итого', 'Оплачено', 'Остаток к оплате']);
    expect(lines[2]?.value).toBe(60_000);
    expect(lines[2]?.tone).toBe('danger');
  });

  it('при переплате показывает её отдельной строкой', () => {
    const balance = calculateOrderBalance(balanceOrder(100_000, 120_000), TODAY);
    const lines = orderBalanceLines(balance);

    expect(lines.map((line) => line.label)).toEqual(['Итого', 'Оплачено', 'Переплата']);
    expect(lines[2]?.value).toBe(20_000);
  });

  it('при полной оплате остатка и переплаты нет', () => {
    const balance = calculateOrderBalance(balanceOrder(100_000, 100_000), TODAY);
    const lines = orderBalanceLines(balance);

    expect(lines.map((line) => line.label)).toEqual(['Итого', 'Оплачено']);
    expect(lines[1]?.tone).toBe('success');
  });
});

describe('превью и сумма доплаты', () => {
  it('превью совпадает с доменным балансом после добавления платежа', () => {
    const order = balanceOrder(100_000, 40_000);
    const preview = previewPaymentBalance(order, 30_000, TODAY);

    expect(preview.due).toBe(30_000);
    expect(preview.paid).toBe(70_000);
    expect(preview).toEqual(
      calculateOrderBalance({ ...order, payments: [...order.payments, { amount: 30_000 }] }, TODAY),
    );
  });

  it('превью показывает переплату', () => {
    const preview = previewPaymentBalance(balanceOrder(100_000, 90_000), 20_000, TODAY);
    expect(preview.due).toBe(0);
    expect(preview.overpaid).toBe(10_000);
  });

  it('сумма по умолчанию — положительный остаток, иначе пусто', () => {
    expect(defaultPaymentAmount(calculateOrderBalance(balanceOrder(100_000, 40_000), TODAY))).toBe(
      '600',
    );
    expect(defaultPaymentAmount(calculateOrderBalance(balanceOrder(100_000, 100_000), TODAY))).toBe(
      '',
    );
  });

  it('разбирает сумму и отклоняет ноль, минус и мусор', () => {
    expect(parsePaymentAmount('1 250,50')).toEqual({ amount: 125_050, error: null });
    expect(parsePaymentAmount('0').error).toBe('Сумма должна быть больше нуля');
    expect(parsePaymentAmount('-5').error).toBe('Сумма должна быть больше нуля');
    expect(parsePaymentAmount('abc').error).toBe('Введите сумму числом');
  });
});

describe('предупреждение о переходе', () => {
  it('читает предупреждение из ошибки needs_acknowledgement', () => {
    const error = new RepositoryError('needs_acknowledgement', 'Требуется подтверждение', {
      to: 'delivered',
      warning: 'Заказ не оплачен полностью: остаток 600 ₽.',
      balance: { paid: 40_000, due: 60_000 },
    });

    expect(readAcknowledgement(error)).toEqual({
      to: 'delivered',
      warning: 'Заказ не оплачен полностью: остаток 600 ₽.',
      balance: { paid: 40_000, due: 60_000 },
    });
  });

  it('игнорирует другие ошибки и повреждённые детали', () => {
    expect(readAcknowledgement(new RepositoryError('conflict', 'нет'))).toBeNull();
    expect(readAcknowledgement(new Error('нет'))).toBeNull();

    const broken = new RepositoryError('needs_acknowledgement', 'x', { to: 'delivered' });
    expect(readAcknowledgement(broken)).toBeNull();
  });
});

describe('текст ошибки записи', () => {
  it('при конфликте обещает перечитывание, а не повтор', () => {
    expect(orderMutationErrorMessage(new RepositoryError('conflict', 'x'))).toContain('перечитаны');
  });

  it('при сбое хранилища просит повтор вручную', () => {
    expect(orderMutationErrorMessage(new RepositoryError('storage', 'x'))).toContain('вручную');
  });
});

/** Позиция карточки: сумма строки считается один раз из количества и цены. */
function item(overrides: Partial<OrderItemView> = {}): OrderItemView {
  const qty = overrides.qty ?? 1;
  const unitPrice = overrides.unitPrice ?? 100_000;
  return {
    id: 'item-1',
    productId: null,
    name: 'Торт',
    qty,
    unit: 'pcs',
    unitPrice,
    unitCost: 0,
    position: 0,
    lineTotal: Math.round(qty * unitPrice),
    ...overrides,
  };
}

/** Карточка заказа в объёме блока маржи. */
function orderDetail(overrides: Partial<OrderDetail> = {}): OrderDetail {
  const items = overrides.items ?? [item()];
  return {
    id: 'order-1',
    status: 'in_progress',
    clientId: 'client-1',
    client: null,
    dueDate: TODAY,
    dueTime: null,
    fulfillment: 'pickup',
    delivery: { addressId: null, addressText: null, windowFrom: null, windowTo: null, cost: 0 },
    discount: 0,
    itemsAmount: items.reduce((total, row) => total + row.lineTotal, 0),
    totalAmount: 0,
    costSnapshot: 0,
    customerType: 'individual',
    reason: null,
    note: null,
    reminderEnabled: true,
    reminderDaysBefore: 1,
    reminderTime: null,
    notificationIds: [],
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    completedAt: null,
    items,
    payments: [],
    expenses: [],
    ...overrides,
  };
}

describe('маржа карточки заказа', () => {
  it('берёт снимок себестоимости, когда он записан', () => {
    const order = orderDetail({
      items: [item({ qty: 2, unitPrice: 100_000, unitCost: 0, lineTotal: 200_000 })],
      costSnapshot: 70_000,
    });

    const margin = orderMarginOf(order);
    expect(margin.usesSnapshot).toBe(true);
    expect(margin.cost).toBe(70_000);
  });

  it('считает себестоимость по позициям при нулевом снимке', () => {
    const order = orderDetail({
      items: [item({ qty: 2, unitPrice: 100_000, unitCost: 40_000, lineTotal: 200_000 })],
      costSnapshot: 0,
    });

    const margin = orderMarginOf(order);
    expect(margin.usesSnapshot).toBe(false);
    expect(margin.cost).toBe(80_000);
  });

  it('размечает строки подписями и тонами, отрицательная маржа — danger', () => {
    const negative = orderDetail({
      items: [item({ qty: 1, unitPrice: 100_000, unitCost: 0, lineTotal: 100_000 })],
      costSnapshot: 150_000,
    });
    const lines = orderMarginLines(negative);

    expect(lines.map((line) => line.label)).toEqual([
      'Доход по изделиям',
      'Себестоимость',
      'Маржа по изделиям',
      'Маржинальность %',
    ]);
    expect(lines.map((line) => line.value)).toEqual([100_000, 150_000, -50_000, -50]);
    expect(lines[2]?.tone).toBe('danger');
    expect(lines[3]?.tone).toBe('danger');
    expect(lines[3]?.unit).toBe('percent');

    const positive = orderMarginLines(
      orderDetail({
        items: [item({ qty: 1, unitPrice: 100_000, unitCost: 40_000, lineTotal: 100_000 })],
        costSnapshot: 40_000,
      }),
    );
    expect(positive[2]?.tone).toBe('success');
    expect(positive[3]?.tone).toBe('default');
  });

  it('вычитает скидку только из дохода по изделиям, доставка в маржу не входит', () => {
    const base = orderDetail({
      items: [item({ qty: 1, unitPrice: 300_000, unitCost: 90_000, lineTotal: 300_000 })],
      discount: 50_000,
    });
    const withDelivery = orderDetail({
      items: [item({ qty: 1, unitPrice: 300_000, unitCost: 90_000, lineTotal: 300_000 })],
      discount: 50_000,
      fulfillment: 'delivery',
      delivery: {
        addressId: null,
        addressText: 'Центр',
        windowFrom: null,
        windowTo: null,
        cost: 30_000,
      },
    });

    const margin = orderMarginOf(base);
    expect(margin.revenue).toBe(250_000);
    expect(margin.cost).toBe(90_000);
    expect(margin.margin).toBe(160_000);
    // Доставка — чужая выручка: она не меняет ни доход, ни маржу.
    expect(orderMarginOf(withDelivery)).toEqual(margin);
  });

  it('нулевая себестоимость даёт маржу, равную доходу, и маржинальность 100 %', () => {
    const order = orderDetail({
      items: [item({ qty: 3, unitPrice: 50_000, unitCost: 0, lineTotal: 150_000 })],
      costSnapshot: 0,
    });

    const margin = orderMarginOf(order);
    expect(margin.cost).toBe(0);
    expect(margin.margin).toBe(150_000);
    expect(margin.marginPercent).toBe(100);
  });

  it('округляет себестоимость строки один раз: lineTotalKopecks(qty, unitCost)', () => {
    const row = item({ qty: 1.5, unitPrice: 100_000, unitCost: 33_333, lineTotal: 150_000 });
    const result = itemMarginKopecks(row);

    // 1,5 × 33 333 = 49 999,5 → 50 000.
    expect(result.lineCost).toBe(50_000);
    expect(result.margin).toBe(100_000);
  });

  it('подпись маржи фиксирует исключение доставки, расходов и налога', () => {
    expect(MARGIN_NOTE).toBe('Маржа по изделиям; доставка, расходы и налог не входят');
  });
});

describe('блок «Напоминания» карточки (правка №6)', () => {
  /** Вход блока напоминаний: срок заказа плюс per-order настройка. */
  function reminderOrder(overrides: Partial<OrderReminderInput> = {}): OrderReminderInput {
    return {
      id: 'o1',
      status: 'in_progress',
      dueDate: '2026-12-20',
      dueTime: null,
      reminderTime: null,
      reminderEnabled: true,
      reminderDaysBefore: 1,
      clientName: 'Мария',
      ...overrides,
    };
  }

  /** Параметры блока по умолчанию: напоминание включено. */
  function options(overrides: Partial<OrderReminderViewOptions> = {}): OrderReminderViewOptions {
    return { today: TODAY, enabled: true, ...overrides };
  }

  it('для заказа в работе перечисляет «за день» и «в день выдачи»', () => {
    const view = orderReminderView(reminderOrder(), options());
    expect(view.state).toBe('active');
    expect(view.detail).toBe('Напомним за день до срока и в день выдачи.');
    // `canRefresh` удалён правкой №2: ручного действия в модели нет.
    expect(view).not.toHaveProperty('canRefresh');
  });

  it('daysBefore = 0 оставляет только день выдачи', () => {
    const view = orderReminderView(reminderOrder({ reminderDaysBefore: 0 }), options());
    expect(view.state).toBe('active');
    expect(view.detail).toBe('Напомним в день выдачи.');
  });

  it('daysBefore > 1 показывает число дней в подписи', () => {
    const view = orderReminderView(reminderOrder({ reminderDaysBefore: 3 }), options());
    expect(view.detail).toBe('Напомним за 3 дн. до срока и в день выдачи.');
  });

  it('выключенный флаг заказа перекрывает расчёт', () => {
    const view = orderReminderView(reminderOrder({ reminderEnabled: false }), options());
    expect(view.state).toBe('disabled');
  });

  it('enabled из опций — флаг заказа, а не глобальная настройка', () => {
    const view = orderReminderView(reminderOrder(), options({ enabled: false }));
    expect(view.state).toBe('disabled');
  });

  it('состояние разрешения ОС в модель не входит (EDIT-9 РЕВИЗИЯ 2)', () => {
    // `needs_permission` удалено: разрешение — побочный эффект включения, а не
    // состояние модели. Включённый флаг даёт обычный расчёт.
    const view = orderReminderView(reminderOrder(), options());
    expect(view.state).toBe('active');
    expect(view).not.toHaveProperty('permissionGranted');
  });

  it('выданный и отменённый заказы сообщают, что напоминания не нужны', () => {
    expect(orderReminderView(reminderOrder({ status: 'delivered' }), options()).state).toBe(
      'finished',
    );
    expect(orderReminderView(reminderOrder({ status: 'cancelled' }), options()).state).toBe(
      'finished',
    );
  });

  it('прошедший срок не планирует напоминаний', () => {
    const view = orderReminderView(reminderOrder({ dueDate: '2026-12-01' }), options());
    expect(view.state).toBe('past');
  });
});
