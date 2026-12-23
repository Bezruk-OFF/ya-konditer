CREATE TABLE `calendar_holidays` (
	`id` text PRIMARY KEY NOT NULL,
	`date` text NOT NULL,
	`note` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_calendar_holidays_date` ON `calendar_holidays` (`date`);