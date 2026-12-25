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

import {
  displayCategoryName,
  isValidCategoryName,
  normalizeCategory,
} from '@/data/repositories/products';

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

    const row = ctx.raw
      .prepare('SELECT customer_type FROM clients WHERE id = ?')
      .get(option.id) as {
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

describe('каталог: полный CRUD', () => {
  it('создаёт изделие с категорией, фото и описанием', async () => {
    const ctx = createTestContext();

    const option = await ctx.products.create({
      name: 'Наполеон',
      basePrice: 250_000,
      category: 'Торты',
      photoUri: 'file:///photos/napoleon.jpg',
      description: 'Классический слоёный',
    });

    const view = await ctx.products.getById(option.id);
    expect(view).toMatchObject({
      name: 'Наполеон',
      basePrice: 250_000,
      category: 'Торты',
      photoUri: 'file:///photos/napoleon.jpg',
      description: 'Классический слоёный',
      archived: false,
    });

    ctx.close();
  });

  it('нормализует пустые категорию, фото и описание в NULL', async () => {
    const ctx = createTestContext();

    const option = await ctx.products.create({
      name: 'Без деталей',
      category: '   ',
      photoUri: '',
      description: '  ',
    });

    const view = await ctx.products.getById(option.id);
    expect(view?.category).toBeNull();
    expect(view?.photoUri).toBeNull();
    expect(view?.description).toBeNull();

    ctx.close();
  });

  it('обновляет поля и не трогает отсутствующие ключи', async () => {
    const ctx = createTestContext();
    const option = await ctx.products.create({
      name: 'Медовик',
      basePrice: 220_000,
      category: 'Торты',
      photoUri: 'file:///photos/old.jpg',
    });

    const updated = await ctx.products.update(option.id, {
      name: 'Медовик классический',
      basePrice: 240_000,
      photoUri: 'file:///photos/new.jpg',
    });

    expect(updated.name).toBe('Медовик классический');
    expect(updated.basePrice).toBe(240_000);
    expect(updated.photoUri).toBe('file:///photos/new.jpg');
    // Категория не передавалась — осталась прежней.
    expect(updated.category).toBe('Торты');

    ctx.close();
  });

  it('очищает необязательное поле при явном null', async () => {
    const ctx = createTestContext();
    const option = await ctx.products.create({ name: 'Пирожное', category: 'Пирожные' });

    const updated = await ctx.products.update(option.id, { category: null });
    expect(updated.category).toBeNull();

    ctx.close();
  });

  it('отклоняет пустое название и отрицательную цену при обновлении', async () => {
    const ctx = createTestContext();
    const option = await ctx.products.create({ name: 'Торт' });

    await expect(ctx.products.update(option.id, { name: '  ' })).rejects.toMatchObject({
      code: 'validation',
    });
    await expect(ctx.products.update(option.id, { basePrice: -1 })).rejects.toMatchObject({
      code: 'validation',
    });

    ctx.close();
  });

  it('возвращает not_found для отсутствующего изделия', async () => {
    const ctx = createTestContext();

    expect(await ctx.products.getById('nope')).toBeNull();
    await expect(ctx.products.update('nope', { name: 'X' })).rejects.toMatchObject({
      code: 'not_found',
    });
    await expect(ctx.products.archive('nope')).rejects.toMatchObject({ code: 'not_found' });

    ctx.close();
  });
});

describe('каталог: архивация и списки', () => {
  it('архивирует изделие, а не удаляет его физически', async () => {
    const ctx = createTestContext();
    const option = await ctx.products.create({ name: 'Старый торт', basePrice: 100_000 });

    await ctx.products.archive(option.id);

    // Строка осталась в таблице — история позиций заказов читается.
    const row = ctx.raw.prepare('SELECT archived_at FROM products WHERE id = ?').get(option.id) as {
      archived_at: string | null;
    };
    expect(row.archived_at).not.toBeNull();

    const view = await ctx.products.getById(option.id);
    expect(view?.archived).toBe(true);

    ctx.close();
  });

  it('повторная архивация сообщает not_found', async () => {
    const ctx = createTestContext();
    const option = await ctx.products.create({ name: 'Торт' });
    await ctx.products.archive(option.id);

    await expect(ctx.products.archive(option.id)).rejects.toMatchObject({ code: 'not_found' });

    ctx.close();
  });

  it('возвращает изделие из архива', async () => {
    const ctx = createTestContext();
    const option = await ctx.products.create({ name: 'Торт' });
    await ctx.products.archive(option.id);

    const restored = await ctx.products.restore(option.id);
    expect(restored.archived).toBe(false);

    // Восстановленное изделие снова доступно быстрому выбору.
    const found = await ctx.products.search('торт', 10);
    expect(found.map((product) => product.id)).toEqual([option.id]);

    ctx.close();
  });

  it('разделяет активные, архивные и все изделия', async () => {
    const ctx = createTestContext();
    insertProduct(ctx, { id: 'p1', name: 'Актив', category: 'Торты' });
    insertProduct(ctx, {
      id: 'p2',
      name: 'Архив',
      category: 'Торты',
      archivedAt: '2026-12-01T00:00:00.000Z',
    });

    const active = await ctx.products.list();
    expect(active.map((row) => row.id)).toEqual(['p1']);

    const archived = await ctx.products.list({ status: 'archived' });
    expect(archived.map((row) => row.id)).toEqual(['p2']);

    const all = await ctx.products.list({ status: 'all' });
    expect(all.map((row) => row.id)).toEqual(['p1', 'p2']);

    ctx.close();
  });

  it('только что созданное изделие действующее: видно в «Действующих», не в «Архиве»', async () => {
    // Подтверждение, что баг кэша не в фильтре: запись создаётся с `archivedAt`
    // null и попадает в `status:'active'` (правка №3 EDIT-25).
    const ctx = createTestContext();

    const option = await ctx.products.create({ name: 'Новый торт' });

    const active = await ctx.products.list({ status: 'active' });
    expect(active.map((row) => row.id)).toContain(option.id);

    const archived = await ctx.products.list({ status: 'archived' });
    expect(archived.map((row) => row.id)).not.toContain(option.id);

    ctx.close();
  });

  it('фильтрует по категории и ищет по названию, категории и описанию', async () => {
    const ctx = createTestContext();
    insertProduct(ctx, { id: 'p1', name: 'Наполеон', category: 'Торты' });
    insertProduct(ctx, {
      id: 'p2',
      name: 'Эклер',
      category: 'Пирожные',
      description: 'Заварной крем',
    });
    insertProduct(ctx, { id: 'p3', name: 'Медовик', category: 'Торты' });

    const cakes = await ctx.products.list({ category: 'Торты' });
    // Порядок по названию: «Медовик» (p3) раньше «Наполеон» (p1).
    expect(cakes.map((row) => row.id)).toEqual(['p3', 'p1']);

    const byDescription = await ctx.products.list({ query: 'заварной' });
    expect(byDescription.map((row) => row.id)).toEqual(['p2']);

    const byCategoryQuery = await ctx.products.list({ query: 'пирожные' });
    expect(byCategoryQuery.map((row) => row.id)).toEqual(['p2']);

    ctx.close();
  });

  it('сортирует по названию и цене с устойчивым вторым ключом', async () => {
    const ctx = createTestContext();
    insertProduct(ctx, { id: 'p1', name: 'Медовик', basePrice: 220_000 });
    insertProduct(ctx, { id: 'p2', name: 'Наполеон', basePrice: 250_000 });
    insertProduct(ctx, { id: 'p3', name: 'Бенто', basePrice: 250_000 });

    const byName = await ctx.products.list({ sort: 'name_asc' });
    expect(byName.map((row) => row.name)).toEqual(['Бенто', 'Медовик', 'Наполеон']);

    const byNameDesc = await ctx.products.list({ sort: 'name_desc' });
    expect(byNameDesc.map((row) => row.name)).toEqual(['Наполеон', 'Медовик', 'Бенто']);

    const byPriceDesc = await ctx.products.list({ sort: 'price_desc' });
    // Наполеон и Бенто равны по цене — порядок задаёт ID.
    expect(byPriceDesc.map((row) => row.id)).toEqual(['p2', 'p3', 'p1']);

    ctx.close();
  });

  it('возвращает свободные категории активных изделий', async () => {
    const ctx = createTestContext();
    insertProduct(ctx, { id: 'p1', name: 'A', category: 'Торты' });
    insertProduct(ctx, { id: 'p2', name: 'B', category: 'Пирожные' });
    insertProduct(ctx, { id: 'p3', name: 'C', category: 'Торты' });
    insertProduct(ctx, {
      id: 'p4',
      name: 'D',
      category: 'Архивная',
      archivedAt: '2026-12-01T00:00:00.000Z',
    });

    const active = await ctx.products.listCategories();
    expect(active).toEqual(['Пирожные', 'Торты']);

    const withArchived = await ctx.products.listCategories({ includeArchived: true });
    expect(withArchived).toEqual(['Архивная', 'Пирожные', 'Торты']);

    ctx.close();
  });

  it('не предлагает архивное изделие быстрому выбору', async () => {
    const ctx = createTestContext();
    const option = await ctx.products.create({ name: 'Торт', basePrice: 100_000 });

    await ctx.products.archive(option.id);

    expect(await ctx.products.search('', 10)).toHaveLength(0);

    ctx.close();
  });
});

describe('категории: нормализация и дедупликация', () => {
  it('нормализует регистр и пробелы, как реестры подсказок', () => {
    expect(normalizeCategory('  Торты  ')).toBe('торты');
    expect(normalizeCategory('ТОРТЫ')).toBe('торты');
    expect(normalizeCategory('торты  и  пироги')).toBe('торты и пироги');
    expect(displayCategoryName('  Домашние   торты ')).toBe('Домашние торты');
    expect(isValidCategoryName('  ')).toBe(false);
    expect(isValidCategoryName('Торты')).toBe(true);
  });

  it('объединяет «Торты» и «торты» в одну категорию', async () => {
    const ctx = createTestContext();
    insertProduct(ctx, { id: 'p1', name: 'A', category: 'Торты' });
    insertProduct(ctx, { id: 'p2', name: 'B', category: 'торты' });
    insertProduct(ctx, { id: 'p3', name: 'C', category: '  Торты  ' });

    // Показываемое имя зависит от порядка строк, поэтому сравниваем по ключу.
    const categories = await ctx.products.listCategories();
    expect(categories.map(normalizeCategory)).toEqual(['торты']);

    ctx.close();
  });

  it('считает изделия по нормализованному совпадению', async () => {
    const ctx = createTestContext();
    insertProduct(ctx, { id: 'p1', name: 'A', category: 'Торты' });
    insertProduct(ctx, { id: 'p2', name: 'B', category: 'торты' });
    insertProduct(ctx, { id: 'p3', name: 'C', category: 'Пирожные' });

    expect(await ctx.products.countCategory('ТОРТЫ')).toBe(2);
    expect(await ctx.products.countCategory('пирожные')).toBe(1);
    expect(await ctx.products.countCategory('нет такой')).toBe(0);

    ctx.close();
  });
});

describe('категории: переименование и удаление', () => {
  it('переименование: массовый UPDATE по нормализованному совпадению', async () => {
    const ctx = createTestContext();
    insertProduct(ctx, { id: 'p1', name: 'A', category: 'Торты' });
    insertProduct(ctx, { id: 'p2', name: 'B', category: 'торты' });
    insertProduct(ctx, { id: 'p3', name: 'C', category: 'Пирожные' });

    const result = await ctx.products.renameCategory('ТОРТЫ', 'Десерты');
    expect(result).toEqual({ name: 'Десерты', affected: 2 });

    const renamed = await ctx.products.list({ status: 'all', category: 'Десерты' });
    expect(renamed.map((row) => row.id)).toEqual(['p1', 'p2']);
    expect(await ctx.products.countCategory('Пирожные')).toBe(1);

    ctx.close();
  });

  it('переименование в существующую категорию — слияние, не ошибка', async () => {
    const ctx = createTestContext();
    insertProduct(ctx, { id: 'p1', name: 'A', category: 'Торты' });
    insertProduct(ctx, { id: 'p2', name: 'B', category: 'Десерты' });

    const result = await ctx.products.renameCategory('Торты', 'десерты');
    expect(result).toEqual({ name: 'десерты', affected: 1 });

    expect(await ctx.products.listCategories()).toEqual(['десерты']);
    expect(await ctx.products.countCategory('десерты')).toBe(2);

    ctx.close();
  });

  it('переименование отсутствующей категории — идемпотентный no-op', async () => {
    const ctx = createTestContext();
    insertProduct(ctx, { id: 'p1', name: 'A', category: 'Торты' });

    const result = await ctx.products.renameCategory('Нет такой', 'Новая');
    expect(result).toEqual({ name: 'Новая', affected: 0 });
    expect(await ctx.products.listCategories()).toEqual(['Торты']);

    ctx.close();
  });

  it('удаление переводит изделия в «без категории», сохраняя их', async () => {
    const ctx = createTestContext();
    insertProduct(ctx, { id: 'p1', name: 'A', category: 'Торты' });
    insertProduct(ctx, { id: 'p2', name: 'B', category: 'торты' });
    insertProduct(ctx, { id: 'p3', name: 'C', category: 'Пирожные' });

    const result = await ctx.products.deleteCategory('ТОРТЫ');
    expect(result.affected).toBe(2);

    // Изделия остались в каталоге, но без категории.
    const all = await ctx.products.list({ status: 'all' });
    expect(all.map((row) => row.id).sort()).toEqual(['p1', 'p2', 'p3']);
    expect(
      all
        .filter((row) => row.category === null)
        .map((row) => row.id)
        .sort(),
    ).toEqual(['p1', 'p2']);
    expect(await ctx.products.listCategories()).toEqual(['Пирожные']);

    ctx.close();
  });

  it('политика block: непустую категорию удалить нельзя', async () => {
    const ctx = createTestContext();
    insertProduct(ctx, { id: 'p1', name: 'A', category: 'Торты' });

    await expect(
      ctx.products.deleteCategory('Торты', { onNonEmpty: 'block' }),
    ).rejects.toMatchObject({ code: 'conflict' });
    // Категория осталась нетронутой.
    expect(await ctx.products.countCategory('Торты')).toBe(1);

    ctx.close();
  });

  it('удаление отсутствующей категории — no-op', async () => {
    const ctx = createTestContext();
    insertProduct(ctx, { id: 'p1', name: 'A', category: 'Торты' });

    const result = await ctx.products.deleteCategory('нет такой');
    expect(result.affected).toBe(0);
    expect(await ctx.products.countCategory('Торты')).toBe(1);

    ctx.close();
  });

  it('createCategory в варианте A — идемпотентный no-op', async () => {
    const ctx = createTestContext();
    insertProduct(ctx, { id: 'p1', name: 'A', category: 'Торты' });

    const result = await ctx.products.createCategory('Новая категория');
    expect(result).toEqual({ name: 'Новая категория', affected: 0 });
    // Список не изменился: категория производна от изделий.
    expect(await ctx.products.listCategories()).toEqual(['Торты']);

    await expect(ctx.products.createCategory('  ')).rejects.toMatchObject({ code: 'validation' });

    ctx.close();
  });
});
