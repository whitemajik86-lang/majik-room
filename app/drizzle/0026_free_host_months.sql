-- White's order (2026-12-11): the founder can give one artist one free
-- month of hosting — HOST badge and their own station, no $2.99 charge for
-- that month. Only the founder can grant or revoke, and only the founder
-- sees the control. When the free month ends the normal $2.99/mo Host plan
-- applies (recorded as pending until Stripe is connected, same as any
-- host signup). `status` is 'active' while the free month runs, 'revoked'
-- when the founder pulls it early, 'expired' once the month has run out.
CREATE TABLE `host_free_months` (
  `id` integer PRIMARY KEY AUTOINCREMENT,
  `artist_id` integer NOT NULL,
  `granted_by_user_id` integer NOT NULL,
  `starts_at` integer NOT NULL,
  `ends_at` integer NOT NULL,
  `status` text NOT NULL DEFAULT 'active',
  `created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `host_free_months_artist_idx` ON `host_free_months` (`artist_id`);
