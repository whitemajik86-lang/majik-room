-- Custom merch store door (White, 2026-12-22): an artist's own
-- Printify storefront link rides on the artist row. The door shows
-- on their profile only while Artist Premium, Host Premium or a
-- host plan is live for them — that gate is computed at read time
-- from the same liveness paths as everything else, so no column
-- stores it and a lapse hides the door without deleting the link.
ALTER TABLE `artists` ADD COLUMN `store_url` text;
--> statement-breakpoint
-- Photos customers send an artist for custom merch ("Your Merch,
-- Your Photo"): the customer picks the artist, the artist takes
-- the photo into their OWN Printify store, builds the piece as if
-- the upload was their own and sets their own price. This table is
-- the artist's inbox — a row lives until the artist deletes it
-- when they're done (no status field). The photo bytes live in
-- blobs under custom-photos/<uuid>.
CREATE TABLE `custom_photo_requests` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`artist_id` integer NOT NULL,
	`sender_name` text DEFAULT '' NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`blob_key` text NOT NULL,
	`mime_type` text NOT NULL,
	`created_at` integer NOT NULL
);
