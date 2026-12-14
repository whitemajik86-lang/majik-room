-- Artist Spotlight (White's order, 2026-12-14): one Majik Room artist
-- featured on the front page each week, picked by the founder. Only
-- profiles with a song uploaded can be picked — enforced server-side in
-- setSpotlight. One current spotlight at a time: the row with
-- `cleared_at` NULL is the current pick (scheduled or live); setting a
-- new spotlight or clearing it stamps `cleared_at` on the old row, so
-- past spotlights stay as history. Guests only ever see the spotlight
-- once `starts_at` has passed — the upcoming pick never leaks early.
CREATE TABLE `artist_spotlights` (
  `id` integer PRIMARY KEY AUTOINCREMENT,
  `artist_id` integer NOT NULL,
  `track_id` integer NOT NULL,
  `starts_at` integer NOT NULL,
  `created_at` integer NOT NULL,
  `updated_at` integer NOT NULL,
  `cleared_at` integer
);
--> statement-breakpoint
CREATE INDEX `artist_spotlights_current_idx` ON `artist_spotlights` (`cleared_at`, `id`);
