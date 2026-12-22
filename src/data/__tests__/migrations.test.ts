/**
 * Тесты сгенерированных миграций.
 *
 * Миграции — единственный способ менять схему на устройстве пользователя:
 * пересоздание таблиц означает потерю заказов (правило 8 из `plans/PLAN.md`).
 * Поэтому SQL проверяется как артефакт, а не «на глаз» при ревью:
 *
 * - журнал миграций, файлы и бандл `migrations.js` должны ссылаться друг на друга;
 * - деньги обязаны остаться `integer` и в готовом DDL, а не только в схеме;
 * - правила `ON DELETE` должны попасть в SQL, иначе внешние ключи бесполезны;
 * - `PRAGMA foreign_keys` не должен попасть в миграцию: настройка соединения
 *   применяется при каждом старте, а не один раз при создании таблиц.
 *
 * Файлы читаются напрямую: транзитивные импорты `.sql` не нужны,
 * поэтому тест работает в Node без нативного SQLite.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import migrationsBundle from '@/data/migrations/bundle.generated';

const MIGRATIONS_DIR = join(__dirname, '..', 'migrations');

/** Все `.sql`-миграции в порядке имени файла. */
function sqlMigrations(): { file: string; sql: string }[] {
  return readdirSync(MIGRATIONS_DIR)
    .filter((file) => file.endsWith('.sql'))
    .sort()
    .map((file) => ({ file, sql: readFileSync(join(MIGRATIONS_DIR, file), 'utf8') }));
}

const JOURNAL = JSON.parse(readFileSync(join(MIGRATIONS_DIR, 'meta', '_journal.json'), 'utf8')) as {
  entries: { idx: number; tag: string }[];
};

/** Записи журнала, сгенерированного drizzle-kit. */
const MIGRATION_ENTRIES = JOURNAL.entries;

/** Склеенный SQL всех миграций — DDL итоговой схемы. */
const DDL = sqlMigrations()
  .map((migration) => migration.sql)
  .join('\n');

describe('журнал миграций', () => {
  it('содержит хотя бы одну применённую миграцию', () => {
    expect(JOURNAL.entries.length).toBeGreaterThan(0);
  });

  it('нумерует миграции последовательно с нуля', () => {
    // Пропуск в нумерации ломает порядок применения на устройстве.
    expect(JOURNAL.entries.map((entry) => entry.idx)).toEqual(
      JOURNAL.entries.map((_, index) => index),
    );
  });

  it('не содержит повторяющихся меток', () => {
    const tags = JOURNAL.entries.map((entry) => entry.tag);
    expect(new Set(tags).size).toBe(tags.length);
  });
});

describe('согласованность артефактов', () => {
  it('каждой записи журнала соответствует файл SQL', () => {
    const files = new Set(sqlMigrations().map((migration) => migration.file));

    for (const entry of JOURNAL.entries) {
      expect({ tag: entry.tag, exists: files.has(`${entry.tag}.sql`) }).toEqual({
        tag: entry.tag,
        exists: true,
      });
    }
  });

  it('бандл содержит все миграции из каталога', () => {
    // Бандл собирается скриптом из тех же файлов. Миграция, лежащая рядом,
    // но не попавшая в бандл, не применится на устройстве и создаст
    // расхождение схемы с базой.
    const expectedKeys = MIGRATION_ENTRIES.map((entry) => migrationKeyOf(entry)).sort();

    expect(Object.keys(migrationsBundle.migrations).sort()).toEqual(expectedKeys);
  });

  /**
   * Ключ, по которому мигратор Drizzle ищет SQL в бандле.
   *
   * Формула скопирована из `drizzle-orm/expo-sqlite/migrator.js`:
   * `migrations[`m${idx.toString().padStart(4, '0')}`]`.
   * Именно по этому ключу, а не по `tag`: несовпадение приводит к ошибке
   * «Missing migration: …» уже на устройстве, при первом запуске.
   */
  function migrationKeyOf(entry: { idx: number; tag: string }): string {
    return `m${entry.idx.toString().padStart(4, '0')}`;
  }

  it('каждую запись журнала можно найти по ключу, который ищет мигратор', () => {
    for (const entry of migrationsBundle.journal.entries) {
      const key = migrationKeyOf(entry);

      expect({ tag: entry.tag, sql: typeof migrationsBundle.migrations[key] }).toEqual({
        tag: entry.tag,
        sql: 'string',
      });
    }
  });

  it('SQL в бандле совпадает с файлом миграции', () => {
    for (const migration of sqlMigrations()) {
      const tag = migration.file.replace(/\.sql$/, '');
      const entry = MIGRATION_ENTRIES.find((candidate) => candidate.tag === tag);

      expect({
        tag,
        sql: migrationsBundle.migrations[migrationKeyOf(entry ?? { idx: -1, tag })],
      }).toEqual({
        tag,
        sql: migration.sql,
      });
    }
  });

  it('журнал в бандле совпадает с журналом drizzle-kit', () => {
    expect(migrationsBundle.journal.entries.map((entry) => entry.tag)).toEqual(
      JOURNAL.entries.map((entry) => entry.tag),
    );
  });
});

describe('DDL миграций', () => {
  const TABLES = [
    'clients',
    'client_addresses',
    'products',
    'orders',
    'order_items',
    'payments',
    'expenses',
    'settings',
    // Таблица профиля добавлена прямой миграцией 0002.
    'confectioner_profile',
    // Таблицы и колонка этапа 3 добавлены прямой миграцией 0003.
    'client_phones',
    'client_socials',
    'client_significant_dates',
    'order_reason_presets',
    'date_title_presets',
    // Таблицы этапа 4 добавлены прямой миграцией 0004.
    'ingredients',
    'recipes',
    'recipe_items',
  ];

  it.each(TABLES)('создаёт таблицу %s', (table) => {
    expect(DDL).toContain(`CREATE TABLE \`${table}\``);
  });

  it('миграция 0004 создаёт индексы ингредиентов и рецептов', () => {
    const INDEXES = [
      'idx_ingredients_name',
      'idx_recipe_items_recipe_id',
      'idx_recipe_items_ingredient_id',
      'idx_recipes_product_id',
      // Частичный уникальный: один активный рецепт на изделие.
      'idx_recipes_product_id_active',
    ];

    for (const index of INDEXES) {
      expect({
        index,
        created:
          DDL.includes(`CREATE INDEX \`${index}\``) ||
          DDL.includes(`CREATE UNIQUE INDEX \`${index}\``),
      }).toEqual({
        index,
        created: true,
      });
    }
  });

  it('не пересоздаёт таблицы через DROP — данные пользователя не должны удаляться', () => {
    expect(DDL).not.toMatch(/DROP\s+TABLE/i);
  });

  it('не пытается выставить PRAGMA: это работа кода инициализации', () => {
    // PRAGMA привязан к соединению. В миграции он применился бы один раз
    // и не действовал на последующих запусках приложения.
    expect(DDL).not.toMatch(/PRAGMA\s+foreign_keys/i);
  });

  it('денежные колонки объявлены целыми числами', () => {
    const MONEY_COLUMNS = [
      'base_price',
      'delivery_cost',
      'discount',
      'items_amount',
      'total_amount',
      'cost_snapshot',
      'unit_price',
      'unit_cost',
      'amount',
      // Этап 4: деньги ингредиентов и рецептов остаются целыми копейками.
      'pack_price',
      'base_unit_price',
      'packaging_cost',
      'price_snapshot',
    ];

    for (const column of MONEY_COLUMNS) {
      expect({ column, integer: DDL.includes(`\`${column}\` integer`) }).toEqual({
        column,
        integer: true,
      });
    }
  });

  it('дробными остаются только количества', () => {
    // `real` — это количество: фасовка, количество строки, отход и выход
    // рецепта допускают дробные значения (1,5 кг). Деньги — только `integer`.
    // Правка №1 EDIT-6: `pack_size_snapshot` строки рецепта — тоже размер
    // упаковки (количество), поэтому остаётся `real`.
    //
    // Учитываем определения колонок из `CREATE TABLE` (строка начинается
    // с имени колонки в бэктиках) и аддитивные `ALTER TABLE … ADD`.
    const realColumns = DDL.split('\n')
      .map((line) => line.trim())
      .filter(
        (line) =>
          (line.startsWith('`') || line.startsWith('ALTER TABLE')) && line.includes(' real '),
      );

    const names = realColumns.map((line) =>
      line.startsWith('ALTER TABLE')
        ? (line.match(/ADD `([^`]+)`/)?.[1] ?? '')
        : line.replace(/^`([^`]+)`.*$/, '$1'),
    );
    expect(names.sort()).toEqual(
      ['pack_size', 'pack_size_snapshot', 'qty', 'qty', 'waste_pct', 'yield_qty'].sort(),
    );
  });

  it.each([
    ['client_id', 'clients', 'cascade'],
    ['order_id', 'orders', 'cascade'],
    ['product_id', 'products', 'set null'],
    ['delivery_address_id', 'client_addresses', 'set null'],
    // Этап 4: рецепты следуют за изделием, строки — за рецептом и ингредиентом.
    ['product_id', 'products', 'cascade'],
    ['recipe_id', 'recipes', 'cascade'],
    ['ingredient_id', 'ingredients', 'restrict'],
  ])('внешний ключ %s → %s удаляется по правилу %s', (column, foreignTable, action) => {
    const expected = `FOREIGN KEY (\`${column}\`) REFERENCES \`${foreignTable}\`(\`id\`) ON UPDATE no action ON DELETE ${action}`;
    expect(DDL).toContain(expected);
  });

  it('запрещает удаление клиента, у которого есть заказы', () => {
    expect(DDL).toContain('ON DELETE restrict');
  });

  it('добавляет повод заказа аддитивно, не пересоздавая таблицу orders', () => {
    // Решение №7: колонка добавляется через ALTER TABLE ADD, данные сохраняются.
    expect(DDL).toContain('ALTER TABLE `orders` ADD `reason` text');
    expect(DDL).not.toMatch(/DROP\s+TABLE/i);
  });

  it('переносит контакты в новые таблицы, не удаляя старые колонки', () => {
    // Решение №9: `clients.phone`/`clients.messenger` остаются архивом.
    expect(DDL).toContain('INSERT INTO `client_phones`');
    expect(DDL).toContain('INSERT INTO `client_socials`');
    expect(DDL).not.toMatch(/ALTER TABLE `clients` DROP/i);
    expect(DDL).not.toMatch(/DROP COLUMN/i);
  });
});
