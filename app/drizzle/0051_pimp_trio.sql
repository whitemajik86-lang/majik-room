-- Pimp My Room trio (White, 2026-12-21): three new visual pieces —
-- the picture frame (wraps the big profile photo), the stage frame
-- (wraps the Now Playing panel in the live room) and the name style
-- (a lettering pick for the artist's name). Draft columns only, like
-- every other pimp piece; the confirmed snapshots ride the live JSON
-- columns, and each piece renders only as part of a confirmed setup
-- while the matching premium is active.
ALTER TABLE `pimp_rooms` ADD COLUMN `profile_frame_key` text;
--> statement-breakpoint
ALTER TABLE `pimp_rooms` ADD COLUMN `profile_name_style` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `pimp_rooms` ADD COLUMN `station_stage_frame_key` text;
