/**
 * Хранилище черновиков формы клиента (этап 3, §3 `plans/STAGE-3-CLIENTS.md`).
 *
 * Требование спецификации: незавершённый ввод переживает уход с экрана и
 * перезапуск приложения. Слой намеренно тонкий и подменяемый:
 *
 * - приложение хранит черновики в `expo-sqlite/kv-store` — это хранилище
 *   «ключ — значение» поверх той же локальной базы, без новых таблиц и миграций;
 * - на web, где локальная база доступна не всегда, используется `localStorage`
 *   браузера;
 * - если ни одно хранилище недоступно, черновик живёт в памяти текущей сессии:
 *   форма продолжает работать, но после перезапуска начнёт с чистого листа.
 *
 * Модуль не импортирует `expo-sqlite` статически: динамический `import()`
 * внутри try/catch повторяет приём адаптера уведомлений и не тянет нативный
 * модуль в web-бандл и в Node-тесты. Логика черновика — в
 * [`clientDraft`](clientDraft.ts); здесь только хранение строки.
 */

import { parseClientDraft, serializeClientDraft } from './clientDraft';
import type { ClientDraft } from './clientDraft';

/** Минимальный интерфейс хранилища: подменяется в тестах. */
export interface DraftStorage {
  read(key: string): Promise<string | null>;
  write(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}

/** Префикс ключей черновиков: отделяет их от прочих записей хранилища. */
export const DRAFT_KEY_PREFIX = 'draft|client|';

/** Ключ черновика нового клиента. */
export const NEW_CLIENT_DRAFT_KEY = `${DRAFT_KEY_PREFIX}new`;

/** Ключ черновика редактирования клиента. */
export function clientDraftKey(id: string): string {
  return `${DRAFT_KEY_PREFIX}${id}`;
}

/** Хранилище в памяти: последний резерв, когда внешнее недоступно. */
function createMemoryStorage(): DraftStorage {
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

/** Хранилище поверх `localStorage` браузера, если он доступен. */
function createWebStorage(): DraftStorage | null {
  try {
    const storage = (globalThis as { localStorage?: Storage }).localStorage;
    if (storage === undefined) return null;

    // Проверяем доступность на пустой записи: приватный режим браузера может
    // выбрасывать исключение при любом обращении.
    storage.setItem('__yk_probe__', '1');
    storage.removeItem('__yk_probe__');

    return {
      async read(key) {
        return storage.getItem(key);
      },
      async write(key, value) {
        storage.setItem(key, value);
      },
      async remove(key) {
        storage.removeItem(key);
      },
    };
  } catch {
    return null;
  }
}

/** Хранилище поверх `expo-sqlite/kv-store` (нативная платформа). */
async function createKvStorage(): Promise<DraftStorage | null> {
  try {
    const module = (await import('expo-sqlite/kv-store')) as {
      default: {
        getItem(key: string): Promise<string | null>;
        setItem(key: string, value: string): Promise<void>;
        removeItem(key: string): Promise<void>;
      };
    };
    const store = module.default;

    return {
      async read(key) {
        return store.getItem(key);
      },
      async write(key, value) {
        await store.setItem(key, value);
      },
      async remove(key) {
        await store.removeItem(key);
      },
    };
  } catch {
    return null;
  }
}

/** Кэш выбранного хранилища: `undefined` — ещё не решали, `null` — нет внешнего. */
let cachedStorage: DraftStorage | null | undefined;

/**
 * Возвращает рабочее хранилище черновиков, выбирая лучшее доступное.
 *
 * Порядок попыток: `localStorage` (web) → `expo-sqlite/kv-store` (устройство) →
 * память. Выбор кэшируется: решение принимается один раз за сессию.
 */
export async function resolveDraftStorage(): Promise<DraftStorage> {
  if (cachedStorage !== undefined) return cachedStorage ?? createMemoryStorage();

  const web = createWebStorage();
  if (web !== null) {
    cachedStorage = web;
    return web;
  }

  const kv = await createKvStorage();
  cachedStorage = kv ?? null;
  return kv ?? createMemoryStorage();
}

/** Сбрасывает кэш выбранного хранилища. Нужен тестам и повторной инициализации. */
export function resetDraftStorageCache(): void {
  cachedStorage = undefined;
}

/** Чтение и запись черновика в форме «строка ↔ объект». */
export interface ClientDraftStore {
  load(key: string): Promise<ClientDraft | null>;
  save(key: string, draft: ClientDraft): Promise<void>;
  clear(key: string): Promise<void>;
}

/**
 * Создаёт хранилище черновиков над готовым `DraftStorage`.
 *
 * Разделение «логика ↔ хранение» позволяет тесту подсунуть простое хранилище
 * в памяти и проверить сериализацию без нативных модулей.
 */
export function createClientDraftStore(storage: DraftStorage): ClientDraftStore {
  return {
    async load(key) {
      return parseClientDraft(await storage.read(key));
    },
    async save(key, draft) {
      await storage.write(key, serializeClientDraft(draft));
    },
    async clear(key) {
      await storage.remove(key);
    },
  };
}

/** Живое хранилище черновиков приложения: использует лучшее доступное. */
export async function loadClientDraft(key: string): Promise<ClientDraft | null> {
  return (await resolveDraftStorage()).read(key).then(parseClientDraft);
}

/** Сохраняет черновик в лучшее доступное хранилище. */
export async function saveClientDraft(key: string, draft: ClientDraft): Promise<void> {
  const storage = await resolveDraftStorage();
  await storage.write(key, serializeClientDraft(draft));
}

/** Удаляет черновик из лучшего доступного хранилища. */
export async function clearClientDraft(key: string): Promise<void> {
  const storage = await resolveDraftStorage();
  await storage.remove(key);
}
