/**
 * Хранилище черновиков формы изделия (этап 3, §7 `plans/STAGE-3-CLIENTS.md`).
 *
 * Повторяет приём [`clientDraftStorage`](../clients/clientDraftStorage.ts):
 * незавершённый ввод не должен пропасть при уходе с экрана. Слой тонкий и
 * подменяемый:
 *
 * - web — `localStorage` браузера;
 * - устройство — `expo-sqlite/kv-store` (хранилище «ключ — значение» поверх
 *   той же локальной базы, без новых таблиц и миграций);
 * - если ни одно недоступно — память текущей сессии.
 *
 * Модуль не импортирует нативный пакет статически: динамический `import()`
 * внутри try/catch не тянет `expo-sqlite` в web-бандл и в Node-тесты.
 */

import { parseProductDraft, serializeProductDraft } from './productDraft';
import type { ProductDraft } from './productDraft';

/** Префикс ключей черновиков: отделяет их от прочих записей хранилища. */
export const CATALOG_DRAFT_PREFIX = 'draft|catalog|';

/** Ключ черновика изделия: у создания и редактирования он свой. */
export function catalogDraftKey(id: string | null): string {
  return `${CATALOG_DRAFT_PREFIX}${id ?? 'new'}`;
}

/** Минимальный интерфейс хранилища: подменяется в тестах. */
interface DraftStorage {
  read(key: string): Promise<string | null>;
  write(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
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
    storage.setItem('__yk_catalog_probe__', '1');
    storage.removeItem('__yk_catalog_probe__');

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

/** Возвращает рабочее хранилище черновиков, выбирая лучшее доступное. */
async function resolveStorage(): Promise<DraftStorage> {
  if (cachedStorage !== undefined) return cachedStorage ?? createMemoryStorage();

  cachedStorage = createWebStorage();
  if (cachedStorage !== null) return cachedStorage;

  cachedStorage = await createKvStorage();
  return cachedStorage ?? createMemoryStorage();
}

/** Читает черновик; `null` — черновика нет. */
export async function loadProductDraft(key: string): Promise<ProductDraft | null> {
  const storage = await resolveStorage();
  const raw = await storage.read(key);
  return raw === null ? null : parseProductDraft(raw);
}

/** Записывает черновик. */
export async function saveProductDraft(key: string, draft: ProductDraft): Promise<void> {
  const storage = await resolveStorage();
  await storage.write(key, serializeProductDraft(draft));
}

/** Удаляет черновик: вызывается после успешного сохранения. */
export async function clearProductDraft(key: string): Promise<void> {
  const storage = await resolveStorage();
  await storage.remove(key);
}
