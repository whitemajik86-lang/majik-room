PRAGMA foreign_keys=OFF;
BEGIN TRANSACTION;
CREATE TABLE IF NOT EXISTS "__drizzle_migrations" (
			id SERIAL PRIMARY KEY,
			hash text NOT NULL,
			created_at numeric
		);
INSERT INTO __drizzle_migrations VALUES(NULL,'9d0ce3a4104592ad945fa542a9a987544fd27f214e2214f15af1b9d1c38ea8f4',1796925325034);
INSERT INTO __drizzle_migrations VALUES(NULL,'0ac2e922b1f977da4d80132e6d0fbb975c0a990619bbe9913129e44f1dd71ed5',1796925325034);
INSERT INTO __drizzle_migrations VALUES(NULL,'894789ffadfeee24bd9f7cab4539ca1564de117017c86feba378fd04490c5b06',1796927426672);
INSERT INTO __drizzle_migrations VALUES(NULL,'17936d2bbbe9ec268692a419932ec3dc02db30f2ea32b5dd77f7b404a3472b50',1796928390502);
INSERT INTO __drizzle_migrations VALUES(NULL,'bf709daf15ce44b23b56d0faba61439f7c313b6acc322c2c4d5cbfdb7ad92160',1796928725171);
INSERT INTO __drizzle_migrations VALUES(NULL,'3e68df8f161aba849cd29067888524c504ae9e175cc7e8fd06de2741af3ebdc4',1796929400759);
INSERT INTO __drizzle_migrations VALUES(NULL,'a225fe15c690aa0bc748650c5f5da7137b115489a948eb8ba4bf50338bc2e562',1796929791283);
INSERT INTO __drizzle_migrations VALUES(NULL,'734acd7062f74d55b635b56a751cdaa3458b0ab3815b31d799ad96e48e50b5f5',1796930371846);
INSERT INTO __drizzle_migrations VALUES(NULL,'38de675ab06d4589a63ea2641a2f0ab9dbc540080c7abde409ba888aeea10f71',1796930942546);
INSERT INTO __drizzle_migrations VALUES(NULL,'d91f993795f4dcf2f1051846f3bbd6e2698dda128d0f21c753ac19eb6d1431a3',1796931509407);
INSERT INTO __drizzle_migrations VALUES(NULL,'5f1ba28dc497b0ec3b637a6fdce58687f06e1bca781c49a72e8aef77185cc619',1796932153156);
INSERT INTO __drizzle_migrations VALUES(NULL,'198dd33f10a303a256d4af72e0521d011b5731ea4bc1b964ab2f28bd832b5c87',1796932153156);
INSERT INTO __drizzle_migrations VALUES(NULL,'e588c8253c45dfaad9427d11d58bd79c3cb6be669ea5b060030733c126489368',1796932153156);
INSERT INTO __drizzle_migrations VALUES(NULL,'ca3ae286ad5d1001462f6e5635dbe1dbdc3fcdf05b27f8b746a076f6fe4199a3',1796933155135);
INSERT INTO __drizzle_migrations VALUES(NULL,'7f2bd5cfc82ec7dd72631dfde3c89daa207e5866fe18d5723ea8ddb184d2c9ea',1796933543722);
INSERT INTO __drizzle_migrations VALUES(NULL,'8d1bd51ec05f19c6c6edda95721b1df317f62cad172ad5c90b5ecf17313a4ec7',1796934528584);
INSERT INTO __drizzle_migrations VALUES(NULL,'ef6e3a5020b072882a266e662b3fe34b3c700a94f136cb27460319285d29c40f',1796936068579);
INSERT INTO __drizzle_migrations VALUES(NULL,'c51dbbdf38cd5af59a3b43e015008105923952f93b6a445962132ca44f16784b',1796936590591);
CREATE TABLE artists (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  bio TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  avatar_blob_key TEXT,
  is_founder INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
, is_host INTEGER NOT NULL DEFAULT 0, station_name TEXT NOT NULL DEFAULT '', `tagline` text DEFAULT '' NOT NULL, `genre` text DEFAULT '' NOT NULL, `website` text DEFAULT '' NOT NULL, `banner_blob_key` text, `twitch_url` text DEFAULT '' NOT NULL, `tiktok_url` text DEFAULT '' NOT NULL, `youtube_url` text DEFAULT '' NOT NULL, `is_live` integer DEFAULT 0 NOT NULL, `live_title` text DEFAULT '' NOT NULL, `live_started_at` integer);
INSERT INTO artists VALUES(1,'White Majik','Founder of Majik Made Entertainment. Independent hybrid AI artist — writes his own lyrics, builds his own prompts, owns his own platform.','','avatars/7ab22798-a1e7-48e2-ba03-3b879c6ca3b4',1,1796925418469,0,'','Welcome All Artists','Hip-Hop / Rap','','banners/1bffa48f-9e36-4e6c-adc9-a3dd83cab513','','','',0,'',NULL);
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
INSERT INTO tracks VALUES(1,1,'My Turn','Hip-Hop / Rap','','tracks/0116946f-2177-4c40-a831-aa97bf002dcb/audio','audio/mpeg','tracks/0116946f-2177-4c40-a831-aa97bf002dcb/cover',1,1,0,1796925546028);
INSERT INTO tracks VALUES(2,1,'A Fathers Fight','Rock','For father''s that are fighting for their kids','tracks/ec6800e1-8d95-4360-9768-3ef7bb1c38ea/audio','audio/mpeg','tracks/ec6800e1-8d95-4360-9768-3ef7bb1c38ea/cover',1,0,0,1796926419943);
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
INSERT INTO host_boost_tiers VALUES(6,1,'Spark',200,'Featured on the host''s station board',0,1796930123996);
INSERT INTO host_boost_tiers VALUES(7,1,'Rising',400,'Featured + pinned above regular tracks',1,1796930124023);
INSERT INTO host_boost_tiers VALUES(8,1,'Featured',1000,'Top of the boosted board on the station',2,1796930124054);
INSERT INTO host_boost_tiers VALUES(9,1,'Spotlight',1500,'Spotlight slot — first thing listeners see',3,1796930124091);
INSERT INTO host_boost_tiers VALUES(10,1,'Headliner',2000,'Headliner — the biggest feature the station has',4,1796930124142);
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
INSERT INTO live_sessions VALUES(1,1,'','ended',NULL,NULL,0,1796932438834,1796932449774,0);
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
INSERT INTO battles VALUES(1,'Rock',2,NULL,0,0,1,'waiting',1796935440155);
INSERT INTO battles VALUES(2,'Hip-Hop / Rap',1,NULL,0,0,1,'waiting',1796935440206);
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
DELETE FROM sqlite_sequence;
INSERT INTO sqlite_sequence VALUES('artists',1);
INSERT INTO sqlite_sequence VALUES('tracks',2);
INSERT INTO sqlite_sequence VALUES('host_boost_tiers',10);
INSERT INTO sqlite_sequence VALUES('live_sessions',1);
INSERT INTO sqlite_sequence VALUES('battles',2);
CREATE UNIQUE INDEX `battles_genre_unique` ON `battles` (`genre`);
COMMIT;
