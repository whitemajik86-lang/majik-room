ALTER TABLE `tracks` ADD COLUMN `profile_only` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
-- White's order (2026-12-10): songs live on profiles, not the front page.
-- The founder's existing tracks start profile-only; new uploads default
-- public (profile_only = 0) and the owner can flip a track either way from
-- their profile. Crowns and battle matchups are untouched — a profile-only
-- track can still hold a battle crown (see removeFromBattle / syncBattles).
UPDATE `tracks` SET `profile_only` = 1 WHERE `artist_id` IN (SELECT `id` FROM `artists` WHERE `is_founder` = 1);
