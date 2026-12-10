CREATE TABLE IF NOT EXISTS "__drizzle_migrations" (
			id SERIAL PRIMARY KEY,
			hash text NOT NULL,
			created_at numeric
		);
CREATE TABLE sqlite_sequence(name,seq);
CREATE TABLE artists (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  bio TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  avatar_blob_key TEXT,
  is_founder INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
, is_host INTEGER NOT NULL DEFAULT 0, station_name TEXT NOT NULL DEFAULT '', `tagline` text DEFAULT '' NOT NULL, `genre` text DEFAULT '' NOT NULL, `website` text DEFAULT '' NOT NULL, `banner_blob_key` text, `twitch_url` text DEFAULT '' NOT NULL, `tiktok_url` text DEFAULT '' NOT NULL, `youtube_url` text DEFAULT '' NOT NULL, `is_live` integer DEFAULT 0 NOT NULL, `live_title` text DEFAULT '' NOT NULL, `live_started_at` integer);
CREATE TABLE tracks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  artist_id INTEGER NOT NULL,
  title TEXT NOT NULL,
  genre TEXT NOT NULL DEFAULT 'Hip-Hop / Rap',
  description TEXT NOT NULL DEFAULT '',
  audio_blob_key TEXT NOT NULL,
  audio_mime TEXT NOT NULL DEFAULT 'audio/mpeg',
  cover_blob_key TEXT,
  explicit INTEGER NOT NULL DEFAULT 0,
  plays INTEGER NOT NULL DEFAULT 0,
  likes INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE tips (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  artist_id INTEGER NOT NULL,
  track_id INTEGER,
  tipper_name TEXT NOT NULL,
  amount_cents INTEGER NOT NULL,
  message TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
, `platform_fee_cents` integer DEFAULT 0 NOT NULL, `artist_share_cents` integer DEFAULT 0 NOT NULL);
CREATE TABLE host_subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  artist_id INTEGER NOT NULL,
  subscriber_name TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  station_name TEXT NOT NULL DEFAULT '',
  plan_name TEXT NOT NULL DEFAULT 'Host',
  price_cents INTEGER NOT NULL DEFAULT 299,
  status TEXT NOT NULL DEFAULT 'pending_stripe',
  created_at INTEGER NOT NULL
);
CREATE TABLE `reports` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`track_id` integer NOT NULL,
	`reporter_name` text DEFAULT '' NOT NULL,
	`reason` text DEFAULT 'copyright' NOT NULL,
	`details` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`created_at` integer NOT NULL
);
CREATE TABLE `boosts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`track_id` integer NOT NULL,
	`host_artist_id` integer NOT NULL,
	`booster_name` text DEFAULT '' NOT NULL,
	`amount_cents` integer NOT NULL,
	`platform_fee_cents` integer DEFAULT 0 NOT NULL,
	`host_share_cents` integer DEFAULT 0 NOT NULL,
	`tier_name` text DEFAULT '' NOT NULL,
	`message` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL
);
CREATE TABLE `host_boost_tiers` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`host_artist_id` integer NOT NULL,
	`name` text DEFAULT '' NOT NULL,
	`amount_cents` integer NOT NULL,
	`blurb` text DEFAULT '' NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL
);
CREATE TABLE `artist_photos` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`artist_id` integer NOT NULL,
	`blob_key` text NOT NULL,
	`caption` text DEFAULT '' NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL
);
CREATE TABLE `comments` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`track_id` integer NOT NULL,
	`author_name` text DEFAULT '' NOT NULL,
	`body` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL
);
CREATE TABLE `track_reactions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`track_id` integer NOT NULL,
	`reaction_type` text DEFAULT 'fire' NOT NULL,
	`reactor_name` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL
);
CREATE TABLE `follows` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`artist_id` integer NOT NULL,
	`follower_name` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL
);
CREATE TABLE `shop_products` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`artist_id` integer NOT NULL,
	`track_id` integer,
	`kind` text DEFAULT 'merch' NOT NULL,
	`title` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`price_cents` integer NOT NULL,
	`image_blob_key` text,
	`active` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL
);
CREATE TABLE `shop_orders` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`product_id` integer NOT NULL,
	`buyer_name` text DEFAULT '' NOT NULL,
	`quantity` integer DEFAULT 1 NOT NULL,
	`amount_cents` integer NOT NULL,
	`platform_fee_cents` integer DEFAULT 0 NOT NULL,
	`artist_share_cents` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL
);
CREATE TABLE `live_sessions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`host_artist_id` integer NOT NULL,
	`title` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'live' NOT NULL,
	`current_queue_item_id` integer,
	`current_started_at` integer,
	`tuned_in_count` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`ended_at` integer
, `auto_dj` integer DEFAULT 0 NOT NULL);
CREATE TABLE `live_queue_items` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`session_id` integer NOT NULL,
	`track_id` integer NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`played` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL
, `submitted_by` text DEFAULT '' NOT NULL, `is_submission` integer DEFAULT 0 NOT NULL);
CREATE TABLE `live_chat_messages` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`session_id` integer NOT NULL,
	`author_name` text DEFAULT '' NOT NULL,
	`body` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL
);
CREATE TABLE `playlists` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`owner_name` text DEFAULT '' NOT NULL,
	`title` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL
);
CREATE TABLE `playlist_tracks` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`playlist_id` integer NOT NULL,
	`track_id` integer NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL
);
CREATE TABLE `library_saves` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`listener_name` text DEFAULT '' NOT NULL,
	`track_id` integer NOT NULL,
	`created_at` integer NOT NULL
);
CREATE TABLE `listener_queue` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`listener_name` text DEFAULT '' NOT NULL,
	`track_id` integer NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL
);
CREATE TABLE `song_requests` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`host_artist_id` integer NOT NULL,
	`session_id` integer,
	`track_id` integer,
	`requested_title` text DEFAULT '' NOT NULL,
	`requested_artist` text DEFAULT '' NOT NULL,
	`requester_name` text DEFAULT '' NOT NULL,
	`message` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`created_at` integer NOT NULL
);
CREATE TABLE `battles` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`genre` text NOT NULL,
	`champion_track_id` integer,
	`challenger_track_id` integer,
	`champion_votes` integer DEFAULT 0 NOT NULL,
	`challenger_votes` integer DEFAULT 0 NOT NULL,
	`round` integer DEFAULT 1 NOT NULL,
	`status` text DEFAULT 'waiting' NOT NULL,
	`created_at` integer NOT NULL
);
CREATE UNIQUE INDEX `battles_genre_unique` ON `battles` (`genre`);
CREATE TABLE `battle_votes` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`battle_id` integer NOT NULL,
	`round` integer DEFAULT 1 NOT NULL,
	`track_id` integer NOT NULL,
	`voter_name` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL
);
CREATE TABLE `battle_results` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`genre` text NOT NULL,
	`winner_track_id` integer,
	`loser_track_id` integer,
	`winner_title` text DEFAULT '' NOT NULL,
	`winner_artist_name` text DEFAULT '' NOT NULL,
	`loser_title` text DEFAULT '' NOT NULL,
	`loser_artist_name` text DEFAULT '' NOT NULL,
	`winner_votes` integer DEFAULT 0 NOT NULL,
	`loser_votes` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL
);
CREATE TABLE `live_listeners` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`session_id` integer NOT NULL,
	`listener_key` text NOT NULL,
	`last_seen_at` integer NOT NULL
);
