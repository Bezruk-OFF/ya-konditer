ALTER TABLE `expenses` ADD `updated_at` text;--> statement-breakpoint
UPDATE `expenses` SET `updated_at` = `created_at` WHERE `updated_at` IS NULL OR `updated_at` = '';
