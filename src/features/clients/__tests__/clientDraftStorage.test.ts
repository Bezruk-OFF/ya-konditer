/**
 * Тесты хранилища черновиков (§3 `plans/STAGE-3-CLIENTS.md`, мини-правка
 * этапа 5, §3.3 `plans/STAGE-5-FIXES.md`).
 *
 * Проверяется обещание «черновик переживает перезапуск»: сериализация и
 * обратный разбор через подменяемое хранилище, а также очистка после
 * успешного сохранения. Отдельно — оба сценария-близнеца политики черновика
 * (решение №30):
 *
 * - **создание** — черновик нового клиента сохраняется при уходе с экрана и
 *   переживает перезапуск (повторное монтирование формы);
 * - **редактирование** — правки без явного сохранения не восстают: черновик не
 *   поднимается и не пишется, а legacy-запись прежней версии очищается.
 *
 * Нативные модули не поднимаются: логика хранения отделена от них интерфейсом
 * `DraftStorage`, а жизненный цикл — фабрикой `createClientDraftFlow`.
 */

import {
  clientDraftKey,
  clientDraftPolicy,
  createClientDraftFlow,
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

/** Черновик-правка редактирования: то, что пользователь не сохранил явно. */
const EDITED_DRAFT: ClientDraft = { ...DRAFT, name: 'Мария (не сохранено)', note: 'черновик' };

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

describe('политика черновика: создание и редактирование', () => {
  it('поднимает, автосохраняет и оставляет черновик только при создании', () => {
    expect(clientDraftPolicy.liftStoredDraft(null)).toBe(true);
    expect(clientDraftPolicy.autoSaveDraft(null)).toBe(true);
    expect(clientDraftPolicy.keepDraftOnLeave(null)).toBe(true);

    expect(clientDraftPolicy.liftStoredDraft('client-1')).toBe(false);
    expect(clientDraftPolicy.autoSaveDraft('client-1')).toBe(false);
    expect(clientDraftPolicy.keepDraftOnLeave('client-1')).toBe(false);
  });
});

describe('жизненный цикл черновика: создание нового клиента', () => {
  it('черновик сохраняется при уходе с экрана и переживает перезапуск', async () => {
    const storage = memoryStorage();
    const firstOpen = createClientDraftFlow(storage);

    // Первое открытие формы: черновика ещё нет.
    expect(await firstOpen.open(NEW_CLIENT_DRAFT_KEY, null)).toBeNull();

    // Пользователь начал вводить и ушёл без сохранения.
    await firstOpen.keepOnLeave(NEW_CLIENT_DRAFT_KEY, DRAFT, null);

    // Перезапуск приложения: новый экземпляр жизненного цикла над тем же
    // хранилищем видит сохранённый ввод.
    const afterRestart = createClientDraftFlow(storage);
    expect(await afterRestart.open(NEW_CLIENT_DRAFT_KEY, null)).toEqual(DRAFT);
  });
});

describe('жизненный цикл черновика: редактирование', () => {
  const editKey = clientDraftKey('client-1');

  it('правки без явного сохранения не восстают при повторном входе', async () => {
    const storage = memoryStorage();
    const flow = createClientDraftFlow(storage);

    // Пользователь правил карточку и ушёл без сохранения.
    await flow.keepOnLeave(editKey, EDITED_DRAFT, 'client-1');

    // Повторный вход: черновик не поднимается и не пишется — форма покажет
    // последнее явно сохранённое значение карточки.
    expect(await flow.open(editKey, 'client-1')).toBeNull();
    expect(await storage.read(editKey)).toBeNull();
  });

  it('legacy-черновик редактирования очищается при входе', async () => {
    const storage = memoryStorage();
    // Запись осталась от прежней версии приложения, где черновик вёлся и в
    // редактировании.
    await storage.write(editKey, JSON.stringify(EDITED_DRAFT));

    const flow = createClientDraftFlow(storage);

    expect(await flow.open(editKey, 'client-1')).toBeNull();
    expect(await storage.read(editKey)).toBeNull();
  });

  it('не трогает черновик нового клиента', async () => {
    const storage = memoryStorage();
    const flow = createClientDraftFlow(storage);
    await flow.keepOnLeave(NEW_CLIENT_DRAFT_KEY, DRAFT, null);

    // Вход в редактирование другого клиента очищает только его legacy-черновик.
    await flow.open(editKey, 'client-1');

    expect(await flow.open(NEW_CLIENT_DRAFT_KEY, null)).toEqual(DRAFT);
  });
});
