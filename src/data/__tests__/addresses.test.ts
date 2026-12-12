/**
 * Интеграционные тесты репозитория адресов (этап 3) на стенде `node-sqlite`.
 *
 * Ключевые свойства §6 `plans/STAGE-3-CLIENTS.md`:
 *
 * - несколько адресов с меткой, текстом и деталями доставки;
 * - ровно один адрес по умолчанию; переключение и удаление продвигают его;
 * - первый адрес автоматически становится адресом по умолчанию;
 * - удаление адреса не трогает снимок текста в уже созданном заказе.
 */

import { createTestContext } from './support/node-sqlite';

describe('адреса: CRUD', () => {
  it('создаёт адрес с деталями доставки; первый становится по умолчанию', async () => {
    const ctx = createTestContext();
    const client = await ctx.clients.create({ name: 'Мария' });

    const home = await ctx.addresses.create(client.id, {
      label: 'home',
      address: 'ул. Ленина, 1',
      entrance: '2',
      floor: '5',
      intercom: '12',
      comment: 'позвонить за 10 минут',
    });

    expect(home).toMatchObject({
      clientId: client.id,
      label: 'home',
      address: 'ул. Ленина, 1',
      isDefault: true,
      entrance: '2',
      floor: '5',
      intercom: '12',
      comment: 'позвонить за 10 минут',
    });

    expect(await ctx.addresses.getDefault(client.id)).toMatchObject({ id: home.id });

    ctx.close();
  });

  it('обновляет поля и очищает необязательные пустой строкой', async () => {
    const ctx = createTestContext();
    const client = await ctx.clients.create({ name: 'Мария' });
    const address = await ctx.addresses.create(client.id, {
      address: 'ул. Ленина, 1',
      entrance: '2',
    });

    const updated = await ctx.addresses.update(client.id, address.id, {
      address: 'ул. Мира, 2',
      entrance: '   ',
    });

    expect(updated.address).toBe('ул. Мира, 2');
    expect(updated.entrance).toBeNull();

    ctx.close();
  });

  it('удаляет адрес и бросает not_found для чужого клиента', async () => {
    const ctx = createTestContext();
    const maria = await ctx.clients.create({ name: 'Мария' });
    const anna = await ctx.clients.create({ name: 'Анна' });
    const address = await ctx.addresses.create(maria.id, { address: 'ул. Ленина, 1' });

    await expect(ctx.addresses.remove(anna.id, address.id)).rejects.toMatchObject({
      code: 'not_found',
    });

    await ctx.addresses.remove(maria.id, address.id);
    expect(await ctx.addresses.list(maria.id)).toEqual([]);

    ctx.close();
  });

  it('отклоняет пустой адрес', async () => {
    const ctx = createTestContext();
    const client = await ctx.clients.create({ name: 'Мария' });

    await expect(ctx.addresses.create(client.id, { address: '   ' })).rejects.toMatchObject({
      code: 'validation',
    });

    ctx.close();
  });
});

describe('адреса: ровно один по умолчанию', () => {
  it('переключает адрес по умолчанию на новый', async () => {
    const ctx = createTestContext();
    const client = await ctx.clients.create({ name: 'Мария' });
    const home = await ctx.addresses.create(client.id, { label: 'home', address: 'дом' });
    const work = await ctx.addresses.create(client.id, {
      label: 'work',
      address: 'работа',
      isDefault: true,
    });

    const list = await ctx.addresses.list(client.id);
    expect(list.filter((address) => address.isDefault)).toHaveLength(1);
    expect(list[0]?.id).toBe(work.id);
    expect((await ctx.addresses.getById(client.id, home.id))?.isDefault).toBe(false);

    ctx.close();
  });

  it('продвигает следующий адрес при удалении адреса по умолчанию', async () => {
    const ctx = createTestContext();
    const client = await ctx.clients.create({ name: 'Мария' });
    const home = await ctx.addresses.create(client.id, { label: 'home', address: 'дом' });
    const work = await ctx.addresses.create(client.id, { label: 'work', address: 'работа' });

    await ctx.addresses.remove(client.id, home.id);

    const list = await ctx.addresses.list(client.id);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: work.id, isDefault: true });

    ctx.close();
  });
});

describe('адреса: связь с заказом', () => {
  it('удаление адреса не переписывает снимок текста в заказе', async () => {
    const ctx = createTestContext();
    const client = await ctx.clients.create({ name: 'Мария' });
    const address = await ctx.addresses.create(client.id, { address: 'ул. Ленина, 1' });

    const order = await ctx.orders.create({
      clientId: client.id,
      items: [{ name: 'Торт', qty: 1, unit: 'pcs', unitPrice: 100_000 }],
      dueDate: '2026-12-20',
      fulfillment: 'delivery',
      delivery: { addressText: 'ул. Ленина, 1' },
    });

    // Привязываем заказ к сохранённому адресу и удаляем адрес из книги.
    ctx.raw
      .prepare('UPDATE orders SET delivery_address_id = ? WHERE id = ?')
      .run(address.id, order.id);
    await ctx.addresses.remove(client.id, address.id);

    const card = await ctx.orders.getById(order.id);
    expect(card?.delivery.addressText).toBe('ул. Ленина, 1');
    expect(card?.delivery.addressId).toBeNull();

    ctx.close();
  });
});
