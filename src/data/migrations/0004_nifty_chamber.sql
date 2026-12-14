CREATE TABLE `ingredients` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`unit` text DEFAULT 'g' NOT NULL,
	`pack_price` integer DEFAULT 0 NOT NULL,
	`pack_size` real DEFAULT 1 NOT NULL,
	`base_unit_price` integer DEFAULT 0 NOT NULL,
	`supplier` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`archived_at` text
);
--> statement-breakpoint
CREATE INDEX `idx_ingredients_name` ON `ingredients` (`name`);--> statement-breakpoint
CREATE TABLE `recipe_items` (
	`id` text PRIMARY KEY NOT NULL,
	`recipe_id` text NOT NULL,
	`ingredient_id` text NOT NULL,
	`qty` real NOT NULL,
	`unit` text DEFAULT 'g' NOT NULL,
	`waste_pct` real DEFAULT 0 NOT NULL,
	`price_snapshot` integer DEFAULT 0 NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`recipe_id`) REFERENCES `recipes`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`ingredient_id`) REFERENCES `ingredients`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `idx_recipe_items_recipe_id` ON `recipe_items` (`recipe_id`);--> statement-breakpoint
CREATE INDEX `idx_recipe_items_ingredient_id` ON `recipe_items` (`ingredient_id`);--> statement-breakpoint
CREATE TABLE `recipes` (
	`id` text PRIMARY KEY NOT NULL,
	`product_id` text NOT NULL,
	`name` text,
	`yield_qty` real DEFAULT 1 NOT NULL,
	`yield_unit` text DEFAULT 'pcs' NOT NULL,
	`labor_minutes` integer DEFAULT 0 NOT NULL,
	`packaging_cost` integer,
	`note` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`archived_at` text,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_recipes_product_id_active` ON `recipes` (`product_id`) WHERE "recipes"."archived_at" IS NULL;--> statement-breakpoint
CREATE INDEX `idx_recipes_product_id` ON `recipes` (`product_id`);