/**
 * Интеграционные тесты быстрых справочников: клиенты и изделия.
 *
 * Ключевые свойства (§2 этапа 2):
 *
 * - поиск клиентов отдаёт только неархивные варианты, в порядке имени и ID;
 * - поиск по имени без учёта регистра (в том числе кириллица) и по телефону
 *   без разделителей; пустой запрос — первые варианты;
 * - быстрое создание клиента: обрезанное непустое имя, физлицо по умолчанию,
 *   клиентов с одинаковым именем не объединяем;
 * - изделия: неархивные, в порядке названия и ID, цена по умолчанию 0.
 */

import { createTestContext, insertClient, insertProduct } from './support/node-sqlite';

describe('клиенты: поиск', () => {
    it('возвращает только неархивных и сортирует по имени и ID', async () => {
        const ctx = createTestContext();
        insertClient(ctx, { id: 'c2', name: 'Борис' });
        insertClient(ctx, { id: 'c1', name: 'Анна' });
        insertClient(ctx, { id: 'c3', name: 'Анна' });
        insertClient(ctx, { id: 'c4', name: 'Архивный', archivedAt: '2026-12-01T00:00:00.000Z' });

        const options = await ctx.clients.search('', 10);

        expect(options.map((option) => option.id)).toEqual(['c1', 'c3', 'c2']);
        expect(options.every((option) => option.name !== 'Архивный')).toBe(true);

        ctx.close();
    });

    it('ищет по имени без учёта регистра кириллицы', async () => {
        const ctx = createTestContext();
        insertClient(ctx, { id: 'c1', name: 'Мария Петрова' });
        insertClient(ctx, { id: 'c2', name: 'Анна Смирнова' });

        const options = await ctx.clients.search('МАРИЯ', 10);
        expect(options.map((option) => option.id)).toEqual(['c1']);

        ctx.close();
    });

    it('ищет по телефону без разделителей', async () => {
        const ctx = createTestContext();
        insertClient(ctx, { id: 'c1', name: 'Мария', phone: '+7 913 555-01-01' });
        insertClient(ctx, { id: 'c2', name: 'Анна', phone: '+7 923 555-03-03' });

        const options = await ctx.clients.search('9135550101', 10);
        expect(options.map((option) => option.id)).toEqual(['c1']);

        ctx.close();
    });

    it('уважает лимит', async () => {
        const ctx = createTestContext();
        for (let index = 0; index < 5; index += 1) {
            insertClient(ctx, { id: `c${index}`, name: `Клиент ${index}` });
        }

        expect(await ctx.clients.search('', 2)).toHaveLength(2);

        ctx.close();
    });
});

describe('клиенты: создание', () => {
    it('создаёт физлицо с обрезанным именем', async () => {
        const ctx = createTestContext();

        const option = await ctx.clients.create({ name: '  Мария  ', phone: ' +7 913 555-01-01 ' });

        expect(option.name).toBe('Мария');
        expect(option.phone).toBe('+7 913 555-01-01');

        const row = ctx.raw.prepare('SELECT customer_type FROM clients WHERE id = ?').get(option.id) as {
            customer_type: string;
        };
        expect(row.customer_type).toBe('individual');

        ctx.close();
    });

    it('не объединяет клиентов с одинаковым именем', async () => {
        const ctx = createTestContext();

        const first = await ctx.clients.create({ name: 'Мария' });
        const second = await ctx.clients.create({ name: 'Мария' });

        expect(first.id).not.toBe(second.id);
        expect(await ctx.clients.search('Мария', 10)).toHaveLength(2);

        ctx.close();
    });

    it('отклоняет пустое имя', async () => {
        const ctx = createTestContext();

        await expect(ctx.clients.create({ name: '   ' })).rejects.toMatchObject({
            code: 'validation',
        });

        ctx.close();
    });

    it('созданный клиент находится повторным поиском', async () => {
        const ctx = createTestContext();

        const option = await ctx.clients.create({ name: 'Иван' });
        const found = await ctx.clients.search('иван', 10);

        expect(found.map((client) => client.id)).toEqual([option.id]);

        ctx.close();
    });
});

describe('изделия: поиск и создание', () => {
    it('возвращает только неархивные в порядке названия и ID', async () => {
        const ctx = createTestContext();
        insertProduct(ctx, { id: 'p2', name: 'Медовик', basePrice: 220_000 });
        insertProduct(ctx, { id: 'p1', name: 'Наполеон', basePrice: 250_000 });
        insertProduct(ctx, { id: 'p3', name: 'Архив', archivedAt: '2026-12-01T00:00:00.000Z' });

        const options = await ctx.products.search('', 10);

        expect(options.map((option) => option.name)).toEqual(['Медовик', 'Наполеон']);
        expect(options[0]).toEqual({ id: 'p2', name: 'Медовик', basePrice: 220_000 });

        ctx.close();
    });

    it('ищет по названию без учёта регистра кириллицы', async () => {
        const ctx = createTestContext();
        insertProduct(ctx, { id: 'p1', name: 'Наполеон', basePrice: 250_000 });
        insertProduct(ctx, { id: 'p2', name: 'Медовик', basePrice: 220_000 });

        const options = await ctx.products.search('напо', 10);
        expect(options.map((option) => option.id)).toEqual(['p1']);

        ctx.close();
    });

    it('создаёт изделие с ценой по умолчанию 0', async () => {
        const ctx = createTestContext();

        const option = await ctx.products.create({ name: 'Новый торт' });
        expect(option.basePrice).toBe(0);

        ctx.close();
    });

    it('отклоняет пустое название и отрицательную цену', async () => {
        const ctx = createTestContext();

        await expect(ctx.products.create({ name: '  ' })).rejects.toMatchObject({ code: 'validation' });
        await expect(ctx.products.create({ name: 'Торт', basePrice: -1 })).rejects.toMatchObject({
            code: 'validation',
        });

        ctx.close();
    });

    it('уважает лимит и находит созданное изделие', async () => {
        const ctx = createTestContext();
        const option = await ctx.products.create({ name: 'Бенто', basePrice: 180_000 });

        const found = await ctx.products.search('бенто', 5);
        expect(found.map((product) => product.id)).toEqual([option.id]);

        ctx.close();
    });
});
