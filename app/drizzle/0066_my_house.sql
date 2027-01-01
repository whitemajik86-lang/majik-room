-- My House (White, 2027-01-01): a host can open their own house on
-- their profile with a one-time $3 door fee paid through the
-- founder's own pay link (the door model — the site never touches
-- the money and never verifies the payment; the host confirms in
-- the tab). Members join through the HOST's own pay link at the
-- host's own price and the host keeps 100%. The house settings live
-- on the artist row: house_open is the door state (set by the
-- openMyHouse action after the host confirms), house_price_cents is
-- the membership price (0 = free), house_pitch is what members get,
-- house_welcome is the line over the door, house_accent dresses
-- the house tab.
-- house_members: one row per member. A signed-in member carries
-- their artist id; a listener member carries only their name. The
-- unique indexes keep one membership per person per house on each
-- identity leg.
-- house_messages: the house's own chatroom. Only the host, members
-- and the founder can ever read or post — enforced in getHouse /
-- postHouseMessage, never in the platform payload.
-- house_reports: the House Watchdog. Any chat participant can flag
-- a message; flags land here for the founder's eyes only and never
-- act on their own, same rule as the Battle Watchdog.
ALTER TABLE `artists` ADD COLUMN `house_open` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `artists` ADD COLUMN `house_price_cents` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `artists` ADD COLUMN `house_pitch` text;
--> statement-breakpoint
ALTER TABLE `artists` ADD COLUMN `house_welcome` text;
--> statement-breakpoint
ALTER TABLE `artists` ADD COLUMN `house_accent` text;
--> statement-breakpoint
CREATE TABLE `house_members` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`house_artist_id` integer NOT NULL,
	`member_artist_id` integer,
	`member_name` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `house_members_artist_unique` ON `house_members` (`house_artist_id`,`member_artist_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `house_members_name_unique` ON `house_members` (`house_artist_id`,`member_name`);
--> statement-breakpoint
CREATE TABLE `house_messages` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`house_artist_id` integer NOT NULL,
	`author_artist_id` integer,
	`author_name` text DEFAULT '' NOT NULL,
	`body` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `house_reports` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`house_artist_id` integer NOT NULL,
	`message_id` integer NOT NULL,
	`reporter_name` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL
);
