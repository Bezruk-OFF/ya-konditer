/**
 * Репозиторий клиентов: поиск вариантов и быстрое создание.
 *
 * Контракт из §2 `plans/STAGE-2-ORDERS.md`:
 *
 * - [`clients.search(query, limit): Promise<ClientOption[]>`](clients.ts)
 * - [`clients.create({ name, phone? }): Promise<ClientOption>`](clients.ts)
 *
 * Репозиторий отдаёт только неархивные варианты: выбрать архивного клиента
 * в новом заказе нельзя, а в старых заказах он остаётся видим — за это
 * отвечает карточка заказа, а не справочник.
 *
 * Поиск идёт по имени (подстрока без учёта регистра, в том числе кириллица)
 * или телефону (только по цифрам). Кандидаты нормализуются в адаптере, а не
 * в SQL: SQLite `LIKE` не приводит регистр кириллицы. Пустой запрос даёт
 * первые варианты в порядке имени и ID.
 */

import { asc, eq, isNull } from 'drizzle-orm';
import { ZodError } from 'zod';

import { clients } from '../schema';
import { matchesNameOrPhone, normalizeSearch } from './shared';
import { validationError } from './types';
import type { RepositoryDeps, SqlExecutor } from './types';
import { createClientSchema } from './validation';

/** Клиент в объёме быстрого выбора. */
export interface ClientOption {
    id: string;
    name: string;
    phone: string | null;
}

/** Вход быстрого создания клиента. */
export interface CreateClientInput {
    name: string;
    phone?: string | null;
}

/** Публичный контракт репозитория клиентов. */
export interface ClientsRepository {
    search(query: string, limit: number): Promise<ClientOption[]>;
    create(input: CreateClientInput): Promise<ClientOption>;
}

/** Приводит строку клиента к варианту выбора. */
function toOption(row: { id: string; name: string; phone: string | null }): ClientOption {
    return { id: row.id, name: row.name, phone: row.phone };
}

/**
 * Создаёт репозиторий клиентов.
 *
 * `deps.createId` внедряется: `expo-crypto` недоступен в Node-тестах.
 * `deps.now` нужен для временных меток `createdAt`/`updatedAt`.
 */
export function createClientsRepository(
    db: SqlExecutor,
    deps: RepositoryDeps,
): ClientsRepository {
    return {
        async search(query, limit) {
            // Неархивные клиенты: `archivedAt IS NULL`.
            const rows = db
                .select({ id: clients.id, name: clients.name, phone: clients.phone })
                .from(clients)
                .where(isNull(clients.archivedAt))
                .orderBy(asc(clients.name), asc(clients.id))
                .all();

            const normalized = normalizeSearch(query ?? '');
            const matches = rows.filter((row) => matchesNameOrPhone(row.name, row.phone, normalized));

            const max = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : matches.length;
            return matches.slice(0, max).map(toOption);
        },

        async create(input) {
            let parsed;
            try {
                parsed = createClientSchema.parse(input);
            } catch (error) {
                if (error instanceof ZodError) {
                    throw validationError('Некорректные данные клиента', error.issues);
                }
                throw error;
            }

            const timestamp = deps.now();
            const id = deps.createId();

            db.insert(clients)
                .values({
                    id,
                    name: parsed.name,
                    phone: parsed.phone ?? null,
                    // Новый клиент — физлицо; клиентов с одинаковым именем не объединяем.
                    customerType: 'individual',
                    messenger: null,
                    note: null,
                    tags: [],
                    createdAt: timestamp,
                    updatedAt: timestamp,
                    archivedAt: null,
                })
                .run();

            return { id, name: parsed.name, phone: parsed.phone ?? null };
        },
    };
}

/** Реэкспорт типа строки клиента для удобства вызывающего кода. */
export type { Client } from '../schema';

/** Пустой поиск без запроса — проверка, что клиент существует и не архивный. */
export function findClientById(db: SqlExecutor, id: string): ClientOption | null {
    const row = db.select({ id: clients.id, name: clients.name, phone: clients.phone }).from(clients).where(eq(clients.id, id)).get();

    return row === undefined ? null : toOption(row);
}
