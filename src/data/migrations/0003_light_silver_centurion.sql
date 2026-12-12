CREATE TABLE `client_phones` (
	`id` text PRIMARY KEY NOT NULL,
	`client_id` text NOT NULL,
	`phone` text NOT NULL,
	`is_preferred` integer DEFAULT false NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_client_phones_client_id` ON `client_phones` (`client_id`);--> statement-breakpoint
CREATE TABLE `client_significant_dates` (
	`id` text PRIMARY KEY NOT NULL,
	`client_id` text NOT NULL,
	`title` text NOT NULL,
	`date` text NOT NULL,
	`is_annual` integer DEFAULT false NOT NULL,
	`reminder_enabled` integer DEFAULT false NOT NULL,
	`reminder_days_before` integer DEFAULT 0 NOT NULL,
	`notification_ids` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_client_significant_dates_client_id` ON `client_significant_dates` (`client_id`);--> statement-breakpoint
CREATE TABLE `client_socials` (
	`id` text PRIMARY KEY NOT NULL,
	`client_id` text NOT NULL,
	`platform` text NOT NULL,
	`url` text,
	`position` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_client_socials_client_id` ON `client_socials` (`client_id`);--> statement-breakpoint
CREATE TABLE `date_title_presets` (
	`id` text PRIMARY KEY NOT NULL,
	`text` text NOT NULL,
	`normalized` text NOT NULL,
	`usage_count` integer DEFAULT 0 NOT NULL,
	`last_used_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`archived_at` text
);
--> statement-breakpoint
CREATE INDEX `idx_date_title_presets_normalized` ON `date_title_presets` (`normalized`);--> statement-breakpoint
CREATE TABLE `order_reason_presets` (
	`id` text PRIMARY KEY NOT NULL,
	`text` text NOT NULL,
	`normalized` text NOT NULL,
	`usage_count` integer DEFAULT 0 NOT NULL,
	`last_used_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`archived_at` text
);
--> statement-breakpoint
CREATE INDEX `idx_order_reason_presets_normalized` ON `order_reason_presets` (`normalized`);--> statement-breakpoint
ALTER TABLE `orders` ADD `reason` text;--> statement-breakpoint
-- ─────────────────────────────────────────────────────────────────────────────
-- Перенос контактов клиентов в новые таблицы (решение №9, §13 `plans/PLAN.md`).
--
-- Колонки `clients.phone` и `clients.messenger` НЕ удаляются: они остаются
-- архивом для отката и сверки, а репозитории читают только новые таблицы.
-- Заказы ссылаются на клиента по идентификатору и не хранят его контакты,
-- поэтому перенос ничего не переписывает в заказах, платежах и снимках.
--
-- Идентификаторы миграционных строк детерминированы (префикс + `clients.id`):
-- SQL не вызывает генератор приложения, а стабильный ключ вместе с
-- `NOT EXISTS` по нему делает повторный запуск безопасным — уже перенесённые
-- строки пропускаются, дубликаты не создаются.
-- ─────────────────────────────────────────────────────────────────────────────
-- Непустой телефон → ровно одна запись: исходная строка без нормализации,
-- признак предпочтительного и позиция 0. Пустое или пробельное значение
-- записи не создаёт.
INSERT INTO `client_phones` (`id`, `client_id`, `phone`, `is_preferred`, `position`, `created_at`, `updated_at`)
SELECT
	'mig-phone-' || `id`,
	`id`,
	`phone`,
	1,
	0,
	strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
	strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM `clients`
WHERE `phone` IS NOT NULL
	AND TRIM(`phone`) <> ''
	AND NOT EXISTS (
		SELECT 1 FROM `client_phones` WHERE `client_phones`.`id` = 'mig-phone-' || `clients`.`id`
	);--> statement-breakpoint
-- `clients.messenger`, начинающийся с `http://` / `https://` → соцсеть со
-- ссылкой и пустым названием площадки.
INSERT INTO `client_socials` (`id`, `client_id`, `platform`, `url`, `position`, `created_at`, `updated_at`)
SELECT
	'mig-social-' || `id`,
	`id`,
	'',
	`messenger`,
	0,
	strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
	strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM `clients`
WHERE `messenger` IS NOT NULL
	AND TRIM(`messenger`) <> ''
	AND (LOWER(TRIM(`messenger`)) LIKE 'http://%' OR LOWER(TRIM(`messenger`)) LIKE 'https://%')
	AND NOT EXISTS (
		SELECT 1 FROM `client_socials` WHERE `client_socials`.`id` = 'mig-social-' || `clients`.`id`
	);--> statement-breakpoint
-- Иное непустое значение мессенджера → текстовый контакт без URL: не пытаемся
-- открыть его как ссылку.
INSERT INTO `client_socials` (`id`, `client_id`, `platform`, `url`, `position`, `created_at`, `updated_at`)
SELECT
	'mig-social-' || `id`,
	`id`,
	`messenger`,
	NULL,
	0,
	strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
	strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM `clients`
WHERE `messenger` IS NOT NULL
	AND TRIM(`messenger`) <> ''
	AND NOT (LOWER(TRIM(`messenger`)) LIKE 'http://%' OR LOWER(TRIM(`messenger`)) LIKE 'https://%')
	AND NOT EXISTS (
		SELECT 1 FROM `client_socials` WHERE `client_socials`.`id` = 'mig-social-' || `clients`.`id`
	);