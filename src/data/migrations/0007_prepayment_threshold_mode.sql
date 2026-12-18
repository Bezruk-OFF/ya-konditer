-- Режим порога предоплаты (правка №5): процент или фиксированная сумма.
--
-- Таблица `settings` — «ключ — значение»; схема НЕ меняется, DDL нет.
-- Дефолты поставляет реестр [`src/data/settings.ts`]: отсутствие ключа
-- трактуется как `prepayment_threshold_mode = 'percent'` и
-- `prepayment_threshold_amount = 0`, поэтому миграция материализует ключи
-- только там, где настройки уже используются (есть хотя бы одна строка), и
-- оставляет свежую пустую базу пустой — правило «дефолты не засеваются».
-- Явная запись режима `percent` документирует выбор в самой БД существующей
-- установки и защищает от будущей смены дефолта. Приём повторяет прецедент
-- [`0006`](0006_order_reminder_settings.sql).
INSERT OR IGNORE INTO `settings` (`key`, `value`, `updated_at`)
SELECT 'prepayment_threshold_mode', 'percent', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE EXISTS (SELECT 1 FROM `settings`);
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (`key`, `value`, `updated_at`)
SELECT 'prepayment_threshold_amount', '0', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE EXISTS (SELECT 1 FROM `settings`);
