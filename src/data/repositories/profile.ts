/**
 * Репозиторий профиля кондитера: данные мастера, а не настройки приложения.
 *
 * Контракт (этап 2.5, §3.1):
 *
 * - [`profile.get(): Promise<ConfectionerProfile>`](profile.ts) — данные
 *   профиля. Отсутствие записи возвращает **пустую форму**, а не ошибку:
 *   профиль заполняют по желанию, и первый запуск не должен выглядеть сбоем;
 * - [`profile.save(input): Promise<ConfectionerProfile>`](profile.ts) — upsert
 *   единственной строки. Повторный вызов перезаписывает те же данные и не
 *   плодит записи.
 *
 * Единственность строки обеспечена схемой: PK зафиксирован значением
 * `CONFECTIONER_PROFILE_ID` (`'self'`), поэтому вставка всегда конфликтует
 * с одной и той же строкой, а `onConflictDoUpdate` её обновляет. Это осознанное
 * исключение из правила «PK — UUID» (решение №6, `plans/PLAN.md` §13).
 *
 * Валидация — на границе репозитория, а не только в форме: экран можно обойти,
 * запись в базу — нет. Значения обрезаются, пустая строка трактуется как
 * отсутствие (`null`). Слой данных не знает про React; `deps.now` внедряется,
 * чтобы временные метки были управляемы в тестах.
 */

import { eq } from 'drizzle-orm';
import { ZodError } from 'zod';

import { CONFECTIONER_PROFILE_ID, confectionerProfile } from '../schema';
import { validationError } from './types';
import type { ConfectionerProfile, SaveConfectionerProfileInput, SqlExecutor } from './types';
import { saveConfectionerProfileSchema } from './validation';

/** Пустая форма профиля: запись ещё не заведена. */
export const EMPTY_CONFECTIONER_PROFILE: ConfectionerProfile = {
  name: null,
  phone: null,
  additionalContact: null,
  note: null,
};

/** Публичный контракт репозитория профиля кондитера. */
export interface ProfileRepository {
  /** Читает профиль. Отсутствие записи — пустая форма, не ошибка. */
  get(): Promise<ConfectionerProfile>;
  /** Сохраняет профиль единственной строкой (upsert). */
  save(input: SaveConfectionerProfileInput): Promise<ConfectionerProfile>;
}

/** Приводит строку базы к модели профиля. */
function toProfile(row: {
  name: string | null;
  phone: string | null;
  additionalContact: string | null;
  note: string | null;
}): ConfectionerProfile {
  return {
    name: row.name,
    phone: row.phone,
    additionalContact: row.additionalContact,
    note: row.note,
  };
}

/**
 * Создаёт репозиторий профиля.
 *
 * `deps.now` внедряется: в тестах время должно быть управляемым, чтобы
 * проверять обновление `updated_at` и сохранность `created_at`.
 */
export function createProfileRepository(
  db: SqlExecutor,
  deps?: { now?: () => string },
): ProfileRepository {
  const now = deps?.now ?? (() => new Date().toISOString());

  return {
    async get() {
      const row = db
        .select({
          name: confectionerProfile.name,
          phone: confectionerProfile.phone,
          additionalContact: confectionerProfile.additionalContact,
          note: confectionerProfile.note,
        })
        .from(confectionerProfile)
        .where(eq(confectionerProfile.id, CONFECTIONER_PROFILE_ID))
        .get();

      // Отсутствие строки — пустая форма: профиль необязателен.
      return row === undefined ? { ...EMPTY_CONFECTIONER_PROFILE } : toProfile(row);
    },

    async save(input) {
      let parsed;
      try {
        // Сводим отсутствующие ключи к `null` до разбора: схема ждёт
        // все поля, а вызывающий код вправе передать только изменённые.
        // Явный `undefined` в объекте тоже сводится к отсутствию.
        parsed = saveConfectionerProfileSchema.parse({
          name: null,
          phone: null,
          additionalContact: null,
          note: null,
          ...(input ?? {}),
        });
      } catch (error) {
        if (error instanceof ZodError) {
          throw validationError('Некорректные данные профиля', error.issues);
        }
        throw error;
      }

      const timestamp = now();

      // Upsert по фиксированному PK: одна и та же строка создаётся при
      // первом сохранении и обновляется при повторных. `createdAt` при
      // конфликте не переписывается — первая дата заведения сохраняется.
      db.insert(confectionerProfile)
        .values({
          id: CONFECTIONER_PROFILE_ID,
          name: parsed.name,
          phone: parsed.phone,
          additionalContact: parsed.additionalContact,
          note: parsed.note,
          createdAt: timestamp,
          updatedAt: timestamp,
        })
        .onConflictDoUpdate({
          target: confectionerProfile.id,
          set: {
            name: parsed.name,
            phone: parsed.phone,
            additionalContact: parsed.additionalContact,
            note: parsed.note,
            updatedAt: timestamp,
          },
        })
        .run();

      return {
        name: parsed.name,
        phone: parsed.phone,
        additionalContact: parsed.additionalContact,
        note: parsed.note,
      };
    },
  };
}
