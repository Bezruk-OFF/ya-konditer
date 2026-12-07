/**
 * Репозиторий изделий: выбор из каталога и быстрое создание.
 *
 * Контракт из §2 `plans/STAGE-2-ORDERS.md`:
 *
 * - [`products.search(query, limit): Promise<ProductOption[]>`](products.ts)
 * - [`products.create({ name, basePrice? }): Promise<ProductOption>`](products.ts)
 *
 * Только неархивные варианты в порядке названия и ID. Результат — ID, имя,
 * базовая цена. Имя обязательно, необязательная цена по умолчанию 0 копеек.
 * Базовая цена каталога — только подсказка в форме, а не догма: позиция
 * фиксирует введённую пользователем цену.
 *
 * Полного CRUD здесь нет: редактирование каталога — этап 3.
 */

import { and, asc, eq, isNull } from 'drizzle-orm';
import { ZodError } from 'zod';

import { products } from '../schema';
import { validationError } from './types';
import type { RepositoryDeps, SqlExecutor } from './types';
import { createProductSchema } from './validation';

/** Изделие в объёме быстрого выбора. */
export interface ProductOption {
    id: string;
    name: string;
    /** Копейки. Подсказка при создании позиции. */
    basePrice: number;
}

/** Вход быстрого создания изделия. */
export interface CreateProductInput {
    name: string;
    basePrice?: number | null;
}

/** Публичный контракт репозитория изделий. */
export interface ProductsRepository {
    search(query: string, limit: number): Promise<ProductOption[]>;
    create(input: CreateProductInput): Promise<ProductOption>;
}

/** Приводит строку изделия к варианту выбора. */
function toOption(row: { id: string; name: string; basePrice: number }): ProductOption {
    return { id: row.id, name: row.name, basePrice: row.basePrice };
}

/**
 * Создаёт репозиторий изделий.
 *
 * `deps.createId`/`deps.now` внедряются ради управляемости в тестах.
 */
export function createProductsRepository(
    db: SqlExecutor,
    deps: RepositoryDeps,
): ProductsRepository {
    return {
        async search(query, limit) {
            const trimmed = (query ?? '').trim();
            const max = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : undefined;

            // Только неархивные, в порядке названия и ID. Регистронезависимый поиск
            // по кириллице выполняем в адаптере: SQLite `LIKE` регистр кириллицы
            // не приводит.
            const rows = db
                .select({ id: products.id, name: products.name, basePrice: products.basePrice })
                .from(products)
                .where(isNull(products.archivedAt))
                .orderBy(asc(products.name), asc(products.id))
                .all();

            const normalized = trimmed.toLowerCase();
            const matches =
                normalized === ''
                    ? rows
                    : rows.filter((row) => row.name.toLowerCase().includes(normalized));

            return (max === undefined ? matches : matches.slice(0, max)).map(toOption);
        },

        async create(input) {
            let parsed;
            try {
                parsed = createProductSchema.parse(input);
            } catch (error) {
                if (error instanceof ZodError) {
                    throw validationError('Некорректные данные изделия', error.issues);
                }
                throw error;
            }

            const timestamp = deps.now();
            const id = deps.createId();

            db.insert(products)
                .values({
                    id,
                    name: parsed.name,
                    category: null,
                    photoUri: null,
                    // Необязательная цена по умолчанию 0 копеек.
                    basePrice: parsed.basePrice ?? 0,
                    description: null,
                    createdAt: timestamp,
                    updatedAt: timestamp,
                    archivedAt: null,
                })
                .run();

            return { id, name: parsed.name, basePrice: parsed.basePrice ?? 0 };
        },
    };
}

/** Проверка существования неархивного изделия по ID. */
export function findActiveProduct(db: SqlExecutor, id: string): ProductOption | null {
  const row = db
    .select({ id: products.id, name: products.name, basePrice: products.basePrice })
    .from(products)
    .where(and(eq(products.id, id), isNull(products.archivedAt)))
    .get();

  return row === undefined ? null : toOption(row);
}
