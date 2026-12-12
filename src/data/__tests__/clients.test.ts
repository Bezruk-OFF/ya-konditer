/**
 * Интеграционные тесты репозитория клиентов (этап 3) на стенде `node-sqlite`.
 *
 * Проверяется то, что нельзя увидеть в юнит-тестах домена: SQL и параметры,
 * порождённые репозиторием, применяются к настоящему SQLite с включёнными
 * внешними ключами.
 *
 * Ключевые свойства §2–§5 `plans/STAGE-3-CLIENTS.md`:
 *
 * - поиск по имени и по **всем** телефонам, включая архивную колонку;
 * - несколько телефонов с ровно одним предпочтительным и переключением;
 * - несколько соцсетей: со ссылкой и без; невалидная ссылка отклоняется;
 * - значимые даты с названием, календарной датой и идентификаторами напоминаний;
 * - список с суммой и числом неотменённых заказов;
 * - мягкое удаление прячет клиента из списка и поиска.
 */

import { eq } from 'drizzle-orm';

import * as schema from '@/data/schema';
import { createTestContext, insertClient } from './support/node-sqlite';
import type { TestContext } from './support/node-sqlite';

/** Создаёт заказ для клиента с нужным итогом и статусом. */
async function seedOrder(
  ctx: TestContext,
  clientId: string,
  total: number,
  status: 'in_progress' | 'cancelled' | 'delivered' = 'in_progress',
): Promise<void> {
  const order = await ctx.orders.create({
    clientId,
    items: [{ name: 'Торт', qty: 1, unit: 'pcs', unitPrice: total }],
    dueDate: '2026-12-20',
    fulfillment: 'pickup',
  });

  if (status !== 'in_progress') {
    ctx.raw.prepare('UPDATE orders SET status = ? WHERE id = ?').run(status, order.id);
  }
}

describe('клиенты: поиск по всем телефонам', () => {
  it('находит по архивной колонке clients.phone (фолбэк)', async () => {
    const ctx = createTestContext();
    insertClient(ctx, { id: 'c1', name: 'Мария', phone: '+7 913 555-01-01' });

    const options = await ctx.clients.search('9135550101', 10);
    expect(options.map((option) => option.id)).toEqual(['c1']);

    ctx.close();
  });

  it('находит по любому добавленному телефону, а не только предпочтительному', async () => {
    const ctx = createTestContext();
    const client = await ctx.clients.create({ name: 'Мария', phone: '+7 913 555-01-01' });
    await ctx.clients.addPhone(client.id, { phone: '+7 923 555-03-03' });

    expect((await ctx.clients.search('9235550303', 10)).map((o) => o.id)).toEqual([client.id]);

    ctx.close();
  });

  it('показывает предпочтительный телефон в быстром выборе', async () => {
    const ctx = createTestContext();
    const client = await ctx.clients.create({ name: 'Мария', phone: '+7 913 555-01-01' });
    const second = await ctx.clients.addPhone(client.id, {
      phone: '+7 923 555-03-03',
      isPreferred: true,
    });

    const options = await ctx.clients.search('Мария', 10);
    expect(options[0]?.phone).toBe(second.phone);

    ctx.close();
  });
});

describe('клиенты: CRUD карточки', () => {
  it('создаёт клиента с типом, заметкой и тегами; созданный телефон предпочтителен', async () => {
    const ctx = createTestContext();

    const option = await ctx.clients.create({
      name: '  ООО Сладкое  ',
      phone: '+7 391 555-02-02',
      customerType: 'legal',
      note: 'оптовые заказы',
      tags: ['опт'],
    });

    const detail = await ctx.clients.getDetail(option.id);
    expect(detail?.name).toBe('ООО Сладкое');
    expect(detail?.customerType).toBe('legal');
    expect(detail?.note).toBe('оптовые заказы');
    expect(detail?.tags).toEqual(['опт']);
    expect(detail?.phones).toEqual([
      { id: expect.any(String), phone: '+7 391 555-02-02', isPreferred: true, position: 0 },
    ]);

    ctx.close();
  });

  it('обновляет только переданные поля', async () => {
    const ctx = createTestContext();
    const client = await ctx.clients.create({ name: 'Мария', note: 'старое' });

    const updated = await ctx.clients.update(client.id, { note: 'новое' });
    expect(updated.name).toBe('Мария');
    expect(updated.note).toBe('новое');

    // Пустая строка очищает поле, отсутствие ключа — не трогает.
    expect((await ctx.clients.update(client.id, { note: '   ' })).note).toBeNull();

    ctx.close();
  });

  it('мягко удаляет: клиент уходит из поиска и списка, карточка читается', async () => {
    const ctx = createTestContext();
    const client = await ctx.clients.create({ name: 'Мария' });

    await ctx.clients.archive(client.id);

    expect(await ctx.clients.search('Мария', 10)).toEqual([]);
    expect((await ctx.clients.list()).map((row) => row.id)).toEqual([]);
    expect((await ctx.clients.getDetail(client.id))?.archived).toBe(true);

    ctx.close();
  });

  it('бросает not_found для неизвестного клиента', async () => {
    const ctx = createTestContext();

    await expect(ctx.clients.update('nope', { name: 'X' })).rejects.toMatchObject({
      code: 'not_found',
    });

    ctx.close();
  });
});

describe('клиенты: телефоны', () => {
  it('держит ровно один предпочтительный при добавлении и переключении', async () => {
    const ctx = createTestContext();
    const client = await ctx.clients.create({ name: 'Мария', phone: '+7 913 555-01-01' });

    const second = await ctx.clients.addPhone(client.id, { phone: '+7 923 555-03-03' });
    const third = await ctx.clients.addPhone(client.id, { phone: '+7 903 555-04-04' });

    let phones = await ctx.clients.listPhones(client.id);
    expect(phones.filter((phone) => phone.isPreferred)).toHaveLength(1);

    // Переключение на третий снимает признак с остальных.
    await ctx.clients.updatePhone(client.id, third.id, { isPreferred: true });
    phones = await ctx.clients.listPhones(client.id);
    expect(phones.filter((phone) => phone.isPreferred)).toHaveLength(1);
    expect(phones.find((phone) => phone.isPreferred)?.id).toBe(third.id);

    // Порядок стабилен: сначала первый добавленный, затем второй и третий.
    const positions = phones.map((phone) => phone.position);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    expect(phones.map((phone) => phone.id)).toContain(second.id);
    expect(phones.map((phone) => phone.id)).toContain(third.id);

    ctx.close();
  });

  it('продвигает следующий телефон при удалении предпочтительного', async () => {
    const ctx = createTestContext();
    const client = await ctx.clients.create({ name: 'Мария', phone: '+7 913 555-01-01' });
    const second = await ctx.clients.addPhone(client.id, { phone: '+7 923 555-03-03' });

    const [first] = await ctx.clients.listPhones(client.id);
    await ctx.clients.removePhone(client.id, first!.id);

    const phones = await ctx.clients.listPhones(client.id);
    expect(phones).toHaveLength(1);
    expect(phones[0]?.id).toBe(second.id);
    expect(phones[0]?.isPreferred).toBe(true);

    ctx.close();
  });

  it('обновляет текст телефона и бросает not_found для чужого', async () => {
    const ctx = createTestContext();
    const client = await ctx.clients.create({ name: 'Мария' });
    const phone = await ctx.clients.addPhone(client.id, { phone: '+7 913 555-01-01' });

    const updated = await ctx.clients.updatePhone(client.id, phone.id, {
      phone: '+7 913 555-99-99',
    });
    expect(updated.phone).toBe('+7 913 555-99-99');

    await expect(ctx.clients.removePhone(client.id, 'nope')).rejects.toMatchObject({
      code: 'not_found',
    });

    ctx.close();
  });
});

describe('клиенты: соцсети и контакты', () => {
  it('сохраняет ссылку и текстовый контакт, отклоняет невалидную ссылку', async () => {
    const ctx = createTestContext();
    const client = await ctx.clients.create({ name: 'Мария' });

    const link = await ctx.clients.addSocial(client.id, {
      platform: 'Telegram',
      url: 'https://t.me/maria',
    });
    const text = await ctx.clients.addSocial(client.id, { platform: '@maria_konditer' });

    expect(link.url).toBe('https://t.me/maria');
    expect(text.url).toBeNull();

    await expect(
      ctx.clients.addSocial(client.id, { platform: 'Сайт', url: 'ftp://bad' }),
    ).rejects.toMatchObject({ code: 'validation' });

    const socials = await ctx.clients.listSocials(client.id);
    expect(socials.map((social) => social.platform)).toEqual(['Telegram', '@maria_konditer']);

    ctx.close();
  });

  it('обновляет и удаляет контакт', async () => {
    const ctx = createTestContext();
    const client = await ctx.clients.create({ name: 'Мария' });
    const social = await ctx.clients.addSocial(client.id, { platform: 'VK' });

    const updated = await ctx.clients.updateSocial(client.id, social.id, {
      platform: 'VK',
      url: 'https://vk.com/maria',
    });
    expect(updated.url).toBe('https://vk.com/maria');

    await ctx.clients.removeSocial(client.id, social.id);
    expect(await ctx.clients.listSocials(client.id)).toEqual([]);

    ctx.close();
  });
});

describe('клиенты: значимые даты', () => {
  it('создаёт, читает, обновляет и удаляет дату с идентификаторами напоминаний', async () => {
    const ctx = createTestContext();
    const client = await ctx.clients.create({ name: 'Мария' });

    const created = await ctx.clients.addSignificantDate(client.id, {
      title: 'День рождения',
      date: '1990-05-17',
      isAnnual: true,
      reminderEnabled: true,
      reminderDaysBefore: 3,
      notificationIds: ['n1'],
    });

    expect(created).toMatchObject({
      title: 'День рождения',
      date: '1990-05-17',
      isAnnual: true,
      reminderEnabled: true,
      reminderDaysBefore: 3,
      notificationIds: ['n1'],
    });

    const updated = await ctx.clients.updateSignificantDate(client.id, created.id, {
      notificationIds: ['n2', 'n3'],
      reminderDaysBefore: 1,
    });
    expect(updated.notificationIds).toEqual(['n2', 'n3']);
    expect(updated.reminderDaysBefore).toBe(1);

    await ctx.clients.removeSignificantDate(client.id, created.id);
    expect(await ctx.clients.listSignificantDates(client.id)).toEqual([]);

    ctx.close();
  });

  it('отклоняет некорректную календарную дату', async () => {
    const ctx = createTestContext();
    const client = await ctx.clients.create({ name: 'Мария' });

    await expect(
      ctx.clients.addSignificantDate(client.id, { title: 'ДР', date: '2026-02-30' }),
    ).rejects.toMatchObject({ code: 'validation' });

    ctx.close();
  });
});

describe('клиенты: все значимые даты с именами (join одним запросом)', () => {
  it('отдаёт имя клиента, все поля и сортирует по (date, clientId, id)', async () => {
    const ctx = createTestContext();
    const maria = await ctx.clients.create({ name: 'Мария' });
    const anna = await ctx.clients.create({ name: 'Анна' });

    // Разные даты у одного клиента и совпадающая дата у двух клиентов.
    const mariaNewYear = await ctx.clients.addSignificantDate(maria.id, {
      title: 'Новый год',
      date: '2026-01-01',
      isAnnual: true,
    });
    const mariaBirthday = await ctx.clients.addSignificantDate(maria.id, {
      title: 'День рождения',
      date: '2026-05-17',
      isAnnual: true,
    });
    const annaAnniversary = await ctx.clients.addSignificantDate(anna.id, {
      title: 'Годовщина',
      date: '2026-05-17',
    });

    const rows = await ctx.clients.listAllSignificantDates();

    // Порядок: сначала по дате, затем по clientId, затем по id.
    expect(rows).toEqual([
      {
        dateId: mariaNewYear.id,
        clientId: maria.id,
        clientName: 'Мария',
        title: 'Новый год',
        date: '2026-01-01',
        isAnnual: true,
      },
      {
        dateId: mariaBirthday.id,
        clientId: maria.id,
        clientName: 'Мария',
        title: 'День рождения',
        date: '2026-05-17',
        isAnnual: true,
      },
      {
        dateId: annaAnniversary.id,
        clientId: anna.id,
        clientName: 'Анна',
        title: 'Годовщина',
        date: '2026-05-17',
        isAnnual: false,
      },
    ]);

    ctx.close();
  });

  it('при равных дате и клиенте сортирует по id', async () => {
    const ctx = createTestContext();
    const client = await ctx.clients.create({ name: 'Мария' });

    const first = await ctx.clients.addSignificantDate(client.id, {
      title: 'Первый повод',
      date: '2026-03-08',
    });
    const second = await ctx.clients.addSignificantDate(client.id, {
      title: 'Второй повод',
      date: '2026-03-08',
    });

    const rows = await ctx.clients.listAllSignificantDates();
    expect(rows.map((row) => row.dateId)).toEqual([first.id, second.id]);

    ctx.close();
  });

  it('удаление даты убирает её из общего набора при повторном чтении', async () => {
    const ctx = createTestContext();
    const client = await ctx.clients.create({ name: 'Мария' });
    const created = await ctx.clients.addSignificantDate(client.id, {
      title: 'День рождения',
      date: '2026-05-17',
    });

    expect((await ctx.clients.listAllSignificantDates()).map((row) => row.dateId)).toEqual([
      created.id,
    ]);

    await ctx.clients.removeSignificantDate(client.id, created.id);

    expect(await ctx.clients.listAllSignificantDates()).toEqual([]);

    ctx.close();
  });

  it('без дат отдаёт пустой массив', async () => {
    const ctx = createTestContext();
    await ctx.clients.create({ name: 'Мария' });

    expect(await ctx.clients.listAllSignificantDates()).toEqual([]);

    ctx.close();
  });
});

describe('клиенты: список с агрегатами', () => {
  it('считает сумму и число неотменённых заказов', async () => {
    const ctx = createTestContext();
    const maria = await ctx.clients.create({ name: 'Мария' });
    const anna = await ctx.clients.create({ name: 'Анна' });

    await seedOrder(ctx, maria.id, 200_000);
    await seedOrder(ctx, maria.id, 100_000);
    await seedOrder(ctx, maria.id, 999_000, 'cancelled');

    const rows = await ctx.clients.list();
    const mariaRow = rows.find((row) => row.id === maria.id);
    const annaRow = rows.find((row) => row.id === anna.id);

    // Отменённый заказ не входит ни в число, ни в сумму.
    expect(mariaRow).toMatchObject({ orderCount: 2, ordersAmount: 300_000 });
    expect(annaRow).toMatchObject({ orderCount: 0, ordersAmount: 0 });

    ctx.close();
  });

  it('мягкое удаление прячет клиента, но includeArchived показывает его', async () => {
    const ctx = createTestContext();
    const client = await ctx.clients.create({ name: 'Мария' });
    await ctx.clients.archive(client.id);

    expect(await ctx.clients.list()).toHaveLength(0);
    const withArchived = await ctx.clients.list({ includeArchived: true });
    expect(withArchived.find((row) => row.id === client.id)?.archived).toBe(true);

    ctx.close();
  });
});

describe('клиенты: карточка заказа читает контакты с фолбэком', () => {
  it('показывает предпочтительный телефон и все контакты', async () => {
    const ctx = createTestContext();
    const client = await ctx.clients.create({ name: 'Мария', phone: '+7 913 555-01-01' });
    await ctx.clients.addPhone(client.id, { phone: '+7 923 555-03-03', isPreferred: true });
    await ctx.clients.addSocial(client.id, { platform: 'Telegram', url: 'https://t.me/maria' });

    const order = await ctx.orders.create({
      clientId: client.id,
      items: [{ name: 'Торт', qty: 1, unit: 'pcs', unitPrice: 100_000 }],
      dueDate: '2026-12-20',
      fulfillment: 'pickup',
    });

    const card = await ctx.orders.getById(order.id);
    expect(card?.client?.phone).toBe('+7 923 555-03-03');
    expect(card?.client?.phones).toHaveLength(2);
    expect(card?.client?.socials[0]).toMatchObject({
      platform: 'Telegram',
      url: 'https://t.me/maria',
    });

    ctx.close();
  });

  it('для клиента без новых строк берёт архивный телефон', async () => {
    const ctx = createTestContext();
    insertClient(ctx, { id: 'legacy', name: 'Старый', phone: '+7 900 111-22-33' });

    const order = await ctx.orders.create({
      clientId: 'legacy',
      items: [{ name: 'Торт', qty: 1, unit: 'pcs', unitPrice: 100_000 }],
      dueDate: '2026-12-20',
      fulfillment: 'pickup',
    });

    const card = await ctx.orders.getById(order.id);
    expect(card?.client?.phone).toBe('+7 900 111-22-33');
    expect(card?.client?.phones).toEqual([]);

    ctx.close();
  });
});

/** Проверка, что удаление клиента каскадно чистит контакты. */
describe('клиенты: каскад контактов', () => {
  it('удаление клиента уносит телефоны и соцсети', async () => {
    const ctx = createTestContext();
    const client = await ctx.clients.create({ name: 'Мария', phone: '+7 913 555-01-01' });
    await ctx.clients.addSocial(client.id, { platform: 'VK' });

    ctx.db.delete(schema.clients).where(eq(schema.clients.id, client.id)).run();

    const phones = ctx.raw.prepare('SELECT COUNT(*) AS count FROM client_phones').get() as {
      count: number;
    };
    const socials = ctx.raw.prepare('SELECT COUNT(*) AS count FROM client_socials').get() as {
      count: number;
    };
    expect(phones.count).toBe(0);
    expect(socials.count).toBe(0);

    ctx.close();
  });
});
