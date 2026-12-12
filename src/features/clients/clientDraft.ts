/**
 * Черновик формы клиента (этап 3, §3 `plans/STAGE-3-CLIENTS.md`).
 *
 * Черновик — это обычные данные: имя, тип, заметка, телефоны, соцсети и
 * значимые даты. Пользователь может закрыть форму, уйти на другой экран или
 * перезапустить приложение — незавершённый ввод не должен пропасть. Поэтому
 * модель отделена от компонента и умеет:
 *
 * - собираться из карточки клиента (`draftFromDetail`);
 * - проверяться без React (`evaluateClientDraft`) — так же, как мастер заказа;
 * - превращать правки в план записи (`planClientWrite`): добавлять,
 *   обновлять и удалять только то, что реально изменилось;
 * - переживать перезапуск: сериализация и разбор JSON (`serializeClientDraft`
 *   / `parseClientDraft`), а хранилище подключает [`clientDraftStorage`](clientDraftStorage.ts).
 *
 * Правило «ровно один предпочтительный телефон» бесплатно достаётся репозиторию,
 * но форма выравнивает набор заранее: план записи помечает предпочтительным
 * ровно одну строку, чтобы состояние не «перескакивало» при сохранении.
 *
 * Никаких фиксированных перечней поводов и названий дат: подсказки приходят
 * из сохранённых вариантов (§10, решения №7–№8).
 */

import type {
  AddSignificantDateInput,
  AddPhoneInput,
  AddSocialInput,
  ClientDetail,
  UpdateClientInput,
  UpdatePhoneInput,
  UpdateSignificantDateInput,
  UpdateSocialInput,
} from '@/data/repositories/clients';
import type { CustomerType } from '@/data/schema';
import { isDateOnly } from '@/lib/dates';
import type { DateOnly } from '@/lib/dates';

/** Строка телефона в форме. */
export interface PhoneDraft {
  /** Локальный ключ строки: у новых строк id нет. */
  key: string;
  /** `id` сохранённой записи либо `null` для новой строки. */
  id: string | null;
  phone: string;
  isPreferred: boolean;
}

/** Строка соцсети/контакта в форме. */
export interface SocialDraft {
  key: string;
  id: string | null;
  platform: string;
  url: string;
}

/** Строка значимой даты в форме. */
export interface DateDraft {
  key: string;
  id: string | null;
  title: string;
  date: DateOnly | '';
  isAnnual: boolean;
  reminderEnabled: boolean;
  /** Дней до события в виде строки: поле ввода, разбор — при проверке. */
  reminderDaysBefore: string;
}

/** Черновик формы клиента. */
export interface ClientDraft {
  name: string;
  customerType: CustomerType;
  note: string;
  phones: PhoneDraft[];
  socials: SocialDraft[];
  dates: DateDraft[];
}

/** Ответ на «нужно ли сохранять»: черновик и снимок совпадают. */
export function emptyClientDraft(): ClientDraft {
  return { name: '', customerType: 'individual', note: '', phones: [], socials: [], dates: [] };
}

/** Создаёт пустую строку телефона. */
export function newPhoneDraft(key: string, isPreferred = false): PhoneDraft {
  return { key, id: null, phone: '', isPreferred };
}

/** Создаёт пустую строку соцсети. */
export function newSocialDraft(key: string): SocialDraft {
  return { key, id: null, platform: '', url: '' };
}

/** Создаёт пустую строку значимой даты. */
export function newDateDraft(key: string): DateDraft {
  return {
    key,
    id: null,
    title: '',
    date: '',
    isAnnual: true,
    reminderEnabled: false,
    reminderDaysBefore: '0',
  };
}

/** Собирает черновик из карточки клиента для формы редактирования. */
export function draftFromDetail(detail: ClientDetail): ClientDraft {
  return {
    name: detail.name,
    customerType: detail.customerType,
    note: detail.note ?? '',
    phones: detail.phones.map((phone) => ({
      key: `phone-${phone.id}`,
      id: phone.id,
      phone: phone.phone,
      isPreferred: phone.isPreferred,
    })),
    socials: detail.socials.map((social) => ({
      key: `social-${social.id}`,
      id: social.id,
      platform: social.platform,
      url: social.url ?? '',
    })),
    dates: detail.significantDates.map((record) => ({
      key: `date-${record.id}`,
      id: record.id,
      title: record.title,
      date: record.date,
      isAnnual: record.isAnnual,
      reminderEnabled: record.reminderEnabled,
      reminderDaysBefore: String(record.reminderDaysBefore),
    })),
  };
}

/**
 * Применяет правку пользователя к черновику, который показывает форма.
 *
 * `edited` — уже начатый черновик (`null`, пока пользователь ничего не менял),
 * `base` — то, что форма показывает до первой правки: сохранённый черновик или
 * карточка клиента. Первая правка обязана лечь поверх `base`: применение патча
 * к пустому черновику потеряло бы имя, телефоны и даты (дефект E).
 */
export function applyDraftEdit(
  base: ClientDraft,
  edited: ClientDraft | null,
  patch: (draft: ClientDraft) => ClientDraft,
): ClientDraft {
  return patch(edited ?? base);
}

/** Ошибка формы: где и что не так. Поле адресуется экраном, текст — человеком. */
export interface DraftIssue {
  field: string;
  message: string;
}

/** Разобранный план записи: что добавить, обновить и удалить. */
export interface ClientWritePlan {
  client: UpdateClientInput;
  phones: {
    add: AddPhoneInput[];
    update: { id: string; input: UpdatePhoneInput }[];
    remove: string[];
  };
  socials: {
    add: AddSocialInput[];
    update: { id: string; input: UpdateSocialInput }[];
    remove: string[];
  };
  dates: {
    add: AddSignificantDateInput[];
    update: { id: string; input: UpdateSignificantDateInput }[];
    remove: string[];
  };
  /** Строки значимых дат, оставшиеся прежними: напоминания не трогаем. */
  untouchedDateIds: string[];
}

/** Непустые строки телефонов: пустые поля формы записи не создают. */
function filledPhones(draft: ClientDraft): PhoneDraft[] {
  return draft.phones.filter((row) => row.phone.trim() !== '');
}

/** Непустые строки соцсетей: строка без названия и ссылки записи не создаёт. */
function filledSocials(draft: ClientDraft): SocialDraft[] {
  return draft.socials.filter((row) => row.platform.trim() !== '' || row.url.trim() !== '');
}

/** Непустые строки дат: название и дата — обязательные части записи. */
function filledDates(draft: ClientDraft): DateDraft[] {
  return draft.dates.filter((row) => row.title.trim() !== '' || row.date !== '');
}

/** Индекс предпочтительной строки: `-1`, если ни одна не помечена. */
function preferredIndex(rows: readonly PhoneDraft[]): number {
  const index = rows.findIndex((row) => row.isPreferred);
  return index >= 0 ? index : rows.length > 0 ? 0 : -1;
}

/** Разбирает «дней до напоминания»: только неотрицательное целое. */
export function parseReminderDays(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === '') return 0;
  if (!/^\d+$/.test(trimmed)) return null;
  const value = Number(trimmed);
  return Number.isSafeInteger(value) ? value : null;
}

/**
 * Проверяет черновик и строит план записи от исходного снимка.
 *
 * `original === null` — создание: тогда добавляются все непустые строки,
 * а обновлять и удалять нечего. При редактировании сравниваем с карточкой,
 * чтобы не затирать записи, которых форма не касалась: так сохраняются
 * идентификаторы напоминаний неизменённых дат (решение №10).
 */
export function planClientWrite(
  draft: ClientDraft,
  original: ClientDetail | null,
): { issues: DraftIssue[]; plan: ClientWritePlan | null } {
  const issues: DraftIssue[] = [];

  const name = draft.name.trim();
  if (name === '') issues.push({ field: 'name', message: 'Введите имя клиента.' });

  const phones = filledPhones(draft);
  const preferred = preferredIndex(phones);
  phones.forEach((row, index) => {
    if (/[^\d\s()+-]/.test(row.phone)) {
      issues.push({
        field: `phones.${index}.phone`,
        message: 'Телефон может содержать только цифры и знаки +, -, скобки.',
      });
    }
  });

  const socials = filledSocials(draft);
  socials.forEach((row, index) => {
    const url = row.url.trim();
    if (url !== '' && !/^https?:\/\//i.test(url)) {
      issues.push({
        field: `socials.${index}.url`,
        message: 'Ссылка должна начинаться с http:// или https://',
      });
    }
    if (row.platform.trim() === '' && url === '') {
      issues.push({
        field: `socials.${index}.platform`,
        message: 'Укажите название площадки или ссылку.',
      });
    }
  });

  const dates = filledDates(draft);
  dates.forEach((row, index) => {
    if (row.title.trim() === '') {
      issues.push({ field: `dates.${index}.title`, message: 'Укажите название даты.' });
    }
    if (!isDateOnly(row.date)) {
      issues.push({ field: `dates.${index}.date`, message: 'Укажите корректную дату.' });
    }
    if (row.reminderEnabled && parseReminderDays(row.reminderDaysBefore) === null) {
      issues.push({
        field: `dates.${index}.reminderDaysBefore`,
        message: 'Дней до напоминания — целое число от 0.',
      });
    }
  });

  if (issues.length > 0) return { issues, plan: null };

  const originalPhones = new Map((original?.phones ?? []).map((row) => [row.id, row]));
  const originalSocials = new Map((original?.socials ?? []).map((row) => [row.id, row]));
  const originalDates = new Map((original?.significantDates ?? []).map((row) => [row.id, row]));

  const keptPhoneIds = new Set(
    phones.map((row) => row.id).filter((id): id is string => id !== null),
  );
  const keptSocialIds = new Set(
    socials.map((row) => row.id).filter((id): id is string => id !== null),
  );
  const keptDateIds = new Set(dates.map((row) => row.id).filter((id): id is string => id !== null));

  const phonePlan: ClientWritePlan['phones'] = { add: [], update: [], remove: [] };
  phones.forEach((row, index) => {
    // Предпочтительным помечаем ровно одну строку: если ни одна не отмечена,
    // первой достаётся признак — инвариант «один предпочтительный» держится.
    const wantPreferred = index === preferred;
    if (row.id === null) {
      phonePlan.add.push({ phone: row.phone.trim(), isPreferred: wantPreferred });
      return;
    }
    const before = originalPhones.get(row.id);
    if (before === undefined) return;
    const changed = before.phone !== row.phone.trim();
    const preferenceChanged = wantPreferred && !before.isPreferred;
    if (changed) phonePlan.update.push({ id: row.id, input: { phone: row.phone.trim() } });
    if (preferenceChanged && !changed) {
      phonePlan.update.push({ id: row.id, input: { isPreferred: true } });
    }
    if (preferenceChanged && changed) {
      phonePlan.update.push({ id: row.id, input: { isPreferred: true } });
    }
  });
  for (const id of originalPhones.keys()) {
    if (!keptPhoneIds.has(id)) phonePlan.remove.push(id);
  }

  const socialPlan: ClientWritePlan['socials'] = { add: [], update: [], remove: [] };
  socials.forEach((row) => {
    const platform = row.platform.trim();
    const url = row.url.trim() === '' ? null : row.url.trim();
    if (row.id === null) {
      socialPlan.add.push({ platform, url });
      return;
    }
    const before = originalSocials.get(row.id);
    if (before === undefined) return;
    if (before.platform !== platform || (before.url ?? '') !== (url ?? '')) {
      socialPlan.update.push({ id: row.id, input: { platform, url } });
    }
  });
  for (const id of originalSocials.keys()) {
    if (!keptSocialIds.has(id)) socialPlan.remove.push(id);
  }

  const datePlan: ClientWritePlan['dates'] = { add: [], update: [], remove: [] };
  const untouchedDateIds: string[] = [];
  dates.forEach((row) => {
    const title = row.title.trim();
    const date = row.date;
    const reminderDaysBefore = parseReminderDays(row.reminderDaysBefore) ?? 0;
    if (!isDateOnly(date)) return;

    if (row.id === null) {
      datePlan.add.push({
        title,
        date,
        isAnnual: row.isAnnual,
        reminderEnabled: row.reminderEnabled,
        reminderDaysBefore,
      });
      return;
    }

    const before = originalDates.get(row.id);
    if (before === undefined) return;
    const changed =
      before.title !== title ||
      before.date !== date ||
      before.isAnnual !== row.isAnnual ||
      before.reminderEnabled !== row.reminderEnabled ||
      before.reminderDaysBefore !== reminderDaysBefore;

    if (changed) {
      datePlan.update.push({
        id: row.id,
        input: {
          title,
          date,
          isAnnual: row.isAnnual,
          reminderEnabled: row.reminderEnabled,
          reminderDaysBefore,
        },
      });
    } else {
      untouchedDateIds.push(row.id);
    }
  });
  for (const id of originalDates.keys()) {
    if (!keptDateIds.has(id)) datePlan.remove.push(id);
  }

  return {
    issues: [],
    plan: {
      client: {
        name,
        customerType: draft.customerType,
        note: draft.note.trim() === '' ? null : draft.note.trim(),
      },
      phones: phonePlan,
      socials: socialPlan,
      dates: datePlan,
      untouchedDateIds,
    },
  };
}

/** Сериализует черновик для долговременного хранения. */
export function serializeClientDraft(draft: ClientDraft): string {
  return JSON.stringify({ version: 1, draft });
}

/** Приводит разобранное значение к строке безопасно для формы. */
function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** Приводит разобранное значение к булеву. */
function asBoolean(value: unknown): boolean {
  return value === true;
}

/** Приводит разобранное значение к массиву объектов. */
function asRows(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value)
    ? value.filter((row): row is Record<string, unknown> => typeof row === 'object' && row !== null)
    : [];
}

/**
 * Разбирает черновик из строки.
 *
 * `null` — если строка пуста или повреждена: форма начнёт с чистого листа,
 * а не покажет «мусор» из старой версии. Все поля читаются со проверкой типа,
 * потому что данные приходят из хранилища, а не из нашей же памяти.
 */
export function parseClientDraft(raw: string | null): ClientDraft | null {
  if (raw === null || raw.trim() === '') return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }

  if (typeof parsed !== 'object' || parsed === null) return null;
  const wrapper = parsed as { draft?: unknown };
  const source = (wrapper.draft ?? parsed) as Record<string, unknown>;
  if (typeof source !== 'object' || source === null) return null;

  const customerType: CustomerType = source.customerType === 'legal' ? 'legal' : 'individual';

  const phones: PhoneDraft[] = asRows(source.phones).map((row, index) => ({
    key: asString(row.key) || `phone-${index}`,
    id: typeof row.id === 'string' ? row.id : null,
    phone: asString(row.phone),
    isPreferred: asBoolean(row.isPreferred),
  }));

  const socials: SocialDraft[] = asRows(source.socials).map((row, index) => ({
    key: asString(row.key) || `social-${index}`,
    id: typeof row.id === 'string' ? row.id : null,
    platform: asString(row.platform),
    url: asString(row.url),
  }));

  const dates: DateDraft[] = asRows(source.dates).map((row, index) => ({
    key: asString(row.key) || `date-${index}`,
    id: typeof row.id === 'string' ? row.id : null,
    title: asString(row.title),
    date: isDateOnly(row.date) ? row.date : '',
    isAnnual: typeof row.date === 'string' ? asBoolean(row.isAnnual) : true,
    reminderEnabled: asBoolean(row.reminderEnabled),
    reminderDaysBefore:
      typeof row.reminderDaysBefore === 'string'
        ? row.reminderDaysBefore
        : typeof row.reminderDaysBefore === 'number'
          ? String(row.reminderDaysBefore)
          : '0',
  }));

  return {
    name: asString(source.name),
    customerType,
    note: asString(source.note),
    phones,
    socials,
    dates,
  };
}
