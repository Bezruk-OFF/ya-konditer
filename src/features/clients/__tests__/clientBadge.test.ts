/**
 * Тесты видимости пометок клиента (правка №3 `plans/EDIT-3-CLIENT-STATUS.md`).
 *
 * Проверяется сводная таблица §4.5 спецификации: «Новый» и «Текущий» без архива
 * не показывают ничего, «остывший» показывает свою пометку, архивность
 * добавляется независимо от статуса. Правило вынесено в чистый модуль
 * [`clientBadge.ts`](../clientBadge.ts:1), поэтому тест обычный Node-тест.
 */

import { CLIENT_STATUSES } from '@/domain/clientStatus';

import { clientBadgeKinds, isClientBadgeVisible } from '../clientBadge';

describe('clientBadgeKinds: сводная таблица §4.5', () => {
  it('«Новый» и «Текущий» без архива не показывают ничего', () => {
    expect(clientBadgeKinds('new', false)).toEqual([]);
    expect(clientBadgeKinds('current', false)).toEqual([]);
  });

  it('«Остывший» без архива показывает только статусную пометку', () => {
    expect(clientBadgeKinds('stale', false)).toEqual(['stale']);
  });

  it('архивный клиент показывает «В архиве» независимо от статуса', () => {
    expect(clientBadgeKinds('new', true)).toEqual(['archived']);
    expect(clientBadgeKinds('current', true)).toEqual(['archived']);
  });

  it('«Остывший» архивный показывает обе пометки в порядке «stale», «archived»', () => {
    expect(clientBadgeKinds('stale', true)).toEqual(['stale', 'archived']);
  });
});

describe('isClientBadgeVisible: согласован с набором пометок', () => {
  it('виден только для «остывшего» или архивного клиента', () => {
    for (const status of CLIENT_STATUSES) {
      for (const archived of [false, true]) {
        const kinds = clientBadgeKinds(status, archived);
        expect(isClientBadgeVisible(status, archived)).toBe(kinds.length > 0);
      }
    }
  });

  it('для «Нового» и «Текущего» без архива — невидим', () => {
    expect(isClientBadgeVisible('new', false)).toBe(false);
    expect(isClientBadgeVisible('current', false)).toBe(false);
  });

  it('для «остывшего» или архивного — видим', () => {
    expect(isClientBadgeVisible('stale', false)).toBe(true);
    expect(isClientBadgeVisible('new', true)).toBe(true);
    expect(isClientBadgeVisible('current', true)).toBe(true);
    expect(isClientBadgeVisible('stale', true)).toBe(true);
  });
});
