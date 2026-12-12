/**
 * Тесты хранилища черновиков (§3 `plans/STAGE-3-CLIENTS.md`).
 *
 * Проверяется обещание «черновик переживает перезапуск»: сериализация и
 * обратный разбор через подменяемое хранилище, а также очистка после
 * успешного сохранения. Нативные модули не поднимаются: логика хранения
 * отделена от них интерфейсом `DraftStorage`.
 */

import {
  clientDraftKey,
  createClientDraftStore,
  NEW_CLIENT_DRAFT_KEY,
  type DraftStorage,
} from '../clientDraftStorage';
import type { ClientDraft } from '../clientDraft';

/** Хранилище в памяти — модель того, что переживает перезапуск. */
function memoryStorage(): DraftStorage {
  const values = new Map<string, string>();
  return {
    async read(key) {
      return values.get(key) ?? null;
    },
    async write(key, value) {
      values.set(key, value);
    },
    async remove(key) {
      values.delete(key);
    },
  };
}

const DRAFT: ClientDraft = {
  name: 'Мария',
  customerType: 'individual',
  note: '',
  phones: [{ key: 'p1', id: null, phone: '+7 913 555-01-01', isPreferred: true }],
  socials: [],
  dates: [],
};

describe('хранилище черновиков клиента', () => {
  it('сохраняет и читает черновик (данные переживают перезапуск)', async () => {
    const storage = memoryStorage();
    const store = createClientDraftStore(storage);

    await store.save(NEW_CLIENT_DRAFT_KEY, DRAFT);
    // Новый экземпляр стора над тем же хранилищем — модель перезапуска.
    const restored = await createClientDraftStore(storage).load(NEW_CLIENT_DRAFT_KEY);

    expect(restored).toEqual(DRAFT);
  });

  it('возвращает null, если черновика нет', async () => {
    const store = createClientDraftStore(memoryStorage());
    expect(await store.load(NEW_CLIENT_DRAFT_KEY)).toBeNull();
  });

  it('очищает черновик после успешного сохранения', async () => {
    const store = createClientDraftStore(memoryStorage());

    await store.save(NEW_CLIENT_DRAFT_KEY, DRAFT);
    await store.clear(NEW_CLIENT_DRAFT_KEY);

    expect(await store.load(NEW_CLIENT_DRAFT_KEY)).toBeNull();
  });

  it('ключи черновиков разные для нового клиента и редактирования', () => {
    expect(clientDraftKey('new')).toBe(NEW_CLIENT_DRAFT_KEY);
    expect(clientDraftKey('client-1')).not.toBe(NEW_CLIENT_DRAFT_KEY);
    expect(clientDraftKey('client-1')).not.toBe(clientDraftKey('client-2'));
  });
});
