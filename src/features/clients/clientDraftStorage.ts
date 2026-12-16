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
 *
 * Черновик ведётся **только для нового клиента** (мини-правка этапа 5,
 * решение №30, §3.3): незавершённый ввод при создании сохраняется, а брошенные
 * правки существующего клиента — нет. Правила собраны в
 * [`clientDraftPolicy`](clientDraftStorage.ts:186).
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
 * Память сессии: единый объект на весь прогон, когда внешнее хранилище
 * недоступно. Раньше резервное хранилище создавалось на каждый вызов и
 * «переживало перезапуск» только до первого обращения — теперь это одна карта
 * на сессию, и черновик нового клиента не пропадёт даже без внешней базы.
 */
let fallbackMemory: DraftStorage | null = null;

/**
 * Возвращает рабочее хранилище черновиков, выбирая лучшее доступное.
 *
 * Порядок попыток: `localStorage` (web) → `expo-sqlite/kv-store` (устройство) →
 * память. Выбор кэшируется: решение принимается один раз за сессию.
 */
export async function resolveDraftStorage(): Promise<DraftStorage> {
  if (cachedStorage === undefined) {
    const web = createWebStorage();
    cachedStorage = web !== null ? web : await createKvStorage();
  }

  if (cachedStorage !== null) return cachedStorage;
  fallbackMemory ??= createMemoryStorage();
  return fallbackMemory;
}

/** Сбрасывает кэш выбранного хранилища. Нужен тестам и повторной инициализации. */
export function resetDraftStorageCache(): void {
  cachedStorage = undefined;
  fallbackMemory = null;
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

/**
 * Политика черновика формы клиента (мини-правка этапа 5, решение №30, §3.3).
 *
 * Черновик ведётся **только для нового клиента**: незавершённый ввод при
 * создании переживает уход с экрана и перезапуск (§3 `plans/STAGE-3-CLIENTS.md`),
 * а брошенные правки существующего клиента восстанавливать не нужно — при
 * повторном входе показывается последнее явно сохранённое значение карточки.
 * Это же поведение-образец у каталога ([`ProductForm`](../catalog/components/ProductForm.tsx)).
 *
 * Политика собрана в одном месте, чтобы и форма, и тесты опирались на одну
 * функцию, а не повторяли условие `clientId === null` по месту.
 */
export const clientDraftPolicy = {
  /**
   * Что показать при открытии формы: черновик с диска поднимается только для
   * нового клиента; при редактировании форма берёт карточку.
   */
  liftStoredDraft(clientId: string | null): boolean {
    return clientId === null;
  },
  /** Сохранять ли ввод автоматически: только незавершённое создание. */
  autoSaveDraft(clientId: string | null): boolean {
    return clientId === null;
  },
  /**
   * Сохранять ли черновик при выходе без явного сохранения.
   *
   * У редактирования своего черновика нет — там нечего оставлять на диске.
   */
  keepDraftOnLeave(clientId: string | null): boolean {
    return clientId === null;
  },
} as const;

/**
 * Жизненный цикл черновика над конкретным хранилищем.
 *
 * Отдельные функции принимают `DraftStorage`, чтобы тест мог подставить
 * хранилище в памяти и проверить оба сценария-близнеца: «черновик нового
 * клиента переживает перезапуск» и «правки редактирования не восстают».
 */
export interface ClientDraftFlow {
  /**
   * Открытие формы: что показать и как привести хранилище в согласованный вид.
   *
   * Для нового клиента — читает черновик (поднимает незавершённый ввод). Для
   * редактирования черновик библиотеки **не нужен и опасен**: сохранённый
   * старой версией приложения он «восстал» бы поверх карточки, поэтому такой
   * legacy-черновик очищается. Черновик нового клиента не трогается.
   */
  open(key: string, clientId: string | null): Promise<ClientDraft | null>;
  /**
   * Выход без явного сохранения.
   *
   * При создании ввод досохраняется (даже если не успел сработать автосейв);
   * при редактировании ничего не пишется — брошенные правки не «восстают».
   */
  keepOnLeave(key: string, draft: ClientDraft, clientId: string | null): Promise<void>;
}

/** Создаёт жизненный цикл черновика над готовым `DraftStorage`. */
export function createClientDraftFlow(storage: DraftStorage): ClientDraftFlow {
  return {
    async open(key, clientId) {
      const raw = await storage.read(key);

      if (clientDraftPolicy.liftStoredDraft(clientId)) return parseClientDraft(raw);

      // Редактирование: черновик библиотеки не поднимаем. Если запись есть —
      // она осталась от прежней версии приложения и подлежит очистке.
      if (raw !== null) await storage.remove(key);
      return null;
    },

    async keepOnLeave(key, draft, clientId) {
      if (!clientDraftPolicy.keepDraftOnLeave(clientId)) return;
      await storage.write(key, serializeClientDraft(draft));
    },
  };
}

/** Живой жизненный цикл черновика: использует лучшее доступное хранилище. */
export async function openClientDraft(
  key: string,
  clientId: string | null,
): Promise<ClientDraft | null> {
  return createClientDraftFlow(await resolveDraftStorage()).open(key, clientId);
}

/** Живое сохранение черновика при выходе без явного сохранения. */
export async function keepClientDraftOnLeave(
  key: string,
  draft: ClientDraft,
  clientId: string | null,
): Promise<void> {
  await createClientDraftFlow(await resolveDraftStorage()).keepOnLeave(key, draft, clientId);
}
