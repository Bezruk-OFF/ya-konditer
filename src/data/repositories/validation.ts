/**
 * Zod-схемы входа репозиториев заказов.
 *
 * Валидация действует на границе репозитория, а не только в форме: экран можно
 * обойти, запись в базу — нет. Схемы проверяют форму и инварианты из §2.2
 * `plans/STAGE-2-ORDERS.md`:
 *
 * - существующая календарная дата, время `HH:mm`;
 * - целые безопасные суммы в копейках, цены и доставка неотрицательны;
 * - скидка от 0 до суммы позиций;
 * - для доставки — непустой адрес; окно либо целиком отсутствует, либо обе
 *   границы заданы и начало раньше конца;
 * - первый платёж, если задан, положителен (пустое поле — отсутствие записи,
 *   а не платёж на ноль).
 *
 * Модуль не импортирует React и не обращается к базе: это чистые схемы,
 * которые проверяются в тестах без устройства.
 */

import { z } from 'zod';

import { isDateOnly } from '@/lib/dates';
import {
  ADDRESS_LABELS,
  CUSTOMER_TYPES,
  EXPENSE_CATEGORIES,
  FULFILLMENTS,
  PAYMENT_METHODS,
  UNITS,
} from '../schema';
import type {
  AddressLabel,
  CustomerType,
  ExpenseCategory,
  Fulfillment,
  OrderStatus,
  PaymentMethod,
  Unit,
} from '../schema';
import { ORDER_STATUSES } from '@/domain/orderStatus';

/** Сумма в копейках: целое безопасное число. */
const kopecks = z
  .number()
  .refine((value) => Number.isSafeInteger(value), { message: 'Сумма должна быть целым числом' });

/** Неотрицательная сумма в копейках. */
const nonNegativeKopecks = kopecks.refine((value) => value >= 0, {
  message: 'Сумма не может быть отрицательной',
});

/** Положительная сумма в копейках. */
const positiveKopecks = kopecks.refine((value) => value > 0, {
  message: 'Сумма должна быть больше нуля',
});

/** Календарная дата `YYYY-MM-DD` существующего дня. */
const dateOnly = z.string().refine(isDateOnly, { message: 'Некорректная календарная дата' });

/** Время суток `HH:mm`. */
const timeOfDay = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, { message: 'Время должно быть в формате HH:mm' });

/**
 * Необязательное время напоминания `HH:mm` (правка №15 EDIT-20). Пусто/`null`
 * после обрезки нормализуется в `null` — «использовать дефолт домена 12:00»;
 * невалидный формат отклоняется; отсутствие ключа — «не менять/не задавать».
 */
const reminderTimeField = z
  .union([z.string(), z.null()])
  .transform((value) => {
    if (value === null) return null;
    const trimmed = value.trim();
    return trimmed === '' ? null : trimmed;
  })
  .pipe(timeOfDay.nullable());

/** Момент времени ISO-8601 UTC. */
const isoDateTime = z.string().refine((value) => !Number.isNaN(Date.parse(value)), {
  message: 'Момент времени должен быть в формате ISO-8601',
});

/**
 * Необязательное текстовое поле: обрезает пробелы и трактует пустую строку
 * как отсутствие значения (`null`). Так в базе не появляются пустые строки
 * вместо `NULL`, а «очистить поле» и «не задавать поле» различимы:
 * `null`/`''` — очистить, отсутствие ключа — не трогать (в схемах обновления).
 */
const nullableText = z.union([z.string(), z.null()]).transform((value) => {
  if (value === null) return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
});

/** Статус заказа: известное значение из домена. */
export const orderStatusSchema = z.enum(
  ORDER_STATUSES as unknown as [OrderStatus, ...OrderStatus[]],
);

/** Способ получения. */
export const fulfillmentSchema = z.enum(FULFILLMENTS as unknown as [Fulfillment, ...Fulfillment[]]);

/** Способ оплаты. */
export const paymentMethodSchema = z.enum(
  PAYMENT_METHODS as unknown as [PaymentMethod, ...PaymentMethod[]],
);

/** Единица измерения. */
export const unitSchema = z.enum(UNITS as unknown as [Unit, ...Unit[]]);

/**
 * Позиция заказа на входе создания.
 *
 * `unitCost` — ручная себестоимость за единицу (этап 3, §7 `STAGE-3-CLIENTS.md`):
 * неотрицательные целые копейки, отсутствие — 0. Репозиторий сохраняет её
 * в `order_items.unit_cost` и складывает в `orders.cost_snapshot` тем же
 * целочисленным способом, что и [`itemsCostKopecks()`](../../domain/margin.ts:94).
 */
export const createOrderItemSchema = z.object({
  productId: z.string().min(1).nullish(),
  name: z.string().trim().min(1, { message: 'Название позиции обязательно' }),
  qty: z.number().refine((value) => Number.isFinite(value) && value > 0, {
    message: 'Количество должно быть больше нуля',
  }),
  unit: unitSchema,
  unitPrice: nonNegativeKopecks,
  unitCost: nonNegativeKopecks.nullish(),
});

/** Платёж на входе создания или доплаты. */
export const addPaymentSchema = z.object({
  amount: positiveKopecks,
  paidAt: isoDateTime,
  method: paymentMethodSchema,
  note: z.string().nullish(),
});

/** Данные доставки. Для самовывоза передаются `undefined` либо очищаются репозиторием. */
export const deliverySchema = z.object({
  /**
   * Ссылка на сохранённый адрес клиента. Необязательна: адрес можно ввести
   * вручную, и тогда снимком остаётся только текст (решение №9).
   */
  addressId: z.string().min(1).nullish(),
  addressText: z.string().trim().min(1, { message: 'Адрес доставки обязателен' }),
  windowFrom: timeOfDay.nullish(),
  windowTo: timeOfDay.nullish(),
  cost: nonNegativeKopecks.nullish(),
});

/** Вход создания заказа. */
export const createOrderSchema = z
  .object({
    clientId: z.string().min(1, { message: 'Клиент обязателен' }),
    items: z.array(createOrderItemSchema).min(1, { message: 'Нужна хотя бы одна позиция' }),
    dueDate: dateOnly,
    dueTime: timeOfDay.nullish(),
    fulfillment: fulfillmentSchema,
    delivery: deliverySchema.nullish(),
    discount: nonNegativeKopecks.nullish(),
    /**
     * Необязательный повод (решение №7): свободный текст. Пустое после
     * обрезки значение сводится к `null` и как повод не сохраняется.
     */
    reason: nullableText.nullish(),
    note: z.string().nullish(),
    /**
     * Время напоминания `HH:mm` (правка №15 EDIT-20); отсутствие — не задано
     * (домен подставит дефолт 12:00). Новый заказ напоминание не включает.
     */
    reminderTime: reminderTimeField.optional(),
    prepayment: addPaymentSchema.nullish(),
  })
  .superRefine((value, ctx) => {
    // `nullish` допускает `null`; для единообразия сводим его к `undefined`.
    const delivery = value.delivery ?? undefined;

    // Для доставки нужен непустой адрес: отсутствие блока или пустая строка —
    // это не «доставка без адреса», а ошибка ввода.
    if (value.fulfillment === 'delivery' && delivery === undefined) {
      ctx.addIssue({ code: 'custom', path: ['delivery'], message: 'Для доставки нужен адрес' });
    }

    if (delivery !== undefined && value.fulfillment === 'delivery') {
      const from = delivery.windowFrom ?? undefined;
      const to = delivery.windowTo ?? undefined;

      // Окно либо целиком отсутствует, либо обе границы заданы и начало раньше конца.
      if ((from === undefined) !== (to === undefined)) {
        ctx.addIssue({
          code: 'custom',
          path: ['delivery'],
          message: 'Задайте обе границы окна доставки или ни одной',
        });
      } else if (from !== undefined && to !== undefined && from >= to) {
        ctx.addIssue({
          code: 'custom',
          path: ['delivery'],
          message: 'Начало окна доставки должно быть раньше конца',
        });
      }
    }

    // Скидка от 0 до суммы позиций, посчитанной доменными примитивами.
    const discount = value.discount ?? 0;
    const itemsAmount = value.items.reduce<number>((total, item) => {
      return total + Math.round(item.qty * item.unitPrice);
    }, 0);

    if (discount > itemsAmount) {
      ctx.addIssue({
        code: 'custom',
        path: ['discount'],
        message: 'Скидка не может превышать сумму позиций',
      });
    }
  });

/**
 * Вход обновления заказа: отсутствующий ключ означает «не менять».
 *
 * По образцу [`updateClientSchema`](validation.ts:228): каждое поле
 * необязательно. Кросс-полевые инварианты (скидка ≤ суммы позиций, непустой
 * адрес для доставки, окно целиком или отсутствует, начало раньше конца) здесь
 * **не дублируются**: репозиторий собирает полное состояние «текущее + патч» и
 * проверяет его тем же [`createOrderSchema`](validation.ts:139), чтобы не завести
 * вторую копию правил.
 */
export const updateOrderSchema = z.object({
  items: z
    .array(createOrderItemSchema)
    .min(1, { message: 'Нужна хотя бы одна позиция' })
    .optional(),
  dueDate: dateOnly.optional(),
  dueTime: timeOfDay.nullish(),
  fulfillment: fulfillmentSchema.optional(),
  delivery: deliverySchema.nullish(),
  discount: nonNegativeKopecks.nullish(),
  reason: nullableText.nullish(),
  note: z.string().nullish(),
  // Правка №6: per-order настройки напоминаний. Тривиальные поля заказа, они
  // не входят в кросс-полевые инварианты `createOrderSchema`, поэтому
  // валидируются здесь локально. Правила полей совпадают с
  // [`updateClientSignificantDateSchema`](validation.ts:347).
  reminderEnabled: z.boolean().optional(),
  reminderDaysBefore: z
    .number()
    .int()
    .min(0, { message: 'Дней до напоминания не может быть отрицательным' })
    .optional(),
  /** Время напоминания `HH:mm` (правка №15 EDIT-20); отсутствие — не менять. */
  reminderTime: reminderTimeField.optional(),
});

/** Вход смены статуса. */
export const changeStatusSchema = z.object({
  to: orderStatusSchema,
  expectedStatus: orderStatusSchema,
  acknowledgedBalance: z.object({ paid: nonNegativeKopecks, due: nonNegativeKopecks }).nullish(),
});

/** Тип клиента: физлицо / юрлицо. */
export const customerTypeSchema = z.enum(
  CUSTOMER_TYPES as unknown as [CustomerType, ...CustomerType[]],
);

/** Метка сохранённого адреса. */
export const addressLabelSchema = z.enum(
  ADDRESS_LABELS as unknown as [AddressLabel, ...AddressLabel[]],
);

/** Вход создания клиента. */
export const createClientSchema = z.object({
  name: z.string().trim().min(1, { message: 'Имя клиента обязательно' }),
  phone: z.string().trim().min(1).nullish(),
  customerType: customerTypeSchema.optional().default('individual'),
  note: nullableText.optional().default(null),
  tags: z.array(z.string().trim().min(1)).optional().default([]),
});

/** Вход обновления клиента: отсутствующий ключ означает «не менять». */
export const updateClientSchema = z.object({
  name: z.string().trim().min(1, { message: 'Имя клиента обязательно' }).optional(),
  customerType: customerTypeSchema.optional(),
  note: nullableText.optional(),
  tags: z.array(z.string().trim().min(1)).optional(),
});

/** Телефон клиента на входе создания. */
export const clientPhoneSchema = z.object({
  phone: z.string().trim().min(1, { message: 'Телефон обязателен' }),
  isPreferred: z.boolean().optional().default(false),
  position: z.number().int().min(0).optional(),
});

/** Телефон на входе обновления. */
export const updateClientPhoneSchema = z.object({
  phone: z.string().trim().min(1, { message: 'Телефон обязателен' }).optional(),
  isPreferred: z.boolean().optional(),
  position: z.number().int().min(0).optional(),
});

/**
 * Социальная сеть или текстовый контакт клиента.
 *
 * Ссылка необязательна (текстовый контакт), но если задана — обязана быть
 * `http`/`https`: открываем только валидные ссылки (§3). Свободная запись
 * должна нести хотя бы название площадки или ссылку.
 */
export const clientSocialSchema = z
  .object({
    platform: z.string().trim().optional().default(''),
    url: z.string().trim().nullish(),
  })
  .superRefine((value, ctx) => {
    const url = value.url ?? '';
    const platform = value.platform ?? '';
    if (url !== '' && !/^https?:\/\//i.test(url)) {
      ctx.addIssue({
        code: 'custom',
        path: ['url'],
        message: 'Ссылка должна начинаться с http:// или https://',
      });
    }
    if (url === '' && platform === '') {
      ctx.addIssue({
        code: 'custom',
        path: ['platform'],
        message: 'Нужно название площадки или ссылка',
      });
    }
  });

/** Социальная сеть на входе обновления. */
export const updateClientSocialSchema = z
  .object({
    platform: z.string().trim().optional(),
    url: z.string().trim().nullish(),
  })
  .superRefine((value, ctx) => {
    const url = value.url ?? null;
    if (url !== null && url !== '' && !/^https?:\/\//i.test(url)) {
      ctx.addIssue({
        code: 'custom',
        path: ['url'],
        message: 'Ссылка должна начинаться с http:// или https://',
      });
    }
  });

/**
 * Идентификаторы запланированных уведомлений (`notification_ids`).
 *
 * Общий массив для служебных колонок, хранящих UUID уведомлений ОС:
 * `client_significant_dates.notification_ids` (этап 3) и
 * `orders.notification_ids` (этап 6, §8.1). Пустой массив — валидное
 * значение: у заказа (даты) просто нет запланированных напоминаний.
 */
export const notificationIdsSchema = z.array(z.string().min(1)).default([]);

/** Значимая дата клиента на входе создания. */
export const clientSignificantDateSchema = z.object({
  title: z.string().trim().min(1, { message: 'Название даты обязательно' }),
  date: dateOnly,
  isAnnual: z.boolean().optional().default(false),
  reminderEnabled: z.boolean().optional().default(false),
  reminderDaysBefore: z
    .number()
    .int()
    .min(0, { message: 'Дней до напоминания не может быть отрицательным' })
    .optional()
    .default(0),
  notificationIds: z.array(z.string().min(1)).optional().default([]),
});

/**
 * Дата выходного дня календаря на входе (правка №2 EDIT-7, блок D).
 *
 * Схема с обрезкой пробелов: вход нормализуется к каноническому `YYYY-MM-DD`
 * до проверки существования дня. Это ключ нормализации справочника выходных —
 * одна и та же дата с разными пробелами не создаёт вторую строку.
 */
export const calendarHolidayDateSchema = z
  .string()
  .trim()
  .refine(isDateOnly, { message: 'Некорректная календарная дата' });

/** Выходной день на входе: конкретная дата и необязательная заметка. */
export const calendarHolidaySchema = z.object({
  date: calendarHolidayDateSchema,
  note: nullableText.nullish(),
});

/** Значимая дата на входе обновления. */
export const updateClientSignificantDateSchema = z.object({
  title: z.string().trim().min(1, { message: 'Название даты обязательно' }).optional(),
  date: dateOnly.optional(),
  isAnnual: z.boolean().optional(),
  reminderEnabled: z.boolean().optional(),
  reminderDaysBefore: z
    .number()
    .int()
    .min(0, { message: 'Дней до напоминания не может быть отрицательным' })
    .optional(),
  notificationIds: z.array(z.string().min(1)).optional(),
});

/** Адрес клиента на входе создания. */
export const clientAddressSchema = z.object({
  label: addressLabelSchema.optional().default('home'),
  address: z.string().trim().min(1, { message: 'Адрес обязателен' }),
  isDefault: z.boolean().optional().default(false),
  entrance: nullableText.optional().default(null),
  floor: nullableText.optional().default(null),
  intercom: nullableText.optional().default(null),
  comment: nullableText.optional().default(null),
});

/** Адрес на входе обновления. */
export const updateClientAddressSchema = z.object({
  label: addressLabelSchema.optional(),
  address: z.string().trim().min(1, { message: 'Адрес обязателен' }).optional(),
  isDefault: z.boolean().optional(),
  entrance: nullableText.optional(),
  floor: nullableText.optional(),
  intercom: nullableText.optional(),
  comment: nullableText.optional(),
});

/**
 * Текст сохранённого варианта подсказки (повод заказа, название даты).
 * Пустая после обрезки строка вариантом не становится.
 */
export const presetTextSchema = z.string().trim().min(1, { message: 'Текст не может быть пустым' });

/**
 * Вход создания изделия каталога (этап 3, §7 `STAGE-3-CLIENTS.md`).
 *
 * Обязательно только название: категория, фото и описание необязательны, цена
 * по умолчанию 0 копеек. Быстрый выбор мастера заказа использует те же поля,
 * поэтому отказ от них не ломает совместимость. Пустые текстовые значения
 * нормализуются в `null` (`nullableText`), чтобы в базе не было пустых строк.
 */
export const createProductSchema = z.object({
  name: z.string().trim().min(1, { message: 'Название изделия обязательно' }),
  basePrice: nonNegativeKopecks.nullish(),
  category: nullableText.optional().default(null),
  photoUri: nullableText.optional().default(null),
  description: nullableText.optional().default(null),
});

/** Вход обновления изделия: отсутствующий ключ означает «не менять». */
export const updateProductSchema = z.object({
  name: z.string().trim().min(1, { message: 'Название изделия обязательно' }).optional(),
  basePrice: nonNegativeKopecks.optional(),
  category: nullableText.optional(),
  photoUri: nullableText.optional(),
  description: nullableText.optional(),
});

/**
 * Необязательное текстовое поле профиля кондитера.
 *
 * Обрезает пробелы и трактует пустую строку как отсутствие значения: пустой
 * контакт — это не контакт, а его отсутствие. На выходе всегда `string | null`,
 * поэтому в базе не появляются пустые строки вместо `NULL`.
 */
const profileTextField = z.union([z.string(), z.null(), z.undefined()]).transform((value) => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
});

/** Вход сохранения профиля кондитера. Все поля необязательны. */
export const saveConfectionerProfileSchema = z.object({
  name: profileTextField,
  phone: profileTextField,
  additionalContact: profileTextField,
  note: profileTextField,
});

/* ─────────────────────────────────────────────────────────────────────────
 * Ингредиенты и рецепты (этап 4, §5 `plans/STAGE-4-RECIPES.md`)
 *
 * Валидация действует на границе репозитория: экран можно обойти, запись
 * в базу — нет. Инварианты дублируют §5.1/§5.2 — непустое имя, положительная
 * фасовка, неотрицательная цена, отход `0..100`, положительный выход,
 * неотрицательный труд и упаковка, минимум одна строка рецепта.
 * ───────────────────────────────────────────────────────────────────────── */

/** Размер фасовки: положительное конечное число. */
const packSizeSchema = z.number().refine((value) => Number.isFinite(value) && value > 0, {
  message: 'Размер фасовки должен быть больше нуля',
});

/** Положительное конечное количество (для `qty` и `yieldQty`). */
const positiveQuantitySchema = z.number().refine((value) => Number.isFinite(value) && value > 0, {
  message: 'Количество должно быть больше нуля',
});

/** Отход: доля `0..100` включительно, дробная допустима. */
const wastePercentSchema = z
  .number()
  .refine((value) => Number.isFinite(value) && value >= 0 && value <= 100, {
    message: 'Отход должен быть от 0 до 100 процентов',
  });

/** Вход создания ингредиента. `baseUnitPrice` считает репозиторий, не форма. */
export const createIngredientSchema = z.object({
  name: z.string().trim().min(1, { message: 'Название ингредиента обязательно' }),
  unit: unitSchema,
  packPrice: nonNegativeKopecks.optional().default(0),
  packSize: packSizeSchema.optional().default(1),
  supplier: nullableText.optional().default(null),
});

/**
 * Вход обновления ингредиента. Отсутствующий ключ означает «не менять»;
 * `baseUnitPrice` не принимается — его материализует репозиторий.
 */
export const updateIngredientSchema = z.object({
  name: z.string().trim().min(1, { message: 'Название ингредиента обязательно' }).optional(),
  unit: unitSchema.optional(),
  packPrice: nonNegativeKopecks.optional(),
  packSize: packSizeSchema.optional(),
  supplier: nullableText.optional(),
});

/** Новые цена и фасовка для `priceImpact`/`applyPriceChange`. */
export const priceChangeSchema = z.object({
  packPrice: nonNegativeKopecks,
  packSize: packSizeSchema,
});

/** Строка рецепта на входе создания и обновления. */
export const recipeItemSchema = z.object({
  ingredientId: z.string().min(1, { message: 'Ингредиент обязателен' }),
  qty: positiveQuantitySchema,
  unit: unitSchema,
  wastePct: wastePercentSchema.optional().default(0),
});

/** Вход создания рецепта изделия. */
export const createRecipeSchema = z.object({
  productId: z.string().min(1, { message: 'Изделие обязательно' }),
  name: nullableText.optional().default(null),
  yieldQty: positiveQuantitySchema.optional().default(1),
  yieldUnit: unitSchema.optional().default('pcs'),
  laborMinutes: z
    .number()
    .refine((value) => Number.isSafeInteger(value) && value >= 0, {
      message: 'Труд не может быть отрицательным',
    })
    .optional()
    .default(0),
  note: nullableText.optional().default(null),
  items: z.array(recipeItemSchema).min(1, { message: 'Нужна хотя бы одна строка рецепта' }),
});

/**
 * Вход обновления рецепта: всё, кроме `productId` (рецепт переносится между
 * изделиями отдельно, через архив и создание нового). `items` заменяет набор
 * строк целиком.
 */
export const updateRecipeSchema = z.object({
  name: nullableText.optional(),
  yieldQty: positiveQuantitySchema.optional(),
  yieldUnit: unitSchema.optional(),
  laborMinutes: z
    .number()
    .refine((value) => Number.isSafeInteger(value) && value >= 0, {
      message: 'Труд не может быть отрицательным',
    })
    .optional(),
  note: nullableText.optional(),
  items: z
    .array(recipeItemSchema)
    .min(1, { message: 'Нужна хотя бы одна строка рецепта' })
    .optional(),
});

/** Вход предпросмотра себестоимости без записи (`costOf`). */
export const recipeCostSchema = z.object({
  yieldQty: positiveQuantitySchema,
  laborMinutes: z
    .number()
    .refine((value) => Number.isSafeInteger(value) && value >= 0, {
      message: 'Труд не может быть отрицательным',
    })
    .optional()
    .default(0),
  items: z.array(recipeItemSchema).min(1, { message: 'Нужна хотя бы одна строка рецепта' }),
});

/* ─────────────────────────────────────────────────────────────────────────
 * Расходы (этап 5, §5.1 `plans/STAGE-5-FINANCE.md`)
 *
 * Валидация действует на границе репозитория: экран можно обойти, запись
 * в базу — нет. Инварианты §5.1: категория — из `EXPENSE_CATEGORIES`,
 * сумма — неотрицательные целые копейки, дата — календарный день,
 * `orderId` пустой строкой нормализуется в отсутствие (`null`).
 * ───────────────────────────────────────────────────────────────────────── */

/** Категория расхода: известное значение из перечисления. */
export const expenseCategorySchema = z.enum(
  EXPENSE_CATEGORIES as unknown as [ExpenseCategory, ...ExpenseCategory[]],
);

/**
 * Ссылка на заказ: необязательна, пустая строка и `undefined` — общий расход
 * периода (репозиторий нормализует в `null`, проверяя существование заказа).
 */
const expenseOrderId = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((value) => (typeof value === 'string' && value.trim() !== '' ? value.trim() : null));

/** Вход создания расхода. */
export const createExpenseSchema = z.object({
  date: dateOnly,
  category: expenseCategorySchema,
  amount: nonNegativeKopecks,
  note: nullableText.optional().default(null),
  orderId: expenseOrderId.optional().default(null),
});

/** Вход обновления расхода: отсутствующий ключ означает «не менять». */
export const updateExpenseSchema = z.object({
  date: dateOnly.optional(),
  category: expenseCategorySchema.optional(),
  amount: nonNegativeKopecks.optional(),
  note: nullableText.optional(),
  orderId: expenseOrderId.optional(),
});

export type CreateExpenseParsed = z.output<typeof createExpenseSchema>;
export type UpdateExpenseParsed = z.output<typeof updateExpenseSchema>;

export type CreateIngredientParsed = z.output<typeof createIngredientSchema>;
export type UpdateIngredientParsed = z.output<typeof updateIngredientSchema>;
export type PriceChangeParsed = z.output<typeof priceChangeSchema>;
export type RecipeItemParsed = z.output<typeof recipeItemSchema>;
export type CreateRecipeParsed = z.output<typeof createRecipeSchema>;
export type UpdateRecipeParsed = z.output<typeof updateRecipeSchema>;
export type RecipeCostParsed = z.output<typeof recipeCostSchema>;

export type CreateOrderSchemaInput = z.input<typeof createOrderSchema>;
export type CreateOrderParsed = z.output<typeof createOrderSchema>;
export type UpdateOrderParsed = z.output<typeof updateOrderSchema>;
export type AddPaymentParsed = z.output<typeof addPaymentSchema>;
export type ChangeStatusParsed = z.output<typeof changeStatusSchema>;
