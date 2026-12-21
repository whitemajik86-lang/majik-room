-- Media comments (White, 2026-12-21): comments on reels and uploaded
-- photos, read and written from the media viewer. One table keyed by
-- (target_type, target_key) — see the key scheme on the mediaComments
-- table in schema.ts. Nothing else changes; existing media keeps its
-- own rows and files.
CREATE TABLE `media_comments` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`target_type` text NOT NULL,
	`target_key` text NOT NULL,
	`author_artist_id` integer NOT NULL,
	`body` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `media_comments_target_idx` ON `media_comments` (`target_type`, `target_key`);
