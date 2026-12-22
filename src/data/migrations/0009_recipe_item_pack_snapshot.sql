-- Снимок стоимости строки рецепта как пара «цена упаковки + размер упаковки»
-- (правка №1 EDIT-6). Добавляем две колонки и заполняем их из ТЕКУЩИХ
-- pack_price/pack_size ингредиента так, чтобы прежняя себестоимость строки
-- сохранилась: price_snapshot = round(pack_price / pack_size), поэтому
-- pack_price_snapshot = round(price_snapshot × pack_size) воспроизводит
-- прежнюю строку. price_snapshot остаётся legacy-архивом.
ALTER TABLE `recipe_items` ADD `pack_price_snapshot` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `recipe_items` ADD `pack_size_snapshot` real DEFAULT 1 NOT NULL;--> statement-breakpoint
UPDATE `recipe_items`
SET `pack_size_snapshot` = COALESCE(
  (
    SELECT `ingredients`.`pack_size`
    FROM `ingredients`
    WHERE `ingredients`.`id` = `recipe_items`.`ingredient_id`
  ),
  1
);--> statement-breakpoint
UPDATE `recipe_items`
SET `pack_price_snapshot` = CAST(ROUND(`price_snapshot` * `pack_size_snapshot`) AS INTEGER);
