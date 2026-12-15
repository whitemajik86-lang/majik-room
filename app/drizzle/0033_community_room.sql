-- The Community Room (White's order, 2026-12-15): one open chatroom for
-- the whole platform. Guests read; signed-in artists post. Soft delete
-- leaves a moderation tombstone; profile deletion hard-deletes.
CREATE TABLE `community_messages` (
  `id` integer PRIMARY KEY AUTOINCREMENT,
  `artist_id` integer NOT NULL,
  `body` text NOT NULL,
  `deleted_at` integer,
  `created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `community_reports` (
  `id` integer PRIMARY KEY AUTOINCREMENT,
  `message_id` integer NOT NULL,
  `reporter_artist_id` integer NOT NULL,
  `reporter_name` text DEFAULT '' NOT NULL,
  `reason` text DEFAULT 'other' NOT NULL,
  `details` text DEFAULT '' NOT NULL,
  `status` text DEFAULT 'pending' NOT NULL,
  `created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `community_reads` (
  `id` integer PRIMARY KEY AUTOINCREMENT,
  `artist_id` integer NOT NULL,
  `last_read_message_id` integer DEFAULT 0 NOT NULL,
  `updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `community_reads_artist_unique` ON `community_reads` (`artist_id`);
--> statement-breakpoint
CREATE TABLE `community_presence` (
  `id` integer PRIMARY KEY AUTOINCREMENT,
  `presence_key` text NOT NULL,
  `last_seen_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `community_presence_key_unique` ON `community_presence` (`presence_key`);
--> statement-breakpoint
CREATE TABLE `community_pin` (
  `id` integer PRIMARY KEY,
  `body` text NOT NULL,
  `updated_at` integer NOT NULL
);
