/**
 * Репозиторий реестров подсказок: сохранённые поводы заказа
 * (`order_reason_presets`) и названия значимых дат (`date_title_presets`).
 *
 * Решения №7–№8 (§13 `plans/PLAN.md`): повод заказа и название даты —
 * свободный текст, а эти таблицы лишь подсказывают ранее введённые варианты
 * при вводе. Закрытого справочника нет, поэтому «сохранить вариант» —
 * отдельное явное действие, а не побочный эффект сохранения заказа/даты.
 *
 * Дедупликация. Одинаковый текст с разным регистром и пробелами не плодит
 * строки: перед записью текст приводится к `normalized` (см.
 * [`normalizePresetText()`](presets.ts)), и поиск идёт по этому значению.
 * Повторное сохранение увеличивает `usageCount` и обновляет `lastUsedAt` —
 * так подсказки упорядочиваются «по частоте и свежести».
 *
 * Мягкое удаление — общее правило справочников (правило 6 схемы):
 * [`remove*`](presets.ts) ставит `archived_at`, а повторное сохранение
 * воскрешает вариант, а не создаёт дубликат.
 *
 * Обе таблицы идентичны по структуре, но типы Drizzle различаются именем
 * таблицы, поэтому логика написана явно для каждой — зато без приведения типов
 * и без потери проверок на этапе компиляции.
 */

import { and, asc, desc, eq, isNull } from 'drizzle-orm';
import { ZodError } from 'zod';

import { dateTitlePresets, orderReasonPresets } from '../schema';
import { notFoundError, validationError } from './types';
import type { RepositoryDeps, SqlExecutor } from './types';
import { presetTextSchema } from './validation';

/** Подсказка из реестра. */
export interface PresetSuggestion {
  id: string;
  /** Текст варианта в последней введённой форме. */
  text: string;
  /** Значение для дедупликации (регистр, пробелы). */
  normalized: string;
  usageCount: number;
  /** Момент последнего выбора, ISO-8601 UTC, либо `null`. */
  lastUsedAt: string | null;
  /**
   * Признак архивности (правка №6, §4.2): производное от `archivedAt !== null`.
   * Нужен строке экрана управления реестрами, чтобы показать состояние.
   */
  archived: boolean;
}

/**
 * Итог переименования варианта (правка №6, §4.1).
 *
 * Переименование в уже существующий `normalized` — не ошибка, а слияние;
 * результат сообщает об этом экрану, чтобы тот показал итог.
 */
export interface PresetRenameResult {
  /** Вариант, оставшийся в реестре (после merge — выживший). */
  preset: PresetSuggestion;
  /** `true`, если переименование слилось с уже существующим вариантом. */
  merged: boolean;
  /** Сколько строк было поглощено (0 или 1 при merge). */
  absorbed: number;
}

/**
 * Политика merge двух записей реестра (правка №6, §3).
 *
 * Чистое правило: одинаковый вход → одинаковый выход, без обращения к БД;
 * вынесено рядом с репозиторием и покрывается юнит-тестом.
 */
export interface PresetMergeOutcome {
  /** Сумма использования: счётчик выжившей плюс счётчик поглощаемой. */
  usageCount: number;
  /** Более свежий `lastUsedAt` из двух (или момент операции, если оба `null`). */
  lastUsedAt: string;
  /** Поглощаемая запись архивируется этим моментом. */
  archiveLoserAt: string;
}

/** Опции чтения реестра: лимит и включение архивных строк (правка №6, §4.2). */
export interface ListPresetsOptions {
  limit?: number;
  /** `true` — вернуть и архивные строки (экран управления реестрами). */
  includeArchived?: boolean;
}

/** Публичный контракт реестров подсказок. */
export interface PresetsRepository {
  /** Сохраняет повод заказа как вариант для повторного выбора. */
  saveReason(text: string): Promise<PresetSuggestion>;
  /** Сохраняет название значимой даты как вариант подсказки. */
  saveDateTitle(text: string): Promise<PresetSuggestion>;
  /** Читает поводы по частоте и свежести. */
  listReasons(options?: ListPresetsOptions): Promise<PresetSuggestion[]>;
  /** Читает названия дат по частоте и свежести. */
  listDateTitles(options?: ListPresetsOptions): Promise<PresetSuggestion[]>;
  /** Мягко удаляет повод из подсказок. */
  removeReason(id: string): Promise<void>;
  /** Мягко удаляет название даты из подсказок. */
  removeDateTitle(id: string): Promise<void>;
  /** Переименование повода по id. Совпадение `normalized` — слияние, не ошибка. */
  renameReason(id: string, text: string): Promise<PresetRenameResult>;
  /** Переименование названия значимой даты по id. */
  renameDateTitle(id: string, text: string): Promise<PresetRenameResult>;
}

/**
 * Политика merge: сумма счётчиков, свежесть, момент архивации проигравшей.
 *
 * `lastUsedAt` выжившей — более свежий из двух; если оба `null`, берётся момент
 * операции (`timestamp`), чтобы сортировка «по свежести» оставалась осмысленной.
 */
export function presetMergeOutcome(
  survivor: { usageCount: number; lastUsedAt: string | null },
  loser: { usageCount: number; lastUsedAt: string | null },
  timestamp: string,
): PresetMergeOutcome {
  const freshness =
    survivor.lastUsedAt === null
      ? loser.lastUsedAt
      : loser.lastUsedAt === null
        ? survivor.lastUsedAt
        : survivor.lastUsedAt >= loser.lastUsedAt
          ? survivor.lastUsedAt
          : loser.lastUsedAt;

  return {
    usageCount: survivor.usageCount + loser.usageCount,
    lastUsedAt: freshness ?? timestamp,
    archiveLoserAt: timestamp,
  };
}

/**
 * Нормализует текст подсказки для дедупликации.
 *
 * Регистр приводится к нижнему (латиница и кириллица), пробелы — в том числе
 * неразрывные — сворачиваются к одиночным, края обрезаются. Так «День
 * рождения», «ДЕНЬ РОЖДЕНИЯ» и «день  рождения» дают одно значение и одну
 * строку реестра.
 */
export function normalizePresetText(text: string): string {
  return text.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** Разбирает текст подсказки, превращая ошибку Zod в ошибку репозитория. */
function parsePresetText(text: string): string {
  try {
    return presetTextSchema.parse(text);
  } catch (error) {
    if (error instanceof ZodError) {
      throw validationError('Некорректный текст подсказки', error.issues);
    }
    throw error;
  }
}

/**
 * Создаёт репозиторий реестров подсказок.
 *
 * `deps.createId`/`deps.now` внедряются ради управляемости в тестах.
 */
export function createPresetsRepository(db: SqlExecutor, deps: RepositoryDeps): PresetsRepository {
  return {
    async saveReason(text) {
      return upsertPreset(db, deps, orderReasonPresets, parsePresetText(text));
    },

    async saveDateTitle(text) {
      return upsertPreset(db, deps, dateTitlePresets, parsePresetText(text));
    },

    async listReasons(options = {}) {
      return readPresets(db, orderReasonPresets, options);
    },

    async listDateTitles(options = {}) {
      return readPresets(db, dateTitlePresets, options);
    },

    async removeReason(id) {
      softDeletePreset(db, deps, orderReasonPresets, id);
    },

    async removeDateTitle(id) {
      softDeletePreset(db, deps, dateTitlePresets, id);
    },

    async renameReason(id, text) {
      return renamePreset(db, deps, orderReasonPresets, id, text);
    },

    async renameDateTitle(id, text) {
      return renamePreset(db, deps, dateTitlePresets, id, text);
    },
  };
}

/** Минимальная форма таблицы-реестра, общая для двух таблиц подсказок. */
interface PresetRow {
  id: string;
  text: string;
  normalized: string;
  usageCount: number;
  lastUsedAt: string | null;
  archivedAt: string | null;
}

/**
 * Общая точка upsert для обеих таблиц.
 *
 * Тип таблицы намеренно сужен до строкового результата: логика одинакова, а
 * различие — только SQL-имя таблицы. Так одна реализация обслуживает оба
 * реестра без приведения типов в вызывающем коде.
 */
function upsertPreset(
  db: SqlExecutor,
  deps: RepositoryDeps,
  table: typeof orderReasonPresets | typeof dateTitlePresets,
  text: string,
): PresetSuggestion {
  const normalized = normalizePresetText(text);
  const timestamp = deps.now();

  const existing = db.select().from(table).where(eq(table.normalized, normalized)).get() as
    PresetRow | undefined;

  if (existing !== undefined) {
    // Повторный выбор: увеличиваем счётчик, обновляем свежесть и, если вариант
    // был архивирован, воскрешаем его — дубликат не создаётся.
    db.update(table)
      .set({
        text,
        usageCount: existing.usageCount + 1,
        lastUsedAt: timestamp,
        updatedAt: timestamp,
        archivedAt: null,
      })
      .where(eq(table.id, existing.id))
      .run();

    return {
      id: existing.id,
      text,
      normalized,
      usageCount: existing.usageCount + 1,
      lastUsedAt: timestamp,
      archived: false,
    };
  }

  const id = deps.createId();
  db.insert(table)
    .values({
      id,
      text,
      normalized,
      usageCount: 1,
      lastUsedAt: timestamp,
      createdAt: timestamp,
      updatedAt: timestamp,
      archivedAt: null,
    })
    .run();

  return { id, text, normalized, usageCount: 1, lastUsedAt: timestamp, archived: false };
}

/** Применяет лимит к готовому списку подсказок (неположительный — без лимита). */
function applyLimit(rows: PresetSuggestion[], limit?: number): PresetSuggestion[] {
  const max =
    limit !== undefined && Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : undefined;
  return max === undefined ? rows : rows.slice(0, max);
}

/**
 * Чтение подсказок: по частоте, затем по свежести, затем по ID.
 *
 * Правка №6 (EDIT-11, §4.2): опция `includeArchived` добавляет архивные строки —
 * они нужны экрану управления реестрами. Активные идут первыми (по частоте и
 * свежести), архивные — следом по `archivedAt DESC`. Без опции поведение
 * прежнее: архивные не показываются, подсказки не меняются.
 */
function readPresets(
  db: SqlExecutor,
  table: typeof orderReasonPresets | typeof dateTitlePresets,
  options: ListPresetsOptions = {},
): PresetSuggestion[] {
  const rows = db
    .select()
    .from(table)
    .where(options.includeArchived === true ? undefined : isNull(table.archivedAt))
    .orderBy(desc(table.usageCount), desc(table.lastUsedAt), asc(table.id))
    .all() as PresetRow[];

  const mapped = rows.map((row) => ({
    preset: {
      id: row.id,
      text: row.text,
      normalized: row.normalized,
      usageCount: row.usageCount,
      lastUsedAt: row.lastUsedAt,
      archived: row.archivedAt !== null,
    } satisfies PresetSuggestion,
    archivedAt: row.archivedAt,
  }));

  if (options.includeArchived === true) {
    // Активные сохраняют SQL-порядок (частота/свежесть/ID); архивные — по
    // времени архивации. Свежие архивные выше, активные всегда сверху.
    const active = mapped.filter((entry) => !entry.preset.archived).map((entry) => entry.preset);
    const archived = mapped
      .filter((entry) => entry.preset.archived)
      .sort((left, right) => {
        const a = left.archivedAt ?? '';
        const b = right.archivedAt ?? '';
        return a < b ? 1 : a > b ? -1 : 0;
      })
      .map((entry) => entry.preset);

    return applyLimit([...active, ...archived], options.limit);
  }

  return applyLimit(
    mapped.map((entry) => entry.preset),
    options.limit,
  );
}

/**
 * Переименование варианта реестра с merge по `normalized` (правка №6, §4.1).
 *
 * Совпадение с уже существующим вариантом — не ошибка, а слияние: выживает
 * запись, на которой нажали (`id`), её счётчик суммируется, `lastUsedAt` берётся
 * более свежий, поглощённая строка архивируется. Новый `id` не создаётся,
 * история заказов/клиентов не трогается. Два `UPDATE` идут одной транзакцией —
 * сбой архивации откатывает и слияние.
 */
function renamePreset(
  db: SqlExecutor,
  deps: RepositoryDeps,
  table: typeof orderReasonPresets | typeof dateTitlePresets,
  id: string,
  text: string,
): PresetRenameResult {
  const parsed = parsePresetText(text);
  const normalized = normalizePresetText(parsed);
  const timestamp = deps.now();

  return db.transaction((tx) => {
    // Цель — активная строка, на которой нажали. Архивной/отсутствующей нет.
    const target = tx
      .select()
      .from(table)
      .where(and(eq(table.id, id), isNull(table.archivedAt)))
      .get() as PresetRow | undefined;

    if (target === undefined) {
      throw notFoundError('Подсказка не найдена');
    }

    // Тот же нормализованный ключ: меняется только отображаемый текст.
    if (target.normalized === normalized) {
      tx.update(table)
        .set({ text: parsed, updatedAt: timestamp })
        .where(eq(table.id, id))
        .run();

      return {
        preset: {
          id,
          text: parsed,
          normalized,
          usageCount: target.usageCount,
          lastUsedAt: target.lastUsedAt,
          archived: false,
        },
        merged: false,
        absorbed: 0,
      };
    }

    // Другая активная строка с тем же ключом — кандидат на слияние.
    const other = tx
      .select()
      .from(table)
      .where(and(eq(table.normalized, normalized), isNull(table.archivedAt)))
      .get() as PresetRow | undefined;

    // Свободный ключ: переименование без слияния.
    if (other === undefined) {
      tx.update(table)
        .set({ text: parsed, normalized, updatedAt: timestamp })
        .where(eq(table.id, id))
        .run();

      return {
        preset: {
          id,
          text: parsed,
          normalized,
          usageCount: target.usageCount,
          lastUsedAt: target.lastUsedAt,
          archived: false,
        },
        merged: false,
        absorbed: 0,
      };
    }

    // Merge: выживает цель, поглощается другая активная строка с тем же ключом.
    const outcome = presetMergeOutcome(target, other, timestamp);

    tx.update(table)
      .set({
        text: parsed,
        normalized,
        usageCount: outcome.usageCount,
        lastUsedAt: outcome.lastUsedAt,
        updatedAt: timestamp,
      })
      .where(eq(table.id, id))
      .run();

    tx.update(table)
      .set({ archivedAt: outcome.archiveLoserAt, updatedAt: timestamp })
      .where(eq(table.id, other.id))
      .run();

    return {
      preset: {
        id,
        text: parsed,
        normalized,
        usageCount: outcome.usageCount,
        lastUsedAt: outcome.lastUsedAt,
        archived: false,
      },
      merged: true,
      absorbed: 1,
    };
  });
}

/** Мягкое удаление варианта из подсказок. */
function softDeletePreset(
  db: SqlExecutor,
  deps: RepositoryDeps,
  table: typeof orderReasonPresets | typeof dateTitlePresets,
  id: string,
): void {
  const existing = db
    .select({ id: table.id })
    .from(table)
    .where(and(eq(table.id, id), isNull(table.archivedAt)))
    .get();

  if (existing === undefined) {
    throw notFoundError('Подсказка не найдена');
  }

  const timestamp = deps.now();
  db.update(table)
    .set({ archivedAt: timestamp, updatedAt: timestamp })
    .where(eq(table.id, id))
    .run();
}
