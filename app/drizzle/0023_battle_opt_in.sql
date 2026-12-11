-- White's order (2026-12-10): battles are opt-in per song. A song only
-- fights in Battle of the Songs when its artist turns battles on for it.
-- `battle_opt_in` is 0 by default, so new uploads stay out of battles
-- unless the artist checks "Enter this song in battles" on the upload
-- form or flips the Battles toggle on in Manage Tracks. Turning it off
-- pulls the song out of any matchup it is in, the same way Remove from
-- battle does. Tracks already in a battle when this shipped are
-- grandfathered to 1 so no championship ends silently; everything else
-- starts at 0. `battle_opt_out` is kept in step as the legacy mirror.
ALTER TABLE `tracks` ADD COLUMN `battle_opt_in` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
UPDATE `tracks` SET `battle_opt_in` = 1, `battle_opt_out` = 0 WHERE `id` IN (SELECT `champion_track_id` FROM `battles` WHERE `champion_track_id` IS NOT NULL UNION SELECT `challenger_track_id` FROM `battles` WHERE `challenger_track_id` IS NOT NULL);
