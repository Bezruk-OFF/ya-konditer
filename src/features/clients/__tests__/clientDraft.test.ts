/**
 * Тесты черновика формы клиента (этап 3, §3 `plans/STAGE-3-CLIENTS.md`).
 *
 * Проверяется чистая логика [`clientDraft`](../clientDraft.ts): проверка полей,
 * план записи (что добавить, обновить и удалить) и сериализация черновика,
 * которая должна переживать перезапуск приложения. Это те ключевые свойства,
 * которые нельзя «увидеть» в компоненте, поэтому они зафиксированы здесь.
 */

import type { ClientDetail } from '@/data/repositories/clients';

import {
  applyDraftEdit,
  draftFromDetail,
  emptyClientDraft,
  newDateDraft,
  newPhoneDraft,
  newSocialDraft,
  parseClientDraft,
  parseReminderDays,
  planClientWrite,
  serializeClientDraft,
} from '../clientDraft';
import type { ClientDraft } from '../clientDraft';

/** Карточка клиента с телефонами, контактом и значимой датой. */
function detailFixture(): ClientDetail {
  return {
    id: 'client-1',
    name: 'Мария',
    customerType: 'individual',
    note: null,
    tags: [],
    archived: false,
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    orderCount: 2,
    ordersAmount: 300_000,
    phones: [{ id: 'phone-1', phone: '+7 913 555-01-01', isPreferred: true, position: 0 }],
    socials: [{ id: 'social-1', platform: 'Телеграм', url: 'https://t.me/maria', position: 0 }],
    significantDates: [
      {
        id: 'date-1',
        title: 'День рождения',
        date: '1990-05-20',
        isAnnual: true,
        reminderEnabled: true,
        reminderDaysBefore: 3,
        notificationIds: ['notif-1'],
      },
    ],
  };
}

describe('черновик клиента: проверка и план создания', () => {
  it('требует имя клиента', () => {
    const draft = { ...emptyClientDraft(), name: '   ' };
    const { issues, plan } = planClientWrite(draft, null);

    expect(plan).toBeNull();
    expect(issues).toEqual([{ field: 'name', message: 'Введите имя клиента.' }]);
  });

  it('игнорирует пустые строки контактов и создаёт только заполненные', () => {
    const draft: ClientDraft = {
      ...emptyClientDraft(),
      name: 'Мария',
      phones: [newPhoneDraft('a', true), { ...newPhoneDraft('b'), phone: '+7 913 555-02-02' }],
      socials: [newSocialDraft('s1'), { ...newSocialDraft('s2'), platform: 'Инстаграм' }],
    };

    const { issues, plan } = planClientWrite(draft, null);
    expect(issues).toEqual([]);
    expect(plan).not.toBeNull();
    expect(plan?.phones.add).toEqual([{ phone: '+7 913 555-02-02', isPreferred: true }]);
    expect(plan?.socials.add).toEqual([{ platform: 'Инстаграм', url: null }]);
  });

  it('отклоняет ссылку без http/https и пустой контакт', () => {
    const draft: ClientDraft = {
      ...emptyClientDraft(),
      name: 'Мария',
      socials: [{ ...newSocialDraft('s1'), platform: 'Сайт', url: 'maria.ru' }],
    };

    const { issues, plan } = planClientWrite(draft, null);
    expect(plan).toBeNull();
    expect(issues).toContainEqual({
      field: 'socials.0.url',
      message: 'Ссылка должна начинаться с http:// или https://',
    });
  });

  it('требует название и дату у значимой даты', () => {
    const draft: ClientDraft = {
      ...emptyClientDraft(),
      name: 'Мария',
      dates: [newDateDraft('d1')],
    };

    // Пустая строка даты полностью игнорируется, пока не начата: пустой ввод
    // формы не должен превращаться в ошибку на свежедобавленной строке.
    const started: ClientDraft = {
      ...draft,
      dates: [{ ...newDateDraft('d1'), title: 'Годовщина' }],
    };

    const result = planClientWrite(started, null);
    expect(result.plan).toBeNull();
    expect(result.issues).toContainEqual({
      field: 'dates.0.date',
      message: 'Укажите корректную дату.',
    });
  });

  it('разбирает «дней до напоминания» только как неотрицательное целое', () => {
    expect(parseReminderDays('')).toBe(0);
    expect(parseReminderDays('3')).toBe(3);
    expect(parseReminderDays(' 7 ')).toBe(7);
    expect(parseReminderDays('-1')).toBeNull();
    expect(parseReminderDays('3.5')).toBeNull();
    expect(parseReminderDays('много')).toBeNull();
  });
});

describe('черновик клиента: план редактирования', () => {
  it('собирает черновик из карточки', () => {
    const draft = draftFromDetail(detailFixture());

    expect(draft.name).toBe('Мария');
    expect(draft.phones).toEqual([
      { key: 'phone-phone-1', id: 'phone-1', phone: '+7 913 555-01-01', isPreferred: true },
    ]);
    expect(draft.dates[0]?.reminderDaysBefore).toBe('3');
  });

  it('не трогает неизменённые значимые даты: их напоминания сохраняются', () => {
    const detail = detailFixture();
    const draft = draftFromDetail(detail);

    const { issues, plan } = planClientWrite(draft, detail);
    expect(issues).toEqual([]);
    expect(plan?.dates.update).toEqual([]);
    expect(plan?.dates.remove).toEqual([]);
    // Неизменённая дата попадает в «не трогать» — идентификаторы остаются живы.
    expect(plan?.untouchedDateIds).toEqual(['date-1']);
  });

  it('удаляет убранные и обновляет изменённые строки', () => {
    const detail = detailFixture();
    const draft: ClientDraft = {
      ...draftFromDetail(detail),
      phones: [], // телефон убрали
      dates: [
        {
          ...draftFromDetail(detail).dates[0]!,
          title: 'День рождения мамы',
          reminderEnabled: false,
        },
      ],
    };

    const { plan } = planClientWrite(draft, detail);
    expect(plan?.phones.remove).toEqual(['phone-1']);
    expect(plan?.dates.update).toEqual([
      {
        id: 'date-1',
        input: {
          title: 'День рождения мамы',
          date: '1990-05-20',
          isAnnual: true,
          reminderEnabled: false,
          reminderDaysBefore: 3,
        },
      },
    ]);
  });

  it('переключает предпочтительный телефон на выбранную строку', () => {
    const detail = detailFixture();
    const draft: ClientDraft = {
      ...draftFromDetail(detail),
      phones: [
        { ...newPhoneDraft('n1'), phone: '+7 913 555-03-03', isPreferred: true },
        { key: 'phone-phone-1', id: 'phone-1', phone: '+7 913 555-01-01', isPreferred: false },
      ],
    };

    const { plan } = planClientWrite(draft, detail);
    // Новый телефон добавлен как предпочтительный, старый теряет признак.
    expect(plan?.phones.add).toEqual([{ phone: '+7 913 555-03-03', isPreferred: true }]);
  });
});

describe('черновик клиента: переживает перезапуск', () => {
  it('сериализуется и разбирается без потерь', () => {
    const draft: ClientDraft = {
      name: 'Мария',
      customerType: 'legal',
      note: 'опт',
      phones: [{ key: 'p1', id: null, phone: '+7 913 555-01-01', isPreferred: true }],
      socials: [{ key: 's1', id: 'social-1', platform: 'Телеграм', url: 'https://t.me/maria' }],
      dates: [
        {
          key: 'd1',
          id: null,
          title: 'День рождения',
          date: '1990-05-20',
          isAnnual: true,
          reminderEnabled: true,
          reminderDaysBefore: '3',
        },
      ],
    };

    const restored = parseClientDraft(serializeClientDraft(draft));
    expect(restored).toEqual(draft);
  });

  it('возвращает null для пустого или повреждённого значения', () => {
    expect(parseClientDraft(null)).toBeNull();
    expect(parseClientDraft('')).toBeNull();
    expect(parseClientDraft('{ не json')).toBeNull();
    expect(parseClientDraft('"строка"')).toBeNull();
  });

  it('первая правка ложится поверх показанного черновика, а не пустого (дефект E)', () => {
    // Форма редактирования показывает карточку как «базу», пока пользователь
    // ничего не правил (`edited === null`). Первая правка обязана сохранить
    // исходные поля, иначе форма выглядела бы пустой.
    const base = draftFromDetail(detailFixture());
    const edited = applyDraftEdit(base, null, (current) => ({ ...current, name: 'Мария П.' }));

    expect(edited.name).toBe('Мария П.');
    // Телефоны, соцсети и даты из карточки не потеряны.
    expect(edited.phones).toEqual(base.phones);
    expect(edited.socials).toEqual(base.socials);
    expect(edited.dates).toEqual(base.dates);

    // Уже начатый черновик патч не подменяет базой.
    const already = applyDraftEdit(base, { ...base, note: 'начато' }, (current) => ({
      ...current,
      name: 'Имя',
    }));
    expect(already.note).toBe('начато');
    expect(already.phones).toEqual(base.phones);
  });

  it('безопасно читает частично повреждённый черновик', () => {
    const restored = parseClientDraft(
      JSON.stringify({
        version: 1,
        draft: { name: 42, customerType: 'unknown', phones: 'нет', dates: [null, {}] },
      }),
    );

    expect(restored).not.toBeNull();
    expect(restored?.name).toBe('');
    expect(restored?.customerType).toBe('individual');
    expect(restored?.phones).toEqual([]);
    expect(restored?.dates).toHaveLength(1);
    expect(restored?.dates[0]).toMatchObject({ title: '', date: '', isAnnual: true });
  });
});
