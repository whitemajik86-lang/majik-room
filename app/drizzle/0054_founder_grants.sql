-- Founder gifts (White, 2026-12-21): one free month of hosting,
-- Artist Premium, or Host Premium, granted by the founder's hand from
-- an artist's profile. A gift is live while revoked_at is null and
-- ends_at is in the future; the founder can revoke anytime. Gifts
-- never touch Stripe and never create subscription rows — host and
-- premium reads fold a live gift in like a paid row.
CREATE TABLE `founder_grants` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`artist_id` integer NOT NULL,
	`granted_by_user_id` integer NOT NULL,
	`kind` text DEFAULT 'host' NOT NULL,
	`starts_at` integer NOT NULL,
	`ends_at` integer NOT NULL,
	`revoked_at` integer,
	`created_at` integer NOT NULL
);
