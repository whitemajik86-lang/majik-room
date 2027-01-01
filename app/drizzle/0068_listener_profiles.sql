-- Listener profiles (White, 2027-01-01): listeners can sign up
-- and make a listener profile holding only a name, a profile
-- photo and a bio. The account is a plain users row whose
-- artist_id stays null — no artist profile is created, so every
-- artist gate on the platform (uploads, premium, shop, stations,
-- all keyed on owning an artist profile) refuses a listener by
-- construction. Listening stays free; Tap In guests are untouched.
-- listeners: one row per listener account (unique user_id). The
-- name is an identity like an artist's — signup refuses artist
-- names and other accounts' names, and resolveListenerName
-- reserves a listener's name for everyone else.
CREATE TABLE `listeners` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`name` text NOT NULL,
	`avatar_blob_key` text,
	`bio` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `listeners_user_unique` ON `listeners` (`user_id`);
