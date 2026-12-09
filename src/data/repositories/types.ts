/**
 * Общие типы и ошибки репозиториев заказов.
 *
 * Репозитории не зависят от React и работают с типизированной базой Drizzle
 * (`AppDatabase`), полученной в точке композиции. Фичи получают интерфейсы,
 * а не Drizzle, SQL или сырые типы вставки: замена адаптера на Supabase
 * (v2.0) не должна ломать экраны.
 *
 * Здесь собрано то, что делят между собой `orders.ts`, `clients.ts`,
 * `payments.ts` и `products.ts`:
 *
 * - `SqlExecutor` — синхронный исполнитель запросов. И экземпляр базы,
 *   и объект транзакции `tx` ему соответствуют, поэтому репозитории
 *   принимают и то, и другое без дублирования кода чтения/записи.
 * - внедряемые зависимости `createId` и `now`. Причина важная: `expo-crypto`
 *   (`createId`) и системные часы недоступны в Node-тестах и делают
 *   проверки недетерминированными. По приёмке этапа 2 «время и ID в тестах
 *   управляемы», поэтому фабрики репозиториев их принимают, а не берут
 *   из модуля напрямую.
 * - тип `RepositoryError` с `code` — по нему интерфейс различает
 *   невалидный ввод, отсутствующую запись, конфликт и требуется подтверждение.
 */

import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core';

import type * as schema from '../schema';

/**
 * Полная схема со связями — та же, что видит точка композиции.
 *
 * Отдельный псевдоним нужен, чтобы общий тип исполнителя (`SqlExecutor`)
 * был совместим и с `AppDatabase`, и с объектом транзакции `SQLiteTransaction`:
 * оба наследуются от `BaseSQLiteDatabase`, но с разными параметрами типа.
 */
type FullSchema = typeof schema;

/**
 * Типизированная база, с которой работают репозитории.
 *
 * Это и `AppDatabase` из точки композиции, и объект транзакции `tx`,
 * который создаёт `db.transaction(...)`. Оба варианта дают предварительно
 * настроенный экземпляр Drizzle со схемой и связями, поэтому методы чтения
 * и записи принимают этот общий тип и одинаково работают внутри и вне
 * транзакции.
 */
export type SqlExecutor = BaseSQLiteDatabase<'sync', unknown, FullSchema>;

/** Внедряемые зависимости репозитория. */
export interface RepositoryDeps {
  /**
   * Генератор идентификаторов строк.
   *
   * В приложении — [`createId()`](../../lib/ids.ts:24) на `expo-crypto`.
   * В тестах — детерминированная последовательность, потому что
   * `expo-crypto` не работает вне нативного рантайма.
   */
  createId: () => string;
  /** Текущий момент в ISO-8601 UTC. В тестах подменяется фиксированным. */
  now: () => string;
}

/**
 * Смысловой код ошибки репозитория.
 *
 * Отдельный код нужен интерфейсу, чтобы различать реакции: при конфликте
 * перечитать данные, при необходимости подтверждения — показать диалог,
 * при невалидном вводе — подсветить поле. Текст сообщения для этого
 * не годится: он меняется и переводится.
 */
export type RepositoryErrorCode =
  /** Вход не прошёл схему: форма/типы/инварианты. */
  | 'validation'
  /** Запись не найдена (заказ, клиент, изделие). */
  | 'not_found'
  /** Конфликт: устаревший статус, запрещённый переход, отменённый заказ. */
  | 'conflict'
  /** Требуется осознанное подтверждение (выдача с долгом, отмена с оплатой). */
  | 'needs_acknowledgement'
  /** Сбой хранилища. Ввод не теряется, повтор — вручную. */
  | 'storage';

/** Ошибка репозитория с машинно-читаемым кодом. */
export class RepositoryError extends Error {
  readonly code: RepositoryErrorCode;

  /** Дополнительные сведения: актуальное предупреждение, причины валидации. */
  readonly details?: unknown;

  constructor(code: RepositoryErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = 'RepositoryError';
    this.code = code;
    this.details = details;
  }
}

/** Ошибка невалидного ввода. */
export function validationError(message: string, details?: unknown): RepositoryError {
  return new RepositoryError('validation', message, details);
}

/** Ошибка «запись не найдена». */
export function notFoundError(message: string): RepositoryError {
  return new RepositoryError('not_found', message);
}

/** Ошибка конфликта: устаревшее состояние, запрещённый переход, отменённый заказ. */
export function conflictError(message: string): RepositoryError {
  return new RepositoryError('conflict', message);
}

/** Ошибка «требуется подтверждение» с актуальным предупреждением. */
export function acknowledgementError(message: string, details: unknown): RepositoryError {
  return new RepositoryError('needs_acknowledgement', message, details);
}

/* ─────────────────────────────────────────────────────────────────────────
 * Профиль кондитера
 *
 * Форма на границе репозитория, не привязанная к типам Drizzle: замена
 * адаптера на сетевой сохранит эти DTO. Отсутствие значения — `null`,
 * а не пустая строка: пустые строки репозиторий нормализует в отсутствие.
 * ───────────────────────────────────────────────────────────────────────── */

/** Профиль кондитера в объёме личного кабинета. */
export interface ConfectionerProfile {
  /** Имя или название мастерской; отсутствует — `null`. */
  name: string | null;
  /** Основной телефон; отсутствует — `null`. */
  phone: string | null;
  /** Дополнительный контакт (мессенджер, ссылка); отсутствует — `null`. */
  additionalContact: string | null;
  /** Заметка о себе или мастерской; отсутствует — `null`. */
  note: string | null;
}

/** Вход сохранения профиля. Все поля необязательны: пустое — отсутствие. */
export type SaveConfectionerProfileInput = Partial<ConfectionerProfile>;
