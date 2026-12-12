/**
 * Репозиторий адресов клиента на базе `client_addresses` (§6
 * `plans/STAGE-3-CLIENTS.md`).
 *
 * Решение по размещению. Адреса вынесены в отдельный файл, а не добавлены
 * в [`clients.ts`](clients.ts). Причины:
 *
 * - схема соответствует отдельной сущности `client_addresses` с вкладкой
 *   «Адреса» в карточке — это полноценный CRUD со своими инвариантами;
 * - заказы ссылаются на адрес (`orders.delivery_address_id`) и читают его из
 *   своего репозитория, поэтому отдельный модуль не создаёт цикла импортов и
 *   держит «адресную» логику подальше от контактов и дат;
 * - `clients.ts` уже покрывает клиента, телефоны, соцсети и значимые даты, и
 *   добавление туда адресов раздуло бы модуль до трёх независимых тем.
 *
 * Инвариант: у клиента ровно один адрес по умолчанию, если адреса есть.
 * Пометка адреса по умолчанию снимает флаг с остальных, удаление
 * предпочтительного продвигает следующий по порядку создания.
 *
 * Адрес — снимок для заказа: правка адресной книги не переписывает текст в
 * уже созданных заказах (за это отвечает снимок `orders.delivery_address_text`).
 */

import { and, asc, eq } from 'drizzle-orm';
import { ZodError } from 'zod';

import { clientAddresses, clients } from '../schema';
import type { AddressLabel } from '../schema';
import { notFoundError, validationError } from './types';
import type { RepositoryDeps, SqlExecutor } from './types';
import { clientAddressSchema, updateClientAddressSchema } from './validation';

/** Адрес клиента. */
export interface ClientAddressView {
  id: string;
  clientId: string;
  label: AddressLabel;
  /** Адрес, подставляемый в новый заказ первым. */
  isDefault: boolean;
  address: string;
  entrance: string | null;
  floor: string | null;
  intercom: string | null;
  comment: string | null;
  createdAt: string;
}

/** Вход создания адреса. */
export interface CreateAddressInput {
  label?: AddressLabel;
  address: string;
  isDefault?: boolean;
  entrance?: string | null;
  floor?: string | null;
  intercom?: string | null;
  comment?: string | null;
}

/** Вход обновления адреса. Отсутствующий ключ — «не менять». */
export interface UpdateAddressInput {
  label?: AddressLabel;
  address?: string;
  isDefault?: boolean;
  entrance?: string | null;
  floor?: string | null;
  intercom?: string | null;
  comment?: string | null;
}

/** Публичный контракт репозитория адресов. */
export interface AddressesRepository {
  list(clientId: string): Promise<ClientAddressView[]>;
  /** Адрес по умолчанию либо `null`, если адресов нет. */
  getDefault(clientId: string): Promise<ClientAddressView | null>;
  getById(clientId: string, addressId: string): Promise<ClientAddressView | null>;
  create(clientId: string, input: CreateAddressInput): Promise<ClientAddressView>;
  update(
    clientId: string,
    addressId: string,
    input: UpdateAddressInput,
  ): Promise<ClientAddressView>;
  remove(clientId: string, addressId: string): Promise<void>;
}

/** Преобразует ошибку Zod в ошибку репозитория с кодом `validation`. */
function parseOrThrow<T>(parse: () => T, message: string): T {
  try {
    return parse();
  } catch (error) {
    if (error instanceof ZodError) {
      throw validationError(message, error.issues);
    }
    throw error;
  }
}

/** Приводит строку таблицы к модели адреса. */
function toView(row: {
  id: string;
  clientId: string;
  label: AddressLabel;
  isDefault: boolean;
  address: string;
  entrance: string | null;
  floor: string | null;
  intercom: string | null;
  comment: string | null;
  createdAt: string;
}): ClientAddressView {
  return { ...row };
}

/** Требует существования клиента. */
function requireClient(db: SqlExecutor, clientId: string): void {
  const row = db.select({ id: clients.id }).from(clients).where(eq(clients.id, clientId)).get();
  if (row === undefined) throw notFoundError('Клиент не найден');
}

/** Читает адреса клиента в стабильном порядке: по умолчанию, затем по дате. */
function readAddresses(db: SqlExecutor, clientId: string): ClientAddressView[] {
  const rows = db
    .select()
    .from(clientAddresses)
    .where(eq(clientAddresses.clientId, clientId))
    .orderBy(asc(clientAddresses.createdAt), asc(clientAddresses.id))
    .all();

  // Адрес по умолчанию показываем первым: карточка и выбор в заказе читают
  // его из начала списка, а порядок остальных — по времени создания.
  return rows.map(toView).sort((left, right) => Number(right.isDefault) - Number(left.isDefault));
}

/**
 * Гарантирует «ровно один адрес по умолчанию», если адреса есть.
 *
 * Вызывается после мутаций: удаление или снятие флага не должно оставить
 * клиента без подставляемого адреса, пока у него есть хотя бы один.
 */
function enforceDefaultAddress(db: SqlExecutor, clientId: string): void {
  const rows = db
    .select({ id: clientAddresses.id, isDefault: clientAddresses.isDefault })
    .from(clientAddresses)
    .where(eq(clientAddresses.clientId, clientId))
    .orderBy(asc(clientAddresses.createdAt), asc(clientAddresses.id))
    .all();

  if (rows.length === 0) return;
  if (rows.some((row) => row.isDefault)) return;

  db.update(clientAddresses)
    .set({ isDefault: true })
    .where(eq(clientAddresses.id, rows[0]!.id))
    .run();
}

/** Снимает флаг по умолчанию со всех адресов клиента и ставит его одному. */
function markDefaultAddress(db: SqlExecutor, clientId: string, addressId: string): void {
  db.update(clientAddresses)
    .set({ isDefault: false })
    .where(eq(clientAddresses.clientId, clientId))
    .run();
  db.update(clientAddresses)
    .set({ isDefault: true })
    .where(eq(clientAddresses.id, addressId))
    .run();
}

/**
 * Создаёт репозиторий адресов.
 *
 * `deps.createId`/`deps.now` внедряются ради управляемости в Node-тестах.
 */
export function createAddressesRepository(
  db: SqlExecutor,
  deps: RepositoryDeps,
): AddressesRepository {
  /** Чтение одного адреса клиента — общий помощник для create/update. */
  function getById(clientId: string, addressId: string): ClientAddressView | null {
    const row = db
      .select()
      .from(clientAddresses)
      .where(and(eq(clientAddresses.id, addressId), eq(clientAddresses.clientId, clientId)))
      .get();

    return row === undefined ? null : toView(row);
  }

  return {
    async list(clientId) {
      return readAddresses(db, clientId);
    },

    async getDefault(clientId) {
      const rows = readAddresses(db, clientId);
      return rows.find((row) => row.isDefault) ?? null;
    },

    async getById(clientId, addressId) {
      return getById(clientId, addressId);
    },

    async create(clientId, input) {
      const parsed = parseOrThrow(
        () => clientAddressSchema.parse(input),
        'Некорректные данные адреса',
      );
      requireClient(db, clientId);

      const timestamp = deps.now();
      const id = deps.createId();

      db.transaction((tx) => {
        tx.insert(clientAddresses)
          .values({
            id,
            clientId,
            label: parsed.label,
            // Первый адрес всегда становится адресом по умолчанию: иначе
            // клиент остался бы без подставляемого адреса.
            isDefault: false,
            address: parsed.address,
            entrance: parsed.entrance,
            floor: parsed.floor,
            intercom: parsed.intercom,
            comment: parsed.comment,
            createdAt: timestamp,
          })
          .run();

        const count = tx
          .select({ id: clientAddresses.id })
          .from(clientAddresses)
          .where(eq(clientAddresses.clientId, clientId))
          .all().length;

        if (parsed.isDefault || count === 1) markDefaultAddress(tx, clientId, id);
        else enforceDefaultAddress(tx, clientId);
      });

      const created = getById(clientId, id);
      if (created === null) throw notFoundError('Адрес не найден после создания');
      return created;
    },

    async update(clientId, addressId, input) {
      const parsed = parseOrThrow(
        () => updateClientAddressSchema.parse(input ?? {}),
        'Некорректные данные адреса',
      );
      requireClient(db, clientId);

      const existing = db
        .select({ id: clientAddresses.id })
        .from(clientAddresses)
        .where(and(eq(clientAddresses.id, addressId), eq(clientAddresses.clientId, clientId)))
        .get();
      if (existing === undefined) throw notFoundError('Адрес не найден');

      const patch = {
        ...(input.label !== undefined ? { label: parsed.label as AddressLabel } : {}),
        ...(input.address !== undefined ? { address: parsed.address as string } : {}),
        ...(input.entrance !== undefined ? { entrance: parsed.entrance ?? null } : {}),
        ...(input.floor !== undefined ? { floor: parsed.floor ?? null } : {}),
        ...(input.intercom !== undefined ? { intercom: parsed.intercom ?? null } : {}),
        ...(input.comment !== undefined ? { comment: parsed.comment ?? null } : {}),
      };

      db.transaction((tx) => {
        if (Object.keys(patch).length > 0) {
          tx.update(clientAddresses).set(patch).where(eq(clientAddresses.id, addressId)).run();
        }

        if (parsed.isDefault === true) markDefaultAddress(tx, clientId, addressId);
        else enforceDefaultAddress(tx, clientId);
      });

      const updated = getById(clientId, addressId);
      if (updated === null) throw notFoundError('Адрес не найден после обновления');
      return updated;
    },

    async remove(clientId, addressId) {
      requireClient(db, clientId);
      db.transaction((tx) => {
        const existing = tx
          .select({ id: clientAddresses.id })
          .from(clientAddresses)
          .where(and(eq(clientAddresses.id, addressId), eq(clientAddresses.clientId, clientId)))
          .get();
        if (existing === undefined) throw notFoundError('Адрес не найден');

        tx.delete(clientAddresses).where(eq(clientAddresses.id, addressId)).run();
        // Удалили адрес по умолчанию — продвигаем следующий.
        enforceDefaultAddress(tx, clientId);
      });
    },
  };
}
