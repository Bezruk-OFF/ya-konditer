/**
 * Чистые представления карточки клиента (§3–§5 `plans/STAGE-3-CLIENTS.md`).
 *
 * Здесь живут только правила показа, которые нельзя проверить глазами в
 * компоненте: какие ссылки безопасно открывать, когда контакт показывается как
 * текст, какое ближайшее вхождение у значимой даты и будет ли напоминание
 * фактически запланировано.
 *
 * Модуль не знает ни о React, ни о базе и не дублирует домен: вхождения и
 * дату напоминания считают [`significantDates`](../../domain/significantDates.ts)
 * и [`reminders`](reminders.ts). Разрешено открывать только `http`/`https`
 * (§3): иначе строка показывается как текст и не становится ссылкой.
 */

import type { ClientSignificantDateView, ClientSocialView } from '@/data/repositories/clients';
import { nextAnnualOccurrence } from '@/domain/significantDates';
import { daysUntil, formatLongDate, isDateOnly } from '@/lib/dates';
import type { DateOnly } from '@/lib/dates';

import { reminderDateFor } from './reminders';
import type { ReminderSource } from './reminders';

/** Разрешена ли ссылка `http`/`https`. Единственное место этого правила в UI. */
export function isHttpUrl(value: string | null | undefined): boolean {
  return /^https?:\/\//i.test((value ?? '').trim());
}

/** Ссылка соцсети для открытия либо `null`, если это текстовый контакт. */
export function socialHref(social: Pick<ClientSocialView, 'url'>): string | null {
  const url = (social.url ?? '').trim();
  return isHttpUrl(url) ? url : null;
}

/**
 * Ссылка для звонка по телефону.
 *
 * `tel:` принимает цифры и ведущий «плюс»; пробелы, скобки и дефисы убираем,
 * чтобы строка не сломалась на части устройств.
 */
export function phoneHref(phone: string): string | null {
  const trimmed = (phone ?? '').trim();
  if (trimmed === '') return null;

  const plus = trimmed.startsWith('+') ? '+' : '';
  const digits = trimmed.replace(/\D+/g, '');
  return digits === '' ? null : `tel:${plus}${digits}`;
}

/**
 * Подпись ближайшего вхождения значимой даты.
 *
 * Ежегодная дата всегда имеет будущее вхождение (§5), поэтому «просрочено»
 * для неё невозможно. Разовая дата может быть в прошлом — тогда честно
 * говорим «Прошло», а не переиспользуем формулировки срока заказа.
 */
export function occurrenceLabel(
  date: DateOnly,
  isAnnual: boolean,
  today: DateOnly,
): { occurrence: DateOnly | null; isPast: boolean; label: string } {
  if (!isDateOnly(date)) {
    return { occurrence: null, isPast: false, label: 'Дата не указана' };
  }

  if (!isAnnual) {
    const delta = daysUntil(date, today);
    if (delta < 0) return { occurrence: date, isPast: true, label: 'Прошло' };
    if (delta === 0) return { occurrence: date, isPast: false, label: 'Сегодня' };
    if (delta === 1) return { occurrence: date, isPast: false, label: 'Завтра' };
    if (delta <= 7) return { occurrence: date, isPast: false, label: `Через ${delta} дн.` };
    return { occurrence: date, isPast: false, label: formatLongDate(date) };
  }

  const occurrence = nextAnnualOccurrence(date, today);
  if (occurrence === null) return { occurrence: null, isPast: false, label: 'Дата не указана' };

  const delta = daysUntil(occurrence, today);
  if (delta === 0) return { occurrence, isPast: false, label: 'Сегодня' };
  if (delta === 1) return { occurrence, isPast: false, label: 'Завтра' };
  if (delta <= 7) return { occurrence, isPast: false, label: `Через ${delta} дн.` };
  return { occurrence, isPast: false, label: formatLongDate(occurrence) };
}

/** Состояние напоминания значимой даты. */
export interface SignificantDateReminderView {
  /** Запланировано ли уведомление по правилам §5 (проверено чистой логикой). */
  willNotify: boolean;
  /** Показывать ли переключатель включённым. */
  enabled: boolean;
  /** Понятная подпись состояния для карточки. */
  label: string;
}

/** Собирает состояние напоминания: включено, запланировано и когда сработает. */
export function significantDateReminder(
  record: ClientSignificantDateView,
  today: DateOnly,
): SignificantDateReminderView {
  const source: ReminderSource = {
    id: record.id,
    clientId: '',
    clientName: '',
    title: record.title,
    date: record.date,
    isAnnual: record.isAnnual,
    reminderEnabled: record.reminderEnabled,
    reminderDaysBefore: record.reminderDaysBefore,
  };

  if (!record.reminderEnabled) {
    return { willNotify: false, enabled: false, label: 'Напоминание выключено' };
  }

  const reminderDate = reminderDateFor(source, today);
  if (reminderDate === null) {
    return {
      willNotify: false,
      enabled: true,
      label: 'Напоминание не сработает: день уже прошёл',
    };
  }

  const delta = daysUntil(reminderDate, today);
  const when = delta === 0 ? 'сегодня' : delta === 1 ? 'завтра' : `${formatLongDate(reminderDate)}`;

  return {
    willNotify: true,
    enabled: true,
    label: record.isAnnual ? `Напомним ${when} — каждый год` : `Напомним ${when}`,
  };
}

/** Подписи формата повторения значимой даты. */
export const DATE_REPEAT_LABELS = {
  annual: 'Каждый год',
  once: 'Один раз',
} as const;
