-- Premium + Pimp My Room (White, 2026-12-20): two more subscriptions,
-- each its own door — Artist Premium $5/month (profile extras) and
-- Host Premium $10/month (station extras) — independent of the $2.99
-- Host plan (a BASIC room, no extras) and the $10 Reel Shelf. Either
-- premium active puts a verified badge by the member's name. Every
-- renewal (invoice paid) drops 5 free boosts + 1 front-page reel
-- spot credit per active premium; the drop is ledgered in
-- premium_grants under the Stripe invoice id (unique), so a webhook
-- replay can never grant twice. Spot credits bank in
-- premium_spot_credits until the member claims one; a claim creates
-- a premium_spots row in the premium line — its OWN 24-hour windows
-- chained at read time, separate from the paid Highlight line. A
-- spot can crown one of the artist's shelf reels or a reel uploaded
-- just for the spot (premium_spot_reels) — no Reel Shelf required.
-- Pimp My Room: pimp_rooms holds the member's DRAFT setup (every
-- asset member-uploaded — the platform provides no furniture) plus a
-- confirmed LIVE snapshot per surface (profile / station). Only the
-- confirmed snapshot renders, and only while the matching premium
-- is active; lapse hides it, the rows stay, re-subscribing restores.
CREATE TABLE `premium_subscriptions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`artist_id` integer NOT NULL,
	`kind` text DEFAULT 'artist_premium' NOT NULL,
	`subscriber_name` text DEFAULT '' NOT NULL,
	`email` text DEFAULT '' NOT NULL,
	`plan_name` text DEFAULT 'Artist Premium' NOT NULL,
	`price_cents` integer DEFAULT 500 NOT NULL,
	`status` text DEFAULT 'pending_stripe' NOT NULL,
	`stripe_customer_id` text,
	`stripe_subscription_id` text,
	`stripe_session_id` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `premium_grants` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`subscription_id` integer NOT NULL,
	`artist_id` integer NOT NULL,
	`kind` text DEFAULT 'artist_premium' NOT NULL,
	`stripe_invoice_id` text NOT NULL,
	`boosts_granted` integer DEFAULT 0 NOT NULL,
	`spot_credits_granted` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `premium_grants_invoice_uidx` ON `premium_grants` (`stripe_invoice_id`);
--> statement-breakpoint
CREATE TABLE `premium_spot_credits` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`artist_id` integer NOT NULL,
	`kind` text DEFAULT 'artist_premium' NOT NULL,
	`grant_id` integer,
	`used_spot_id` integer,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `premium_spot_reels` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`artist_id` integer NOT NULL,
	`video_blob_key` text NOT NULL,
	`duration_sec` integer NOT NULL,
	`size_bytes` integer NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `premium_spots` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`artist_id` integer NOT NULL,
	`kind` text DEFAULT 'artist_premium' NOT NULL,
	`credit_id` integer,
	`reel_id` integer,
	`spot_reel_id` integer,
	`status` text DEFAULT 'queued' NOT NULL,
	`starts_at` integer,
	`ends_at` integer,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `pimp_rooms` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`artist_id` integer NOT NULL,
	`profile_bg_key` text,
	`profile_banner_key` text,
	`profile_decal_keys` text DEFAULT '[]' NOT NULL,
	`profile_accent_color` text DEFAULT '' NOT NULL,
	`profile_section_order` text DEFAULT '[]' NOT NULL,
	`profile_song_track_id` integer,
	`station_bg_key` text,
	`station_banner_key` text,
	`alert_graphic_key` text,
	`sting_audio_key` text,
	`chat_name_color` text DEFAULT '' NOT NULL,
	`chat_text_color` text DEFAULT '' NOT NULL,
	`welcome_line` text DEFAULT '' NOT NULL,
	`profile_live_json` text,
	`station_live_json` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `pimp_rooms_artist_uidx` ON `pimp_rooms` (`artist_id`);
