/**
 * Общие модели чтения и сборка карточки заказа.
 *
 * Карточка собирается ровно одним реляционным запросом
 * (`db.query.orders.findFirst` с `with: { client, items, payments }`), поэтому
 * позиции и платежи не повторяются, как случилось бы в одном плоском наборе
 * с join'ами. Списочные запросы читают только нужные колонки и суммы платежей
 * пачкой — без N+1.
 *
 * Модели чтения (`OrderDetail`, `OrderSummary`) структурно удовлетворяют
 * [`BalanceOrder`](../../domain/balance.ts:45): у обеих есть `totalAmount`,
 * `dueDate` и `payments`. Это и есть «одно приведение к общему входу баланса»:
 * баланс считается в одном месте (`calculateOrderBalance`) поверх этих данных,
 * а не второй формулой в SQL или на экране.
 *
 * Позиции упорядочены по `position`, затем по `id`; платежи — от новых
 * к старым по `paidAt`, затем по `id`. Это стабильный порядок, не зависящий
 * от порядка строк в таблице.
 */

import { inArray } from 'drizzle-orm';

import type { DateOnly, IsoDateTime } from '@/lib/dates';
import type { Kopecks } from '@/domain/money';
import { lineTotalKopecks, sumKopecks } from '@/domain/money';
import { itemsCostKopecks } from '@/domain/margin';
import type { OrderStatus } from '@/domain/orderStatus';

import { payments as paymentsTable } from '../schema';
import type { ExpenseView } from './expenses';
import type {
  Client,
  CustomerType,
  Expense,
  Fulfillment,
  OrderItem,
  Payment,
  PaymentMethod,
  Unit,
} from '../schema';
import type { SqlExecutor } from './types';

/** Телефон клиента в объёме карточки заказа. */
export interface OrderClientPhone {
  id: string;
  phone: string;
  isPreferred: boolean;
}

/** Социальная сеть или текстовый контакт в объёме карточки заказа. */
export interface OrderClientSocial {
  id: string;
  platform: string;
  /** Ссылка `http`/`https` или `null` для текстового контакта. */
  url: string | null;
}

/**
 * Клиент в объёме карточки заказа. Архивный клиент остаётся видим.
 *
 * `phone`/`messenger` сохранены для совместимости вызывающего кода, но
 * заполняются из новых таблиц с фолбэком на архивные колонки (решение №9):
 * если у клиента есть строки в `client_phones`, `phone` — предпочтительный
 * номер, иначе берётся архивное `clients.phone`. Массив `phones`/`socials`
 * отдаёт полный актуальный набор контактов.
 */
export interface OrderClientView {
  id: string;
  name: string;
  /** Предпочтительный телефон из новых таблиц либо архивная колонка. */
  phone: string | null;
  /** Архивная колонка `clients.messenger` (совместимость). */
  messenger: string | null;
  customerType: CustomerType;
  note: string | null;
  tags: string[];
  /** Актуальные телефоны клиента. */
  phones: OrderClientPhone[];
  /** Актуальные соцсети и текстовые контакты клиента. */
  socials: OrderClientSocial[];
  /** Клиент в архиве: в старых заказах он всё равно показывается. */
  archived: boolean;
}

/** Позиция заказа с готовой суммой строки (округление один раз на строку). */
export interface OrderItemView {
  id: string;
  productId: string | null;
  name: string;
  qty: number;
  unit: Unit;
  unitPrice: Kopecks;
  unitCost: Kopecks;
  position: number;
  /** Сумма строки: `lineTotalKopecks(qty, unitPrice)`. */
  lineTotal: Kopecks;
}

/** Платёж в составе карточки. */
export interface OrderPaymentView {
  id: string;
  amount: Kopecks;
  paidAt: IsoDateTime;
  method: PaymentMethod;
  isPrepayment: boolean;
  note: string | null;
  createdAt: IsoDateTime;
}

/** Доставка в составе карточки. */
export interface OrderDeliveryView {
  addressId: string | null;
  addressText: string | null;
  windowFrom: string | null;
  windowTo: string | null;
  cost: Kopecks;
}

/** Полная карточка заказа. */
export interface OrderDetail {
  id: string;
  status: OrderStatus;
  clientId: string;
  /** Может быть `null`, только если клиент удалён (FK restrict это запрещает). */
  client: OrderClientView | null;
  dueDate: DateOnly;
  dueTime: string | null;
  fulfillment: Fulfillment;
  delivery: OrderDeliveryView;
  discount: Kopecks;
  itemsAmount: Kopecks;
  totalAmount: Kopecks;
  costSnapshot: Kopecks;
  customerType: CustomerType;
  /** Необязательный снимок повода заказа (решение №7); `null` — повод не задан. */
  reason: string | null;
  note: string | null;
  /**
   * Нужно ли напоминание о сроке для этого заказа (`orders.reminder_enabled`).
   * Per-order настройка правки №6; управляется из карточки заказа.
   */
  reminderEnabled: boolean;
  /** За сколько дней до срока напомнить (`orders.reminder_days_before`), целое ≥ 0. */
  reminderDaysBefore: number;
  /**
   * Время напоминания `HH:mm` (`orders.reminder_time`), правка №15 EDIT-20.
   * `null` — использовать дефолт домена (12:00).
   */
  reminderTime: string | null;
  notificationIds: string[];
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
  completedAt: IsoDateTime | null;
  items: OrderItemView[];
  payments: OrderPaymentView[];
  /**
   * Затраты заказа — строки `expenses` с этим `order_id` (этап 5, §5.2).
   * Читаются вместе с карточкой, но НЕ участвуют в `totalAmount` и
   * `costSnapshot`: затраты кондитера, а не доплата клиента (решение №21).
   */
  expenses: ExpenseView[];
}

/**
 * Заказ в объёме сверки напоминаний (этап 6, §8.1; правка №6).
 *
 * Отличие от `OrderSummary` — per-order настройки напоминаний и `notificationIds`.
 * Служит входом сверки: читает все заказы, включая терминальные, одним
 * запросом; расчёт напоминаний ведёт домен [`orderReminders.ts`](../../domain/orderReminders.ts:1).
 */
export interface OrderReminderRow {
  id: string;
  status: OrderStatus;
  dueDate: DateOnly;
  dueTime: string | null;
  clientName: string;
  /** Флаг заказа `orders.reminder_enabled`. */
  reminderEnabled: boolean;
  /** Число дней до срока `orders.reminder_days_before`, целое ≥ 0. */
  reminderDaysBefore: number;
  /** Время напоминания `orders.reminder_time` (`HH:mm`) или `null` — дефолт 12:00. */
  reminderTime: string | null;
  /** Текущие идентификаторы уведомлений заказа (`orders.notification_ids`). */
  notificationIds: string[];
}

/** Сводка заказа для списков: имя клиента и суммы платежей отдельно друг от друга. */
export interface OrderSummary {
  id: string;
  status: OrderStatus;
  clientId: string;
  clientName: string;
  /** Архивный клиент остаётся видим в списках старых заказов. */
  clientArchived: boolean;
  dueDate: DateOnly;
  dueTime: string | null;
  fulfillment: Fulfillment;
  itemsAmount: Kopecks;
  discount: Kopecks;
  deliveryCost: Kopecks;
  /** Сохранённый итог заказа. */
  totalAmount: Kopecks;
  /** Суммы всех платежей отдельно: вход для `calculateOrderBalance`. */
  payments: { amount: Kopecks }[];
}

/** Страница результатов списка. Пустой список — успешный результат. */
export interface OrderPage {
  rows: OrderSummary[];
  hasMore: boolean;
}

/* ─────────────────────────────────────────────────────────────────────────
 * Публичные типы входа репозиториев
 *
 * Имена фиксируют форму границы и не привязывают её к типам Drizzle:
 * замена адаптера на Supabase сохранит эти DTO.
 * ───────────────────────────────────────────────────────────────────────── */

/** Позиция заказа на входе создания. */
export interface CreateOrderItemInput {
  /** Ссылка на изделие каталога; может отсутствовать у разовой позиции. */
  productId?: string | null;
  name: string;
  qty: number;
  unit: Unit;
  /** Копейки за единицу. */
  unitPrice: Kopecks;
  /**
   * Ручная себестоимость за единицу (этап 3, §7). Неотрицательные копейки;
   * отсутствие означает 0. Репозиторий пишет её в `order_items.unit_cost`
   * и складывает в `orders.cost_snapshot`.
   */
  unitCost?: Kopecks | null;
}

/** Данные доставки. При самовывозе очищаются репозиторием. */
export interface DeliveryInput {
  /**
   * Ссылка на сохранённый адрес клиента (`client_addresses`), если адрес
   * выбран из адресной книги. Текст `addressText` всё равно фиксируется
   * снимком: правка адреса в книге не переписывает уже созданный заказ
   * (решение №9). Ссылка может быть `null` при ручном вводе адреса.
   */
  addressId?: string | null;
  addressText: string;
  windowFrom?: string | null;
  windowTo?: string | null;
  cost?: Kopecks | null;
}

/** Платёж на входе предоплаты или доплаты. */
export interface AddPaymentInput {
  /** Положительная сумма в копейках. */
  amount: Kopecks;
  /** Момент фактического получения денег, ISO-8601 UTC. */
  paidAt: IsoDateTime;
  method: PaymentMethod;
  note?: string | null;
}

/** Вход создания заказа. */
export interface CreateOrderInput {
  clientId: string;
  items: CreateOrderItemInput[];
  dueDate: DateOnly;
  dueTime?: string | null;
  fulfillment: Fulfillment;
  delivery?: DeliveryInput | null;
  discount?: Kopecks | null;
  /**
   * Необязательный повод заказа (решение №7): свободный текст-снимок на момент
   * оформления. Репозиторий нормализует пустое значение в `NULL`; правка
   * реестра подсказок прошлые заказы не переписывает.
   */
  reason?: string | null;
  note?: string | null;
  /**
   * Время напоминания `HH:mm` (правка №15 EDIT-20); отсутствие/пусто —
   * не задано — домен подставляет дефолт 12:00.
   */
  reminderTime?: string | null;
  /** Фактически полученный первый платёж; отсутствие — нет записи. */
  prepayment?: AddPaymentInput | null;
}

/**
 * Вход обновления заказа (правка №1). Отсутствующий ключ — «не менять».
 *
 * Осознанно отсутствуют `clientId` (смена клиента запрещена в v1) и `prepayment`
 * (платежи — исторический факт, редактирование их не трогает). Готовые
 * `itemsAmount`, `totalAmount`, `costSnapshot`, `status`, `updatedAt` не
 * принимаются — их считает репозиторий, как и при создании (§2.2 этапа 2).
 */
export interface UpdateOrderInput {
  /** Полная замена состава позиций; отсутствие — не трогать позиции. */
  items?: CreateOrderItemInput[];
  dueDate?: DateOnly;
  /** `null` после обрезки — очистить время; отсутствие ключа — не трогать. */
  dueTime?: string | null;
  fulfillment?: Fulfillment;
  /** `null` — очистить блок доставки; при `pickup` блок очищается репозиторием. */
  delivery?: DeliveryInput | null;
  discount?: Kopecks | null;
  reason?: string | null;
  note?: string | null;
  /** Флаг напоминания заказа (правка №6); отсутствие — не менять. */
  reminderEnabled?: boolean;
  /** Число дней до срока (целое ≥ 0, правка №6); отсутствие — не менять. */
  reminderDaysBefore?: number;
  /**
   * Время напоминания `HH:mm` (правка №15 EDIT-20). `null`/пусто после обрезки —
   * очистить (дефолт 12:00); отсутствие ключа — не менять.
   */
  reminderTime?: string | null;
}

/** Направление сортировки по сроку. */
export type SortDirection = 'due_asc' | 'due_desc';

/** Фильтры списка заказов. */
export interface OrderFilters {
  /** Без ограничений по статусу передаётся `undefined`, а не пустой массив. */
  statuses?: OrderStatus[];
  /** Включительная нижняя граница срока выдачи. */
  dueFrom?: DateOnly;
  /** Включительная верхняя граница срока выдачи. */
  dueTo?: DateOnly;
  /** Поисковая строка: имя клиента или телефон. */
  query?: string;
  /** Сортировка по сроку. */
  sort?: SortDirection;
  /** Номер страницы с 1; при отсутствии — весь результат. */
  page?: number;
}

/** Подтверждённые значения оплаченного и остатка для предупреждения. */
export interface AcknowledgedBalance {
  paid: Kopecks;
  due: Kopecks;
}

/** Вход смены статуса. */
export interface ChangeStatusInput {
  to: OrderStatus;
  expectedStatus: OrderStatus;
  /** Подтверждение связано с конкретной попыткой перехода. */
  acknowledgedBalance?: AcknowledgedBalance | null;
}

/**
 * Итоги заказа по новому чистому расчёту §7: сумма округлённых строк минус
 * скидка плюс доставка. Используется и мастером, и репозиторием — одна формула.
 */
export function computeOrderTotals(
  items: readonly { qty: number; unitPrice: Kopecks }[],
  discount: Kopecks,
  deliveryCost: Kopecks,
): { itemsAmount: Kopecks; totalAmount: Kopecks } {
  const itemsAmount = sumKopecks(items.map((item) => lineTotalKopecks(item.qty, item.unitPrice)));

  return { itemsAmount, totalAmount: itemsAmount - discount + deliveryCost };
}

/**
 * Снимок себестоимости заказа для `orders.cost_snapshot` (этап 3, §7).
 *
 * Считается доменной функцией [`itemsCostKopecks()`](../../domain/margin.ts:94)
 * — той же, что и авто-себестоимость маржи. Поэтому записанный при сохранении
 * снимок и авто-расчёт `Σ (qty × unit_cost)` сходятся копейка в копейку:
 * округление выполняется один раз на строку, как и требует правило денег.
 */
export function computeOrderCost(items: readonly CreateOrderItemInput[]): Kopecks {
  return itemsCostKopecks(
    items.map((item) => ({
      qty: item.qty,
      unitPrice: item.unitPrice,
      unitCost: item.unitCost ?? 0,
    })),
  );
}

/** Разница сумм платежей как вход баланса: карточка и сводка дают одно число. */
export function paymentAmounts(payments: readonly { amount: Kopecks }[]): { amount: Kopecks }[] {
  return payments.map((payment) => ({ amount: payment.amount }));
}

/** Позиции: по порядковому номеру, затем по ID. */
function sortItems(items: readonly OrderItem[]): OrderItem[] {
  return [...items].sort((left, right) => {
    if (left.position !== right.position) return left.position - right.position;
    return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
  });
}

/** Платежи: от новых к старым по моменту оплаты, затем по ID. */
function sortPayments(payments: readonly Payment[]): Payment[] {
  return [...payments].sort((left, right) => {
    if (left.paidAt !== right.paidAt) return left.paidAt < right.paidAt ? 1 : -1;
    return left.id < right.id ? 1 : left.id > right.id ? -1 : 0;
  });
}

/** Затраты заказа: по дате расхода, затем по ID — стабильный порядок. */
function sortExpenses(expenses: readonly Expense[]): Expense[] {
  return [...expenses].sort((left, right) => {
    if (left.date !== right.date) return left.date < right.date ? -1 : 1;
    return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
  });
}

/**
 * Клиент со считанными контактами.
 *
 * Структурный тип вместо типа реляционного запроса: `mapClient` не зависит от
 * формы `with`, а тест/адаптер может собрать тот же вход вручную.
 */
type ClientWithContacts = Client & {
  phones?: { id: string; phone: string; isPreferred: boolean; position: number }[];
  socials?: { id: string; platform: string; url: string | null; position: number }[];
};

/** Клиент карточки: архивный остаётся видим, но помечен. */
function mapClient(client: ClientWithContacts): OrderClientView {
  const phones = [...(client.phones ?? [])].sort((left, right) => {
    if (left.position !== right.position) return left.position - right.position;
    return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
  });
  const socials = [...(client.socials ?? [])].sort((left, right) => {
    if (left.position !== right.position) return left.position - right.position;
    return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
  });

  const preferredPhone = phones.find((phone) => phone.isPreferred) ?? phones[0];
  const archivePhone = client.phone !== null && client.phone.trim() !== '' ? client.phone : null;

  return {
    id: client.id,
    name: client.name,
    // Новые таблицы — источник правды; архивная колонка нужна лишь как фолбэк
    // для записей, контакты которых ещё не перенесены.
    phone: preferredPhone?.phone ?? archivePhone,
    messenger: client.messenger,
    customerType: client.customerType,
    note: client.note,
    tags: client.tags ?? [],
    phones: phones.map((phone) => ({
      id: phone.id,
      phone: phone.phone,
      isPreferred: phone.isPreferred,
    })),
    socials: socials.map((social) => ({
      id: social.id,
      platform: social.platform,
      url: social.url,
    })),
    archived: client.archivedAt !== null,
  };
}

/**
 * Читает полную карточку заказа одним запросом.
 *
 * Отсутствие заказа — `null`, а не исключение: экран карточки показывает
 * «Заказ не найден». Ошибка чтения базой наружу не превращается в `null`.
 */
export function readOrderDetail(db: SqlExecutor, id: string): OrderDetail | null {
  const row = db.query.orders
    .findFirst({
      where: (orders, { eq }) => eq(orders.id, id),
      with: {
        // Контакты читаются вместе с клиентом одним реляционным запросом:
        // новые таблицы — источник правды, архивные колонки — фолбэк.
        client: { with: { phones: true, socials: true } },
        items: true,
        payments: true,
        // Затраты заказа — реляционно, вместе с карточкой: блок «Затраты
        // заказа» не делает второго чтения (§5.2).
        expenses: true,
      },
    })
    .sync();

  if (row === undefined) return null;

  return {
    id: row.id,
    status: row.status,
    clientId: row.clientId,
    client: row.client ? mapClient(row.client) : null,
    dueDate: row.dueDate,
    dueTime: row.dueTime,
    fulfillment: row.fulfillment,
    delivery: {
      addressId: row.deliveryAddressId,
      addressText: row.deliveryAddressText,
      windowFrom: row.deliveryWindowFrom,
      windowTo: row.deliveryWindowTo,
      cost: row.deliveryCost,
    },
    discount: row.discount,
    itemsAmount: row.itemsAmount,
    totalAmount: row.totalAmount,
    costSnapshot: row.costSnapshot,
    customerType: row.customerType,
    reason: row.reason,
    note: row.note,
    reminderEnabled: row.reminderEnabled,
    reminderDaysBefore: row.reminderDaysBefore,
    reminderTime: row.reminderTime,
    notificationIds: row.notificationIds ?? [],
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    completedAt: row.completedAt,
    items: sortItems(row.items).map((item) => ({
      id: item.id,
      productId: item.productId,
      name: item.name,
      qty: item.qty,
      unit: item.unit,
      unitPrice: item.unitPrice,
      unitCost: item.unitCost,
      position: item.position,
      lineTotal: lineTotalKopecks(item.qty, item.unitPrice),
    })),
    payments: sortPayments(row.payments).map((payment) => ({
      id: payment.id,
      amount: payment.amount,
      paidAt: payment.paidAt,
      method: payment.method,
      isPrepayment: payment.isPrepayment,
      note: payment.note,
      createdAt: payment.createdAt,
    })),
    expenses: sortExpenses(row.expenses).map((expense) => ({
      id: expense.id,
      date: expense.date,
      category: expense.category,
      amount: expense.amount,
      note: expense.note,
      orderId: expense.orderId,
      createdAt: expense.createdAt,
      updatedAt: expense.updatedAt,
    })),
  };
}

/* ─────────────────────────────────────────────────────────────────────────
 * Поиск по имени и телефону
 *
 * Кандидаты нормализуются в адаптере, а не в SQL: SQLite `LIKE` не приводит
 * регистр кириллицы, поэтому «мария» не нашла бы «Марию». Совпадение по имени —
 * подстрока без учёта регистра; по телефону — только по цифрам (запрос из одной
 * пунктуации телефон не ищет).
 * ───────────────────────────────────────────────────────────────────────── */

/** Нормализованный поиск: привёденный к нижнему регистру текст и его цифры. */
export interface NormalizedSearch {
  text: string;
  digits: string;
}

/** Приводит строку поиска к нижнему регистру и извлекает цифры телефона. */
export function normalizeSearch(query: string): NormalizedSearch {
  const text = query.trim().toLowerCase();
  return { text, digits: text.replace(/\D+/g, '') };
}

/** Оставляет только цифры телефона — для сравнения без разделителей. */
export function phoneDigits(phone: string | null | undefined): string {
  return (phone ?? '').replace(/\D+/g, '');
}

/** Совпадает ли запись с поисковым запросом по имени или телефону. */
export function matchesNameOrPhone(
  name: string,
  phone: string | null | undefined,
  query: NormalizedSearch,
): boolean {
  if (query.text === '') return true;
  if (name.toLowerCase().includes(query.text)) return true;

  // Для поиска по телефону требуются цифры: пунктуация сама по себе не совпадение.
  if (query.digits.length > 0 && phoneDigits(phone).includes(query.digits)) return true;

  return false;
}

/** Строка отчётного списка: только нужные колонки заказа и имя клиента. */
export interface OrderListRow {
  id: string;
  clientId: string;
  status: OrderStatus;
  dueDate: DateOnly;
  dueTime: string | null;
  fulfillment: Fulfillment;
  itemsAmount: Kopecks;
  discount: Kopecks;
  deliveryCost: Kopecks;
  totalAmount: Kopecks;
  clientName: string;
  clientArchivedAt: string | null;
}

/**
 * Подгружает суммы платежей пачкой по списку ID.
 *
 * Именно пачкой, а не запросом на каждую карточку: иначе список из 50 заказов
 * сделал бы 50 запросов (N+1). Пустой список ID даёт пустую карту без запроса.
 */
export function readPaymentAmountsByOrder(
  db: SqlExecutor,
  orderIds: readonly string[],
): Map<string, { amount: Kopecks }[]> {
  const result = new Map<string, { amount: Kopecks }[]>();
  if (orderIds.length === 0) return result;

  for (const id of orderIds) result.set(id, []);

  // Инъекции нет: значения передаются параметрами через `inArray`.
  const rows = db
    .select({ orderId: paymentsTable.orderId, amount: paymentsTable.amount })
    .from(paymentsTable)
    .where(inArray(paymentsTable.orderId, [...orderIds]))
    .all();

  for (const row of rows) {
    result.get(row.orderId)?.push({ amount: row.amount });
  }

  return result;
}
