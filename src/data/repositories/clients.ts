/**
 * Репозиторий клиентов: быстрый выбор/создание, полный CRUD карточки, контакты
 * (телефоны и социальные сети), значимые даты и списочные агрегаты.
 *
 * Контракт из §2–§5 `plans/STAGE-3-CLIENTS.md`:
 *
 * - [`clients.search(query, limit)`](clients.ts) — поиск по имени и **всем**
 *   телефонам клиента; отдаёт только неархивные варианты;
 * - [`clients.create(input)`](clients.ts) — быстрое создание (совместимо с §2
 *   этапа 2: только имя и телефон);
 * - [`clients.getDetail(id)`](clients.ts), [`clients.update(id, input)`](clients.ts),
 *   [`clients.archive(id)`](clients.ts) — чтение/обновление/мягкое удаление;
 * - [`clients.list()`](clients.ts) — список с числом и суммой неотменённых
 *   заказов (один агрегатный запрос, без N+1);
 * - CRUD телефонов, соцсетей и значимых дат.
 *
 * Совместимость с переносом контактов (решение №9). Колонки `clients.phone`
 * и `clients.messenger` остаются архивом, а быстрый поиск учитывает и новые
 * таблицы, и архивные значения, чтобы старый код и миграционный период не
 * теряли контакты. Чтение карточки заказа с тем же фолбэком живёт в
 * [`shared.ts`](shared.ts), чтобы не заводить цикл импортов.
 *
 * Инварианты контактов: у клиента ровно один предпочтительный телефон, если
 * телефоны вообще есть (переключение снимает признак с остальных, удаление
 * предпочтительного продвигает следующий), и ровно один адрес по умолчанию —
 * эта часть вынесена в [`addresses.ts`](addresses.ts). Порядок задаёт
 * `position`, затем `id`.
 *
 * Репозиторий асинхронный, хотя драйвер `expo-sqlite` синхронный: сигнатуры
 * сохраняют семантику будущего сетевого адаптера (`deps.createId`/`deps.now`
 * внедряются, потому что `expo-crypto` и часы недоступны в Node-тестах).
 */

import { and, asc, eq, isNull, ne, sql } from 'drizzle-orm';
import { ZodError } from 'zod';

import { clientPhones, clientSignificantDates, clientSocials, clients, orders } from '../schema';
import type { CustomerType } from '../schema';
import { normalizeSearch, phoneDigits } from './shared';
import { notFoundError, validationError } from './types';
import type { RepositoryDeps, SqlExecutor } from './types';
import {
  clientPhoneSchema,
  clientSignificantDateSchema,
  clientSocialSchema,
  createClientSchema,
  updateClientPhoneSchema,
  updateClientSchema,
  updateClientSignificantDateSchema,
  updateClientSocialSchema,
} from './validation';

/** Клиент в объёме быстрого выбора. */
export interface ClientOption {
  id: string;
  name: string;
  /** Предпочтительный телефон (или первый доступный), иначе `null`. */
  phone: string | null;
}

/** Вход быстрого создания клиента (совместим с §2 этапа 2). */
export interface CreateClientInput {
  name: string;
  phone?: string | null;
  customerType?: CustomerType;
  note?: string | null;
  tags?: string[];
}

/** Вход обновления клиента. Отсутствующий ключ — «не менять». */
export interface UpdateClientInput {
  name?: string;
  customerType?: CustomerType;
  note?: string | null;
  tags?: string[];
}

/** Список клиентов: агрегаты по неотменённым заказам. */
export interface ClientListItem {
  id: string;
  name: string;
  customerType: CustomerType;
  note: string | null;
  tags: string[];
  archived: boolean;
  /** Число неотменённых заказов. */
  orderCount: number;
  /** Сумма сохранённых итогов неотменённых заказов, копейки. */
  ordersAmount: number;
}

/** Телефон клиента. */
export interface ClientPhoneView {
  id: string;
  phone: string;
  isPreferred: boolean;
  position: number;
}

/** Социальная сеть или текстовый контакт клиента. */
export interface ClientSocialView {
  id: string;
  platform: string;
  /** Ссылка `http`/`https` или `null` для текстового контакта. */
  url: string | null;
  position: number;
}

/** Значимая дата клиента. */
export interface ClientSignificantDateView {
  id: string;
  title: string;
  /** Календарная дата `YYYY-MM-DD`. */
  date: string;
  isAnnual: boolean;
  reminderEnabled: boolean;
  reminderDaysBefore: number;
  notificationIds: string[];
}

/**
 * Значимая дата клиента вместе с именем клиента — плоская строка для календаря.
 *
 * Отличается от [`ClientSignificantDateView`](clients.ts) тем, что не привязана
 * к одному клиенту: это элемент общего набора всех дат (join с `clients`),
 * поэтому вместо `id` даты используется явное `dateId`, а имя клиента отдаётся
 * отдельным полем.
 */
export interface ClientSignificantDateEntry {
  /** Идентификатор самой значимой даты. */
  dateId: string;
  clientId: string;
  /** Имя клиента из таблицы `clients`. */
  clientName: string;
  title: string;
  /** Календарная дата `YYYY-MM-DD`. */
  date: string;
  isAnnual: boolean;
}

/** Полная карточка клиента без списка заказов (историю отдаёт `orders`). */
export interface ClientDetail {
  id: string;
  name: string;
  customerType: CustomerType;
  note: string | null;
  tags: string[];
  archived: boolean;
  createdAt: string;
  updatedAt: string;
  orderCount: number;
  ordersAmount: number;
  phones: ClientPhoneView[];
  socials: ClientSocialView[];
  significantDates: ClientSignificantDateView[];
}

/** Вход добавления телефона. */
export interface AddPhoneInput {
  phone: string;
  isPreferred?: boolean;
  position?: number;
}

/** Вход обновления телефона. */
export interface UpdatePhoneInput {
  phone?: string;
  isPreferred?: boolean;
  position?: number;
}

/** Вход добавления соцсети/контакта. */
export interface AddSocialInput {
  platform: string;
  url?: string | null;
}

/** Вход обновления соцсети/контакта. */
export interface UpdateSocialInput {
  platform?: string;
  url?: string | null;
}

/** Вход добавления значимой даты. */
export interface AddSignificantDateInput {
  title: string;
  date: string;
  isAnnual?: boolean;
  reminderEnabled?: boolean;
  reminderDaysBefore?: number;
  notificationIds?: string[];
}

/** Вход обновления значимой даты. */
export interface UpdateSignificantDateInput {
  title?: string;
  date?: string;
  isAnnual?: boolean;
  reminderEnabled?: boolean;
  reminderDaysBefore?: number;
  notificationIds?: string[];
}

/** Публичный контракт репозитория клиентов. */
export interface ClientsRepository {
  search(query: string, limit: number): Promise<ClientOption[]>;
  create(input: CreateClientInput): Promise<ClientOption>;
  getDetail(id: string): Promise<ClientDetail | null>;
  update(id: string, input: UpdateClientInput): Promise<ClientDetail>;
  /** Мягкое удаление: клиент уходит из списка, история заказов цела. */
  archive(id: string): Promise<void>;
  list(options?: { includeArchived?: boolean }): Promise<ClientListItem[]>;

  listPhones(clientId: string): Promise<ClientPhoneView[]>;
  addPhone(clientId: string, input: AddPhoneInput): Promise<ClientPhoneView>;
  updatePhone(clientId: string, phoneId: string, input: UpdatePhoneInput): Promise<ClientPhoneView>;
  removePhone(clientId: string, phoneId: string): Promise<void>;

  listSocials(clientId: string): Promise<ClientSocialView[]>;
  addSocial(clientId: string, input: AddSocialInput): Promise<ClientSocialView>;
  updateSocial(
    clientId: string,
    socialId: string,
    input: UpdateSocialInput,
  ): Promise<ClientSocialView>;
  removeSocial(clientId: string, socialId: string): Promise<void>;

  listSignificantDates(clientId: string): Promise<ClientSignificantDateView[]>;
  /**
   * Читает все значимые даты всех клиентов с именами одним запросом.
   * Без фильтра архива — как в карточке клиента.
   */
  listAllSignificantDates(): Promise<ClientSignificantDateEntry[]>;
  addSignificantDate(
    clientId: string,
    input: AddSignificantDateInput,
  ): Promise<ClientSignificantDateView>;
  updateSignificantDate(
    clientId: string,
    dateId: string,
    input: UpdateSignificantDateInput,
  ): Promise<ClientSignificantDateView>;
  removeSignificantDate(clientId: string, dateId: string): Promise<void>;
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

/** Приводит строку клиента к варианту быстрого выбора. */
function toOption(row: { id: string; name: string }, phone: string | null): ClientOption {
  return { id: row.id, name: row.name, phone };
}

/** Предпочтительный либо первый телефон из списка строк. */
function pickPreferredPhone(
  rows: readonly { phone: string; isPreferred: boolean }[],
): string | null {
  if (rows.length === 0) return null;
  return (rows.find((row) => row.isPreferred) ?? rows[0]!).phone;
}

/**
 * Гарантирует «ровно один предпочтительный телефон», если телефоны есть.
 *
 * Если ни один не помечен — продвигает первый по порядку; если помечены
 * несколько — оставляет первый. Вызывается после мутаций внутри транзакции.
 */
function enforcePreferredPhone(db: SqlExecutor, clientId: string): void {
  const rows = db
    .select({ id: clientPhones.id, isPreferred: clientPhones.isPreferred })
    .from(clientPhones)
    .where(eq(clientPhones.clientId, clientId))
    .orderBy(asc(clientPhones.position), asc(clientPhones.id))
    .all();

  if (rows.length === 0) return;
  if (rows.some((row) => row.isPreferred)) return;

  db.update(clientPhones).set({ isPreferred: true }).where(eq(clientPhones.id, rows[0]!.id)).run();
}

/** Снимает признак предпочтительного со всех телефонов и ставит его одному. */
function markPreferredPhone(db: SqlExecutor, clientId: string, phoneId: string): void {
  db.update(clientPhones)
    .set({ isPreferred: false })
    .where(eq(clientPhones.clientId, clientId))
    .run();
  db.update(clientPhones).set({ isPreferred: true }).where(eq(clientPhones.id, phoneId)).run();
}

/** Читает телефоны клиента из таблицы в стабильном порядке. */
function readPhones(db: SqlExecutor, clientId: string): ClientPhoneView[] {
  return db
    .select({
      id: clientPhones.id,
      phone: clientPhones.phone,
      isPreferred: clientPhones.isPreferred,
      position: clientPhones.position,
    })
    .from(clientPhones)
    .where(eq(clientPhones.clientId, clientId))
    .orderBy(asc(clientPhones.position), asc(clientPhones.id))
    .all();
}

/** Читает соцсети/контакты клиента из таблицы в стабильном порядке. */
function readSocials(db: SqlExecutor, clientId: string): ClientSocialView[] {
  return db
    .select({
      id: clientSocials.id,
      platform: clientSocials.platform,
      url: clientSocials.url,
      position: clientSocials.position,
    })
    .from(clientSocials)
    .where(eq(clientSocials.clientId, clientId))
    .orderBy(asc(clientSocials.position), asc(clientSocials.id))
    .all();
}

/** Читает значимые даты клиента: по календарной дате, затем по ID. */
function readSignificantDates(db: SqlExecutor, clientId: string): ClientSignificantDateView[] {
  return db
    .select({
      id: clientSignificantDates.id,
      title: clientSignificantDates.title,
      date: clientSignificantDates.date,
      isAnnual: clientSignificantDates.isAnnual,
      reminderEnabled: clientSignificantDates.reminderEnabled,
      reminderDaysBefore: clientSignificantDates.reminderDaysBefore,
      notificationIds: clientSignificantDates.notificationIds,
    })
    .from(clientSignificantDates)
    .where(eq(clientSignificantDates.clientId, clientId))
    .orderBy(asc(clientSignificantDates.date), asc(clientSignificantDates.id))
    .all()
    .map((row) => ({ ...row, notificationIds: row.notificationIds ?? [] }));
}

/**
 * Читает все значимые даты всех клиентов с именем клиента одним запросом.
 *
 * Join `client_significant_dates ⨝ clients` по `clients.id = client_id`
 * исключает N+1 при построении набора событий календаря. Порядок — по дате,
 * затем по клиенту, затем по ID: он детерминирован и совпадает с порядком
 * карточки клиента внутри одного клиента.
 */
function readAllSignificantDates(db: SqlExecutor): ClientSignificantDateEntry[] {
  return db
    .select({
      dateId: clientSignificantDates.id,
      clientId: clientSignificantDates.clientId,
      clientName: clients.name,
      title: clientSignificantDates.title,
      date: clientSignificantDates.date,
      isAnnual: clientSignificantDates.isAnnual,
    })
    .from(clientSignificantDates)
    .innerJoin(clients, eq(clients.id, clientSignificantDates.clientId))
    .orderBy(
      asc(clientSignificantDates.date),
      asc(clientSignificantDates.clientId),
      asc(clientSignificantDates.id),
    )
    .all();
}

/** Агрегат заказов клиента: число и сумма итогов без отменённых. */
function readOrderAggregate(
  db: SqlExecutor,
  clientId: string,
): { orderCount: number; ordersAmount: number } {
  const row = db
    .select({
      count: sql<number>`count(*)`,
      amount: sql<number>`coalesce(sum(${orders.totalAmount}), 0)`,
    })
    .from(orders)
    .where(and(eq(orders.clientId, clientId), ne(orders.status, 'cancelled')))
    .get();

  return { orderCount: Number(row?.count ?? 0), ordersAmount: Number(row?.amount ?? 0) };
}

/** Требует существования клиента и возвращает строку, иначе бросает ошибку. */
function requireClient(db: SqlExecutor, id: string) {
  const row = db.select().from(clients).where(eq(clients.id, id)).get();
  if (row === undefined) throw notFoundError('Клиент не найден');
  return row;
}

/** Собирает карточку клиента из строк и связей. */
function buildDetail(db: SqlExecutor, id: string): ClientDetail {
  const row = requireClient(db, id);
  const aggregate = readOrderAggregate(db, id);

  return {
    id: row.id,
    name: row.name,
    customerType: row.customerType,
    note: row.note,
    tags: row.tags ?? [],
    archived: row.archivedAt !== null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    orderCount: aggregate.orderCount,
    ordersAmount: aggregate.ordersAmount,
    phones: readPhones(db, id),
    socials: readSocials(db, id),
    significantDates: readSignificantDates(db, id),
  };
}

/**
 * Создаёт репозиторий клиентов.
 *
 * `deps.createId`/`deps.now` внедряются ради управляемости в Node-тестах.
 */
export function createClientsRepository(db: SqlExecutor, deps: RepositoryDeps): ClientsRepository {
  return {
    async search(query, limit) {
      const clientRows = db
        .select({ id: clients.id, name: clients.name, phone: clients.phone })
        .from(clients)
        .where(isNull(clients.archivedAt))
        .orderBy(asc(clients.name), asc(clients.id))
        .all();

      // Телефоны читаются пачкой и группируются по клиенту: так поиск учитывает
      // все номера, но не делает запрос на каждого клиента (без N+1).
      const phoneRows = db
        .select({
          clientId: clientPhones.clientId,
          phone: clientPhones.phone,
          isPreferred: clientPhones.isPreferred,
          position: clientPhones.position,
          id: clientPhones.id,
        })
        .from(clientPhones)
        .orderBy(asc(clientPhones.position), asc(clientPhones.id))
        .all();

      const phonesByClient = new Map<
        string,
        { phone: string; isPreferred: boolean; position: number; id: string }[]
      >();
      for (const row of phoneRows) {
        const list = phonesByClient.get(row.clientId);
        if (list === undefined) phonesByClient.set(row.clientId, [row]);
        else list.push(row);
      }

      const normalized = normalizeSearch(query ?? '');
      const options: ClientOption[] = [];

      for (const client of clientRows) {
        const phones = phonesByClient.get(client.id) ?? [];
        // Фолбэк на архивную колонку: у клиента без строк в новой таблице
        // быстрый выбор обязан видеть старый телефон (совместимость).
        const archivePhone =
          client.phone !== null && client.phone.trim() !== '' ? client.phone : null;
        const candidatePhones =
          phones.length > 0
            ? phones.map((row) => row.phone)
            : archivePhone !== null
              ? [archivePhone]
              : [];

        const matched =
          normalized.text === ''
            ? true
            : client.name.toLowerCase().includes(normalized.text) ||
              (normalized.digits.length > 0 &&
                candidatePhones.some((phone) => phoneDigits(phone).includes(normalized.digits)));

        if (!matched) continue;

        const preferred = phones.length > 0 ? pickPreferredPhone(phones) : archivePhone;
        options.push(toOption(client, preferred));
      }

      const max = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : options.length;
      return options.slice(0, max);
    },

    async create(input) {
      const parsed = parseOrThrow(
        () => createClientSchema.parse(input),
        'Некорректные данные клиента',
      );

      const timestamp = deps.now();
      const id = deps.createId();
      const phone = parsed.phone ?? null;

      db.transaction((tx) => {
        tx.insert(clients)
          .values({
            id,
            name: parsed.name,
            phone,
            messenger: null,
            customerType: parsed.customerType,
            note: parsed.note,
            tags: parsed.tags,
            createdAt: timestamp,
            updatedAt: timestamp,
            archivedAt: null,
          })
          .run();

        // Быстро введённый телефон попадает в новую таблицу и сразу становится
        // предпочтительным — единый источник контактов для карточки и заказа.
        if (phone !== null) {
          tx.insert(clientPhones)
            .values({
              id: deps.createId(),
              clientId: id,
              phone,
              isPreferred: true,
              position: 0,
              createdAt: timestamp,
              updatedAt: timestamp,
            })
            .run();
        }
      });

      return toOption({ id, name: parsed.name }, phone);
    },

    async getDetail(id) {
      const row = db.select({ id: clients.id }).from(clients).where(eq(clients.id, id)).get();
      return row === undefined ? null : buildDetail(db, id);
    },

    async update(id, input) {
      const parsed = parseOrThrow(
        () => updateClientSchema.parse(input ?? {}),
        'Некорректные данные клиента',
      );
      requireClient(db, id);

      const timestamp = deps.now();
      const patch = {
        updatedAt: timestamp,
        ...(input.name !== undefined ? { name: parsed.name as string } : {}),
        ...(input.customerType !== undefined ? { customerType: parsed.customerType } : {}),
        ...(input.note !== undefined ? { note: parsed.note ?? null } : {}),
        ...(input.tags !== undefined ? { tags: parsed.tags ?? [] } : {}),
      };

      db.update(clients).set(patch).where(eq(clients.id, id)).run();

      return buildDetail(db, id);
    },

    async archive(id) {
      requireClient(db, id);
      const timestamp = deps.now();
      db.update(clients)
        .set({ archivedAt: timestamp, updatedAt: timestamp })
        .where(eq(clients.id, id))
        .run();
    },

    async list(options = {}) {
      const clientRows = db
        .select({
          id: clients.id,
          name: clients.name,
          customerType: clients.customerType,
          note: clients.note,
          tags: clients.tags,
          archivedAt: clients.archivedAt,
        })
        .from(clients)
        .where(options.includeArchived === true ? undefined : isNull(clients.archivedAt))
        .orderBy(asc(clients.name), asc(clients.id))
        .all();

      // Агрегаты — одним запросом с группировкой, а не по одному на клиента.
      const aggregateRows = db
        .select({
          clientId: orders.clientId,
          count: sql<number>`count(*)`,
          amount: sql<number>`coalesce(sum(${orders.totalAmount}), 0)`,
        })
        .from(orders)
        .where(ne(orders.status, 'cancelled'))
        .groupBy(orders.clientId)
        .all();

      const aggregateByClient = new Map<string, { count: number; amount: number }>();
      for (const row of aggregateRows) {
        aggregateByClient.set(row.clientId, {
          count: Number(row.count),
          amount: Number(row.amount),
        });
      }

      return clientRows.map((row) => {
        const aggregate = aggregateByClient.get(row.id) ?? { count: 0, amount: 0 };
        return {
          id: row.id,
          name: row.name,
          customerType: row.customerType,
          note: row.note,
          tags: row.tags ?? [],
          archived: row.archivedAt !== null,
          orderCount: aggregate.count,
          ordersAmount: aggregate.amount,
        };
      });
    },

    async listPhones(clientId) {
      return readPhones(db, clientId);
    },

    async addPhone(clientId, input) {
      const parsed = parseOrThrow(
        () => clientPhoneSchema.parse(input),
        'Некорректные данные телефона',
      );
      requireClient(db, clientId);

      const timestamp = deps.now();
      const id = deps.createId();
      const nextPosition =
        parsed.position ??
        (db
          .select({ max: sql<number>`coalesce(max(${clientPhones.position}), -1)` })
          .from(clientPhones)
          .where(eq(clientPhones.clientId, clientId))
          .get()?.max ?? -1) + 1;

      db.transaction((tx) => {
        tx.insert(clientPhones)
          .values({
            id,
            clientId,
            phone: parsed.phone,
            isPreferred: false,
            position: nextPosition,
            createdAt: timestamp,
            updatedAt: timestamp,
          })
          .run();

        if (parsed.isPreferred) markPreferredPhone(tx, clientId, id);
        else enforcePreferredPhone(tx, clientId);
      });

      return {
        id,
        phone: parsed.phone,
        isPreferred: parsed.isPreferred || readPhones(db, clientId).length === 1,
        position: nextPosition,
      };
    },

    async updatePhone(clientId, phoneId, input) {
      const parsed = parseOrThrow(
        () => updateClientPhoneSchema.parse(input ?? {}),
        'Некорректные данные телефона',
      );
      requireClient(db, clientId);

      const existing = db
        .select({ id: clientPhones.id })
        .from(clientPhones)
        .where(and(eq(clientPhones.id, phoneId), eq(clientPhones.clientId, clientId)))
        .get();
      if (existing === undefined) throw notFoundError('Телефон не найден');

      const timestamp = deps.now();

      db.transaction((tx) => {
        const patch = {
          updatedAt: timestamp,
          ...(input.phone !== undefined ? { phone: parsed.phone as string } : {}),
          ...(input.position !== undefined ? { position: parsed.position as number } : {}),
        };
        tx.update(clientPhones).set(patch).where(eq(clientPhones.id, phoneId)).run();

        if (parsed.isPreferred === true) markPreferredPhone(tx, clientId, phoneId);
        else enforcePreferredPhone(tx, clientId);
      });

      const rows = readPhones(db, clientId);
      const updated = rows.find((row) => row.id === phoneId);
      if (updated === undefined) throw notFoundError('Телефон не найден после обновления');
      return updated;
    },

    async removePhone(clientId, phoneId) {
      requireClient(db, clientId);
      db.transaction((tx) => {
        const existing = tx
          .select({ id: clientPhones.id })
          .from(clientPhones)
          .where(and(eq(clientPhones.id, phoneId), eq(clientPhones.clientId, clientId)))
          .get();
        if (existing === undefined) throw notFoundError('Телефон не найден');

        tx.delete(clientPhones).where(eq(clientPhones.id, phoneId)).run();
        // Удалили предпочтительный — продвигаем следующий, чтобы инвариант
        // «ровно один предпочтительный» сохранился.
        enforcePreferredPhone(tx, clientId);
      });
    },

    async listSocials(clientId) {
      return readSocials(db, clientId);
    },

    async addSocial(clientId, input) {
      const parsed = parseOrThrow(
        () => clientSocialSchema.parse(input),
        'Некорректные данные контакта',
      );
      requireClient(db, clientId);

      const timestamp = deps.now();
      const id = deps.createId();
      const nextPosition =
        (db
          .select({ max: sql<number>`coalesce(max(${clientSocials.position}), -1)` })
          .from(clientSocials)
          .where(eq(clientSocials.clientId, clientId))
          .get()?.max ?? -1) + 1;

      db.insert(clientSocials)
        .values({
          id,
          clientId,
          platform: parsed.platform,
          url: parsed.url ?? null,
          position: nextPosition,
          createdAt: timestamp,
          updatedAt: timestamp,
        })
        .run();

      return { id, platform: parsed.platform, url: parsed.url ?? null, position: nextPosition };
    },

    async updateSocial(clientId, socialId, input) {
      const parsed = parseOrThrow(
        () => updateClientSocialSchema.parse(input ?? {}),
        'Некорректные данные контакта',
      );
      requireClient(db, clientId);

      const existing = db
        .select({ id: clientSocials.id, platform: clientSocials.platform, url: clientSocials.url })
        .from(clientSocials)
        .where(and(eq(clientSocials.id, socialId), eq(clientSocials.clientId, clientId)))
        .get();
      if (existing === undefined) throw notFoundError('Контакт не найден');

      // Запись вправе нести хотя бы название или ссылку — проверяем итоговое
      // состояние, а не только присланные поля.
      const nextPlatform = parsed.platform ?? existing.platform;
      const nextUrl = input.url !== undefined ? (parsed.url ?? null) : existing.url;
      if ((nextPlatform ?? '') === '' && (nextUrl ?? '') === '') {
        throw validationError('Нужно название площадки или ссылка');
      }

      const timestamp = deps.now();
      db.update(clientSocials)
        .set({
          updatedAt: timestamp,
          ...(input.platform !== undefined ? { platform: parsed.platform as string } : {}),
          ...(input.url !== undefined ? { url: parsed.url ?? null } : {}),
        })
        .where(eq(clientSocials.id, socialId))
        .run();

      return {
        id: socialId,
        platform: nextPlatform ?? '',
        url: nextUrl,
        position:
          db
            .select({ position: clientSocials.position })
            .from(clientSocials)
            .where(eq(clientSocials.id, socialId))
            .get()?.position ?? 0,
      };
    },

    async removeSocial(clientId, socialId) {
      requireClient(db, clientId);
      const existing = db
        .select({ id: clientSocials.id })
        .from(clientSocials)
        .where(and(eq(clientSocials.id, socialId), eq(clientSocials.clientId, clientId)))
        .get();
      if (existing === undefined) throw notFoundError('Контакт не найден');

      db.delete(clientSocials).where(eq(clientSocials.id, socialId)).run();
    },

    async listSignificantDates(clientId) {
      return readSignificantDates(db, clientId);
    },

    async listAllSignificantDates() {
      return readAllSignificantDates(db);
    },

    async addSignificantDate(clientId, input) {
      const parsed = parseOrThrow(
        () => clientSignificantDateSchema.parse(input),
        'Некорректные данные значимой даты',
      );
      requireClient(db, clientId);

      const timestamp = deps.now();
      const id = deps.createId();

      db.insert(clientSignificantDates)
        .values({
          id,
          clientId,
          title: parsed.title,
          date: parsed.date,
          isAnnual: parsed.isAnnual,
          reminderEnabled: parsed.reminderEnabled,
          reminderDaysBefore: parsed.reminderDaysBefore,
          notificationIds: parsed.notificationIds,
          createdAt: timestamp,
          updatedAt: timestamp,
        })
        .run();

      return {
        id,
        title: parsed.title,
        date: parsed.date,
        isAnnual: parsed.isAnnual,
        reminderEnabled: parsed.reminderEnabled,
        reminderDaysBefore: parsed.reminderDaysBefore,
        notificationIds: parsed.notificationIds,
      };
    },

    async updateSignificantDate(clientId, dateId, input) {
      const parsed = parseOrThrow(
        () => updateClientSignificantDateSchema.parse(input ?? {}),
        'Некорректные данные значимой даты',
      );
      requireClient(db, clientId);

      const existing = db
        .select({ id: clientSignificantDates.id })
        .from(clientSignificantDates)
        .where(
          and(eq(clientSignificantDates.id, dateId), eq(clientSignificantDates.clientId, clientId)),
        )
        .get();
      if (existing === undefined) throw notFoundError('Значимая дата не найдена');

      const timestamp = deps.now();
      const patch = {
        updatedAt: timestamp,
        ...(input.title !== undefined ? { title: parsed.title as string } : {}),
        ...(input.date !== undefined ? { date: parsed.date as string } : {}),
        ...(input.isAnnual !== undefined ? { isAnnual: parsed.isAnnual as boolean } : {}),
        ...(input.reminderEnabled !== undefined
          ? { reminderEnabled: parsed.reminderEnabled as boolean }
          : {}),
        ...(input.reminderDaysBefore !== undefined
          ? { reminderDaysBefore: parsed.reminderDaysBefore as number }
          : {}),
        ...(input.notificationIds !== undefined
          ? { notificationIds: parsed.notificationIds ?? [] }
          : {}),
      };

      db.update(clientSignificantDates)
        .set(patch)
        .where(eq(clientSignificantDates.id, dateId))
        .run();

      const rows = readSignificantDates(db, clientId);
      const updated = rows.find((row) => row.id === dateId);
      if (updated === undefined) throw notFoundError('Значимая дата не найдена после обновления');
      return updated;
    },

    async removeSignificantDate(clientId, dateId) {
      requireClient(db, clientId);
      const existing = db
        .select({ id: clientSignificantDates.id })
        .from(clientSignificantDates)
        .where(
          and(eq(clientSignificantDates.id, dateId), eq(clientSignificantDates.clientId, clientId)),
        )
        .get();
      if (existing === undefined) throw notFoundError('Значимая дата не найдена');

      db.delete(clientSignificantDates).where(eq(clientSignificantDates.id, dateId)).run();
    },
  };
}

/** Пустой поиск без запроса — проверка, что клиент существует и не архивный. */
export function findClientById(db: SqlExecutor, id: string): ClientOption | null {
  const row = db
    .select({ id: clients.id, name: clients.name })
    .from(clients)
    .where(eq(clients.id, id))
    .get();

  if (row === undefined) return null;

  const phones = db
    .select({ phone: clientPhones.phone, isPreferred: clientPhones.isPreferred })
    .from(clientPhones)
    .where(eq(clientPhones.clientId, id))
    .all();

  return toOption(row, pickPreferredPhone(phones));
}

/** Реэкспорт типа строки клиента для удобства вызывающего кода. */
export type { Client, ClientPhone, ClientSocial, ClientSignificantDate } from '../schema';
