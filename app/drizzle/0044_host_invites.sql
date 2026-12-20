-- Host invites (White, 2026-12-20): the founder invites an artist to
-- become a host from their profile; the artist answers on their own
-- profile. An invite never grants host access by itself — going live
-- still takes the paid Host plan (Stripe) or a founder free month.
CREATE TABLE `host_invites` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`artist_id` integer NOT NULL,
	`invited_by_user_id` integer NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`created_at` integer NOT NULL
);
