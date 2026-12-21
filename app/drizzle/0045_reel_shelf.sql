-- Reel Shelf (White, 2026-12-20): a separate $10/month benefit,
-- independent of the $2.99 Host plan. Zero free reels — an active
-- shelf opens 5 reel slots (10-second clips) on the artist's
-- profile, postable into the Community Room. Lapse hides the reels
-- (rows stay, so re-subscribing brings them back); it never touches
-- the artist's songs, profile or host status.
CREATE TABLE `reel_subscriptions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`artist_id` integer NOT NULL,
	`subscriber_name` text DEFAULT '' NOT NULL,
	`email` text DEFAULT '' NOT NULL,
	`plan_name` text DEFAULT 'Reel Shelf' NOT NULL,
	`price_cents` integer DEFAULT 1000 NOT NULL,
	`status` text DEFAULT 'pending_stripe' NOT NULL,
	`stripe_customer_id` text,
	`stripe_subscription_id` text,
	`stripe_session_id` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `reels` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`artist_id` integer NOT NULL,
	`video_blob_key` text NOT NULL,
	`duration_sec` integer NOT NULL,
	`size_bytes` integer NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `community_messages` ADD COLUMN `reel_id` integer;
