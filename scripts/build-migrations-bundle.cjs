// Генератор TypeScript-модуля с миграциями.
// Заодно удаляет `migrations.js`, который создаёт drizzle-kit: он импортирует
// `.sql` напрямую и Metro такой импорт не собирает. Наш бандл его заменяет.
//
// Зачем он нужен. `drizzle-kit generate` создаёт рядом с SQL файл
// `migrations.js`, который импортирует `.sql` как модуль. Metro такой импорт
// не умеет: он пытается разобрать SQL парсером JavaScript и падает на
// `CREATE TABLE` с ошибкой «Missing semicolon». Вариант с собственным
// трансформером Metro завязан на внутренние пути пакета `expo`, которые
// меняются между SDK.
//
// Поэтому SQL встраивается в обычный `.ts`-файл строками: сборщику нечему
// удивляться, а SQL остаётся источником правды. `JSON.stringify` берёт на себя
// экранирование обратных кавычек и переводов строк.
//
// Запуск: `npm run db:generate` (сначала drizzle-kit, затем этот скрипт).
const fs = require('node:fs');
const path = require('node:path');

const MIGRATIONS_DIR = path.join(__dirname, '..', 'src', 'data', 'migrations');
const JOURNAL_PATH = path.join(MIGRATIONS_DIR, 'meta', '_journal.json');
const OUTPUT_PATH = path.join(MIGRATIONS_DIR, 'bundle.generated.ts');

const journal = JSON.parse(fs.readFileSync(JOURNAL_PATH, 'utf8'));

if (!Array.isArray(journal.entries) || journal.entries.length === 0) {
  throw new Error('Журнал миграций пуст: сначала выполните `npx drizzle-kit generate`');
}

const migrations = journal.entries.map((entry) => {
  const sqlPath = path.join(MIGRATIONS_DIR, `${entry.tag}.sql`);

  if (!fs.existsSync(sqlPath)) {
    throw new Error(`Нет файла миграции ${entry.tag}.sql, на который ссылается журнал`);
  }

  return { idx: entry.idx, tag: entry.tag, sql: fs.readFileSync(sqlPath, 'utf8') };
});

/**
 * Ключ, под которым мигратор ищет SQL в бандле.
 *
 * Формула обязана совпадать с `drizzle-orm/expo-sqlite/migrator.js`:
 *   migrations[`m${idx.toString().padStart(4, '0')}`]
 *
 * Именно по `idx`, а не по `tag`: если положить SQL под `tag`
 * («0000_ordinary_jackpot»), мигратор его не найдёт и приложение упадёт
 * с «Missing migration: 0000_ordinary_jackpot» при первом запуске.
 */
const migrationKeyOf = (entry) => `m${entry.idx.toString().padStart(4, '0')}`;

const journalEntries = journal.entries
  .map(
    (entry) =>
      `    { idx: ${entry.idx}, when: ${entry.when}, tag: ${JSON.stringify(entry.tag)}, breakpoints: ${entry.breakpoints === true} },`,
  )
  .join('\n');

const migrationEntries = migrations
  .map(
    (migration) =>
      `  ${JSON.stringify(migrationKeyOf(migration))}: ${JSON.stringify(migration.sql)},`,
  )
  .join('\n');

// Экспорт только по умолчанию: объект ровно той формы, которую ждёт `migrate()`
// из `drizzle-orm/expo-sqlite/migrator`. Именованные экспорты рядом с ним
// создавали бы двусмысленность при импорте.
const source = `// СГЕНЕРИРОВАНО scripts/build-migrations-bundle.cjs — не редактировать вручную.
// Обновляется командой \`npm run db:generate\`.

const bundle: {
  journal: { entries: { idx: number; when: number; tag: string; breakpoints: boolean }[] };
  migrations: Record<string, string>;
} = {
  journal: {
    entries: [
${journalEntries}
    ],
  },
  migrations: {
${migrationEntries}
  },
};

export default bundle;
`;

fs.writeFileSync(OUTPUT_PATH, source);

// `migrations.js` из drizzle-kit остаётся в каталоге после генерации, но он
// импортирует `.sql` напрямую. Такой импорт Metro не собирает, а внешне файл
// выглядит рабочим — поэтому удаляем его, а не оставляем «на всякий случай».
const legacyBundle = path.join(MIGRATIONS_DIR, 'migrations.js');
if (fs.existsSync(legacyBundle)) {
  fs.unlinkSync(legacyBundle);
}

console.warn(
  `Миграций в бандле: ${migrations.length} → ${path.relative(process.cwd(), OUTPUT_PATH)}`,
);
