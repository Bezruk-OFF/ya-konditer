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
}

/** Публичный контракт реестров подсказок. */
export interface PresetsRepository {
  /** Сохраняет повод заказа как вариант для повторного выбора. */
  saveReason(text: string): Promise<PresetSuggestion>;
  /** Сохраняет название значимой даты как вариант подсказки. */
  saveDateTitle(text: string): Promise<PresetSuggestion>;
  /** Читает поводы по частоте и свежести. */
  listReasons(options?: { limit?: number }): Promise<PresetSuggestion[]>;
  /** Читает названия дат по частоте и свежести. */
  listDateTitles(options?: { limit?: number }): Promise<PresetSuggestion[]>;
  /** Мягко удаляет повод из подсказок. */
  removeReason(id: string): Promise<void>;
  /** Мягко удаляет название даты из подсказок. */
  removeDateTitle(id: string): Promise<void>;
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
      return readPresets(db, orderReasonPresets, options.limit);
    },

    async listDateTitles(options = {}) {
      return readPresets(db, dateTitlePresets, options.limit);
    },

    async removeReason(id) {
      softDeletePreset(db, deps, orderReasonPresets, id);
    },

    async removeDateTitle(id) {
      softDeletePreset(db, deps, dateTitlePresets, id);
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

  return { id, text, normalized, usageCount: 1, lastUsedAt: timestamp };
}

/** Чтение подсказок: по частоте, затем по свежести, затем по ID. */
function readPresets(
  db: SqlExecutor,
  table: typeof orderReasonPresets | typeof dateTitlePresets,
  limit?: number,
): PresetSuggestion[] {
  const rows = db
    .select()
    .from(table)
    .where(isNull(table.archivedAt))
    .orderBy(desc(table.usageCount), desc(table.lastUsedAt), asc(table.id))
    .all() as PresetRow[];

  const mapped = rows.map((row) => ({
    id: row.id,
    text: row.text,
    normalized: row.normalized,
    usageCount: row.usageCount,
    lastUsedAt: row.lastUsedAt,
  }));

  const max =
    limit !== undefined && Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : undefined;
  return max === undefined ? mapped : mapped.slice(0, max);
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
