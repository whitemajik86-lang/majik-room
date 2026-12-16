-- One reaction per listener per track, and follows bound to identity:
-- `owner_key` carries who reacted / followed (`user:<account id>` when
-- logged in, `anon:<per-browser id>` when not, `name:<lower name>` as
-- the last resort), the same identity tips/boosts/shop orders already
-- use. Old rows keep a null owner key and are matched by their typed
-- name until that listener reacts or follows again.
ALTER TABLE `track_reactions` ADD COLUMN `owner_key` text;
--> statement-breakpoint
ALTER TABLE `follows` ADD COLUMN `owner_key` text;
