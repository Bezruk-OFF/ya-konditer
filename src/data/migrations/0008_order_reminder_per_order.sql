-- Per-order настройки напоминаний о сроках заказа (правка №6).
--
-- Две аддитивные колонки; существующие заказы получают дефолты без backfill:
-- `reminder_enabled = true` и `reminder_days_before = 1` воспроизводят прежнее
-- поведение «за день и в день выдачи». Глобальный ключ `order_reminders_enabled`
-- удаляется из реестра настроек без DDL; его строка в БД игнорируется.
ALTER TABLE `orders` ADD `reminder_enabled` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `orders` ADD `reminder_days_before` integer DEFAULT 1 NOT NULL;
