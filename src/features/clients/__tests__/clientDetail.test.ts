/**
 * Тесты представлений карточки клиента (§3–§5 `plans/STAGE-3-CLIENTS.md`).
 *
 * Проверяются правила показа: какие ссылки безопасно открывать, как строится
 * подпись ближайшего вхождения значимой даты и когда напоминание действительно
 * сработает. Модуль чисто презентационный, поэтому проверяется без устройства.
 */

import type { ClientSignificantDateView } from '@/data/repositories/clients';

import {
  DATE_REPEAT_LABELS,
  isHttpUrl,
  occurrenceLabel,
  phoneHref,
  significantDateReminder,
  socialHref,
} from '../clientDetail';

const TODAY = '2026-12-10';

describe('контакты: ссылки', () => {
  it('разрешает открывать только http/https', () => {
    expect(isHttpUrl('https://t.me/maria')).toBe(true);
    expect(isHttpUrl('http://maria.ru')).toBe(true);
    expect(isHttpUrl('HTTPS://maria.ru')).toBe(true);
    expect(isHttpUrl('maria.ru')).toBe(false);
    expect(isHttpUrl('javascript:alert(1)')).toBe(false);
    expect(isHttpUrl(null)).toBe(false);
  });

  it('текстовый контакт не превращается в ссылку', () => {
    expect(socialHref({ url: null })).toBeNull();
    expect(socialHref({ url: 'Телеграм @maria' })).toBeNull();
    expect(socialHref({ url: 'https://t.me/maria' })).toBe('https://t.me/maria');
  });

  it('собирает tel: только из цифр с ведущим плюсом', () => {
    expect(phoneHref('+7 913 555-01-01')).toBe('tel:+79135550101');
    expect(phoneHref('(391) 555-02-02')).toBe('tel:3915550202');
    expect(phoneHref('   ')).toBeNull();
    expect(phoneHref('—')).toBeNull();
  });
});

describe('значимые даты: ближайшее вхождение', () => {
  it('для разовой даты в прошлом честно говорит «Прошло»', () => {
    expect(occurrenceLabel('2026-01-01', false, TODAY)).toMatchObject({
      isPast: true,
      label: 'Прошло',
    });
  });

  it('разовая дата на сегодня и завтра', () => {
    expect(occurrenceLabel(TODAY, false, TODAY).label).toBe('Сегодня');
    expect(occurrenceLabel('2026-12-11', false, TODAY).label).toBe('Завтра');
  });

  it('ежегодная дата берёт вхождение следующего года, если этот уже прошёл', () => {
    const result = occurrenceLabel('1990-05-20', true, TODAY);
    expect(result.occurrence).toBe('2027-05-20');
    expect(result.isPast).toBe(false);
  });

  it('29 февраля в невисокосный год отмечается 28 февраля', () => {
    const result = occurrenceLabel('1992-02-29', true, '2026-01-10');
    expect(result.occurrence).toBe('2026-02-28');
  });

  it('некорректная дата не ломает карточку', () => {
    expect(occurrenceLabel('', true, TODAY).label).toBe('Дата не указана');
  });
});

describe('значимые даты: напоминание', () => {
  /** Запись значимой даты с дефолтами. */
  function record(overrides: Partial<ClientSignificantDateView> = {}): ClientSignificantDateView {
    return {
      id: 'd1',
      title: 'День рождения',
      date: '1990-05-20',
      isAnnual: true,
      reminderEnabled: false,
      reminderDaysBefore: 0,
      notificationIds: [],
      ...overrides,
    };
  }

  it('выключенное напоминание явно об этом сообщает', () => {
    const view = significantDateReminder(record(), TODAY);
    expect(view).toMatchObject({ enabled: false, willNotify: false });
    expect(view.label).toBe('Напоминание выключено');
  });

  it('включённое напоминание для ежегодной даты сработает', () => {
    const view = significantDateReminder(
      record({ reminderEnabled: true, reminderDaysBefore: 3 }),
      TODAY,
    );
    expect(view.willNotify).toBe(true);
    expect(view.enabled).toBe(true);
    expect(view.label).toContain('каждый год');
  });

  it('разовое событие в прошлом не планируется задним числом', () => {
    const view = significantDateReminder(
      record({ date: '2026-01-01', isAnnual: false, reminderEnabled: true }),
      TODAY,
    );
    expect(view.willNotify).toBe(false);
    expect(view.enabled).toBe(true);
    expect(view.label).toBe('Напоминание не сработает: день уже прошёл');
  });

  it('подписи повторения заданы словами человека', () => {
    expect(DATE_REPEAT_LABELS.annual).toBe('Каждый год');
    expect(DATE_REPEAT_LABELS.once).toBe('Один раз');
  });
});
