/**
 * Чистая логика карточки заказа (§6 `plans/STAGE-2-ORDERS.md`).
 *
 * Модуль отделяет правила карточки от разметки: какие статусные действия
 * доступны, как подписывается основная кнопка, как раскладывается остаток,
 * как читается предупреждение о переходе и как проверяется сумма доплаты.
 * Экран `app/order/[id].tsx` и компонент `OrderCard` только рисуют то, что
 * посчитано здесь, поэтому правила покрыты Node-тестами без устройства.
 *
 * Ключевые правила домена, которые модуль **не** переопределяет:
 *
 * - набор переходов берётся из [`availableTransitions`](../../domain/orderStatus.ts:153)
 *   и [`nextStatus`](../../domain/orderStatus.ts:164), а не из второй матрицы;
 * - деньги и остаток считает [`calculateOrderBalance`](../../domain/balance.ts:90) —
 *   превью доплаты передаёт копию входа с предлагаемым платежом, как разрешает
 *   §7 («для превью оплаты допустимо передать копию входа»), а не считает
 *   остаток собственной формулой;
 * - подтверждение предупреждения привязано к конкретной попытке: суммы
 *   приходят из ошибки `needs_acknowledgement` и передаются обратно без правок.
 */

import { calculateOrderBalance } from '@/domain/balance';
import type { BalanceOrder, OrderBalance } from '@/domain/balance';
import {
  ORDER_STATUS_LABELS,
  isOrderEditable,
  simplePrimaryTransition,
  simpleTransitions,
  toSimpleStatus,
} from '@/domain/orderStatus';
import type { OrderStatus } from '@/domain/orderStatus';
import { lineTotalKopecks, parseAmountToKopecks, sumKopecks } from '@/domain/money';
import type { Kopecks } from '@/domain/money';
import { orderMargin } from '@/domain/margin';
import { isOrderReminderCounted, orderReminders } from '@/domain/orderReminders';
import type { OrderReminderKind } from '@/domain/orderReminders';
import type { OrderMargin } from '@/domain/margin';
import type { DateOnly } from '@/lib/dates';

import type { AcknowledgedBalance, OrderDetail, OrderItemView } from '@/data/repositories/shared';
import { RepositoryError } from '@/data/repositories/types';

/** Действия, которые карточка может предложить по текущему статусу. */
export interface OrderCardActions {
  /** Основное статусное действие — следующий шаг. `null` у терминальных. */
  primary: OrderStatus | null;
  /** Доступна ли отмена: отдельное действие с подтверждением. */
  canCancel: boolean;
  /** Можно ли добавить оплату: заказ не отменён и данные карточки готовы. */
  canAddPayment: boolean;
  /** Показать ли «Редактировать»: правило домена `orderEditPolicy`. */
  canEdit: boolean;
}

/**
 * Набор действий карточки по статусу.
 *
 * `hasBalance` — готовы ли данные для денег (карточка загружена). Пока баланса
 * нет, добавлять платёж нельзя: иначе предложили бы действие без остатка.
 * Отмена входит в переходы домена, а не добавляется экраном. Видимость
 * «Редактировать» — тоже правило домена ([`isOrderEditable`](../../domain/orderStatus.ts:1)):
 * у отменённого заказа она скрыта, у выданного ведёт на экран с доступными
 * только поводом и заметкой.
 */
export function orderCardActions(status: OrderStatus, hasBalance: boolean): OrderCardActions {
  return {
    // Действия строятся по политике простого режима: «В работе» → «Выдан»
    // и «Отменён». Для сохранённых `new`, `confirmed`, `ready` набор включает
    // шаг их расширенного цикла, поэтому старый заказ можно довести до работы.
    primary: simplePrimaryTransition(status),
    canCancel: simpleTransitions(status).includes('cancelled'),
    canAddPayment: status !== 'cancelled' && hasBalance,
    canEdit: isOrderEditable(status),
  };
}

/** Подписи основного статусного действия. Ключ — целевой статус перехода. */
const ACTION_LABELS: Record<OrderStatus, string> = {
  new: 'Вернуть в работу',
  confirmed: 'Подтвердить',
  in_progress: 'Взять в работу',
  ready: 'Отметить готовым',
  // Простой режим: из «В работе» выдача идёт напрямую, поэтому подпись
  // «Выдать» (§6), а не расширенное «Отметить выдачу».
  delivered: 'Выдать',
  cancelled: 'Отменить заказ',
};

/** Подпись действия, ведущего в указанный статус. */
export function orderActionLabel(to: OrderStatus): string {
  return ACTION_LABELS[to];
}

/** Строка разметки денег на карточке. */
export interface BalanceLine {
  label: string;
  value: Kopecks;
  tone: 'default' | 'success' | 'danger' | 'muted';
}

/**
 * Раскладывает баланс на строки карточки.
 *
 * Порядок и состав строк — правило карточки: итог и оплачено всегда, остаток —
 * только при долге, переплата — отдельной строкой (не отрицательным остатком).
 * Значения берутся из готового доменного баланса, второй формулы нет.
 */
export function orderBalanceLines(balance: OrderBalance): BalanceLine[] {
  const lines: BalanceLine[] = [
    { label: 'Итого', value: balance.total, tone: 'default' },
    { label: 'Оплачено', value: balance.paid, tone: balance.paid > 0 ? 'success' : 'muted' },
  ];

  if (balance.due > 0) {
    lines.push({ label: 'Остаток к оплате', value: balance.due, tone: 'danger' });
  }
  if (balance.isOverpaid) {
    lines.push({ label: 'Переплата', value: balance.overpaid, tone: 'success' });
  }

  return lines;
}

/** Подпись блока маржи: что именно означает «маржа по изделиям». */
export const MARGIN_NOTE = 'Маржа по изделиям; доставка, расходы и налог не входят';

/** Строка блока маржи на карточке. */
export interface MarginLine {
  label: string;
  /** Копейки для денег либо число процентов для «Маржинальности %». */
  value: Kopecks;
  tone: BalanceLine['tone'];
  /** Единица значения: деньги форматируются с ₽, проценты — без. */
  unit: 'money' | 'percent';
}

/**
 * Сводит карточку заказа к входу доменного расчёта маржи.
 *
 * Доход по изделиям, скидка и снимок себестоимости берутся как есть; позициям
 * нужны только `qty`, `unitPrice` и `unitCost`. Доставка и налог сюда не
 * попадают: маржа считается по изделиям (§7), а не по итогу заказа. Собственной
 * формулы нет — результат отдаёт доменный [`orderMargin()`](../../domain/margin.ts:126).
 */
export function orderMarginOf(order: OrderDetail): OrderMargin {
  return orderMargin({
    itemsAmount: order.itemsAmount,
    discount: order.discount,
    costSnapshot: order.costSnapshot,
    items: order.items.map((item) => ({
      qty: item.qty,
      unitPrice: item.unitPrice,
      unitCost: item.unitCost,
    })),
  });
}

/**
 * Строки блока маржи карточки.
 *
 * Порядок и состав строк — правило карточки; значения берутся из
 * [`orderMargin()`](../../domain/margin.ts:126), второй формулы нет. Отрицательная
 * маржа помечается тоном `danger`, иначе — `success`. Нулевая себестоимость даёт
 * маржу, равную доходу, а маржинальность 100 % — без ложного «нет данных».
 */
export function orderMarginLines(order: OrderDetail): MarginLine[] {
  const margin = orderMarginOf(order);

  return [
    { label: 'Доход по изделиям', value: margin.revenue, tone: 'default', unit: 'money' },
    { label: 'Себестоимость', value: margin.cost, tone: 'muted', unit: 'money' },
    {
      label: 'Маржа по изделиям',
      value: margin.margin,
      tone: margin.margin < 0 ? 'danger' : 'success',
      unit: 'money',
    },
    {
      label: 'Маржинальность %',
      value: margin.marginPercent,
      tone: margin.marginPercent < 0 ? 'danger' : 'default',
      unit: 'percent',
    },
  ];
}

/** Себестоимость и маржа одной позиции заказа. */
export interface ItemMargin {
  /** Себестоимость строки: `lineTotalKopecks(qty, unitCost)`. */
  lineCost: Kopecks;
  /** Маржа строки: готовая сумма строки минус её себестоимость. */
  margin: Kopecks;
}

/**
 * Себестоимость и маржа одной позиции.
 *
 * Округление — один раз на строку, через доменный `lineTotalKopecks`, тем же
 * способом, каким считается снимок себестоимости и авто-себестоимость маржи.
 * Готовая сумма строки берётся из `item.lineTotal`, а не пересчитывается.
 */
export function itemMarginKopecks(item: OrderItemView): ItemMargin {
  const lineCost = lineTotalKopecks(item.qty, item.unitCost);
  return { lineCost, margin: item.lineTotal - lineCost };
}

/**
 * Предупреждение о переплате при уменьшении суммы заказа (правка №1, §6.4).
 *
 * Уменьшение суммы ниже уже полученных платежей — законный сценарий; платежи не
 * удаляются. Чистая часть правила: новый баланс считается тем же доменным
 * [`calculateOrderBalance()`](../../domain/balance.ts:90), второй формулы
 * переплаты нет. `null` означает «сохраняем молча».
 */
export function editOverpaymentWarning(
  input: { totalAmount: Kopecks; dueDate: DateOnly },
  payments: readonly { amount: Kopecks }[],
  today: DateOnly,
): string | null {
  const balance = calculateOrderBalance(
    { totalAmount: input.totalAmount, dueDate: input.dueDate, payments },
    today,
  );
  if (!balance.isOverpaid) return null;
  return `Новая сумма меньше полученных платежей на ${formatKopecks(
    balance.overpaid,
  )}. Сохранить заказ?`;
}

/**
 * Превью баланса после предлагаемой доплаты.
 *
 * Копия входа с добавленным платежом передаётся в тот же доменный расчёт —
 * подсказка перед записью совпадает с фактическим остатком после неё.
 */
export function previewPaymentBalance(
  order: BalanceOrder,
  amount: Kopecks,
  today: DateOnly,
): OrderBalance {
  return calculateOrderBalance({ ...order, payments: [...order.payments, { amount }] }, today);
}

/** Сумма доплаты по умолчанию: положительный остаток в рублях, иначе пусто. */
export function defaultPaymentAmount(balance: OrderBalance): string {
  return balance.due > 0 ? String(balance.due / 100) : '';
}

/** Проверка суммы доплаты из поля ввода. */
export interface PaymentAmountResult {
  amount: Kopecks | null;
  error: string | null;
}

/** Разбирает и проверяет сумму доплаты: положительное целое в копейках. */
export function parsePaymentAmount(input: string): PaymentAmountResult {
  const amount = parseAmountToKopecks(input);
  if (amount === null) return { amount: null, error: 'Введите сумму числом' };
  if (amount <= 0) return { amount: null, error: 'Сумма должна быть больше нуля' };
  return { amount, error: null };
}

/** Предупреждение о переходе, требующее осознанного подтверждения. */
export interface Acknowledgement {
  /** Целевой статус перехода, к которому привязано подтверждение. */
  to: OrderStatus;
  /** Текст предупреждения от домена/репозитория. */
  warning: string;
  /** Актуальные суммы попытки: подтверждение сверяется с ними. */
  balance: AcknowledgedBalance;
}

/** Извлекает предупреждение из ошибки `needs_acknowledgement`, если это она. */
export function readAcknowledgement(error: unknown): Acknowledgement | null {
  if (!(error instanceof RepositoryError) || error.code !== 'needs_acknowledgement') return null;

  const details = error.details as
    { to?: unknown; warning?: unknown; balance?: unknown } | undefined;
  if (details === undefined || typeof details.warning !== 'string') return null;

  const balance = details.balance as Partial<AcknowledgedBalance> | undefined;
  if (
    balance === undefined ||
    typeof balance.paid !== 'number' ||
    typeof balance.due !== 'number'
  ) {
    return null;
  }
  if (typeof details.to !== 'string') return null;

  return {
    to: details.to as OrderStatus,
    warning: details.warning,
    balance: { paid: balance.paid, due: balance.due },
  };
}

/**
 * Текст ошибки записи по коду репозитория.
 *
 * §2.2 различает ошибки по смыслу: при конфликте UI перечитывает данные,
 * при сбое хранилища сохраняет ввод и не повторяет запись автоматически.
 * Текст не должен обещать автоматический повтор.
 */
export function orderMutationErrorMessage(error: unknown): string {
  if (error instanceof RepositoryError) {
    switch (error.code) {
      case 'validation':
        return 'Данные отклонены. Проверьте ввод.';
      case 'not_found':
        return 'Заказ не найден. Обновите данные карточки.';
      case 'conflict':
        return 'Состояние заказа изменилось. Данные перечитаны, повторите действие.';
      case 'needs_acknowledgement':
        return 'Действие требует подтверждения.';
      case 'storage':
        return 'Не удалось сохранить: локальная база не ответила. Повторите действие вручную.';
      default:
        return 'Не удалось выполнить действие. Повторите вручную.';
    }
  }

  return 'Не удалось выполнить действие. Повторите вручную.';
}

/**
 * Подпись статуса для карточки. Единственный источник текста — домен.
 *
 * Сохранённые `new`, `confirmed`, `ready` показываются как «В работе»: под
 * ними заказ ещё не выдан и не отменён. Показ не является записью — значение
 * в базе не меняется.
 */
export function orderStatusLabel(status: OrderStatus): string {
  return ORDER_STATUS_LABELS[toSimpleStatus(status)];
}

/* ─────────────────────────────────────────────────────────────────────────
 * Блок «Напоминания» карточки заказа (этап 6, §9.1)
 *
 * Состояния и подписи — правило карточки; «какие виды и когда» считает домен
 * [`orderReminders`](../../domain/orderReminders.ts:203), второй формулы нет.
 * Состояние читается текстом, а не только цветом (§9.4): у каждого состояния
 * есть заголовок и поясняющая подпись.
 * ───────────────────────────────────────────────────────────────────────── */

/** Состояние блока напоминаний в карточке. */
export type OrderReminderState = 'active' | 'disabled' | 'needs_permission' | 'finished' | 'past';

/** Готовая модель блока напоминаний: состояние, тексты и доступность действия. */
export interface OrderReminderView {
  state: OrderReminderState;
  /** Заголовок состояния. */
  title: string;
  /** Поясняющая подпись «человеческим» языком. */
  detail: string;
  /** Доступно ли ручное действие «Обновить напоминания». */
  canRefresh: boolean;
}

/** Заказ в объёме, нужном блоку напоминаний карточки. */
export interface OrderReminderInput {
  /** ID заказа: домен кладёт его в план и тексты не дублируются. */
  id: string;
  status: OrderStatus;
  dueDate: DateOnly;
  dueTime: string | null;
  /** Σ платежей заказа (оплачено), копейки. */
  paid: Kopecks;
  clientName: string;
}

/** Что передаёт карточка для расчёта блока напоминаний. */
export interface OrderReminderViewOptions {
  /** Местный «сегодня»: по нему отсекаются прошедшие напоминания. */
  today: DateOnly;
  /** `settings.order_reminders_enabled`. */
  enabled: boolean;
  /**
   * Состояние разрешения ОС: `null` — ещё не проверяли, `true`/`false` —
   * разрешено/запрещено. Отказ честно показывается как «Нужно разрешение».
   */
  permissionGranted?: boolean | null;
}

/** Фраза одного вида напоминания для подписи блока. */
const KIND_PHRASES: Record<OrderReminderKind, string> = {
  no_prepayment: 'за 2 дня, если нет предоплаты',
  day_before: 'за день до срока',
  due_day: 'в день выдачи',
};

/** Склеивает фразы по-русски: «а», «а и б», «а, б и в». */
function joinPhrases(phrases: readonly string[]): string {
  if (phrases.length <= 1) return phrases[0] ?? '';
  return `${phrases.slice(0, -1).join(', ')} и ${phrases[phrases.length - 1]}`;
}

/**
 * Модель блока «Напоминания» карточки.
 *
 * Порядок состояний отражает приоритет сообщения:
 * 1. выключенный переключатель (`disabled`) — понятно и без расчёта;
 * 2. завершённый заказ (`finished`) — напоминаний нет и не будет;
 * 3. нет разрешения ОС (`needs_permission`) — напоминания не придут;
 * 4. прошедший срок (`past`) — планировать нечего;
 * 5. иначе — `active` с перечнем видов, которые придут.
 *
 * Действие «Обновить напоминания» доступно, когда заказ ещё в работе и
 * напоминания включены: это ручная пересборка на случай правки статуса или сбоя
 * (§9.1). При выключенных напоминаниях и завершённом заказе действия нет.
 */
export function orderReminderView(
  order: OrderReminderInput,
  options: OrderReminderViewOptions,
): OrderReminderView {
  const counted = isOrderReminderCounted(order);

  if (!options.enabled) {
    return {
      state: 'disabled',
      title: 'Напоминания выключены',
      detail: 'Включить можно в профиле, в разделе «Напоминания».',
      canRefresh: false,
    };
  }

  if (!counted) {
    return {
      state: 'finished',
      title: 'Напоминания не нужны',
      detail:
        order.status === 'delivered'
          ? 'Заказ выдан — напоминания о сроке сняты.'
          : 'Заказ отменён — напоминания о сроке сняты.',
      canRefresh: false,
    };
  }

  if (options.permissionGranted === false) {
    return {
      state: 'needs_permission',
      title: 'Нужно разрешение на уведомления',
      detail: 'Разрешите уведомления в профиле, чтобы получать напоминания о сроке.',
      canRefresh: false,
    };
  }

  const descriptors = orderReminders({ ...order }, { today: options.today });

  if (descriptors.length === 0) {
    return {
      state: 'past',
      title: 'Напоминания не запланированы',
      detail: 'Срок заказа уже прошёл — напоминать не о чем.',
      canRefresh: false,
    };
  }

  const phrases = descriptors.map((descriptor) => KIND_PHRASES[descriptor.kind]);

  return {
    state: 'active',
    title: 'Напоминания о сроке',
    detail: `Напомним ${joinPhrases(phrases)}.`,
    canRefresh: true,
  };
}

/** Σ платежей заказа: единый вход «оплачено» для блока напоминаний. */
export function paidKopecks(payments: readonly { amount: Kopecks }[]): Kopecks {
  return sumKopecks(payments.map((payment) => payment.amount));
}
