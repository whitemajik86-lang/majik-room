-- Listener reads (saved songs, Up Next queue, listener spend) are bound to
-- the browser or account that owns them instead of a supplied name: a
-- caller who knows a listener's name can no longer read that listener's
-- saves, queue or spend. `owner_key` carries the identity
-- (`user:<account id>` when logged in, `anon:<per-browser id>` when not)
-- on every new save, queue entry, tip, boost and shop order. Old rows
-- have a null owner key and are only ever returned to the logged-in
-- account that owns the name on the row.
ALTER TABLE `library_saves` ADD COLUMN `owner_key` text;
--> statement-breakpoint
ALTER TABLE `listener_queue` ADD COLUMN `owner_key` text;
--> statement-breakpoint
ALTER TABLE `tips` ADD COLUMN `owner_key` text;
--> statement-breakpoint
ALTER TABLE `boosts` ADD COLUMN `owner_key` text;
--> statement-breakpoint
ALTER TABLE `shop_orders` ADD COLUMN `owner_key` text;
