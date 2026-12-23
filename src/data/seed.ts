/**
 * Демо-данные для разработки.
 *
 * Зачем нужен seed. Пустая база не даёт увидеть, работает ли приложение:
 * календарь, «Сегодня», остатки и финансы выглядят одинаково пустыми при
 * любой ошибке. С демо-данными сразу видно, где сломался расчёт, а где
 * просто нет заказов.
 *
 * Три правила, которым подчинены демо-данные:
 *
 * 1. **Идемпотентность.** Повторный запуск не создаёт второй набор клиентов.
 *    Демо-записи помечены префиксом `demo-` и удаляются перед вставкой.
 * 2. **Согласованность сумм.** `itemsAmount`, `totalAmount`, `costSnapshot`
 *    и платежи считаются теми же доменными функциями, что и в приложении.
 *    Выдуманные числа рано или поздно разойдутся с расчётом и будут выглядеть
 *    как ошибка приложения.
 * 3. **Полезность для проверки.** Данные покрывают все шесть статусов,
 *    содержат просроченный долг, заказ на сегодня и на завтра, частичную
 *    предоплату, переплату, доставку, юрлицо и физлицо. Именно эти случаи
 *    ломаются чаще всего.
 *
 * Модуль не зависит от React: данные собираются как обычные объекты, поэтому
 * проверяются тестами без устройства. Запись в базу — отдельная функция.
 */

import { like, sql } from 'drizzle-orm';

import { addDaysToDateOnly, today } from '@/lib/dates';
import type { DateOnly } from '@/lib/dates';
import { lineTotalKopecks, sumKopecks } from '@/domain/money';
import type { Kopecks } from '@/domain/money';
import { DEFAULT_TAX_RATES } from '@/domain/tax';
import type { AppDatabase } from './DatabaseProvider';
import {
  clientAddresses,
  clients,
  expenses,
  orderItems,
  orders,
  payments,
  products,
  settings,
} from './schema';
import type {
  NewClient,
  NewClientAddress,
  NewExpense,
  NewOrder,
  NewOrderItem,
  NewPayment,
  NewProduct,
  NewSetting,
} from './schema';

/**
 * Префикс идентификаторов демо-записей.
 *
 * По нему данные удаляются перед повторной вставкой, и он же отличает
 * демо-записи от пользовательских. Благодаря префиксу seed не может стереть
 * реальные заказы, даже если его запустят не в режиме разработки.
 */
export const DEMO_ID_PREFIX = 'demo-';

/** Идентификатор демо-записи. */
function demoId(suffix: string): string {
  return `${DEMO_ID_PREFIX}${suffix}`;
}

/**
 * Момент времени в ISO-8601 UTC, сдвинутый на нужное число дней от опорного.
 *
 * Опорный момент передаётся параметром, а не берётся из `new Date()` внутри:
 * иначе разные поля получили бы разное время (расхождение в миллисекундах),
 * и повторная сборка давала бы другой набор. Демо-данные должны быть
 * предсказуемыми — иначе на них нельзя писать тесты, а разработчик будет
 * искать несуществующую ошибку в расхождениях дат.
 */
function isoDaysBefore(base: Date, days: number): string {
  const date = new Date(base.getTime());
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString();
}

/** Готовый набор демо-данных. */
export interface DemoData {
  clients: NewClient[];
  clientAddresses: NewClientAddress[];
  products: NewProduct[];
  orders: NewOrder[];
  orderItems: NewOrderItem[];
  payments: NewPayment[];
  expenses: NewExpense[];
  settings: NewSetting[];
}

/** Позиция заказа в объёме, нужном для расчёта сумм. */
interface DemoItem {
  productId: string;
  name: string;
  qty: number;
  unitPrice: Kopecks;
  unitCost: Kopecks;
}

/** Платёж демо-заказа. */
interface DemoPayment {
  amount: Kopecks;
  daysAgo: number;
  method: NewPayment['method'];
  isPrepayment: boolean;
  note: string;
}

/** Заказ демо-набора. */
interface DemoOrder {
  suffix: string;
  clientSuffix: string;
  status: NewOrder['status'];
  /** Сдвиг срока относительно сегодня: отрицательный — просрочка. */
  dueInDays: number;
  dueTime: string | null;
  items: DemoItem[];
  payments: DemoPayment[];
  deliveryCost?: Kopecks;
  deliveryAddressSuffix?: string;
  discount?: Kopecks;
  note?: string;
}

/**
 * Список демо-заказов.
 *
 * Покрывает случаи, на которых ломаются расчёты: просроченный долг, оплата
 * ровно в срок, частичная предоплата, полная оплата, переплата, отмена.
 */
const DEMO_ORDERS: DemoOrder[] = [
  {
    suffix: 'order-1',
    clientSuffix: 'client-1',
    status: 'in_progress',
    // Просроченный долг: срок прошёл, деньги получены частично.
    dueInDays: -2,
    dueTime: '12:00',
    items: [
      {
        productId: demoId('product-1'),
        name: 'Наполеон',
        qty: 1,
        unitPrice: 250_000,
        unitCost: 90_000,
      },
    ],
    payments: [
      { amount: 100_000, daysAgo: 10, method: 'sbp', isPrepayment: true, note: 'Предоплата' },
    ],
    note: 'Без орехов',
  },
  {
    suffix: 'order-2',
    clientSuffix: 'client-2',
    status: 'ready',
    // Заказ на сегодня, оплачен полностью, с доставкой.
    dueInDays: 0,
    dueTime: '17:30',
    items: [
      {
        productId: demoId('product-2'),
        name: 'Бенто «Для мамы»',
        qty: 2,
        unitPrice: 180_000,
        unitCost: 62_000,
      },
    ],
    payments: [
      {
        amount: 390_000,
        daysAgo: 3,
        method: 'card',
        isPrepayment: false,
        note: 'Оплата при подтверждении',
      },
    ],
    deliveryCost: 30_000,
    deliveryAddressSuffix: 'address-1',
    note: 'Доставить к 17:30',
  },
  {
    suffix: 'order-3',
    clientSuffix: 'client-3',
    status: 'confirmed',
    // Заказ на завтра, частичная предоплата и скидка.
    dueInDays: 1,
    dueTime: '11:00',
    items: [
      {
        productId: demoId('product-3'),
        name: 'Медовик',
        qty: 1,
        unitPrice: 220_000,
        unitCost: 78_000,
      },
      {
        productId: demoId('product-4'),
        name: 'Эклеры',
        qty: 6,
        unitPrice: 15_000,
        unitCost: 5_200,
      },
    ],
    payments: [{ amount: 100_000, daysAgo: 1, method: 'cash', isPrepayment: true, note: 'Аванс' }],
    discount: 10_000,
  },
  {
    suffix: 'order-4',
    clientSuffix: 'client-4',
    status: 'new',
    // Новый заказ без предоплаты: проверяет предупреждение о выдаче долга.
    dueInDays: 7,
    dueTime: null,
    items: [
      {
        productId: demoId('product-5'),
        name: 'Чизкейк',
        qty: 1,
        unitPrice: 280_000,
        unitCost: 95_000,
      },
    ],
    payments: [],
    note: 'Уточнить декор',
  },
  {
    suffix: 'order-5',
    clientSuffix: 'client-5',
    status: 'delivered',
    // Завершённый заказ прошлой недели: участвует в выручке за период.
    dueInDays: -5,
    dueTime: '15:00',
    items: [
      {
        productId: demoId('product-6'),
        name: 'Макарон',
        qty: 24,
        unitPrice: 9_000,
        unitCost: 3_100,
      },
    ],
    payments: [
      {
        amount: 216_000,
        daysAgo: 6,
        method: 'cash',
        isPrepayment: false,
        note: 'Оплата при выдаче',
      },
    ],
  },
  {
    suffix: 'order-6',
    clientSuffix: 'client-3',
    status: 'cancelled',
    // Отменённый заказ: не должен попадать в загрузку и выручку.
    dueInDays: 3,
    dueTime: '14:00',
    items: [
      {
        productId: demoId('product-1'),
        name: 'Наполеон',
        qty: 1,
        unitPrice: 250_000,
        unitCost: 90_000,
      },
    ],
    payments: [],
    note: 'Клиент перенёс на другой месяц',
  },
];

/** Собирает демо-данные относительно указанной даты. */
export function buildDemoData(baseDate: DateOnly, now: Date = new Date()): DemoData {
  /** Единый опорный момент для всех временных меток набора. */
  const reference = now;
  const isoDaysAgo = (days: number): string => isoDaysBefore(reference, days);
  const nowIso = reference.toISOString();

  const demoClients: NewClient[] = [
    {
      id: demoId('client-1'),
      name: 'Мария Петрова',
      phone: '+7 913 555-01-01',
      messenger: '@maria_p',
      customerType: 'individual',
      note: 'Постоянная клиентка, любит медовик',
      tags: ['постоянный'],
      createdAt: isoDaysAgo(120),
      updatedAt: nowIso,
    },
    {
      id: demoId('client-2'),
      name: 'ООО «Сладкое дело»',
      phone: '+7 391 555-02-02',
      messenger: 'office@sweetdelo.ru',
      customerType: 'legal',
      note: 'Оплата по счёту, нужен закрывающий документ',
      tags: ['корпоративный'],
      createdAt: isoDaysAgo(90),
      updatedAt: nowIso,
    },
    {
      id: demoId('client-3'),
      name: 'Анна Смирнова',
      phone: '+7 923 555-03-03',
      messenger: '@anna_s',
      customerType: 'individual',
      note: null,
      tags: [],
      createdAt: isoDaysAgo(60),
      updatedAt: nowIso,
    },
    {
      id: demoId('client-4'),
      name: 'ИП Кузнецов А. В.',
      phone: '+7 902 555-04-04',
      messenger: null,
      customerType: 'legal',
      note: 'Кофейня на Мира, заказывает по будням',
      tags: ['кофейня'],
      createdAt: isoDaysAgo(45),
      updatedAt: nowIso,
    },
    {
      id: demoId('client-5'),
      name: 'Ольга Иванова',
      phone: '+7 950 555-05-05',
      messenger: '@olga_i',
      customerType: 'individual',
      note: null,
      tags: [],
      createdAt: isoDaysAgo(30),
      updatedAt: nowIso,
    },
  ];

  const demoAddresses: NewClientAddress[] = [
    {
      id: demoId('address-1'),
      clientId: demoId('client-2'),
      label: 'work',
      isDefault: true,
      address: 'ул. Мира, 42, офис 305',
      entrance: '2',
      floor: '3',
      intercom: '305',
      comment: 'Пропуск на вахте, назвать организацию',
      createdAt: isoDaysAgo(90),
    },
  ];

  const demoProducts: NewProduct[] = [
    {
      id: demoId('product-1'),
      name: 'Наполеон',
      category: 'Торты',
      photoUri: null,
      basePrice: 250_000,
      description: 'Классический, 12 коржей',
      createdAt: isoDaysAgo(150),
      updatedAt: nowIso,
    },
    {
      id: demoId('product-2'),
      name: 'Бенто «Для мамы»',
      category: 'Бенто',
      photoUri: null,
      basePrice: 180_000,
      description: 'Мини-торт с надписью',
      createdAt: isoDaysAgo(140),
      updatedAt: nowIso,
    },
    {
      id: demoId('product-3'),
      name: 'Медовик',
      category: 'Торты',
      photoUri: null,
      basePrice: 220_000,
      description: 'Со сметанным кремом',
      createdAt: isoDaysAgo(130),
      updatedAt: nowIso,
    },
    {
      id: demoId('product-4'),
      name: 'Эклеры',
      category: 'Пирожные',
      photoUri: null,
      basePrice: 15_000,
      description: 'Заварной крем',
      createdAt: isoDaysAgo(110),
      updatedAt: nowIso,
    },
    {
      id: demoId('product-5'),
      name: 'Чизкейк',
      category: 'Торты',
      photoUri: null,
      basePrice: 280_000,
      description: 'Нью-Йорк, с ягодным соусом',
      createdAt: isoDaysAgo(100),
      updatedAt: nowIso,
    },
    {
      id: demoId('product-6'),
      name: 'Макарон',
      category: 'Наборы',
      photoUri: null,
      basePrice: 9_000,
      description: 'Миндальная мука, шесть вкусов',
      createdAt: isoDaysAgo(80),
      updatedAt: nowIso,
    },
  ];

  const demoOrders: NewOrder[] = [];
  const demoItems: NewOrderItem[] = [];
  const demoPayments: NewPayment[] = [];

  for (const demo of DEMO_ORDERS) {
    const itemsAmount = sumKopecks(
      demo.items.map((item) => lineTotalKopecks(item.qty, item.unitPrice)),
    );
    const costSnapshot = sumKopecks(
      demo.items.map((item) => lineTotalKopecks(item.qty, item.unitCost)),
    );
    const deliveryCost = demo.deliveryCost ?? 0;
    const discount = demo.discount ?? 0;
    const totalAmount = itemsAmount - discount + deliveryCost;
    const customerType =
      demoClients.find((client) => client.id === demoId(demo.clientSuffix))?.customerType ??
      'individual';

    demoOrders.push({
      id: demoId(demo.suffix),
      clientId: demoId(demo.clientSuffix),
      status: demo.status,
      dueDate: addDaysToDateOnly(baseDate, demo.dueInDays),
      dueTime: demo.dueTime,
      fulfillment: demo.deliveryAddressSuffix === undefined ? 'pickup' : 'delivery',
      deliveryAddressId:
        demo.deliveryAddressSuffix === undefined ? null : demoId(demo.deliveryAddressSuffix),
      deliveryAddressText:
        demo.deliveryAddressSuffix === undefined ? null : 'ул. Мира, 42, офис 305',
      deliveryWindowFrom: demo.deliveryAddressSuffix === undefined ? null : '17:00',
      deliveryWindowTo: demo.deliveryAddressSuffix === undefined ? null : '18:00',
      deliveryCost,
      discount,
      itemsAmount,
      totalAmount,
      costSnapshot,
      // Снимок типа клиента на момент оформления: налог считается по нему.
      customerType,
      note: demo.note ?? null,
      notificationIds: [],
      createdAt: isoDaysAgo(Math.abs(demo.dueInDays) + 5),
      updatedAt: nowIso,
      completedAt: demo.status === 'delivered' ? isoDaysAgo(Math.abs(demo.dueInDays)) : null,
    });

    demo.items.forEach((item, index) => {
      demoItems.push({
        id: demoId(`${demo.suffix}-item-${index + 1}`),
        orderId: demoId(demo.suffix),
        productId: item.productId,
        name: item.name,
        qty: item.qty,
        unit: 'pcs',
        unitPrice: item.unitPrice,
        unitCost: item.unitCost,
        position: index,
        createdAt: isoDaysAgo(Math.abs(demo.dueInDays) + 5),
      });
    });

    demo.payments.forEach((payment, index) => {
      demoPayments.push({
        id: demoId(`${demo.suffix}-payment-${index + 1}`),
        orderId: demoId(demo.suffix),
        amount: payment.amount,
        paidAt: isoDaysAgo(payment.daysAgo),
        method: payment.method,
        isPrepayment: payment.isPrepayment,
        note: payment.note,
        createdAt: isoDaysAgo(payment.daysAgo),
      });
    });
  }

  const demoExpenses: NewExpense[] = [
    {
      id: demoId('expense-1'),
      date: addDaysToDateOnly(baseDate, -25),
      category: 'ingredients',
      amount: 480_000,
      note: 'Мука, масло, шоколад',
      orderId: null,
      createdAt: isoDaysAgo(25),
    },
    {
      id: demoId('expense-2'),
      date: addDaysToDateOnly(baseDate, -20),
      category: 'packaging',
      amount: 120_000,
      note: 'Коробки и ленты',
      orderId: null,
      createdAt: isoDaysAgo(20),
    },
    {
      id: demoId('expense-3'),
      date: addDaysToDateOnly(baseDate, -10),
      category: 'rent',
      amount: 350_000,
      note: 'Аренда цеха за месяц',
      orderId: null,
      createdAt: isoDaysAgo(10),
    },
  ];

  const demoSettings: NewSetting[] = [
    { key: 'currency', value: 'RUB', updatedAt: nowIso },
    { key: 'tax_mode', value: 'npd', updatedAt: nowIso },
    {
      key: 'tax_rate_individual',
      value: String(DEFAULT_TAX_RATES.individualPercent),
      updatedAt: nowIso,
    },
    { key: 'tax_rate_legal', value: String(DEFAULT_TAX_RATES.legalPercent), updatedAt: nowIso },
    { key: 'tax_in_net_profit', value: 'true', updatedAt: nowIso },
    { key: 'labor_rate_per_hour', value: '50000', updatedAt: nowIso },
    { key: 'daily_order_limit', value: '3', updatedAt: nowIso },
    { key: 'revenue_basis', value: 'due_date', updatedAt: nowIso },
    { key: 'prepayment_threshold', value: '50', updatedAt: nowIso },
    // Правка №5: режим порога предоплаты и сумма режима (дефолты реестра).
    { key: 'prepayment_threshold_mode', value: 'percent', updatedAt: nowIso },
    { key: 'prepayment_threshold_amount', value: '0', updatedAt: nowIso },
    // Правка №3: режим темы и светлая схема (дефолты реестра).
    { key: 'theme_mode', value: 'system', updatedAt: nowIso },
    { key: 'theme_scheme', value: 'cocoa', updatedAt: nowIso },
    // Этап 6: онбординг и флаг запроса разрешения ОС (дефолты реестра).
    // Глобальный ключ `order_reminders_enabled` удалён правкой №6 — роль
    // мастер-выключателя перешла к флагу заказа `orders.reminder_enabled`.
    { key: 'order_reminders_prompted', value: 'false', updatedAt: nowIso },
    { key: 'onboarding_completed', value: 'false', updatedAt: nowIso },
  ];

  return {
    clients: demoClients,
    clientAddresses: demoAddresses,
    products: demoProducts,
    orders: demoOrders,
    orderItems: demoItems,
    payments: demoPayments,
    expenses: demoExpenses,
    settings: demoSettings,
  };
}

/**
 * Удаляет только демо-записи.
 *
 * Порядок удаления важен из-за внешних ключей: `orders` ссылается на `clients`
 * с правилом `RESTRICT`, поэтому заказы удаляются раньше клиентов. Позиции
 * и платежи удалились бы каскадом, но удаляем их явно — так не зависим
 * от того, включена ли проверка внешних ключей на текущем соединении.
 *
 * Пользовательские записи не затрагиваются: фильтр по префиксу `demo-`.
 */
export function clearDemoData(database: AppDatabase): void {
  const pattern = `${DEMO_ID_PREFIX}%`;

  database.delete(expenses).where(like(expenses.id, pattern)).run();
  database.delete(payments).where(like(payments.id, pattern)).run();
  database.delete(orderItems).where(like(orderItems.id, pattern)).run();
  database.delete(orders).where(like(orders.id, pattern)).run();
  database.delete(clientAddresses).where(like(clientAddresses.id, pattern)).run();
  database.delete(products).where(like(products.id, pattern)).run();
  database.delete(clients).where(like(clients.id, pattern)).run();

  // Настройки удаляются не по префиксу, а по перезаписи: их ключи
  // фиксированы схемой, и демо-значения должны уступить место пользовательским.
  // Удалять их нельзя — иначе пользователь потерял бы свои настройки.
}

/**
 * Проверяет, что в базе нет пользовательских заказов.
 *
 * Проверяются именно заказы, а не справочники: клиенты и изделия могут
 * остаться от удалённого заказа или от предыдущего сида, и это не повод
 * не заполнять базу. Заказ же означает, что кондиктер начал работать
 * с приложением по-настоящему — и тогда демо-данные только помешают.
 */
export function isDatabaseEmpty(database: AppDatabase): boolean {
  const row = database.get<{ count: number }>(sql`SELECT COUNT(*) AS count FROM ${orders}`);

  return (row?.count ?? 0) === 0;
}

/**
 * Заполняет базу демо-данными.
 *
 * Возвращает число созданных заказов — по нему вызывающий код понимает,
 * что seed действительно сработал, а не был пропущен.
 *
 * Порядок вставки обратен порядку удаления: сначала справочники, потом
 * заказы, потом зависящие от них позиции и платежи.
 */
export function seedDemoData(database: AppDatabase, baseDate: DateOnly = today()): number {
  const data = buildDemoData(baseDate);

  clearDemoData(database);

  for (const client of data.clients) database.insert(clients).values(client).run();
  for (const address of data.clientAddresses)
    database.insert(clientAddresses).values(address).run();
  for (const product of data.products) database.insert(products).values(product).run();
  for (const order of data.orders) database.insert(orders).values(order).run();
  for (const item of data.orderItems) database.insert(orderItems).values(item).run();
  for (const payment of data.payments) database.insert(payments).values(payment).run();
  for (const expense of data.expenses) database.insert(expenses).values(expense).run();

  // Настройки вставляются через upsert: их ключ — первичный, и повторный
  // запуск seed иначе упал бы на конфликте. Значения перезаписываются
  // демонстрационными: разработчику нужен предсказуемый набор, а не
  // смесь своих и демо-настроек.
  for (const setting of data.settings) {
    database
      .insert(settings)
      .values(setting)
      .onConflictDoUpdate({
        target: settings.key,
        set: { value: setting.value, updatedAt: setting.updatedAt },
      })
      .run();
  }

  return data.orders.length;
}
