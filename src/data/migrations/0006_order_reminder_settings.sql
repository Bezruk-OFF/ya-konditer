-- Ключи настроек этапа 6: напоминания о заказах и онбординг.
--
-- Таблица `settings` — «ключ — значение»; схема НЕ меняется, DDL нет.
-- Дефолты поставляет реестр [`src/data/settings.ts`]: отсутствие ключа
-- трактуется как дефолт (`order_reminders_enabled` — `true`,
-- `order_reminders_prompted` и `onboarding_completed` — `false`), поэтому
-- миграция материализует ключи только там, где настройки уже используются
-- (есть хотя бы одна строка), и оставляет пустую свежую базу пустой — как
-- требует правило «дефолты не засеваются» и проверки диагностики. Приём
-- повторяет проверенный прецедент [`0001`](0001_daily_order_limit_enabled.sql).
INSERT OR IGNORE INTO `settings` (`key`, `value`, `updated_at`)
SELECT 'order_reminders_enabled', 'true', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE EXISTS (SELECT 1 FROM `settings`);
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (`key`, `value`, `updated_at`)
SELECT 'order_reminders_prompted', 'false', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE EXISTS (SELECT 1 FROM `settings`);
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (`key`, `value`, `updated_at`)
SELECT 'onboarding_completed', 'false', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE EXISTS (SELECT 1 FROM `settings`);
