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
import { FULFILLMENTS, PAYMENT_METHODS, UNITS } from '../schema';
import type { Fulfillment, OrderStatus, PaymentMethod, Unit } from '../schema';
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

/** Момент времени ISO-8601 UTC. */
const isoDateTime = z.string().refine((value) => !Number.isNaN(Date.parse(value)), {
  message: 'Момент времени должен быть в формате ISO-8601',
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

/** Позиция заказа на входе создания. */
export const createOrderItemSchema = z.object({
  productId: z.string().min(1).nullish(),
  name: z.string().trim().min(1, { message: 'Название позиции обязательно' }),
  qty: z.number().refine((value) => Number.isFinite(value) && value > 0, {
    message: 'Количество должно быть больше нуля',
  }),
  unit: unitSchema,
  unitPrice: nonNegativeKopecks,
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
    note: z.string().nullish(),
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

/** Вход смены статуса. */
export const changeStatusSchema = z.object({
  to: orderStatusSchema,
  expectedStatus: orderStatusSchema,
  acknowledgedBalance: z.object({ paid: nonNegativeKopecks, due: nonNegativeKopecks }).nullish(),
});

/** Вход быстрого создания клиента. */
export const createClientSchema = z.object({
  name: z.string().trim().min(1, { message: 'Имя клиента обязательно' }),
  phone: z.string().trim().min(1).nullish(),
});

/** Вход быстрого создания изделия. */
export const createProductSchema = z.object({
  name: z.string().trim().min(1, { message: 'Название изделия обязательно' }),
  basePrice: nonNegativeKopecks.nullish(),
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

export type CreateOrderSchemaInput = z.input<typeof createOrderSchema>;
export type CreateOrderParsed = z.output<typeof createOrderSchema>;
export type AddPaymentParsed = z.output<typeof addPaymentSchema>;
export type ChangeStatusParsed = z.output<typeof changeStatusSchema>;
