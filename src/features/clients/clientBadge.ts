/**
 * Видимость пометок клиента (правка №3 `plans/EDIT-3-CLIENT-STATUS.md`).
 *
 * Модуль чистый: без React, без базы. Правило «что показывать» вынесено сюда,
 * чтобы его покрывал обычный Node-тест, а бейдж, карточка и строка списка не
 * дублировали условие.
 *
 * Показывается только «остывший» статус и архивность: «Новый» и «Текущий»
 * намеренно не рисуются, хотя домен продолжает различать три статуса —
 * он нужен сортировке и будущим фильтрам.
 */

import type { ClientStatus } from '@/domain/clientStatus';

/** Виды пометок клиента, которые вообще могут быть показаны. */
export type ClientBadgeKind = 'stale' | 'archived';

/**
 * Видные пометки клиента: только «остывший» статус и архивность.
 * «Новый» и «Текущий» намеренно не показываются (правка №3).
 */
export function clientBadgeKinds(status: ClientStatus, archived: boolean): ClientBadgeKind[] {
  const kinds: ClientBadgeKind[] = [];
  if (status === 'stale') kinds.push('stale');
  if (archived) kinds.push('archived');
  return kinds;
}

/** Есть ли что показывать: у `new`/`current` без архива — нечего. */
export function isClientBadgeVisible(status: ClientStatus, archived: boolean): boolean {
  return status === 'stale' || archived;
}
