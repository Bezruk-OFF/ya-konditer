/**
 * Реестр настроек: типизированный доступ к таблице `settings`.
 *
 * Значения хранятся плоским TEXT, а не JSON: строка разбирается по ключу,
 * строго проверяется Zod-схемой, числа хранятся десятичной строкой, булевы —
 * только `true`/`false`, без приведения truthy. Это важно, потому что «1»,
 * «yes» и «True» — разные вещи, и молчаливое приведение превратило бы опечатку
 * в неверную ставку налога.
 *
 * Правила чтения (§3 `plans/STAGE-2-ORDERS.md`):
 *
 * - отсутствующий ключ даёт дефолт, а не ошибку — дефолты не нужно засевать;
 * - повреждённая строка (мусор, неизвестное enum, число вне диапазона) даёт
 *   дефолт и диагностику по ключу **без перезаписи** строки в базе;
 * - пустая строка и мусор не превращаются в 0;
 * - сбой БД — отдельная ошибка хранения, а не «пустая настройка».
 *
 * `SETTINGS_KEYS` не объявляется заново: он импортируется и переэкспортируется
 * из [`schema.ts`](schema.ts) — это список ключей для Drizzle, а не второй
 * независимый массив.
 */

import { z } from 'zod';

import { DEFAULT_TAX_SETTINGS } from '@/domain/tax';
import {
  DEFAULT_THEME_MODE,
  DEFAULT_THEME_SCHEME,
  THEME_MODES,
  THEME_SCHEMES,
} from '@/domain/theme';
import type { ThemeMode, ThemeScheme } from '@/domain/theme';

import { SETTINGS_KEYS, settings } from './schema';
import type { PrepaymentThresholdMode, RevenueBasis, SettingsKey, TaxMode } from './schema';
import { RepositoryError } from './repositories/types';
import type { SqlExecutor } from './repositories/types';

export { SETTINGS_KEYS };
export type { SettingsKey };

/** Валюта приложения. v1 хранит копейки и показывает рубли, без переключения. */
export type Currency = 'RUB';

/** Строгий набор значений для каждого ключа. */
export interface SettingsValues {
  currency: Currency;
  tax_mode: TaxMode;
  /** Проценты от 0 до 100; дробные ставки допустимы. */
  tax_rate_individual: number;
  tax_rate_legal: number;
  /** Положительное безопасное целое, заказов в день. */
  daily_order_limit: number;
  /**
   * Включён ли дневной лимит. Выключенное состояние — отдельный флаг, а не
   * значение лимита: число в `daily_order_limit` сохраняется. При выключении
   * календарь показывает только число заказов, без категорий и свободных мест.
   */
  daily_order_limit_enabled: boolean;
  /**
   * Показывать ли в календаре подсветку значимых дат клиентов. Вспомогательный
   * слой поверх заказов: по умолчанию выключен, чтобы не менять привычный вид.
   */
  calendar_significant_dates_enabled: boolean;
  revenue_basis: RevenueBasis;
  /** Целые проценты от 0 до 100; 0 выключает подсказку о предоплате. */
  prepayment_threshold: number;
  /**
   * Единица измерения порога предоплаты (правка №5): проценты или фиксированная
   * сумма. Дефолт `percent` воспроизводит прежнее поведение: установка с
   * `prepayment_threshold = 70` показывает те же 70 %.
   */
  prepayment_threshold_mode: PrepaymentThresholdMode;
  /**
   * Фиксированная сумма порога в копейках `≥ 0`; `0` — не подсказывать
   * (применяется при `prepayment_threshold_mode = amount`).
   */
  prepayment_threshold_amount: number;
  /** Режим темы: светлая, тёмная или по системе (правка №3). */
  theme_mode: ThemeMode;
  /** Идентификатор светлой схемы оформления (правка №3). */
  theme_scheme: ThemeScheme;
  tax_in_net_profit: boolean;
  /** Неотрицательное безопасное целое, копейки в час. */
  labor_rate_per_hour: number;
  /**
   * Целевая маржинальность, целые проценты `0..99` (этап 4, §6). Верхняя
   * граница строго меньше 100: при 100 % рекомендуемая цена уходит в
   * бесконечность, а маржа считается как `маржа / доход`. Используется
   * для подсказки рекомендуемой цены в редакторе рецепта (§3.2).
   */
  target_margin_percent: number;
  /**
   * Запрашивалось ли у ОС разрешение на уведомления (этап 6, §4.2).
   * Отличает «пользователь отклонил ранее» от «ещё не спрашивали», чтобы
   * не показывать объяснение повторно. Отказ не блокирует сохранение заказа.
   */
  order_reminders_prompted: boolean;
  /** Показывался ли онбординг из трёх экранов (этап 6, §4.2, §10.2). */
  onboarding_completed: boolean;
  /**
   * Показывать ли подсказки сохранённых поводов заказа (правка №6 EDIT-11, §6).
   * Дефолт `true` воспроизводит текущее поведение: подсказки уже показываются.
   * Выключение гасит и показ, и автосбор (вариант C, §5).
   */
  reason_suggestions_enabled: boolean;
  /**
   * Показывать ли подсказки сохранённых названий значимых дат (правка №6
   * EDIT-11, §6). Дефолт `true`; выключение гасит показ и автосбор (§5).
   */
  date_title_suggestions_enabled: boolean;
  /**
   * Показывать ли в календаре заказы «В работе» (активные: new/confirmed/
   * in_progress/ready). Дефолт `true`. Число видимых заказов определяет
   * счётчик/подсветку дня (§2 решение 4, РЕВИЗИЯ 2).
   */
  calendar_status_active_enabled: boolean;
  /** Показывать ли в календаре выданные заказы (`delivered`). Дефолт `false` (РЕВИЗИЯ 2). */
  calendar_status_delivered_enabled: boolean;
  /** Показывать ли в календаре отменённые заказы (`cancelled`). Дефолт `false` (РЕВИЗИЯ 2). */
  calendar_status_cancelled_enabled: boolean;
}

/** Диагностика повреждённого значения: ключ, сырая строка и причина. */
export interface SettingsIssue {
  key: SettingsKey;
  raw: string;
  reason: string;
}

/** Результат чтения всех настроек вместе с диагностикой. */
export interface SettingsSnapshot {
  values: SettingsValues;
  issues: SettingsIssue[];
}

/** Публичный контракт репозитория настроек. */
export interface SettingsRepository {
  get<K extends SettingsKey>(key: K): Promise<SettingsValues[K]>;
  getAll(): Promise<SettingsValues>;
  set<K extends SettingsKey>(key: K, value: SettingsValues[K]): Promise<void>;
  /** Снимок вместе с диагностикой повреждённых строк (только чтение). */
  readSnapshot(): Promise<SettingsSnapshot>;
}

/* ─────────────────────────────────────────────────────────────────────────
 * Схемы значений (единый источник и для чтения, и для записи)
 * ───────────────────────────────────────────────────────────────────────── */

/** Дробное число 0..100 включительно. */
const percentSchema = z
  .number()
  .finite('Ставка должна быть конечным числом')
  .min(0, 'Ставка не может быть отрицательной')
  .max(100, 'Ставка не может превышать 100 %');

/** Положительное безопасное целое. */
const positiveIntegerSchema = z
  .number()
  .refine((value) => Number.isSafeInteger(value), { message: 'Ожидается целое число' })
  .refine((value) => value > 0, { message: 'Значение должно быть больше нуля' });

/** Неотрицательное безопасное целое. */
const nonNegativeIntegerSchema = z
  .number()
  .refine((value) => Number.isSafeInteger(value), { message: 'Ожидается целое число' })
  .refine((value) => value >= 0, { message: 'Значение не может быть отрицательным' });

/** Целые проценты 0..100. */
const integerPercentSchema = z
  .number()
  .refine((value) => Number.isSafeInteger(value), { message: 'Ожидается целое число' })
  .refine((value) => value >= 0 && value <= 100, { message: 'Значение должно быть от 0 до 100' });

/**
 * Описание одного ключа реестра.
 *
 * `parseRaw` возвращает `null` для повреждённой строки — вызывающий код
 * подставит дефолт и зафиксирует диагностику, не перезаписывая базу.
 */
interface SettingDefinition<K extends SettingsKey> {
  /** Схема значения: используется при записи. */
  schema: z.ZodType<SettingsValues[K]>;
  /** Дефолт. */
  defaultValue: SettingsValues[K];
  /** Разбор сырой строки; `null` — строка повреждена. */
  parseRaw: (raw: string) => SettingsValues[K] | null;
  /** Сериализация значения в строку хранения. */
  serialize: (value: SettingsValues[K]) => string;
}

/** Парсер числа заданного вида: строка разбирается строго, без `truthy`. */
function numberParser(validate: (value: number) => boolean) {
  return (raw: string): number | null => {
    if (!/^-?\d+(\.\d+)?$/.test(raw)) return null;
    const value = Number(raw);
    return Number.isFinite(value) && validate(value) ? value : null;
  };
}

/** Реестр: каждому ключу сопоставлены тип, схема и дефолт. */
const DEFINITIONS: { [K in SettingsKey]: SettingDefinition<K> } = {
  currency: {
    // v1: только RUB, без переключения валюты.
    schema: z.literal('RUB'),
    defaultValue: 'RUB',
    parseRaw: (raw) => (raw === 'RUB' ? 'RUB' : null),
    serialize: (value) => value,
  },
  tax_mode: {
    schema: z.enum(['none', 'npd']),
    defaultValue: DEFAULT_TAX_SETTINGS.mode,
    parseRaw: (raw) => (raw === 'none' || raw === 'npd' ? raw : null),
    serialize: (value) => value,
  },
  tax_rate_individual: {
    schema: percentSchema,
    defaultValue: DEFAULT_TAX_SETTINGS.rates.individualPercent,
    parseRaw: numberParser((value) => value >= 0 && value <= 100),
    serialize: (value) => String(value),
  },
  tax_rate_legal: {
    schema: percentSchema,
    defaultValue: DEFAULT_TAX_SETTINGS.rates.legalPercent,
    parseRaw: numberParser((value) => value >= 0 && value <= 100),
    serialize: (value) => String(value),
  },
  daily_order_limit: {
    schema: positiveIntegerSchema,
    defaultValue: 3,
    parseRaw: numberParser((value) => Number.isSafeInteger(value) && value > 0),
    serialize: (value) => String(value),
  },
  daily_order_limit_enabled: {
    schema: z.boolean(),
    // Лимит включён по умолчанию: выключение — осознанное действие в ЛК.
    // Булевы — только 'true'/'false', без приведения truthy.
    defaultValue: true,
    parseRaw: (raw) => (raw === 'true' ? true : raw === 'false' ? false : null),
    serialize: (value) => (value ? 'true' : 'false'),
  },
  calendar_significant_dates_enabled: {
    schema: z.boolean(),
    // Слой значимых дат выключен по умолчанию: его включает пользователь.
    // Булевы — только 'true'/'false', без приведения truthy.
    defaultValue: false,
    parseRaw: (raw) => (raw === 'true' ? true : raw === 'false' ? false : null),
    serialize: (value) => (value ? 'true' : 'false'),
  },
  revenue_basis: {
    schema: z.enum(['due_date', 'payment_date']),
    defaultValue: 'due_date',
    parseRaw: (raw) => (raw === 'due_date' || raw === 'payment_date' ? raw : null),
    serialize: (value) => value,
  },
  prepayment_threshold: {
    schema: integerPercentSchema,
    defaultValue: 50,
    parseRaw: numberParser((value) => Number.isSafeInteger(value) && value >= 0 && value <= 100),
    serialize: (value) => String(value),
  },
  prepayment_threshold_mode: {
    schema: z.enum(['percent', 'amount']),
    // Дефолт воспроизводит текущее поведение: порог задаётся процентом.
    defaultValue: 'percent',
    parseRaw: (raw) => (raw === 'percent' || raw === 'amount' ? raw : null),
    serialize: (value) => value,
  },
  prepayment_threshold_amount: {
    schema: nonNegativeIntegerSchema,
    // 0 — подсказка выключена (как `prepayment_threshold = 0` в режиме процентов).
    defaultValue: 0,
    parseRaw: numberParser((value) => Number.isSafeInteger(value) && value >= 0),
    serialize: (value) => String(value),
  },
  theme_mode: {
    schema: z.enum(THEME_MODES),
    // Дефолт «по системе»: согласован с app.json userInterfaceStyle automatic.
    // До загрузки снимка провайдер использует ту же предварительную тему (§2 п. 9).
    defaultValue: DEFAULT_THEME_MODE,
    parseRaw: (raw) =>
      (THEME_MODES as readonly string[]).includes(raw) ? (raw as ThemeMode) : null,
    serialize: (value) => value,
  },
  theme_scheme: {
    schema: z.enum(THEME_SCHEMES),
    // Дефолт воспроизводит текущую палитру: обновление не меняет вид.
    defaultValue: DEFAULT_THEME_SCHEME,
    parseRaw: (raw) =>
      (THEME_SCHEMES as readonly string[]).includes(raw) ? (raw as ThemeScheme) : null,
    serialize: (value) => value,
  },
  tax_in_net_profit: {
    schema: z.boolean(),
    // Булевы — только 'true'/'false', без приведения truthy.
    defaultValue: true,
    parseRaw: (raw) => (raw === 'true' ? true : raw === 'false' ? false : null),
    serialize: (value) => (value ? 'true' : 'false'),
  },
  labor_rate_per_hour: {
    schema: nonNegativeIntegerSchema,
    defaultValue: 0,
    parseRaw: numberParser((value) => Number.isSafeInteger(value) && value >= 0),
    serialize: (value) => String(value),
  },
  target_margin_percent: {
    // Целые проценты 0..99: 100 % означало бы деление на ноль в расчёте
    // рекомендуемой цены (§3.2), поэтому верхняя граница строго меньше 100.
    schema: z
      .number()
      .refine((value) => Number.isSafeInteger(value), { message: 'Ожидается целое число' })
      .refine((value) => value >= 0 && value <= 99, {
        message: 'Значение должно быть от 0 до 99',
      }),
    defaultValue: 30,
    parseRaw: numberParser((value) => Number.isSafeInteger(value) && value >= 0 && value <= 99),
    serialize: (value) => String(value),
  },
  order_reminders_prompted: {
    schema: z.boolean(),
    // Флаг «разрешение ОС уже запрашивалось»: по умолчанию не спрашивали.
    // Булевы — только 'true'/'false', без приведения truthy.
    defaultValue: false,
    parseRaw: (raw) => (raw === 'true' ? true : raw === 'false' ? false : null),
    serialize: (value) => (value ? 'true' : 'false'),
  },
  onboarding_completed: {
    schema: z.boolean(),
    // Онбординг ещё не показан: флаг ставится при завершении/пропуске (§10.2).
    // Булевы — только 'true'/'false', без приведения truthy.
    defaultValue: false,
    parseRaw: (raw) => (raw === 'true' ? true : raw === 'false' ? false : null),
    serialize: (value) => (value ? 'true' : 'false'),
  },
  reason_suggestions_enabled: {
    schema: z.boolean(),
    // Дефолт `true` воспроизводит текущее поведение: подсказки уже видны.
    // Булевы — только 'true'/'false', без приведения truthy.
    defaultValue: true,
    parseRaw: (raw) => (raw === 'true' ? true : raw === 'false' ? false : null),
    serialize: (value) => (value ? 'true' : 'false'),
  },
  date_title_suggestions_enabled: {
    schema: z.boolean(),
    // Дефолт `true` воспроизводит текущее поведение: подсказки уже видны.
    // Булевы — только 'true'/'false', без приведения truthy.
    defaultValue: true,
    parseRaw: (raw) => (raw === 'true' ? true : raw === 'false' ? false : null),
    serialize: (value) => (value ? 'true' : 'false'),
  },
  calendar_status_active_enabled: {
    schema: z.boolean(),
    // Дефолт `true`: «из коробки» календарь показывает рабочую загрузку (EDIT-29, РЕВИЗИЯ 2).
    // Булевы — только 'true'/'false', без приведения truthy.
    defaultValue: true,
    parseRaw: (raw) => (raw === 'true' ? true : raw === 'false' ? false : null),
    serialize: (value) => (value ? 'true' : 'false'),
  },
  calendar_status_delivered_enabled: {
    schema: z.boolean(),
    // Дефолт `false`: история (выданные) скрыта по умолчанию (EDIT-29, РЕВИЗИЯ 2).
    // Булевы — только 'true'/'false', без приведения truthy.
    defaultValue: false,
    parseRaw: (raw) => (raw === 'true' ? true : raw === 'false' ? false : null),
    serialize: (value) => (value ? 'true' : 'false'),
  },
  calendar_status_cancelled_enabled: {
    schema: z.boolean(),
    // Дефолт `false`: история (отменённые) скрыта по умолчанию (EDIT-29, РЕВИЗИЯ 2).
    // Булевы — только 'true'/'false', без приведения truthy.
    defaultValue: false,
    parseRaw: (raw) => (raw === 'true' ? true : raw === 'false' ? false : null),
    serialize: (value) => (value ? 'true' : 'false'),
  },
};

/** Дефолтный снимок всех настроек. */
export function defaultSettings(): SettingsValues {
  const values = {} as SettingsValues;

  for (const key of SETTINGS_KEYS) {
    (values as unknown as Record<string, unknown>)[key] = DEFINITIONS[key].defaultValue;
  }

  return values;
}

/** Проверяет, что значение — известный ключ настроек. */
export function isSettingsKey(value: unknown): value is SettingsKey {
  return typeof value === 'string' && (SETTINGS_KEYS as readonly string[]).includes(value);
}

/** Обёртка хранения: сбой БД становится отдельной ошибкой, а не дефолтом. */
function storageFailure(message: string, error: unknown): RepositoryError {
  return new RepositoryError(
    'storage',
    `${message}: ${error instanceof Error ? error.message : String(error)}`,
    error,
  );
}

/**
 * Создаёт репозиторий настроек.
 *
 * `deps.now` внедряется: в тестах время должно быть управляемым, чтобы
 * проверять обновление `updated_at`.
 */
export function createSettingsRepository(
  db: SqlExecutor,
  deps?: { now?: () => string },
): SettingsRepository {
  const now = deps?.now ?? (() => new Date().toISOString());

  /** Читает сырые строки одним запросом. */
  function readRaw(): Map<string, string> {
    let rows: { key: string; value: string }[];

    try {
      rows = db.select({ key: settings.key, value: settings.value }).from(settings).all();
    } catch (error) {
      throw storageFailure('Не удалось прочитать настройки', error);
    }

    return new Map(rows.map((row) => [row.key, row.value]));
  }

  /** Разбирает сырые строки в типизированный снимок вместе с диагностикой. */
  function parseSnapshot(rawRows: Map<string, string>): SettingsSnapshot {
    const values = defaultSettings();
    const issues: SettingsIssue[] = [];

    for (const key of SETTINGS_KEYS) {
      const raw = rawRows.get(key);
      // Отсутствующий ключ — дефолт без диагностики: это нормальный старт.
      if (raw === undefined) continue;

      const definition = DEFINITIONS[key];
      const parsed = definition.parseRaw(raw);

      if (parsed === null) {
        // Повреждённая строка: дефолт и диагностика, но база не перезаписывается.
        issues.push({ key, raw, reason: 'Значение повреждено, использован дефолт' });
        continue;
      }

      (values as unknown as Record<string, unknown>)[key] = parsed;
    }

    return { values, issues };
  }

  return {
    async readSnapshot() {
      return parseSnapshot(readRaw());
    },

    async getAll() {
      return parseSnapshot(readRaw()).values;
    },

    async get(key) {
      const definition = DEFINITIONS[key];
      const raw = readRaw().get(key);

      if (raw === undefined) return definition.defaultValue;

      const parsed = definition.parseRaw(raw);
      return parsed === null ? definition.defaultValue : parsed;
    },

    async set(key, value) {
      if (!isSettingsKey(key)) {
        throw new RepositoryError('validation', `Неизвестный ключ настройки: ${String(key)}`);
      }

      const definition = DEFINITIONS[key] as SettingDefinition<SettingsKey>;
      const result = definition.schema.safeParse(value);

      if (!result.success) {
        throw new RepositoryError('validation', `Некорректное значение настройки «${key}»`, {
          issues: result.error.issues,
        });
      }

      const serialized = definition.serialize(result.data as never);
      const timestamp = now();

      try {
        db.insert(settings)
          .values({ key, value: serialized, updatedAt: timestamp })
          .onConflictDoUpdate({
            target: settings.key,
            set: { value: serialized, updatedAt: timestamp },
          })
          .run();
      } catch (error) {
        throw storageFailure('Не удалось сохранить настройку', error);
      }
    },
  };
}
